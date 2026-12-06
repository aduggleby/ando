// =============================================================================
// AndoCli.cs
//
// Summary: Main CLI handler for the ANDO build system.
//
// This class orchestrates all CLI functionality including command parsing,
// build execution, Docker container management, and cleanup operations.
// It serves as the primary entry point for user interaction with ANDO.
//
// Architecture:
// - Parses command-line arguments to determine which command to execute
// - Manages the lifecycle of builds (initialization, execution, cleanup)
// - All builds run in Docker containers for reproducibility
// - Provides helpful error messages and usage information
//
// Design Decisions:
// - Implements IDisposable to ensure log file handles are properly released
// - Uses warm containers by default for faster subsequent builds
// - Docker is mandatory - no local execution mode for consistency
// - Exit codes follow Unix conventions (0=success, non-zero=specific errors)
//
// Exit Codes:
// - 0: Success
// - 1: Build workflow failed
// - 2: Script not found or invalid file
// - 3: Docker not available
// - 4: Profile validation failed
// - 5: Generic error (Roslyn errors, exceptions, etc.)
// - 6: .env.ando not gitignored (user declined to continue)
// - 7: GitHub OAuth scope check failed (user declined to re-authenticate)
// - 8: DIND check cancelled (user pressed Escape)
// - 9: Another ando run holds the container lock or an Ando.Lock name
// =============================================================================

using System.Reflection;
using System.Security.Cryptography;
using Ando.Cli.Commands;
using Ando.Config;
using Ando.Execution;
using Ando.Logging;
using Ando.Profiles;
using Ando.Scripting;
using Ando.Utilities;
using Ando.Workflow;

namespace Ando.Cli;

/// <summary>
/// Main command-line interface handler for ANDO build system.
/// Parses arguments, manages execution context, and runs build workflows.
/// </summary>
public class AndoCli : IDisposable
{
    private readonly string[] _args;
    private readonly ConsoleLogger _logger;
    private readonly CancellationTokenSource _cts = new();
    private readonly ConsoleCancelEventHandler _cancelKeyPressHandler;
    private int _cancelPressCount;

    // Extracts version from assembly metadata for display in header.
    // Falls back to "0.0.0" if version is not embedded (e.g., during development).
    private static string Version =>
        Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";

    /// <summary>
    /// Initializes the CLI with command-line arguments.
    /// </summary>
    /// <param name="args">Command-line arguments passed to the application.</param>
    public AndoCli(string[] args)
    {
        _args = args;

        // Log file is created in the current directory alongside the build script.
        // This keeps logs associated with the project being built.
        var logPath = Path.Combine(Environment.CurrentDirectory, "build.csando.log");

        // Color detection happens early so error messages can be properly formatted.
        // Respects both --no-color flag and NO_COLOR environment variable.
        _logger = new ConsoleLogger(useColor: !IsNoColorRequested(args), logFilePath: logPath);

        // Set up Ctrl+C handler for graceful cancellation.
        // e.Cancel = true prevents immediate termination, allowing cleanup.
        _cancelKeyPressHandler = (_, e) =>
        {
            e.Cancel = true;
            if (HandleCancelKeyPress())
            {
                CleanupForForcedExit();
                Environment.Exit(130);
            }
        };
        Console.CancelKeyPress += _cancelKeyPressHandler;
    }

    /// <summary>
    /// Disposes resources, specifically closing the log file handle.
    /// </summary>
    public void Dispose()
    {
        Console.CancelKeyPress -= _cancelKeyPressHandler;
        _cts.Dispose();
        _logger.Dispose();
    }

    /// <summary>
    /// A run the user interrupted with Ctrl+C exits with 130 (128 + SIGINT),
    /// whether the graceful path or the forced exit finishes first, so scripts
    /// can tell an abort from a failure. A run that already succeeded keeps 0.
    /// </summary>
    internal static int ExitCodeAfterRun(int exitCode, int cancelPressCount) =>
        cancelPressCount > 0 && exitCode != 0 ? 130 : exitCode;

    // Returns true when the process should be forcefully terminated.
    internal bool HandleCancelKeyPress()
    {
        var pressCount = Interlocked.Increment(ref _cancelPressCount);

        if (pressCount == 1)
        {
            // Commands started from now on (cleanup) ignore further Ctrl+C presses.
            CommandExecutorBase.ShieldNewProcessesFromCtrlC = true;

            if (!_cts.IsCancellationRequested)
            {
                _cts.Cancel();
            }

            _logger.Warning("Cancellation requested. Stopping the running step, then running on-failure and finally steps...");
            return false;
        }

        if (pressCount == 2)
        {
            // Finally and on-failure steps may be running (remove access rules,
            // stop slots). Don't abandon them on the first repeat press.
            _logger.Warning("Cleanup (on-failure and finally steps) is running and is not interrupted by Ctrl+C. Press Ctrl+C again to exit immediately and skip the remaining cleanup.");
            return false;
        }

        _logger.Error("Third Ctrl+C detected. Forcing immediate exit (remaining cleanup skipped; writing the run record and removing the --ref worktree, at most 5 seconds; a --cold container is removed with its Azure profile, a warm container keeps the profile until the next run starts).");
        return true;
    }

    internal bool IsCancellationRequested => _cts.IsCancellationRequested;

    // Displays the ANDO ASCII art logo and version.
    // Uses ANSI escape codes for color when supported.
    // For nested builds, shows a compact header instead.
    private void PrintHeader()
    {
        var useColor = !IsNoColorRequested(_args);
        var cyan = useColor ? "\u001b[1;36m" : "";
        var gray = useColor ? "\u001b[2;37m" : "";
        var reset = useColor ? "\u001b[0m" : "";

        // Check if this is a nested build.
        var indentStr = Environment.GetEnvironmentVariable(ConsoleLogger.IndentLevelEnvVar);
        var indentLevel = int.TryParse(indentStr, out var level) ? level : 0;

        if (indentLevel > 0)
        {
            // Nested build: print compact header with indent.
            var indent = string.Concat(Enumerable.Repeat($"{gray}│{reset}  ", indentLevel));
            Console.WriteLine();
            Console.WriteLine($"{indent}{cyan}▶  ANDO{reset} {gray}(nested build){reset}");
        }
        else
        {
            // Top-level build: print full ASCII art header.
            Console.WriteLine();
            Console.WriteLine($"{cyan}   _   _  _ ___   ___  {reset}");
            Console.WriteLine($"{cyan}  /_\\ | \\| |   \\ / _ \\ {reset}");
            Console.WriteLine($"{cyan} / _ \\| .` | |) | (_) |{reset}");
            Console.WriteLine($"{cyan}/_/ \\_\\_|\\_|___/ \\___/ {reset}{gray}v{Version}{reset}");
            Console.WriteLine();
            Console.WriteLine($"Minimal & Fast Build System");
        }
        Console.WriteLine();
    }

    // Known commands that ANDO supports.
    private static readonly HashSet<string> KnownCommands = new(StringComparer.OrdinalIgnoreCase)
    {
        "run", "verify", "commit", "bump", "docs", "release", "ship", "clean", "hook", "help"
    };

    /// <summary>
    /// Main entry point that routes to the appropriate command handler.
    /// </summary>
    /// <returns>Exit code: 0 for success, non-zero for various failure modes.</returns>
    public async Task<int> RunAsync()
    {
        // Command routing logic:
        // - No args or "run" -> run the build
        // - Options starting with - (except -v/-h/--version/--help) -> implicit run
        // - "help", "--help", "-h" -> show help
        // - "clean" -> cleanup command
        // - "commit" -> AI-generated commit
        // - "bump" -> Version bumping
        // - "docs" -> Documentation update
        // - "release" -> Full release workflow
        // - "ship" -> Ship workflow (release without publish)
        // - Unknown commands -> show error and help
        // This allows "ando" and "ando run" to behave identically.

        // Check for unknown commands first (before treating as implicit run).
        if (_args.Length > 0 && !_args[0].StartsWith("-") && !KnownCommands.Contains(_args[0]))
        {
            PrintHeader();
            _logger.Error($"Unknown command: {_args[0]}");
            _logger.Error("");
            HelpCommand();
            return 1;
        }

        // Treat options (starting with -) as implicit run command, except -v/-h/--version/--help.
        var isRunOption = _args.Length > 0 && _args[0].StartsWith("-") &&
                          _args[0] != "-v" && _args[0] != "--version" &&
                          _args[0] != "-h" && _args[0] != "--help";
        if (_args.Length == 0 || _args[0] == "run" || isRunOption)
        {
            PrintHeader();

            // A typo such as --dry-rn must never silently run a deploy.
            var flagError = FindRunFlagError(_args);
            if (flagError != null)
            {
                // An old path file must not survive a run that never started either.
                DeleteStalePathFile(GetFlagValue("--record-path-file"), Environment.CurrentDirectory);
                _logger.Error(flagError);
                if (FindUnknownRunFlag(_args) != null)
                {
                    _logger.Error($"Valid options: {string.Join(", ", RunFlags.Concat(RunFlagsWithValue).Where(f => f != "--dry-run-output").Order())}");
                }
                return 1;
            }

            var exitCode = await RunCommandAsync();
            return ExitCodeAfterRun(exitCode, Volatile.Read(ref _cancelPressCount));
        }

        if (_args[0] == "help" || _args[0] == "--help" || _args[0] == "-h")
        {
            PrintHeader();
            return HelpCommand();
        }

        if (_args[0] == "verify")
        {
            PrintHeader();
            return await VerifyCommandAsync();
        }

        if (_args[0] == "commit")
        {
            PrintHeader();
            return await CommitCommandAsync();
        }

        if (_args[0] == "bump")
        {
            PrintHeader();
            return await BumpCommandAsync();
        }

        if (_args[0] == "docs")
        {
            PrintHeader();
            return await DocsCommandAsync();
        }

        if (_args[0] == "release")
        {
            PrintHeader();
            return await ReleaseCommandAsync();
        }

        if (_args[0] == "ship")
        {
            PrintHeader();
            return await ShipCommandAsync();
        }

        if (_args[0] == "clean")
        {
            PrintHeader();
            return await CleanCommandAsync();
        }

        if (_args[0] == "hook")
        {
            PrintHeader();
            return await new HookCommand(_logger).ExecuteAsync(_args[1..], Environment.CurrentDirectory);
        }

        if (_args[0] == "--version" || _args[0] == "-v")
        {
            Console.WriteLine($"ando {Version}");
            return 0;
        }

        // Unknown flag (shouldn't reach here due to earlier checks, but handle gracefully).
        PrintHeader();
        _logger.Error($"Unknown option: {_args[0]}");
        _logger.Error("");
        HelpCommand();
        return 1;
    }

    // Options `ando run` accepts: switches, and options followed by a value.
    private static readonly string[] RunFlags =
        ["--read-env", "--no-env", "--no-color", "--cold", "--dind", "--yes", "--dry-run"];
    private static readonly string[] RunFlagsWithValue =
        ["-f", "--file", "-p", "--profile", "--verbosity", "--image", "--ref", "--record-path-file", "--dry-run-output"];

    // Returns the first option in a run command line that run does not accept, or null.
    internal static string? FindUnknownRunFlag(string[] args)
    {
        for (var i = 0; i < args.Length; i++)
        {
            var arg = args[i];
            if (RunFlagsWithValue.Contains(arg))
            {
                i++; // the value
            }
            else if (arg.StartsWith('-') && !RunFlags.Contains(arg))
            {
                return arg;
            }
        }

        return null;
    }

    // Returns the error for an invalid run command line (unknown or conflicting options), or null.
    internal static string? FindRunFlagError(string[] args)
    {
        var unknown = FindUnknownRunFlag(args);
        if (unknown != null) return $"Unknown option for run: {unknown}";
        var recordPathIndex = Array.IndexOf(args, "--record-path-file");
        if (recordPathIndex >= 0 && (recordPathIndex + 1 >= args.Length || args[recordPathIndex + 1].StartsWith('-')))
        {
            return "--record-path-file needs a file path.";
        }
        var dryRunOutputIndex = Array.IndexOf(args, "--dry-run-output");
        if (dryRunOutputIndex >= 0 && (dryRunOutputIndex + 1 >= args.Length || args[dryRunOutputIndex + 1].StartsWith("--")))
        {
            return "--dry-run-output needs a file path.";
        }
        return args.Contains("--no-env") && args.Contains("--read-env")
            ? "--no-env and --read-env cannot be used together."
            : null;
    }

    // Executes the build script - the core functionality of ANDO.
    // This method handles the complete build lifecycle:
    // 1. Locate build script and set up Docker container
    // 2. Load and execute build script with container paths
    // 3. Run the workflow and copy artifacts back
    private async Task<int> RunCommandAsync()
    {
        try
        {
            // A path file from an earlier run must never survive this one: early exits,
            // --dry-run and failed record writes would otherwise leave a stale path behind.
            var customBuildFile = GetBuildFileArgument();

            // A hook script compiled as a build script gives misleading errors; say what it is.
            if (HookScriptError(customBuildFile, "run") is { } hookError)
            {
                DeleteStalePathFile(GetFlagValue("--record-path-file"), Environment.CurrentDirectory);
                _logger.Error(hookError);
                return 2;
            }

            DeleteStalePathFile(GetFlagValue("--record-path-file"), customBuildFile != null
                ? Path.GetDirectoryName(Path.GetFullPath(customBuildFile)) ?? Environment.CurrentDirectory
                : Environment.CurrentDirectory);

            // Step 1: Find the build script in the current directory.
            // Unlike tools that search parent directories, ANDO requires
            // build.csando to be in the current working directory for clarity.
            var scriptPath = FindBuildScript();

            if (scriptPath == null)
            {
                // Check if user specified a custom file that wasn't found.
                var customFile = GetBuildFileArgument();
                if (customFile != null)
                {
                    // Error already logged in FindBuildScript.
                    return 2;
                }

                // Provide a helpful getting-started example when no script exists.
                _logger.Error("No build.csando found in current directory.");
                _logger.Error("");
                _logger.Error("Create a build.csando file to get started:");
                _logger.Error("");
                _logger.Error("  var project = Dotnet.Project(\"./src/MyApp/MyApp.csproj\");");
                _logger.Error("  Dotnet.Restore(project);");
                _logger.Error("  Dotnet.Build(project);");
                _logger.Error("");
                _logger.Error("Or specify a build file: ando -f mybuild.csando");
                _logger.Error("");
                return 2;
            }

            // The directory ANDO was invoked for (where the build script lives).
            // With --ref the build itself runs from a temporary worktree, but env
            // files, host files, artifacts and run records still use this directory.
            var invocationRoot = Path.GetDirectoryName(scriptPath) ?? Environment.CurrentDirectory;
            var invocationScriptPath = scriptPath;

            // Clean up leftovers of killed runs in the host scratch folder, then warn
            // (never fail) when ANDO's files there grow too big or its disk runs low.
            var scratchRoot = HostScratch.Root();
            if (!HostScratch.IsSystemTemp(scratchRoot))
            {
                await RefWorktree.SweepStaleAsync(scratchRoot, repoRoot: null, _logger);
                HostScratch.SweepOldFiles(scratchRoot);
                if (HostScratch.CheckUsage(scratchRoot) is { } scratchWarning)
                {
                    _logger.Warning(scratchWarning);
                }
            }

            var gitRef = GetFlagValue("--ref");
            if (gitRef != null)
            {
                _refWorktree = await RefWorktree.CreateAsync(scriptPath, gitRef, _logger);
                scriptPath = _refWorktree.ScriptPath;
                _logger.Info($"Ref: {gitRef} ({_refWorktree.Commit[..12]}), building from a clean checkout");
            }

            // Get the default host path for configuration checks.
            // The actual hostRootPath is calculated after DIND check (Step 2c).
            var defaultHostRoot = Path.GetDirectoryName(scriptPath) ?? Environment.CurrentDirectory;

            // Set verbosity early so all subsequent logs respect the setting.
            // This must happen before any INFO-level logging (profiles, container info, etc.).
            _logger.Verbosity = GetVerbosity();

            // Check that .env.ando is gitignored if it exists.
            // This prevents accidental commits of sensitive environment files.
            // --no-env skips the env file entirely: nothing is loaded or forwarded.
            var skipEnvFile = HasFlag("--no-env");
            if (!skipEnvFile && !CheckEnvAndoGitIgnoreStatus(invocationRoot))
            {
                return 6; // Exit code for gitignore check failure
            }

            // Check for .env file and offer to load it.
            if (!skipEnvFile)
            {
                await PromptToLoadEnvFileAsync(invocationRoot);
            }

            // Never print secret environment values (service principal secrets,
            // tokens, passwords) in console output, the build log or run records.
            SecretValues.AddFromEnvironment();
            SecretValues.AddFromListedKeys();

            // Step 2: Load and compile the build script using Roslyn.
            // We load first to read Options.Image before creating the container.
            // Use /workspace as the root path since that's where the project is mounted
            // inside the container. This ensures paths in the script resolve correctly.
            const string containerRootPath = "/workspace";
            var scriptHost = new ScriptHost(_logger);

            // Parse and set active profiles before loading script.
            // This allows DefineProfile() calls to check activation state.
            var profiles = GetProfiles();
            scriptHost.SetActiveProfiles(profiles);

            scriptHost.ConfigureContext = ctx =>
            {
                ctx.Options.Session.InvocationRoot = invocationRoot;
                ctx.Options.Session.SourceRoot = defaultHostRoot;
                ctx.Options.Session.AssumeYes = HasFlag("--yes");
                ctx.Options.Session.NoEnv = HasFlag("--no-env");
                ctx.Options.Session.NoColor = HasFlag("--no-color");
                ctx.Options.Session.Cold = HasFlag("--cold");
                ctx.Options.Session.Ref = _refWorktree?.Commit;
                ctx.Options.Session.DryRun = HasFlag("--dry-run");
                // A dry run uses placeholders for missing required environment variables.
                // Not with the hidden --dry-run-output (Ando.StepTree): a compared tree must
                // never contain placeholders, so a missing variable still fails that child.
                if (HasFlag("--dry-run") && GetFlagValue("--dry-run-output") == null)
                {
                    _dryRunEnvironment = new DryRunEnvironment();
                    ctx.Options.Session.DryRunEnvironment = _dryRunEnvironment;
                }
                _runLocks = ctx.Options.Session.Locks;
            };

            // With --ref, evaluate the script inside the worktree so relative file
            // reads see the commit being built.
            var previousDirectory = Environment.CurrentDirectory;
            if (_refWorktree != null)
            {
                Directory.SetCurrentDirectory(defaultHostRoot);
            }

            BuildContext context;
            try
            {
                context = await scriptHost.LoadScriptAsync(scriptPath, containerRootPath);
            }
            finally
            {
                Directory.SetCurrentDirectory(previousDirectory);
            }

            // Validate profiles after script loading.
            // This ensures all requested profiles were defined in the script.
            try
            {
                context.ProfileRegistry.Validate();
            }
            catch (InvalidOperationException ex)
            {
                _logger.Error(ex.Message);
                return 4;
            }

            // Log active profiles if any.
            if (profiles.Count > 0)
            {
                _logger.Info($"Profiles: {string.Join(", ", profiles)}");
            }

            // --dry-run: show the registered steps and stop before anything runs
            // (no scope checks, no container).
            if (HasFlag("--dry-run"))
            {
                Console.WriteLine();
                Console.WriteLine("Dry run: steps that would run (nothing is executed, no container is created):");
                var treeLines = StepTreePrinter.Render(context.StepRegistry.Root);
                foreach (var line in treeLines)
                {
                    Console.WriteLine("  " + line);
                }
                LogDryRunPlaceholderWarning();
                return WriteDryRunOutput(GetFlagValue("--dry-run-output"), invocationRoot, treeLines, _logger) ? 0 : 1;
            }

            // Step 2b: Pre-flight check for GitHub OAuth scopes.
            // This runs on the host before container creation to verify
            // the token has required scopes for operations like PushImage.
            var scopeChecker = new GitHubScopeChecker(_logger);
            if (!await scopeChecker.EnsureRequiredScopesAsync(context.StepRegistry))
            {
                return 7; // Exit code for GitHub scope check failure
            }

            // Step 2c: Pre-flight check for Docker-in-Docker requirements.
            // Detects if build operations need DIND and prompts user if needed.
            var dindChecker = new DindChecker(_logger);
            var dindResult = dindChecker.CheckAndPrompt(
                context.StepRegistry,
                HasFlag("--dind"),
                defaultHostRoot);

            if (dindResult == DindCheckResult.Cancelled)
            {
                return 8; // Exit code for DIND check cancelled
            }

            var enableDind = DindChecker.ShouldEnableDind(dindResult);

            // Calculate hostRootPath based on DIND status.
            // When DIND is enabled, ANDO_HOST_ROOT can override the path for nested containers.
            var hostRootPath = enableDind
                ? Environment.GetEnvironmentVariable("ANDO_HOST_ROOT") ?? defaultHostRoot
                : defaultHostRoot;

            // Step 3: Set up Docker container for isolated execution.
            // All ANDO builds run in Docker containers for reproducibility.
            var dockerManager = new DockerManager(_logger);
            var dockerAvailability = dockerManager.CheckDockerAvailability();
            if (dockerAvailability != DockerAvailability.Available)
            {
                switch (dockerAvailability)
                {
                    case DockerAvailability.CliNotInstalled:
                        _logger.Error("Docker is not installed.");
                        _logger.Error("");
                        _logger.Error("ANDO requires Docker to run builds in isolated containers.");
                        _logger.Error("");
                        _logger.Error("Install Docker:");
                        _logger.Error(dockerManager.GetDockerInstallInstructions());
                        _logger.Error("");
                        _logger.Error("Or visit: https://docs.docker.com/get-docker/");
                        break;

                    case DockerAvailability.DaemonNotRunning:
                        _logger.Error("Docker is installed but not running.");
                        _logger.Error("");
                        if (OperatingSystem.IsWindows())
                        {
                            _logger.Error("Please start Docker Desktop from the Start menu or system tray.");
                        }
                        else if (OperatingSystem.IsMacOS())
                        {
                            _logger.Error("Please start Docker Desktop from the Applications folder or menu bar.");
                        }
                        else
                        {
                            _logger.Error("Start the Docker daemon with:");
                            _logger.Error("  sudo systemctl start docker");
                        }
                        break;
                }
                _logger.Error("");
                return 3;
            }

            // Configure the Docker container for this project.
            // Container name includes MD5 hash of build script for uniqueness.
            // Name the container after the invoking project, so --ref runs reuse it.
            var containerName = GetContainerName(
                _refWorktree != null ? invocationRoot : hostRootPath,
                _refWorktree != null ? invocationScriptPath : scriptPath);
            _logger.Info($"Container: {containerName}");

            // One run per container: a second run would delete the first run's Azure
            // profile and --cold would remove its container. Taken before either.
            var runLocks = context.Options.Session.Locks;
            runLocks.AcquireContainer(containerName);
            if (runLocks.LastWarning != null)
            {
                _logger.Warning(runLocks.LastWarning);
            }

            // In DinD mode, ProjectRoot is the HOST path (for Docker volume mounts)
            // but LocalProjectRoot is the actual path inside this container (for file ops like tar).
            var containerConfig = new ContainerConfig
            {
                Name = containerName,
                ProjectRoot = hostRootPath,
                LocalProjectRoot = enableDind ? defaultHostRoot : null,
                Image = GetDockerImage(context.Options),
                MountDockerSocket = enableDind,  // For building Docker images
            };

            // Pass DIND setting to container AND current process environment.
            // Container env is for commands running inside the container.
            // Process env is for step functions running on host (like Ando.Build).
            if (enableDind)
            {
                containerConfig.Environment[DindChecker.DindEnvVar] = "1";
                Environment.SetEnvironmentVariable(DindChecker.DindEnvVar, "1");
            }

            // Warm containers are reused for faster subsequent builds.
            // The --cold flag forces a fresh container (useful for debugging).
            ContainerInfo container;
            if (HasFlag("--cold"))
            {
                // Cold runs own their container: it is removed when the run ends.
                await dockerManager.RemoveContainerAsync(containerName);
                // Registered before creation, so a failure while creating it still removes it.
                RegisterColdContainer(dockerManager, containerName);
                container = await dockerManager.EnsureContainerAsync(containerConfig);
            }
            else
            {
                container = await dockerManager.EnsureContainerAsync(containerConfig);
            }

            // Always start with a clean artifacts directory to avoid stale outputs.
            await dockerManager.CleanArtifactsAsync(container.Id);

            // Switch the build context to use container execution.
            // All subsequent commands will run via 'docker exec'.
            var containerExecutor = new ContainerExecutor(container.Id, _logger);
            containerExecutor.SetHostRootPath(hostRootPath);  // Enable host-to-container path translation
            context.SetExecutor(containerExecutor);
            context.SetDockerManager(dockerManager, container.Id, hostRootPath);
            context.Options.Session.DockerManager = dockerManager;
            context.Options.Session.ContainerId = container.Id;

            // Every run gets a private Azure CLI profile inside the container, so
            // az logins never persist in a warm container or leak between runs.
            // Removed when the run ends; leftovers of killed runs now (one run per repo container at a time).
            // That includes ando-bicep-* secure parameter files a force-killed run did not delete.
            _azureConfigDir = $"/tmp/ando-azure-{Guid.NewGuid():N}";
            _containerIdForCleanup = container.Id;
            await RunInContainerQuietAsync(container.Id,
                $"find /tmp -maxdepth 1 \\( -name 'ando-azure-*' -o -name 'ando-bicep-*' \\) -exec rm -rf {{}} + ; mkdir -m 700 -p {_azureConfigDir}");
            containerExecutor.DefaultEnvironment[Ando.Operations.AzureOperations.EnvAzureConfigDir] = _azureConfigDir;

            // Step 4: Execute the workflow.
            // The WorkflowRunner processes all registered steps in order.
            // Pass cancellation token for graceful shutdown on Ctrl+C.
            // This process owns the console: cleanup commands may be shielded from Ctrl+C.
            CommandExecutorBase.CtrlCShieldEnabled = true;

            var runner = new WorkflowRunner(context.StepRegistry, _logger)
            {
                // After Ctrl+C, stop what the interrupted step left running in the
                // container (every process except the container's PID 1).
                StopRunningCommandsAsync = async () =>
                {
                    _logger.Warning("Stopping commands still running in the build container...");
                    await RunInContainerQuietAsync(container.Id, ContainerExecutor.StopAllCommandsScript);
                }
            };
            var startedAt = DateTimeOffset.UtcNow;

            // A forced exit (third Ctrl+C) skips the code below; it writes the record instead.
            _writeAbortedRecord = () => WriteRunRecordOnce(invocationRoot, invocationScriptPath, profiles,
                context.Options.Session, runner.SnapshotAborted(), startedAt);
            var result = await runner.RunAsync(context.Options, scriptPath, _cts.Token);

            // Step 5: Copy artifacts from container to host.
            // This copies any files registered via Artifacts.CopyToHost().
            // Step 5b: the run record (.ando/runs/<time>.json) is written after the
            // copy so it lists where each artifact went, and also when the copy throws.
            var artifactsCopied = true;
            try
            {
                if (result.Success)
                {
                    artifactsCopied = await context.CopyArtifactsToHostAsync();
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The record is written next and must not say success after a thrown copy;
                // a failed copy exits 1 (as documented), not the generic 5.
                _logger.Error($"Artifact copy failed: {ex.Message}");
                context.Options.Session.ArtifactCopyFailed = true;
                context.Options.Session.Reports.Add(new("artifact-copy-failed", "copy threw an exception"));
                artifactsCopied = false;
            }
            finally
            {
                WriteRunRecordOnce(invocationRoot, invocationScriptPath, profiles, context.Options.Session,
                    result, startedAt);
            }

            return result.Success && artifactsCopied ? 0 : 1;
        }
        catch (RunLockHeldException ex)
        {
            _logger.Error(ex.Message);
            return 9;
        }
        catch (FileNotFoundException ex)
        {
            _logger.Error(ex.Message);
            // A placeholder used as a path (File.ReadAllText(Env("CONFIG"))) ends up here.
            LogDryRunPlaceholderWarning();
            return 2;
        }
        catch (Exception ex) when (ex.Message.Contains("metadata reference") || ex.Message.Contains("assembly without location"))
        {
            // This specific error occurs when Roslyn can't find required assemblies.
            // Most common when running as a single-file executable that needs to
            // extract embedded assemblies to a temp directory.
            _logger.Error("Failed to initialize scripting engine.");
            _logger.Error("");
            _logger.Error("ANDO extracts required files to a temp directory on first run.");
            _logger.Error("This error may occur if:");
            _logger.Error("  - The temp directory is not writable (check permissions)");
            _logger.Error("  - The disk is full");
            _logger.Error("  - The executable was corrupted during download");
            _logger.Error("");
            _logger.Error("Try:");
            _logger.Error("  - Ensure write access to your system temp directory");
            _logger.Error("  - Re-download the executable");
            _logger.Error("");
            if (GetVerbosity() == LogLevel.Detailed)
            {
                _logger.Error($"Details: {ex.Message}");
            }
            return 5;
        }
        catch (Exception ex)
        {
            _logger.Error($"Build failed: {ex.Message}");
            if (GetVerbosity() == LogLevel.Detailed)
            {
                _logger.Error(ex.StackTrace ?? "");
            }
            // A placeholder can be the reason (for example int.Parse(Env("PORT"))).
            LogDryRunPlaceholderWarning();
            return 5;
        }
        finally
        {
            await CleanupRunAsync();
        }
    }

    // Per-run resources removed when the run ends.
    private RefWorktree? _refWorktree;
    private string? _azureConfigDir;
    private string? _containerIdForCleanup;
    private DockerManager? _coldDockerManager;
    private string? _coldContainerName;
    private Action? _writeAbortedRecord;
    private int _recordWriting;
    private bool _recordWritten;
    private RunLockSet? _runLocks;
    private DryRunEnvironment? _dryRunEnvironment;

    // Prints the one warning that lists the required environment variables a dry run
    // replaced with placeholders (names only). Does nothing for real runs. Written like the
    // tree (Console.WriteLine), so it shows with the tree at every --verbosity.
    private void LogDryRunPlaceholderWarning()
    {
        if (_dryRunEnvironment?.FormatWarning() is { } warning)
        {
            Console.WriteLine();
            Console.WriteLine(SecretValues.Redact(warning));
        }
    }

    // Writes the run record once: the forced-exit path and the normal path never write
    // at the same time, and a failed write leaves the other path free to try.
    private void WriteRunRecordOnce(string invocationRoot, string scriptPath, IReadOnlyList<string> profiles,
        RunSession session, WorkflowResult result, DateTimeOffset startedAt)
    {
        if (Interlocked.Exchange(ref _recordWriting, 1) != 0)
        {
            return;
        }

        try
        {
            if (!_recordWritten)
            {
                var recordPath = RunRecordWriter.TryWrite(
                    invocationRoot, scriptPath, profiles, session, result, startedAt, Version, _logger);
                _recordWritten = recordPath != null;
                if (recordPath != null)
                {
                    WriteRecordPathFile(GetFlagValue("--record-path-file"), invocationRoot, recordPath, _logger);
                }
            }
        }
        finally
        {
            Volatile.Write(ref _recordWriting, 0);
        }
    }

    // The error for `ando run|verify -f <hook>`: hook scripts (ando-pre.csando, ando-post-<cmd>.csando, ...)
    // use the hook API, so compiling them as build scripts only produces misleading errors. Null for other files.
    internal static string? HookScriptError(string? file, string command) =>
        file != null && Hooks.HookRunner.IsHookFileName(file)
            ? $"{Path.GetFileName(file)} is a hook script, not a build script: hooks use the hook API " +
              $"(Root, Log, Shell, Env, Directory) and run around ando commands, so `ando {command}` cannot use it. " +
              $"Check it with: ando hook check {file}"
            : null;

    // Hidden --dry-run-output <file>: only the rendered tree lines (no banner, header or indent),
    // joined with \n. Ando.StepTree reads this instead of parsing the console. A relative file is
    // relative to the invocation directory.
    // Returns false (after logging an error) when the file cannot be written, so the run exits with 1.
    internal static bool WriteDryRunOutput(string? file, string baseDirectory, IReadOnlyList<string> lines, IBuildLogger logger)
    {
        if (file == null)
        {
            return true;
        }

        try
        {
            File.WriteAllText(Path.GetFullPath(file, baseDirectory), string.Join('\n', lines));
            return true;
        }
        catch (Exception ex)
        {
            logger.Error($"Could not write the step tree to {file}: {ex.Message}");
            return false;
        }
    }

    // Removes the --record-path-file target of an earlier run (relative to the invocation directory).
    internal static void DeleteStalePathFile(string? file, string baseDirectory)
    {
        if (file == null)
        {
            return;
        }

        try
        {
            File.Delete(Path.GetFullPath(file, baseDirectory));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Best effort: the record path is written (or the warning logged) later.
        }
    }

    // --record-path-file <file>: the absolute path of the run record, one line, so wrappers
    // need not scrape the log. A relative file is relative to the invocation directory
    // (the folder of the build script, where the run record goes).
    internal static void WriteRecordPathFile(string? file, string baseDirectory, string recordPath, IBuildLogger logger)
    {
        if (file == null)
        {
            return;
        }

        try
        {
            File.WriteAllText(Path.GetFullPath(file, baseDirectory), Path.GetFullPath(recordPath, baseDirectory) + "\n");
        }
        catch (Exception ex)
        {
            logger.Warning($"Could not write the record path to {file}: {ex.Message}");
        }
    }

    // Best effort on the third Ctrl+C: record the aborted run and remove the --ref
    // worktree, within about 5 seconds. Errors are swallowed. The run's Azure profile
    // stays in a warm container: the next run's start sweep removes it, and removing it
    // here could break an in-flight cleanup az command. A --cold container is removed.
    private void CleanupForForcedExit()
    {
        try
        {
            var cleanup = Task.Run(async () =>
            {
                _writeAbortedRecord?.Invoke();
                Interlocked.Exchange(ref _azureConfigDir, null);
                await CleanupRunAsync(timeoutMs: 4_000);
            });
            cleanup.Wait(TimeSpan.FromSeconds(5));
        }
        catch
        {
            // The process is exiting anyway.
        }
    }

    internal void RegisterColdContainer(DockerManager dockerManager, string containerName)
    {
        _coldDockerManager = dockerManager;
        _coldContainerName = containerName;
    }

    // Removes the container of a --cold run (also on a forced exit, which kills anything
    // still running in it). Returns true when a container was removed.
    internal async Task<bool> RemoveColdContainerAsync()
    {
        var name = Interlocked.Exchange(ref _coldContainerName, null);
        if (name == null || _coldDockerManager == null)
        {
            return false;
        }

        await _coldDockerManager.RemoveContainerAsync(name);
        _logger.Info($"Removed cold container {name}");
        return true;
    }

    // Removes the run's Azure CLI profile from the container (or the whole container for
    // --cold runs) and the --ref worktree.
    private async Task CleanupRunAsync(int timeoutMs = 60_000)
    {
        var azureConfigDir = Interlocked.Exchange(ref _azureConfigDir, null);
        try
        {
            if (await RemoveColdContainerAsync())
            {
                azureConfigDir = null;
            }
        }
        catch (Exception ex)
        {
            _logger.Warning($"Could not remove cold container: {ex.Message}");
        }

        if (azureConfigDir != null && _containerIdForCleanup != null)
        {
            await RunInContainerQuietAsync(_containerIdForCleanup, $"rm -rf {azureConfigDir}", timeoutMs);
        }

        var worktree = Interlocked.Exchange(ref _refWorktree, null);
        if (worktree != null)
        {
            await worktree.DisposeAsync();
        }

        // Last, so no other run can take the container while it is being cleaned up.
        Interlocked.Exchange(ref _runLocks, null)?.Dispose();
    }

    private async Task RunInContainerQuietAsync(string containerId, string script, int timeoutMs = 60_000)
    {
        var runner = new ProcessRunner(_logger);
        var result = await runner.ExecuteAsync("docker", ["exec", containerId, "sh", "-c", script],
            new CommandOptions { SuppressOutput = true, TimeoutMs = timeoutMs });
        if (!result.Success)
        {
            _logger.Debug($"Container command failed: {script}: {result.Error}");
        }
    }

    // Returns the value after a flag (e.g. --ref v1.2.3), or null.
    private string? GetFlagValue(string flag)
    {
        var index = Array.IndexOf(_args, flag);
        return index >= 0 && index + 1 < _args.Length ? _args[index + 1] : null;
    }

    // Handles the 'verify' command which checks the build script for errors
    // without executing it. Useful for CI validation and editor integration.
    private async Task<int> VerifyCommandAsync()
    {
        if (HookScriptError(GetBuildFileArgument(), "verify") is { } hookError)
        {
            _logger.Error(hookError);
            return 2;
        }

        var scriptPath = FindBuildScript();

        if (scriptPath == null)
        {
            var customFile = GetBuildFileArgument();
            if (customFile == null)
            {
                _logger.Error("No build.csando found in current directory.");
                    _logger.Error("Or specify a build file: ando verify -f mybuild.csando");
            }
            return 2;
        }

        _logger.Info($"Verifying: {scriptPath}");

        var scriptHost = new ScriptHost(_logger);
        var errors = await scriptHost.VerifyScriptAsync(scriptPath);

        if (errors.Count == 0)
        {
            _logger.Info("Build script is valid.");
            return 0;
        }

        _logger.Error("Build script has errors:");
        foreach (var error in errors)
        {
            _logger.Error($"  {error}");
        }

        return 1;
    }

    // Handles the 'commit' command which commits all changes with an AI-generated message.
    // Uses Claude CLI to analyze the diff and generate a conventional commit message.
    private async Task<int> CommitCommandAsync()
    {
        var runner = new CliProcessRunner();
        var command = new CommitCommand(runner, _logger);
        return await command.ExecuteAsync();
    }

    // Handles the 'bump' command which bumps version in all detected projects.
    // Parses build.csando to find projects and updates their versions.
    private async Task<int> BumpCommandAsync()
    {
        var error = BumpOptions.TryParse(_args[1..], out var bumpType, out var options);
        if (error != null)
        {
            _logger.Error(error);
            return 1;
        }

        var runner = new CliProcessRunner();
        var command = new BumpCommand(runner, _logger);
        return await command.ExecuteAsync(bumpType, options: options);
    }

    // Handles the 'docs' command which uses Claude to review and update documentation.
    // Analyzes changes since last tag and prompts Claude to update relevant docs.
    private async Task<int> DocsCommandAsync()
    {
        var runner = new CliProcessRunner();
        var command = new DocsCommand(runner, _logger);
        return await command.ExecuteAsync(autoCommit: false);
    }

    // Handles the 'release' command which orchestrates the full release workflow.
    // Presents an interactive checklist for step selection.
    // Supports: ando release [patch|minor|major] [--all] [--dry-run]
    private async Task<int> ReleaseCommandAsync()
    {
        var all = HasFlag("--all");
        var dryRun = HasFlag("--dry-run");

        // Parse bump type from positional argument (e.g., "ando release minor").
        var bumpType = Versioning.BumpType.Patch;
        foreach (var arg in _args.Skip(1)) // Skip "release"
        {
            if (arg.StartsWith("-")) continue; // Skip flags
            bumpType = arg.ToLower() switch
            {
                "minor" => Versioning.BumpType.Minor,
                "major" => Versioning.BumpType.Major,
                "patch" => Versioning.BumpType.Patch,
                _ => bumpType // Ignore unknown positional args
            };
            break; // Only check first positional arg
        }

        var runner = new CliProcessRunner();
        var command = new ReleaseCommand(runner, _logger);
        return await command.ExecuteAsync(all, dryRun, bumpType);
    }

    // Handles the 'ship' command which runs the release workflow without publish.
    // Ships code (commit, bump, docs, push) without building/publishing artifacts.
    // Supports: ando ship [patch|minor|major] [--all] [--dry-run]
    private async Task<int> ShipCommandAsync()
    {
        var all = HasFlag("--all");
        var dryRun = HasFlag("--dry-run");

        // Parse bump type from positional argument (e.g., "ando ship minor").
        var bumpType = Versioning.BumpType.Patch;
        foreach (var arg in _args.Skip(1)) // Skip "ship"
        {
            if (arg.StartsWith("-")) continue; // Skip flags
            bumpType = arg.ToLower() switch
            {
                "minor" => Versioning.BumpType.Minor,
                "major" => Versioning.BumpType.Major,
                "patch" => Versioning.BumpType.Patch,
                _ => bumpType // Ignore unknown positional args
            };
            break; // Only check first positional arg
        }

        var runner = new CliProcessRunner();
        var command = new ReleaseCommand(runner, _logger);
        return await command.ExecuteAsync(all, dryRun, bumpType, includePublish: false, commandName: "ship");
    }

    // Options `ando clean` accepts: switches, and options followed by a value.
    private static readonly string[] CleanFlags =
        ["--artifacts", "--temp", "--container", "--all", "--scratch", "--dry-run", "--no-color"];
    private static readonly string[] CleanFlagsWithValue = ["-f", "--file", "--verbosity", "--older-than"];

    // Returns the error for an invalid clean command line, or null. args[0] is "clean".
    internal static string? FindCleanFlagError(string[] args)
    {
        for (var i = 1; i < args.Length; i++)
        {
            var arg = args[i];
            if (CleanFlagsWithValue.Contains(arg))
            {
                if (i + 1 >= args.Length || args[i + 1].StartsWith("--"))
                {
                    return $"{arg} needs a value.";
                }
                i++;
            }
            else if (!CleanFlags.Contains(arg))
            {
                return $"Unknown option for clean: {arg}. Valid options: {string.Join(", ", CleanFlags.Concat(CleanFlagsWithValue).Order())}";
            }
        }
        var olderThanIndex = Array.IndexOf(args, "--older-than");
        if (olderThanIndex >= 0)
        {
            if (!args.Contains("--scratch"))
            {
                return "--older-than works only with --scratch.";
            }
            if (!ScratchCleanCommand.TryParseAge(args[olderThanIndex + 1], out _))
            {
                return $"--older-than {args[olderThanIndex + 1]}: use 0 or a whole number with m, h or d (for example 30m, 12h, 1d; at most 3650d).";
            }
        }
        return null;
    }

    // Handles the 'clean' command which removes build artifacts and caches.
    // Supports selective cleanup via flags, or cleans artifacts+temp by default.
    // --dry-run lists what would be removed for every target and removes nothing.
    private async Task<int> CleanCommandAsync()
    {
        var flagError = FindCleanFlagError(_args);
        if (flagError != null)
        {
            _logger.Error(flagError);
            return 1;
        }

        var dryRun = HasFlag("--dry-run");
        var verb = dryRun ? "Would remove" : "Removed";
        var scriptPath = FindBuildScript();
        var rootPath = Path.GetDirectoryName(scriptPath) ?? Environment.CurrentDirectory;

        // Remove the Docker container for this project.
        // Useful when you need a fresh build environment.
        if (HasFlag("--container") || HasFlag("--all"))
        {
            // Container name requires build script to compute MD5 hash.
            if (scriptPath != null)
            {
                var containerName = GetContainerName(rootPath, scriptPath);
                if (!dryRun)
                {
                    await new DockerManager(_logger).RemoveContainerAsync(containerName);
                }
                _logger.Info($"{verb} container: {containerName}");
            }
            else
            {
                _logger.Warning("No build.csando found - cannot determine container name");
            }
        }

        // Remove build outputs (binaries, packages, etc.)
        // Default behavior when no specific flags are provided.
        if (HasFlag("--artifacts") || HasFlag("--all") || !HasAnyCleanFlags())
        {
            var artifactsPath = Path.Combine(rootPath, "artifacts");
            if (Directory.Exists(artifactsPath))
            {
                if (!dryRun) Directory.Delete(artifactsPath, recursive: true);
                _logger.Info($"{verb}: {artifactsPath}");
            }
        }

        // Remove temporary files generated during builds.
        // Default behavior when no specific flags are provided.
        if (HasFlag("--temp") || HasFlag("--all") || !HasAnyCleanFlags())
        {
            var tempPath = Path.Combine(rootPath, ".ando", "tmp");
            if (Directory.Exists(tempPath))
            {
                if (!dryRun) Directory.Delete(tempPath, recursive: true);
                _logger.Info($"{verb}: {tempPath}");
            }
        }

        // Leftovers of killed runs in the scratch folder, which every project of this user
        // shares. Only with an explicit --scratch: --all stays project-scoped.
        if (HasFlag("--scratch"))
        {
            var olderThan = HostScratch.SweepAge;
            if (GetFlagValue("--older-than") is { } value)
            {
                ScratchCleanCommand.TryParseAge(value, out olderThan);
            }
            var repoRoot = dryRun ? null : await RefWorktree.FindRepoRootAsync(Environment.CurrentDirectory, _logger);
            return await ScratchCleanCommand.ExecuteAsync(HostScratch.Root(), olderThan, dryRun, repoRoot, _logger);
        }

        return 0;
    }

    // Checks if any specific clean flags were provided.
    // Used to determine default cleanup behavior.
    private bool HasAnyCleanFlags()
    {
        return HasFlag("--artifacts") || HasFlag("--temp") ||
               HasFlag("--container") || HasFlag("--all") || HasFlag("--scratch");
    }

    // Generates a deterministic container name using the project directory
    // and MD5 hash of the build file. This ensures:
    // - Container reuse across builds for the same project ("warm containers")
    // - Different containers for different projects even with same directory name
    // - Container invalidation when the build script changes
    private string GetContainerName(string rootPath, string scriptPath)
    {
        var dirName = new DirectoryInfo(rootPath).Name.ToLowerInvariant().Replace(" ", "-");

        // Compute MD5 hash of the build file content for uniqueness.
        // This ensures a new container is used when the build script changes.
        var scriptContent = File.ReadAllBytes(scriptPath);
        var hashBytes = MD5.HashData(scriptContent);
        var hashPrefix = Convert.ToHexString(hashBytes)[..8].ToLowerInvariant();

        return $"ando-{dirName}-{hashPrefix}";
    }

    // Gets the Docker image to use.
    // Priority: 1) --image CLI flag, 2) Options.UseImage() from script, 3) default
    private string GetDockerImage(BuildOptions options)
    {
        // CLI flag takes precedence (allows override for debugging).
        var imageIndex = Array.IndexOf(_args, "--image");
        if (imageIndex >= 0 && imageIndex + 1 < _args.Length)
        {
            return _args[imageIndex + 1];
        }

        // Script-specified image via Options.UseImage().
        if (!string.IsNullOrEmpty(options.Image))
        {
            return options.Image;
        }

        // Default is Ubuntu for broad compatibility.
        return "ubuntu:22.04";
    }

    // Simple flag detection helper.
    private bool HasFlag(string flag) => _args.Contains(flag);

    // Parses -p/--profile flags from command line.
    // Supports: -p release, --profile release, -p push,release (comma-separated)
    private List<string> GetProfiles()
    {
        var profiles = new List<string>();

        for (var i = 0; i < _args.Length; i++)
        {
            if ((_args[i] == "-p" || _args[i] == "--profile") && i + 1 < _args.Length)
            {
                // Support comma-separated profiles: -p publish,release
                var value = _args[i + 1];
                profiles.AddRange(value.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
                i++; // Skip the value on next iteration
            }
        }

        return profiles;
    }

    // Gets the profiles as a comma-separated string for passing to sub-builds.
    private string? GetProfilesArgument()
    {
        var profiles = GetProfiles();
        return profiles.Count > 0 ? string.Join(",", profiles) : null;
    }

    // Displays usage information and available commands/options.
    private int HelpCommand()
    {
        Console.WriteLine("Usage: ando [command] [options]");
        Console.WriteLine();
        Console.WriteLine("Commands:");
        Console.WriteLine("  run               Run the build script (default command)");
        Console.WriteLine("  verify            Check build script for errors without executing");
        Console.WriteLine("  commit            Commit all changes with AI-generated message");
        Console.WriteLine("  bump [type]       Bump version in all projects (patch|minor|major) [--changelog|--set|--suggest|--dry-run|--no-commit|--tag]");
        Console.WriteLine("  docs              Update documentation using Claude");
        Console.WriteLine("  release [type]    Interactive release workflow (patch|minor|major)");
        Console.WriteLine("  ship [type]       Ship without publish (commit, bump, docs, push)");
        Console.WriteLine("  clean             Remove artifacts, temp files, and containers");
        Console.WriteLine("  hook check [file...]");
        Console.WriteLine("                    Compile hook scripts (ando-pre.csando, ...) without running them;");
        Console.WriteLine("                    no files: every hook ANDO runs, in ./scripts/ and the project root");
        Console.WriteLine("  help, -h, --help  Show this help");
        Console.WriteLine("  -v, --version     Show version number");
        Console.WriteLine();
        Console.WriteLine("Run Options:");
        Console.WriteLine("  -f, --file <file>   Use specific build file instead of build.csando");
        Console.WriteLine("  -p, --profile <name>");
        Console.WriteLine("                      Activate build profiles (comma-separated for multiple)");
        Console.WriteLine("                      Example: -p release or -p publish,release");
        Console.WriteLine("  --read-env          Load env file without prompting (also applies to sub-builds)");
        Console.WriteLine("  --no-env            Do not load the env file for this run (even with readEnv in ando.config)");
        Console.WriteLine("  --verbosity <level> Set output verbosity: quiet|minimal|normal|detailed");
        Console.WriteLine("  --no-color          Disable colored output (also respects NO_COLOR env var)");
        Console.WriteLine("  --cold              Use a fresh container and remove it when the run ends");
        Console.WriteLine("  --image <image>     Use custom Docker image instead of default/script-defined");
        Console.WriteLine("  --dind              Mount Docker socket for Docker-in-Docker operations");
        Console.WriteLine("  --ref <commit|tag>  Build that commit from a clean temporary checkout, not the working tree");
        Console.WriteLine("                      (checked out under ~/.cache/ando/tmp; set ANDO_TMPDIR to an absolute path to change it)");
        Console.WriteLine("  --record-path-file <file>");
        Console.WriteLine("                      Write the absolute path of the run record to <file> (relative to the invocation directory)");
        Console.WriteLine("  --yes               Accept every Ando.Confirm prompt (for non-interactive runs)");
        Console.WriteLine("  --dry-run           Evaluate the script and print the step tree without running anything");
        Console.WriteLine("                      (unknown options are rejected, so a typo never starts a real run)");
        Console.WriteLine("                      Missing required env vars become <NAME> placeholders, listed in one warning");
        Console.WriteLine();
        Console.WriteLine("Release Options:");
        Console.WriteLine("  patch               Bump patch version (default): 1.0.0 -> 1.0.1");
        Console.WriteLine("  minor               Bump minor version: 1.0.0 -> 1.1.0");
        Console.WriteLine("  major               Bump major version: 1.0.0 -> 2.0.0");
        Console.WriteLine("  --all               Run all applicable release steps non-interactively");
        Console.WriteLine("  --dry-run           Preview release steps without making changes");
        Console.WriteLine();
        Console.WriteLine("  Release runs a mandatory build verification (ando run) before any steps.");
        Console.WriteLine();
        Console.WriteLine("  Release workflow steps (selectable via interactive checklist):");
        Console.WriteLine("    1. commit   - Commit uncommitted changes (AI-generated message)");
        Console.WriteLine("    2. bump     - Bump version (uses type from command line)");
        Console.WriteLine("    3. docs     - Update documentation using Claude (auto-commits)");
        Console.WriteLine("    4. push     - Push commits to remote");
        Console.WriteLine("    5. publish  - Run build with publish profile (ando run -p publish --dind --read-env)");
        Console.WriteLine();
        Console.WriteLine("Ship Options:");
        Console.WriteLine("  patch               Bump patch version (default): 1.0.0 -> 1.0.1");
        Console.WriteLine("  minor               Bump minor version: 1.0.0 -> 1.1.0");
        Console.WriteLine("  major               Bump major version: 1.0.0 -> 2.0.0");
        Console.WriteLine("  --all               Run all applicable ship steps non-interactively");
        Console.WriteLine("  --dry-run           Preview ship steps without making changes");
        Console.WriteLine();
        Console.WriteLine("  Ship runs a mandatory build verification (ando run) before any steps.");
        Console.WriteLine();
        Console.WriteLine("  Ship workflow steps (selectable via interactive checklist):");
        Console.WriteLine("    1. commit   - Commit uncommitted changes (AI-generated message)");
        Console.WriteLine("    2. bump     - Bump version (uses type from command line)");
        Console.WriteLine("    3. docs     - Update documentation using Claude (auto-commits)");
        Console.WriteLine("    4. push     - Push commits to remote");
        Console.WriteLine();
        Console.WriteLine("Bump Options:");
        Console.WriteLine("  patch               Increment patch version: 1.0.0 -> 1.0.1 (default)");
        Console.WriteLine("  minor               Increment minor version: 1.0.0 -> 1.1.0");
        Console.WriteLine("  major               Increment major version: 1.0.0 -> 2.0.0");
        Console.WriteLine();
        Console.WriteLine("Bump Flags (all opt-in; see ando.config settings below):");
        Console.WriteLine("  --changelog <mode>  template (from commits, no AI) | claude (default) | none");
        Console.WriteLine("  --set <version>     Set an explicit version instead of bumping");
        Console.WriteLine("  --suggest           Print minor (feat commits since last tag) or patch; changes nothing");
        Console.WriteLine("  --dry-run           Print version, files, changelog and commit/tag; changes nothing");
        Console.WriteLine("  --no-commit         Write the files and stop");
        Console.WriteLine("  --tag               Create annotated tag <tagPrefix><version> on the release commit (never pushed)");
        Console.WriteLine("  ando.config: versionFiles, versionScheme (semver|year-minor-patch), changelog,");
        Console.WriteLine("    changelogPaths (git pathspecs), changelogFile, commitMessage ({version}), tagPrefix, tagPattern,");
        Console.WriteLine("    requireClean, unreleasedHeading, keepUnreleased");
        Console.WriteLine("  Template/none mode and requireClean refuse a dirty tree and commit only the changed files.");
        Console.WriteLine();
        Console.WriteLine("Docs Command:");
        Console.WriteLine("  Uses Claude to analyze code changes and update documentation.");
        Console.WriteLine("  Checks diff since last git tag (or all changes if no tag).");
        Console.WriteLine("  Updates markdown files, website pages, and examples as needed.");
        Console.WriteLine("  Changes are left uncommitted for review (use 'ando commit' after).");
        Console.WriteLine();
        Console.WriteLine("Clean Options:");
        Console.WriteLine("  --artifacts         Remove artifacts directory");
        Console.WriteLine("  --temp              Remove .ando/tmp directory");
        Console.WriteLine("  --container         Remove the project's warm Docker container (clears caches)");
        Console.WriteLine("  --all               Remove all of the above");
        Console.WriteLine("  (no flags)          Default: remove artifacts and temp only");
        Console.WriteLine("  --scratch           Remove leftovers of killed runs in the scratch folder (~/.cache/ando/tmp");
        Console.WriteLine("                      or ANDO_TMPDIR, shared by all projects; not part of --all)");
        Console.WriteLine("  --older-than <age>  With --scratch: minimum age, 0 or e.g. 30m, 12h, 1d (default 1d).");
        Console.WriteLine("                      Removal needs at least 1h; --ref worktrees go by their lock, not age");
        Console.WriteLine("  --dry-run           List what would be removed, remove nothing");
        Console.WriteLine();
        Console.WriteLine("Hook Check:");
        Console.WriteLine("  Compiles hooks against the hook API (Root, Log, Shell, Env, Directory); runs nothing.");
        Console.WriteLine("  A root hook shadowed by scripts/<same name> never runs: it is reported, not compiled.");
        Console.WriteLine("  Exit code 0 when all compile, 1 on compile errors, 2 when a named file is missing.");
        Console.WriteLine();
        Console.WriteLine("Examples:");
        Console.WriteLine("  ando                          Run build.csando in current directory");
        Console.WriteLine("  ando run -p release           Run with 'release' profile activated");
        Console.WriteLine("  ando -f deploy.csando         Run a specific build file");
        Console.WriteLine("  ando verify                   Verify build script syntax");
        Console.WriteLine("  ando commit                   Commit with AI-generated message");
        Console.WriteLine("  ando bump                     Bump patch version");
        Console.WriteLine("  ando bump minor               Bump minor version");
        Console.WriteLine("  ando docs                     Update documentation with Claude");
        Console.WriteLine("  ando release                  Interactive release workflow (patch bump)");
        Console.WriteLine("  ando release minor            Release with minor version bump");
        Console.WriteLine("  ando release major --all      Release major version, skip checklist");
        Console.WriteLine("  ando release --dry-run        Preview release without changes");
        Console.WriteLine("  ando ship                     Ship workflow (no publish step)");
        Console.WriteLine("  ando ship minor --all         Ship with minor bump, skip checklist");
        Console.WriteLine("  ando clean                    Remove artifacts and temp files");
        Console.WriteLine("  ando clean --all              Remove everything including container");
        Console.WriteLine("  ando clean --scratch --older-than 0 --dry-run  List every scratch leftover");
        Console.WriteLine("  ando hook check               Compile all hook scripts without running them");
        Console.WriteLine();
        Console.WriteLine("Exit Codes:");
        Console.WriteLine("  0  Success");
        Console.WriteLine("  1  Build workflow failed");
        Console.WriteLine("  2  Script not found or invalid file (also: -f names a hook script)");
        Console.WriteLine("  3  Docker not available");
        Console.WriteLine("  4  Profile validation failed (undefined profile requested)");
        Console.WriteLine("  5  Generic error (Roslyn errors, exceptions)");
        Console.WriteLine("  6  .env.ando not gitignored (user declined to continue)");
        Console.WriteLine("  7  GitHub OAuth scope check failed");
        Console.WriteLine("  8  DIND check cancelled (user pressed Escape)");
        Console.WriteLine("  9  Another ando run holds the container lock or an Ando.Lock name");
        Console.WriteLine();
        Console.WriteLine("Environment Files:");
        Console.WriteLine("  ANDO checks for .env.ando (preferred) or .env in the project root.");
        Console.WriteLine("  When found, prompts to load environment variables before the build.");
        Console.WriteLine("  Use --read-env to auto-load without prompting, or --no-env to skip the file.");
        Console.WriteLine();
        Console.WriteLine("Note: All builds run in Docker containers for reproducibility.");
        Console.WriteLine();
        return 0;
    }

    // Locates the build script file.
    // If --file is provided, uses that file.
    // Otherwise looks for build.csando in the current directory.
    // Returns null if not found.
    private string? FindBuildScript()
    {
        // Check if a custom build file was specified via --file or -f.
        var customFile = GetBuildFileArgument();
        if (customFile != null)
        {
            // Resolve relative to current directory.
            var fullPath = Path.IsPathRooted(customFile)
                ? customFile
                : Path.Combine(Environment.CurrentDirectory, customFile);

            if (File.Exists(fullPath))
            {
                return fullPath;
            }

            _logger.Error($"Build file not found: {customFile}");
            return null;
        }

        // Default: look for build.csando in current directory.
        var buildScript = Path.Combine(Environment.CurrentDirectory, "build.csando");
        return File.Exists(buildScript) ? buildScript : null;
    }

    // Gets the build file argument from --file or -f flag.
    private string? GetBuildFileArgument()
    {
        var fileIndex = Array.IndexOf(_args, "--file");
        if (fileIndex < 0)
        {
            fileIndex = Array.IndexOf(_args, "-f");
        }

        if (fileIndex >= 0 && fileIndex + 1 < _args.Length)
        {
            return _args[fileIndex + 1];
        }

        return null;
    }

    // Parses the --verbosity flag to determine log level.
    // Supports: quiet, minimal, normal (default), detailed
    private LogLevel GetVerbosity()
    {
        var verbosityIndex = Array.IndexOf(_args, "--verbosity");
        if (verbosityIndex >= 0 && verbosityIndex + 1 < _args.Length)
        {
            return _args[verbosityIndex + 1].ToLowerInvariant() switch
            {
                "quiet" => LogLevel.Quiet,
                "minimal" => LogLevel.Minimal,
                "normal" => LogLevel.Normal,
                "detailed" => LogLevel.Detailed,
                _ => LogLevel.Normal
            };
        }
        return LogLevel.Normal;
    }

    // Checks if color output should be disabled.
    // Respects both --no-color flag and the NO_COLOR environment variable
    // (see https://no-color.org/ for the standard).
    private static bool IsNoColorRequested(string[] args)
    {
        return args.Contains("--no-color") ||
               Environment.GetEnvironmentVariable("NO_COLOR") != null;
    }

    // Environment variable to auto-load .env files without prompting (for sub-builds).
    private const string AutoLoadEnvVar = "ANDO_AUTO_LOAD_ENV";

    // Checks if .env.ando file exists and is properly gitignored.
    // If the file exists but is not gitignored, warns the user and prompts
    // for confirmation to continue. This prevents accidental commits of
    // sensitive environment files.
    // Returns true if safe to continue, false if user wants to abort.
    private bool CheckEnvAndoGitIgnoreStatus(string rootPath)
    {
        var envAndoPath = Path.Combine(rootPath, ".env.ando");

        // If .env.ando doesn't exist, nothing to check.
        if (!File.Exists(envAndoPath))
            return true;

        // Check if we're in a git repository.
        var gitDir = Path.Combine(rootPath, ".git");
        if (!Directory.Exists(gitDir))
            return true; // Not a git repo, skip check.

        // Exit code 0 = file is ignored; null = git unavailable, skip the check.
        var ignored = GitIgnoreCheck.CheckIgnore(rootPath, ".env.ando");
        if (ignored is null or 0)
            return true;

        // File exists but is NOT gitignored - warn the user.
        _logger.Warning("WARNING: .env.ando file is not gitignored!");
        _logger.Warning("");
        _logger.Warning("The .env.ando file typically contains sensitive information such as");
        _logger.Warning("API keys, tokens, and passwords. It should be added to .gitignore");
        _logger.Warning("to prevent accidental commits.");
        _logger.Warning("");

        // Prompt user with options. (A) is default when Enter is pressed.
        Console.Write("(A)dd to .gitignore (default), (c)ontinue anyway, Esc to exit: ");
        var keyInfo = Console.ReadKey(intercept: true);

        // Handle Escape key.
        if (keyInfo.Key == ConsoleKey.Escape)
        {
            Console.WriteLine();
            _logger.Info("Build aborted.");
            return false;
        }

        // Handle Enter (default to 'a') or explicit key press.
        var keyChar = keyInfo.Key == ConsoleKey.Enter ? 'a' : char.ToLowerInvariant(keyInfo.KeyChar);
        Console.WriteLine(keyInfo.Key == ConsoleKey.Enter ? "" : keyInfo.KeyChar.ToString());

        switch (keyChar)
        {
            case 'a':
                // Add .env.ando to .gitignore.
                var gitignorePath = Path.Combine(rootPath, ".gitignore");
                try
                {
                    // Append to existing .gitignore or create new one.
                    var existingContent = File.Exists(gitignorePath) ? File.ReadAllText(gitignorePath) : "";
                    var newLine = existingContent.EndsWith('\n') || string.IsNullOrEmpty(existingContent) ? "" : "\n";
                    File.AppendAllText(gitignorePath, $"{newLine}.env.ando\n");
                    _logger.Info("Added .env.ando to .gitignore");
                    Console.WriteLine();
                    return true;
                }
                catch (Exception ex)
                {
                    _logger.Error($"Failed to update .gitignore: {ex.Message}");
                    return false;
                }

            case 'c':
                Console.WriteLine();
                return true;

            default:
                _logger.Info("Build aborted.");
                return false;
        }
    }

    // Checks for an environment file in the project directory and prompts the user
    // to load it if found. This provides a convenient way to set environment
    // variables for local development without exporting them in the shell.
    // Checks for .env.ando first (project-specific), falls back to .env if not found.
    private async Task PromptToLoadEnvFileAsync(string rootPath)
    {
        // Check for .env.ando first (takes priority), then fall back to .env.
        var envPath = ResolveEnvFilePath(rootPath);
        if (envPath == null)
            return;

        var envFileName = Path.GetFileName(envPath);

        // Parse the env file to extract variable names and values.
        var envVars = ParseEnvFile(envPath);
        if (envVars.Count == 0)
            return;

        // Track all env file keys, even if some are already set in the current
        // process. This allows containerized subprocesses to receive values that
        // were preloaded by the caller (for example via `source .env`) rather than
        // loaded directly by ANDO during this invocation.
        LoadedEnvironmentVariables.Track(envVars.Keys);

        // Register secret values for redaction before anything is logged.
        foreach (var (key, value) in envVars)
        {
            if (SecretValues.IsSecretName(key)) SecretValues.Add(value);
        }

        // Check if any variables are already set - if all are set, skip prompting.
        var unsetVars = envVars.Where(kv => Environment.GetEnvironmentVariable(kv.Key) == null).ToList();
        if (unsetVars.Count == 0)
            return;

        // Check if auto-load is enabled:
        // 1. --read-env CLI flag was passed
        // 2. ANDO_AUTO_LOAD_ENV=1 (set by parent build when user chose "for this run")
        // 3. ando.config has readEnv: true
        var config = ProjectConfig.Load(rootPath);
        var autoLoad = HasFlag("--read-env") ||
                       Environment.GetEnvironmentVariable(AutoLoadEnvVar) == "1" ||
                       config.ReadEnv;

        // If --read-env was passed or config has readEnv, also enable for sub-builds.
        if (HasFlag("--read-env") || config.ReadEnv)
        {
            Environment.SetEnvironmentVariable(AutoLoadEnvVar, "1");
        }

        if (!autoLoad)
        {
            // Show the user which variables would be loaded.
            _logger.Info($"Found {envFileName} file with the following variables:");
            foreach (var (key, value) in unsetVars)
            {
                // Mask sensitive values (tokens, secrets, passwords, keys).
                var isSensitive = SecretValues.IsSecretName(key);
                var displayValue = isSensitive ? "********" : value;
                _logger.Info($"  {key}={displayValue}");
            }

            // Prompt the user.
            // Y = yes for this build only
            // r = yes for this run and all sub-builds
            // a = always (save to ando.config)
            // n = no
            Console.Write("Load these environment variables? [(Y)es/(n)o/for this (r)un/(a)lways] ");
            var response = Console.ReadLine()?.Trim().ToLowerInvariant();

            if (response == "n" || response == "no")
            {
                _logger.Info($"Skipped loading {envFileName}");
                Console.WriteLine();
                return;
            }

            // Enable auto-load for sub-builds if user chose "for this run".
            if (response == "r" || response == "run")
            {
                Environment.SetEnvironmentVariable(AutoLoadEnvVar, "1");
                _logger.Info("Enabled auto-load for this and all sub-builds");
            }

            // Save to ando.config if user chose "always".
            if (response == "a" || response == "always")
            {
                var newConfig = config with { ReadEnv = true };
                newConfig.Save(rootPath);
                Environment.SetEnvironmentVariable(AutoLoadEnvVar, "1");
                _logger.Info("Saved readEnv:true to ando.config");
            }
        }

        // Load the environment variables.
        foreach (var (key, value) in unsetVars)
        {
            Environment.SetEnvironmentVariable(key, value);
        }
        _logger.Info($"Loaded {unsetVars.Count} environment variable(s) from {envFileName}");

        Console.WriteLine();
        await Task.CompletedTask;
    }

    // Resolves which environment file to use.
    // Checks for .env.ando first (project-specific), falls back to .env.
    // Returns null if neither file exists.
    internal static string? ResolveEnvFilePath(string rootPath)
    {
        var andoEnvPath = Path.Combine(rootPath, ".env.ando");
        if (File.Exists(andoEnvPath))
            return andoEnvPath;

        var defaultEnvPath = Path.Combine(rootPath, ".env");
        if (File.Exists(defaultEnvPath))
            return defaultEnvPath;

        return null;
    }

    // Parses a .env file into key-value pairs.
    // Supports:
    // - KEY=VALUE format
    // - export KEY=VALUE format (shell-compatible)
    // - Comments starting with #
    // - Inline comments: KEY=value # comment
    // - Quoted values (single or double quotes) - hash inside quotes is preserved
    // - Empty lines are ignored
    internal static Dictionary<string, string> ParseEnvFile(string path) => EnvFileParser.Parse(path);
}

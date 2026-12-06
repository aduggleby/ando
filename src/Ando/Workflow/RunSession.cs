// =============================================================================
// RunSession.cs
//
// Summary: Per-run state shared by operations and the CLI.
//
// RunSession holds values that belong to one `ando run` invocation rather than
// to the build script: the directory ANDO was invoked from, whether prompts are
// answered automatically (--yes), the build container, and the values the
// script reports for the run record.
//
// Design Decisions:
// - Lives on BuildOptions so operations that already receive BuildOptions can
//   reach it without new constructor parameters
// - Container details are set by the CLI after the container exists; steps
//   read them at execution time
// =============================================================================

using Ando.Execution;

namespace Ando.Workflow;

/// <summary>
/// Per-run state shared by operations and the CLI.
/// </summary>
public class RunSession
{
    /// <summary>
    /// Host directory ANDO was invoked from (the project root). With --ref the
    /// build runs from a temporary worktree, but host files the script reads,
    /// artifacts copied to the host and run records still use this directory.
    /// Null until the CLI sets it; callers fall back to the current directory.
    /// </summary>
    public string? InvocationRoot { get; set; }

    /// <summary>Resolves a host path relative to <see cref="InvocationRoot"/>.</summary>
    public string ResolveHostPath(string path) =>
        Path.GetFullPath(Path.IsPathRooted(path)
            ? path
            : Path.Combine(InvocationRoot ?? Environment.CurrentDirectory, path));

    /// <summary>
    /// Host directory of the sources being built: the project root, or the
    /// temporary worktree with --ref. Git runs here. Null means the current directory.
    /// </summary>
    public string? SourceRoot { get; set; }

    /// <summary>
    /// Whether Ando.Confirm may prompt on the console. Null (the default) means
    /// "when stdin is not redirected"; tests set false.
    /// </summary>
    public bool? InteractiveConsole { get; set; }

    /// <summary>Whether Ando.Confirm prompts are accepted automatically (--yes).</summary>
    public bool AssumeYes { get; set; }

    /// <summary>Whether the run used --no-env; forwarded to Ando.Build child builds.</summary>
    public bool NoEnv { get; set; }

    /// <summary>Whether the run used --no-color; forwarded to Ando.Build child builds.</summary>
    public bool NoColor { get; set; }

    /// <summary>Whether the run used --cold; forwarded to Ando.Build child builds, so a cold run leaves no container.</summary>
    public bool Cold { get; set; }

    /// <summary>Whether this is a --dry-run: Ando.Lock takes no lock then.</summary>
    public bool DryRun { get; set; }

    /// <summary>
    /// Set for a --dry-run (except the hidden --dry-run-output mode used by Ando.StepTree):
    /// missing required environment variables read while the script is evaluated get a
    /// placeholder and are recorded here instead of failing. Null means real-run behavior.
    /// </summary>
    public Ando.Utilities.DryRunEnvironment? DryRunEnvironment { get; set; }

    /// <summary>The locks this run holds (container lock and Ando.Lock names); released when the run ends.</summary>
    public RunLockSet Locks { get; set; } = new();

    /// <summary>Set when an end-of-run artifact copy failed; the run record then says success: false.</summary>
    public bool ArtifactCopyFailed { get; set; }

    /// <summary>The commit being built when running with --ref (full SHA).</summary>
    public string? Ref { get; set; }

    /// <summary>Test hook replacing the `git rev-parse HEAD` lookup behind <see cref="SourceRevision"/>.</summary>
    internal Func<string?>? CommitResolver { get; set; }

    private string? _sourceRevision;
    private bool _sourceRevisionResolved;

    /// <summary>
    /// Full commit SHA of the sources being built, for -p:SourceRevisionId: the --ref commit, otherwise
    /// HEAD of the source root (the same value Git.Commit returns). Null when it cannot be determined
    /// (not a git repository, git missing), so builds outside git keep working. Resolved once.
    /// </summary>
    internal string? SourceRevision
    {
        get
        {
            if (Ref != null) return Ref;
            if (!_sourceRevisionResolved)
            {
                _sourceRevision = (CommitResolver ?? ResolveHead)();
                _sourceRevisionResolved = true;
            }
            return _sourceRevision;
        }
    }

    private string? ResolveHead()
    {
        try
        {
            var info = new System.Diagnostics.ProcessStartInfo("git", ["rev-parse", "HEAD"])
            {
                WorkingDirectory = SourceRoot ?? Environment.CurrentDirectory,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false
            };
            using var process = System.Diagnostics.Process.Start(info);
            if (process == null) return null;
            // Read both pipes asynchronously so a full stderr pipe cannot block the process.
            var stdout = process.StandardOutput.ReadToEndAsync();
            var stderr = process.StandardError.ReadToEndAsync();
            process.WaitForExit();
            var output = stdout.Result.Trim();
            _ = stderr.Result;
            return process.ExitCode == 0 && output.Length > 0 ? output : null;
        }
        catch
        {
            return null;
        }
    }

    /// <summary>Docker manager for copying files into the build container.</summary>
    public DockerManager? DockerManager { get; set; }

    /// <summary>Runs host docker commands for container file copies; tests replace it.</summary>
    internal Func<string[], Task<CommandResult>>? DockerRunner { get; set; }

    /// <summary>Build container ID, set once the container exists.</summary>
    public string? ContainerId { get; set; }

    /// <summary>Values added with Ando.Report, in the order they were reported.</summary>
    public List<KeyValuePair<string, string>> Reports { get; } = [];
}

// =============================================================================
// operations.js
//
// Summary: Shared operations data for all provider pages.
//
// This file contains all ANDO operations organized by provider. Each provider
// page imports this data and filters to show only its operations.
//
// Structure:
// - Each operation has: group (provider), name, summary (one sentence, homepage), desc, examples, sourceFile
// - Providers are derived from the group field
// - sourceFile is the path to the C# source file (relative to src/Ando/)
// =============================================================================

import { providers as providerList } from "./providers.js";

// GitHub repository URL for source links
export const GITHUB_REPO = "https://github.com/aduggleby/ando";

// Generate GitHub source URL from relative path
export function getSourceUrl(sourceFile) {
  return `${GITHUB_REPO}/blob/main/src/Ando/${sourceFile}`;
}

export const operations = [
  // Globals available in build.csando (bare names, not members of the Ando object; see providers/globals.md)
  {
    group: "Globals",
    name: "Root",
    summary: "Returns the project root path, where build.csando is located.",
    desc: 'The root path of the project (where build.csando is located). Returns <code>BuildPath</code>, not <code>DirectoryRef</code>. Use for path construction and string arguments. For operations requiring <code>DirectoryRef</code> (Npm, Cloudflare, etc.), use <code>Directory(".")</code> instead. Supports path combining with the <code>/</code> operator.',
    examples: ['var output = Root / "dist";', "Dotnet.Publish(app, o => o.Output(output));"],
    sourceFile: "Scripting/ScriptGlobals.cs",
  },
  {
    group: "Globals",
    name: "Temp",
    summary: "Returns the temporary files directory (.ando/tmp).",
    desc: "Temporary files directory (root/.ando/tmp). Supports path combining with the `/` operator. Use for caches, intermediate files, etc.",
    examples: ['var cache = Temp / "cache";', 'var intermediate = Temp / "build-output";'],
    sourceFile: "Scripting/ScriptGlobals.cs",
  },
  {
    group: "Globals",
    name: "Secrets.UserSecrets",
    summary: "Reads a .NET user secrets store on the host and redacts its values.",
    desc: 'Reads <code>secrets.json</code> of a .NET user secrets store on the host <strong>while the script is evaluated</strong>, without calling <code>dotnet</code>. It is not a step. Signature: <code>Secrets.UserSecrets(string userSecretsIdOrProjectPath)</code>. The path is <code>~/.microsoft/usersecrets/&lt;id&gt;/secrets.json</code> on Linux and macOS, <code>%APPDATA%\\Microsoft\\UserSecrets\\&lt;id&gt;\\secrets.json</code> on Windows. Pass the <code>UserSecretsId</code>, or a <code>.csproj</code> (or a folder with exactly one) to read the id from it; relative paths resolve against the directory you ran <code>ando</code> from. Nested objects are flattened with <code>:</code> (<code>Deploy:Azure:ClientSecret</code>); flat <code>"A:B"</code> keys work too. Returns a read-only set with an indexer that throws an error naming the missing key (never a value) and <code>TryGet(key, out value)</code>. A value is registered for redaction when the script reads it (indexer or <code>TryGet</code>); read config through the set only if it is secret, because a plain value such as <code>Region</code> is not redacted unless it was read this way. Each line of a multi-line value is also redacted on its own. See <a href="/providers/globals#secrets">Secrets</a>.',
    examples: [
      'var sp = Secrets.UserSecrets("simplesign365-dev");\nvar clientSecret = sp["Deploy:Azure:ClientSecret"]; // redacted in all output',
      'var sp = Secrets.UserSecrets("src/App/App.csproj");',
    ],
    sourceFile: "Scripting/SecretsOperations.cs",
  },
  {
    group: "Globals",
    name: "Secrets.EnvFile",
    summary: "Reads named keys from a dotenv file without exporting them.",
    desc: 'Reads the named keys from a dotenv file on the host <strong>while the script is evaluated</strong> (same format as <code>.env.ando</code>; use a separate file such as <code>.env.secrets</code>). Not a step. Signature: <code>Secrets.EnvFile(string path, params string[] keys)</code>. Relative paths resolve against the directory you ran <code>ando</code> from. A missing key fails at evaluation. A file inside a git repository that is not gitignored fails at evaluation. The values are registered for redaction. The values are <strong>not</strong> set in the process environment and <strong>not</strong> added to <code>ANDO_LOADED_ENV_KEYS</code>, so this call does not forward them to container commands; pass them to the operation that needs them (for example <a href="/providers/cloudflare#usecredentials"><code>Cloudflare.UseCredentials</code></a>). <strong><code>.env.ando</code> (or <code>.env</code>) is still loaded and forwarded to every container command by the normal env loading unless the run uses <code>--no-env</code></strong>; reading it here logs a warning that its keys are forwarded anyway. Returns the same read-only set as <code>Secrets.UserSecrets</code>.',
    examples: [
      'var cf = Secrets.EnvFile(".env.secrets", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID");\nCloudflare.UseCredentials(cf["CLOUDFLARE_API_TOKEN"], cf["CLOUDFLARE_ACCOUNT_ID"]);',
    ],
    sourceFile: "Scripting/SecretsOperations.cs",
  },
  {
    group: "Globals",
    name: "Env",
    summary: "Reads an environment variable, failing if it is not set unless optional.",
    desc: "Gets an environment variable. <strong>Global function</strong> — call as <code>Env()</code>, not <code>Ando.Env()</code>. Signature: <code>Env(string name, bool required = true, bool secret = false)</code>. By default throws if not set. Pass <code>required: false</code> to return null. The second parameter is a <code>bool</code>, not a default value — use null-coalescing (<code>??</code>) for defaults. The value is registered for redaction (console, <code>build.csando.log</code>, run records and <code>--dry-run</code>) when the name looks secret (<code>*_TOKEN</code>, <code>*_SECRET</code>, <code>*_PASSWORD</code>, <code>*_KEY</code> and similar) or when you pass <code>secret: true</code>. Values shorter than 6 characters are never redacted.",
    examples: [
      'var apiKey = Env("API_KEY");',
      'var optional = Env("OPTIONAL_VAR", required: false);',
      'var lang = Env("SITE_LANG", required: false) ?? "en";',
      'var accountId = Env("CLOUDFLARE_ACCOUNT_ID", secret: true); // name does not look secret, value is redacted anyway',
    ],
    sourceFile: "Scripting/ScriptGlobals.cs",
  },
  {
    group: "Globals",
    name: "Directory",
    summary: "Creates a directory reference for operations that need a working directory.",
    desc: 'Creates a <code>DirectoryRef</code> — required by operations that need a working directory (Npm, Cloudflare, Playwright, Ando.Build). <strong>Global function</strong> — call as <code>Directory()</code>. Note: <code>Root</code> returns <code>BuildPath</code>, not <code>DirectoryRef</code>. Use <code>Directory(".")</code> when an operation needs a reference to the project root. Supports path combining with the <code>/</code> operator.',
    examples: [
      'var frontend = Directory("./frontend");',
      "Npm.Ci(frontend);",
      'Cloudflare.PagesDeploy(frontend / "dist", "my-site");',
      'Npm.Ci(Directory(".")); // Use Directory(".") instead of Root',
    ],
    sourceFile: "Scripting/ScriptGlobals.cs",
  },
  // DefineProfile (before Ando.* operations)
  {
    group: "Globals",
    name: "DefineProfile",
    summary: "Defines a build profile that you activate with the -p flag.",
    desc: "Defines a build profile that can be activated via CLI. Takes a <strong>single argument</strong> (the profile name). Returns a <code>Profile</code> object with implicit <code>bool</code> conversion — use directly in <code>if</code> statements. There is no <code>HasProfile()</code> or <code>Profile()</code> function. Use <code>-p</code> or <code>--profile</code> CLI flag to activate.",
    examples: [
      'var release = DefineProfile("release");\nvar publish = DefineProfile("publish");\n\nDotnet.Build(app);\n\nif (release) {\n  Git.Tag("v1.0.0");\n  GitHub.CreateRelease(o => o.WithTag("v1.0.0"));\n}',
      "// CLI usage:\n// ando -p release\n// ando -p publish,release",
    ],
    sourceFile: "Scripting/ScriptGlobals.cs",
  },
  // Build configuration operations (top-level)
  {
    group: "Ando",
    name: "UseImage",
    summary: "Sets the Docker image for the build container.",
    desc: "Set the Docker image for the current build container. Must be called before build steps execute.",
    examples: [
      'Ando.UseImage("ubuntu:24.04");',
      'Ando.UseImage("mcr.microsoft.com/dotnet/sdk:10.0");',
      'Ando.UseImage("node:22");',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "CopyArtifactsToHost",
    summary: "Copies files from the container to the host after the build.",
    desc: "Register files to copy from the container to the host after the build completes. The first parameter is the path inside the container (relative to /workspace or absolute), and the second is the destination on the host (relative to project root or absolute). If a copy fails (refused destination, a destination that cannot be deleted, a failed <code>docker cp</code>), the run exits with 1 and the run record lists <code>artifact-copy-failed</code>.",
    examples: ['Ando.CopyArtifactsToHost("dist", "./dist");', 'Ando.CopyArtifactsToHost("bin/Release", "./output");'],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "CopyZippedArtifactsToHost",
    summary: "Copies container files to the host as a single archive after the build.",
    desc: "Register files to be archived and copied from the container to the host after the build completes. Creates a single archive file for faster transfer of many small files. Supports `.tar.gz` (default) and `.zip` formats. If the destination is a directory, creates `artifacts.tar.gz` in that directory.",
    examples: [
      'Ando.CopyZippedArtifactsToHost("dist", "./output");',
      'Ando.CopyZippedArtifactsToHost("dist", "./dist/binaries.tar.gz");',
      'Ando.CopyZippedArtifactsToHost("dist", "./dist/binaries.zip");',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.Build",
    summary: "Runs a nested build script in its own container.",
    desc: "Run a nested build script. Accepts a directory (runs build.csando in that directory) or a specific .csando file path. The child build runs in its own isolated container with its own environment file (`.env.ando` or `.env`) and context. <strong>Runs on the host, not in the container:</strong> this step starts a separate child <code>ando</code> build process, which creates its own container. It is the exception to \"steps run in the container\". The child is the same CLI that runs the parent (not whatever <code>ando</code> is first on PATH). <code>--yes</code>, <code>--no-env</code>, <code>--no-color</code> and <code>--cold</code> are forwarded. With <code>--ref</code>, the child builds the same commit with <code>--ref</code> and runs from the matching folder under the directory you ran from, not under the temporary worktree, so its artifacts, env file and run record land in the project. <code>WithEnv(name, value, secret = false)</code> sets a variable in the child process only (repeatable). When used, the child forwards exactly those variables into its containers instead of the variable names it inherits from the parent (also with <code>--no-env</code>). The value is redacted in both builds when the name looks secret (TOKEN, PASSWORD, KEY, ...) or <code>secret: true</code>. After the child exits, the run record gets an entry <code>child record &lt;path&gt;</code> (the child's path relative to the directory you ran from, for example <code>child record website/build.csando</code>; <code> #2</code>, <code> #3</code> when the same path is built again) with the path of the child's run record.",
    examples: [
      'Ando.Build(Directory("./website"));',
      'Ando.Build(Directory("./website") / "deploy.csando");',
      'Ando.Build(Directory("./api"), o => o.WithDind());',
      'Ando.Build(Directory("./website"), o => o.WithEnv("CLOUDFLARE_API_TOKEN", token));',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.Block",
    summary: "Groups steps into a named block with optional failure and cleanup steps.",
    desc: "Groups steps into a named block with optional failure and cleanup steps. The body runs at evaluation time to capture its steps; they run in order later. <code>.OnFailure(Action)</code> steps run only if a block step failed or the run was canceled (may be called more than once). <code>.Finally(Action)</code> steps always run. On failure the order is inner OnFailure, inner Finally, outer OnFailure, outer Finally. The block still fails the build after its OnFailure steps ran. C# <code>try</code>/<code>finally</code> around steps does not work, because steps run after the script is evaluated.",
    examples: [
      'Ando.Block("deploy", () =>\n{\n  AppService.DeployFolder("my-app", "dist/api", "my-rg", o => o.WithDeploymentSlot("release"));\n  AppService.SwapSlots("my-app", "release", "my-rg");\n})\n.OnFailure(() => AppService.SwapSlots("my-app", "release", "my-rg"))\n.Finally(() => AppService.Stop("my-app", "my-rg", "release"));',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.Finally",
    summary: "Registers steps that always run at the end of a block or the run.",
    desc: "Registers steps that always run at the end of the enclosing block, or at the end of the run at top level: after success, after a failure and after Ctrl+C. Finally steps run last-registered first and every one runs, even if an earlier one failed. All steps inside one Finally lambda run even if one fails. A Finally registered inside <code>Ando.Defer</code> or <code>Ando.When</code> runs when that body ends.",
    examples: ['Ando.Finally(() => AppService.Stop("my-app", "my-rg", "release"));'],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.Defer",
    summary: "Runs code at execution time and then runs the steps it registers.",
    desc: "Runs the lambda at execution time, when the steps before it have run, then runs the steps it registers. Use it to pass step outputs to later steps or to use plain C# <code>if</code>/<code>foreach</code> on runtime values.",
    examples: [
      'var host = AppService.GetHostName("my-app", "my-rg", "release");\nAndo.Defer(() => Http.WaitForHealthy($"https://{host.Value}/healthz"));',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.When",
    summary: "Runs steps only if a condition is true at execution time.",
    desc: "Runs the steps of <code>then</code> only if the condition is true at execution time, otherwise the steps of the optional <code>otherwise</code>. The condition can read step outputs.",
    examples: [
      'var rules = AppService.AccessRestrictions("my-app", "my-rg", "release");\nAndo.When(\n  () => rules.Json("ipSecurityRestrictionsDefaultAction") == "Deny",\n  () => Log.Info("Slot restricts access"),\n  () => Log.Info("Slot is open"));',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.Require",
    summary: "Fails the build if a condition is false at execution time.",
    desc: "Fails the build with the message if the condition is false at execution time. <code>--dry-run</code> shows it as <code>Ando.Require (message) (checked at run time)</code>; the condition is not evaluated.",
    examples: [
      'var pending = Shell.Bash("./scripts/pending-migrations.sh");\nAndo.Require(() => pending.Value == "", "Database has pending migrations");',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.Cancelled",
    summary: "Returns true once the user pressed Ctrl+C.",
    desc: "A <code>bool</code> that is <code>true</code> once the user pressed Ctrl+C. Read it at execution time, inside <code>Ando.When</code>, <code>Ando.Require</code>, <code>Ando.Defer</code>, <code>OnFailure</code> and <code>Finally</code> bodies; while the script is evaluated it is always <code>false</code>. <code>OnFailure</code> steps run after Ctrl+C too, so use it to tell a cancellation from a failure.",
    examples: [
      'Ando.Block("deploy", () => { /* ... */ })\n  .OnFailure(() => Ando.When(() => !Ando.Cancelled, () => AppService.SwapSlots("my-app", "staging", "my-rg")));',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.Confirm",
    summary: "Asks for confirmation before the build continues.",
    desc: "Asks <code>[y/N]</code> before the build continues. Declining fails the build. The overload that takes a <code>Func&lt;string&gt;</code> computes the message when the step runs; <code>--dry-run</code> shows it as <code>(decided at run time)</code>. <code>ando run --yes</code> accepts every confirmation. Without <code>--yes</code>, a run with no interactive console fails at this step.",
    examples: [
      'Ando.Confirm("Swap release into production?");',
      'Ando.Confirm(() => $"Swap {manifest.Version} into production?");',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.StepTree",
    summary: "Returns the --dry-run step tree of another script.",
    desc: "Registers a step whose <code>Value</code> is the <code>--dry-run</code> tree of <code>file</code>: one line per step, indented two spaces per level, with <code>\\n</code> line endings and secrets redacted. <strong>Runs on the host:</strong> it starts the running CLI as <code>run --dry-run --no-env --no-color -f file [-p profiles]</code> from the directory you ran from, and with <code>--ref</code> when this run has one, so nothing in that script executes. A relative <code>file</code> is relative to that directory. A non-zero exit fails the step and logs the end of the child's output. It returns a <code>CommandStep</code>: <code>WithTimeout</code> (default: <code>Ando.CommandTimeout</code> or 5 minutes), <code>WithEnv</code> and <code>AllowFailure</code> work. <strong>Environment:</strong> the dry-run child inherits the parent's whole process environment (plus any <code>WithEnv</code> values). That is unlike <code>Ando.Build</code> with <code>WithEnv</code>, whose containers get only the <code>WithEnv</code> keys. Read <code>Value</code> at execution time. Do not call it on the script that contains the call.",
    examples: ['var tree = Ando.StepTree("deploy.csando", profiles: "eu");\nAndo.Report("deploy tree", tree);'],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.Report",
    summary: "Adds a value to the run record.",
    desc: "Adds a value to the run record (<code>.ando/runs/*.json</code>) when the step runs, and logs it. Overloads take a string, a <code>StepOutput</code> or a <code>Func&lt;string&gt;</code> evaluated at execution time. Secret values are redacted.",
    examples: [
      'var health = Http.Get("https://app.example.com/healthz");\nAndo.Report("healthz", health);\nAndo.Report("commit", Git.Commit);',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.CommandTimeout",
    summary: "Sets the timeout for the command steps registered after it.",
    desc: "Sets the timeout for command steps registered after this call (built-in default 5 minutes). Operations with their own longer default, such as AppService zip deploy, keep it. Use a step's <code>WithTimeout</code> for one step only.",
    examples: ["Ando.CommandTimeout(TimeSpan.FromMinutes(15));"],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.CopyToContainer",
    summary: "Copies a host file or directory into the build container.",
    desc: "Copies a host file or directory into the build container. Relative host paths are relative to the directory ANDO was run from (also with <code>--ref</code>), so gitignored files such as local certificates can be used. Relative container paths are relative to <code>/workspace</code>. A directory replaces an existing directory at the container path.",
    examples: ['Ando.CopyToContainer(".run/seal-1.pem", ".run/seal-1.pem");'],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.CopyToHost",
    summary: "Copies a file or directory from the build container to the host, in step order.",
    desc: "Copies a file or directory from the build container to the host as a step, so later steps and later host work see it. The mirror of <code>Ando.CopyToContainer</code>. Relative host paths are relative to the directory ANDO was run from (also with <code>--ref</code>). Relative container paths are relative to <code>/workspace</code>. The existing destination is deleted first; the project folder and its parent folders are refused. Any error (refused destination, a destination that cannot be deleted, a failed <code>docker cp</code>) fails the step. Step context: <code>&lt;containerPath&gt; -&gt; &lt;hostPath&gt;</code>.",
    examples: ['Ando.CopyToHost("artifacts/manifest.json", "artifacts/manifest.json");'],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.Lock",
    summary: "Takes a named lock for this run, so only one run holds it at a time.",
    desc: "Takes the lock <code>name</code> now, while the script is evaluated, and holds it until the run ends. It is not a step: it does not appear in <code>--dry-run</code> output, and <code>--dry-run</code> takes no lock. If another run holds the lock, the run fails with exit code 9. Calling it again with the same name (or a name that maps to the same lock file, such as <code>a/b</code> and <code>a_b</code>) is a no-op. Call it at the top level of the script: inside <code>Ando.Defer</code> it runs at execution time, where a held lock fails that step (exit code 1, not 9). Child builds started with <code>Ando.Build</code> skip the names their parent holds (passed in <code>ANDO_HELD_LOCKS</code>). The lock is a file <code>~/.ando/locks/name-&lt;name&gt;.lock</code> that the operating system releases when the process ends, even after a crash. The run record gets an entry <code>lock &lt;name&gt;</code>. <strong>Scope:</strong> it uses its own lock files under <code>~/.ando/locks</code> (<code>name-&lt;name&gt;.lock</code>). It does not exclude other tools or scripts that <code>flock</code> a different file on the same target; use one locking mechanism per target.",
    examples: ['Ando.Lock("release");'],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.InvocationRoot",
    summary: "Returns the host directory ANDO was run from.",
    desc: "Host directory ANDO was run from (a string). Use it to read local, for example gitignored, files while the script is evaluated, also with <code>--ref</code>.",
    examples: ['var local = Path.Combine(Ando.InvocationRoot, ".run", "settings.json");'],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.WriteManifest",
    summary: "Writes a manifest.json with version, commit and file hashes.",
    desc: "Registers a step that writes <code>manifest.json</code> into a container directory with the version, commit, and size and SHA-256 of every file. Copy the directory to the host with <code>Ando.CopyArtifactsToHost</code> and deploy it in a later run with <code>Ando.ImportArtifacts</code>.",
    examples: [
      'Ando.WriteManifest(Root / "artifacts", "1.4.0", Git.Commit);\nAndo.CopyArtifactsToHost("artifacts", "./artifacts");',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  {
    group: "Ando",
    name: "Ando.ImportArtifacts",
    summary: "Imports and verifies a previous build's artifacts for deployment.",
    desc: "Imports a build's artifacts for deployment and returns an <code>ArtifactManifest</code> with <code>Version</code>, <code>Commit</code>, <code>Files</code> (<code>Path</code>, <code>Size</code>, <code>Sha256</code>), <code>File(pathOrName)</code>, <code>PathOf(pathOrName)</code> and <code>ContainerPath</code>. While the script is evaluated, ANDO verifies every file's SHA-256 on the host (missing, changed or extra files throw before any step runs). A registered step copies the directory into the container and verifies the hashes again. Relative host paths are relative to the directory ANDO was run from. The default container directory is the same relative path under <code>/workspace</code>.",
    examples: [
      'var m = Ando.ImportArtifacts("artifacts");\nAppService.DeployFolder("my-app", m.PathOf("web"), "my-rg");\nLog.Info($"Deploying {m.Version} ({m.Commit})");',
    ],
    sourceFile: "Operations/AndoOperations.cs",
  },
  // Log operation (top-level with methods)
  {
    group: "Globals",
    name: "Log",
    summary: "Writes info, warning, error and debug messages to the build output.",
    desc: "Logging operations for outputting messages during the build. Has four methods: `Log.Info()` (visible at Normal verbosity), `Log.Warning()` (visible at Minimal+), `Log.Error()` (always visible), and `Log.Debug()` (only at Detailed verbosity).",
    examples: [
      'Log.Info("Starting deployment...");',
      'Log.Warning("Cache is stale, rebuilding");',
      'Log.Error("Failed to connect to server");',
      'Log.Debug("Processing item 5 of 10");',
    ],
    sourceFile: "Operations/LogOperations.cs",
  },
  {
    group: "Node",
    name: "Node.Install",
    summary: "Installs Node.js in the container.",
    desc: "Install Node.js globally in the container. Skips installation if already present (for warm containers). Calling this method disables automatic Node.js installation for subsequent npm operations. *Note: Npm operations (Ci, Install, Run, Test, Build) automatically install Node.js if not present.*",
    examples: ["Node.Install(); // Installs Node.js v22 (current LTS)", 'Node.Install("20"); // Installs Node.js v20'],
    sourceFile: "Operations/ToolInstallOperations.cs",
  },
  {
    group: "Dotnet",
    name: "Dotnet.SdkInstall",
    summary: "Installs the .NET SDK in the container.",
    desc: "Install .NET SDK globally in the container. Skips installation if an SDK of that major version is already present (for warm containers). Installs curl, ca-certificates and the distribution's ICU library (the newest <code>libicuNN</code> package, so Ubuntu 22.04/24.04 and Debian images work). Calling this method disables automatic SDK installation for subsequent operations. *Note: Dotnet operations (Build, Test, Restore, Publish) automatically install the latest SDK only when the container has no <code>dotnet</code> at all; an SDK the image already ships (e.g. <code>mcr.microsoft.com/dotnet/sdk:10.0</code>) is kept. Use <code>SdkInstall(version)</code> to pick a version explicitly.*",
    examples: ["Dotnet.SdkInstall(); // Installs .NET SDK 10.0", 'Dotnet.SdkInstall("8.0"); // Installs .NET SDK 8.0'],
    sourceFile: "Operations/DotnetOperations.cs",
  },
  {
    group: "Dotnet",
    name: "Dotnet.Project",
    summary: "Creates a reference to a .NET project file.",
    desc: "Creates a reference to a .NET project file (.csproj). Used with Dotnet and Ef operations. The returned <code>ProjectRef</code> has properties: <code>Path</code>, <code>Name</code>, <code>Directory</code>, and <code>Version</code> (reads from csproj).",
    examples: [
      'var app = Dotnet.Project("./src/MyApp/MyApp.csproj");',
      "Dotnet.Build(app);",
      'Log.Info($"Building {app.Name} version {app.Version}");',
    ],
    sourceFile: "Operations/DotnetOperations.cs",
  },
  {
    group: "Dotnet",
    name: "Dotnet.ReadVersion",
    summary: "Reads the version from a props file when the script loads.",
    desc: '<strong>Evaluated when the script loads, on the host.</strong> It is not a step: it does not appear in <code>--dry-run</code> and runs before the container exists. Reads the version from a props file. Signature: <code>string ReadVersion(string path = "Directory.Build.props")</code>, relative to the source root (the <code>--ref</code> worktree when set). The file needs exactly one <code>&lt;Version&gt;</code> directly in a <code>&lt;PropertyGroup&gt;</code>. It reads the literal property: no MSBuild evaluation, imports, conditions or <code>$(...)</code>. Throws on a missing file or an empty or ambiguous version. For the version of one project file, use the <code>Version</code> property of <a href="/providers/dotnet#project"><code>Dotnet.Project</code></a>.',
    examples: ["var version = Dotnet.ReadVersion();", 'var version = Dotnet.ReadVersion("src/Directory.Build.props");'],
    sourceFile: "Operations/DotnetOperations.cs",
  },
  {
    group: "Dotnet",
    name: "Dotnet.Restore",
    summary: "Restores NuGet packages for a project.",
    desc: "Restore NuGet packages for a project. Runs <code>dotnet restore &lt;proj&gt; [--no-cache] [-r &lt;rid&gt;]</code>. Automatically installs .NET SDK if not present.",
    examples: ["Dotnet.Restore(App);", "Dotnet.Restore(App, o => o.NoCache = true);"],
    sourceFile: "Operations/DotnetOperations.cs",
  },
  {
    group: "Dotnet",
    name: "Dotnet.Build",
    summary: "Compiles a project.",
    desc: "Compile a project. Runs <code>dotnet build &lt;proj&gt; [-c &lt;cfg&gt;] [--no-restore] [-p:SourceRevisionId=&lt;sha&gt;]</code> (the property is added automatically with the commit being built, since the container has no .git; nothing outside a git repository; <code>WithSourceRevision(sha)</code> overrides it, <code>WithoutSourceRevision()</code> suppresses it; the global property overrides a project-level SourceRevisionId otherwise). No configuration flag is passed unless you set one, so the .NET default (Debug) applies. Automatically installs .NET SDK if not present.",
    examples: ["Dotnet.Build(App);", "Dotnet.Build(App, o => o.Configuration = Configuration.Release);"],
    sourceFile: "Operations/DotnetOperations.cs",
  },
  {
    group: "Dotnet",
    name: "Dotnet.Test",
    summary: "Runs the unit tests of a project.",
    desc: "Run unit tests for a project. Runs <code>dotnet test &lt;proj&gt; [-c &lt;cfg&gt;] [--no-restore] [--no-build] [--filter &lt;f&gt;]</code>. Automatically installs .NET SDK if not present.",
    examples: ["Dotnet.Test(Tests);", 'Dotnet.Test(Tests, o => o.Filter = "Category=Unit");'],
    sourceFile: "Operations/DotnetOperations.cs",
  },
  {
    group: "Dotnet",
    name: "Dotnet.Publish",
    summary: "Publishes a project into deployment artifacts.",
    desc: 'Create deployment artifacts. Runs <code>dotnet publish &lt;proj&gt; [-c &lt;cfg&gt;] [-o /workspace/&lt;out&gt;] [--no-restore] [--no-build] [--self-contained | --no-self-contained] [-r &lt;rid&gt;] [-p:PublishSingleFile=true] [--nologo] [-p:SourceRevisionId=&lt;sha&gt;]</code>; the property is added automatically with the commit being built (the container has no .git; nothing outside a git repository) unless <code>WithSourceRevision(sha)</code> is set or <code>SkipBuild()</code> is used; a relative <code>Output("out/web")</code> string resolves against /workspace in the container (<code>-o /workspace/out/web</code>, also with <code>--ref</code>); container-absolute paths and <code>Root / "x"</code> are kept. Release is <strong>not</strong> the default: pass <code>WithConfiguration(Configuration.Release)</code> for <code>-c Release</code>. Options: <code>Output</code>, <code>WithConfiguration</code>, <code>WithRuntime</code>, <code>AsSelfContained</code>, <code>AsSingleFile</code>, <code>SkipRestore</code>, <code>SkipBuild</code>, <code>WithNoLogo</code> (<code>--nologo</code>). Automatically installs .NET SDK if not present.',
    examples: [
      "Dotnet.Publish(App);",
      'Dotnet.Publish(App, o => o\n  .Output(Root / "dist")\n  .WithConfiguration(Configuration.Release)\n  .WithRuntime("linux-x64")\n  .AsSelfContained()\n  .AsSingleFile());',
      '// Exactly: dotnet publish p -c Release -o out --nologo\nDotnet.Publish(p, o => o.WithConfiguration(Configuration.Release).Output("out").WithNoLogo());',
    ],
    sourceFile: "Operations/DotnetOperations.cs",
  },
  {
    group: "Dotnet",
    name: "Dotnet.Tool",
    summary: "Creates a reference to a .NET CLI tool.",
    desc: "Create a reference to a .NET CLI tool for installation.",
    examples: ['var efTool = Dotnet.Tool("dotnet-ef");', 'var efTool = Dotnet.Tool("dotnet-ef", "10.0.16");'],
    sourceFile: "Operations/DotnetOperations.cs",
  },
  {
    group: "Ef",
    name: "Ef.DbContextFrom",
    summary: "Creates a reference to a DbContext in a project.",
    desc: "Create a reference to a DbContext in a project.",
    examples: ["var db = Ef.DbContextFrom(DataProject);", 'var db = Ef.DbContextFrom(DataProject, "AppDbContext");'],
    sourceFile: "Operations/EfOperations.cs",
  },
  {
    group: "Ef",
    name: "Ef.DatabaseUpdate",
    summary: "Applies pending EF Core migrations to a database.",
    desc: "Apply pending EF Core migrations to the database. Can accept a connection string or an `OutputRef` from a Bicep deployment.",
    examples: [
      "Ef.DatabaseUpdate(db);",
      'Ef.DatabaseUpdate(db, connectionString: "Server=...");',
      'Ef.DatabaseUpdate(db, deployment.Output("sqlConnectionString"));',
    ],
    sourceFile: "Operations/EfOperations.cs",
  },
  {
    group: "Ef",
    name: "Ef.Script",
    summary: "Generates an idempotent SQL migration script.",
    desc: "Generate an idempotent SQL migration script (<code>dotnet ef migrations script --idempotent [from] [to]</code>). Signatures: <code>Script(EfContextRef context, BuildPath outputFile, string? fromMigration = null, string? toMigration = null)</code> and <code>Script(EfContextRef context, BuildPath outputFile, Action&lt;EfScriptOptions&gt; configure)</code>, where the options have <code>From(string)</code>, <code>From(Func&lt;string?&gt;)</code>, <code>To(string)</code> and <code>To(Func&lt;string?&gt;)</code>. The <code>from</code> and <code>to</code> migrations are positional arguments of <code>dotnet ef</code>. With <code>toMigration</code> set and no <code>fromMigration</code>, ANDO passes <code>0</code> (the empty database) as the start. The <code>Func</code> forms of the options resolve the migrations when the step runs, so they can use the <code>Value</code> of an earlier step; a null or empty result means not set.",
    examples: [
      'Ef.Script(db, Root / "migration.sql");',
      'Ef.Script(db, Root / "migration.sql", fromMigration: "Init");',
      'Ef.Script(db, Root / "migration.sql", "Init", "AddOrders");',
      'Ef.Script(db, Root / "migration.sql", o => o.From(() => applied.Value).To(() => latest.Value));',
    ],
    sourceFile: "Operations/EfOperations.cs",
  },
  {
    group: "Npm",
    name: "Npm.Install",
    summary: "Runs npm install in a directory.",
    desc: "Run 'npm install' to install dependencies. Automatically installs Node.js if not present. Uses the standard 5-minute command timeout.",
    examples: ['var frontend = Directory("./frontend");', "Npm.Install(frontend);"],
    sourceFile: "Operations/NpmOperations.cs",
  },
  {
    group: "Npm",
    name: "Npm.Ci",
    summary: "Runs npm ci for a clean, reproducible install.",
    desc: "Run 'npm ci' for clean, reproducible installs (preferred for CI). Automatically installs Node.js if not present. Uses the standard 5-minute command timeout.",
    examples: ['var frontend = Directory("./frontend");', "Npm.Ci(frontend);"],
    sourceFile: "Operations/NpmOperations.cs",
  },
  {
    group: "Npm",
    name: "Npm.Run",
    summary: "Runs an npm script from package.json.",
    desc: "Run an npm script from package.json. Automatically installs Node.js if not present. Uses the standard 5-minute command timeout.",
    examples: ['var frontend = Directory("./frontend");', 'Npm.Run(frontend, "build");', 'Npm.Run(frontend, "lint");'],
    sourceFile: "Operations/NpmOperations.cs",
  },
  {
    group: "Npm",
    name: "Npm.Test",
    summary: "Runs npm test.",
    desc: "Run 'npm test'. Automatically installs Node.js if not present. Uses the standard 5-minute command timeout.",
    examples: ['var frontend = Directory("./frontend");', "Npm.Test(frontend);"],
    sourceFile: "Operations/NpmOperations.cs",
  },
  {
    group: "Npm",
    name: "Npm.Build",
    summary: "Runs npm run build.",
    desc: "Run 'npm run build'. Automatically installs Node.js if not present. Uses the standard 5-minute command timeout.",
    examples: ['var frontend = Directory("./frontend");', "Npm.Build(frontend);"],
    sourceFile: "Operations/NpmOperations.cs",
  },
  {
    group: "Playwright",
    name: "Playwright.Test",
    summary: "Runs Playwright end-to-end tests.",
    desc: "Run Playwright E2E tests. By default uses `npx playwright test`. Set `UseNpmScript` to use `npm run test` instead. Automatically installs Node.js if not present.",
    examples: [
      'var e2e = Directory("./tests/E2E");\nPlaywright.Test(e2e);',
      'Playwright.Test(e2e, o => {\n  o.Project = "chromium";\n  o.Headed = true;\n});',
      'Playwright.Test(e2e, o => {\n  o.Workers = 4;\n  o.Reporter = "html";\n});',
      "// Use npm script instead of npx\nPlaywright.Test(e2e, o => o.UseNpmScript = true);",
    ],
    sourceFile: "Operations/PlaywrightOperations.cs",
  },
  {
    group: "Playwright",
    name: "Playwright.Install",
    summary: "Installs Playwright browsers and system dependencies.",
    desc: "Install Playwright browsers via `npx playwright install`. Call this after npm install and before running tests. Automatically installs Node.js if not present.",
    examples: ['var e2e = Directory("./tests/E2E");\nNpm.Ci(e2e);\nPlaywright.Install(e2e);\nPlaywright.Test(e2e);'],
    sourceFile: "Operations/PlaywrightOperations.cs",
  },
  {
    group: "Azure",
    name: "Azure.InstallCli",
    summary: "Installs an exact Azure CLI version in the container.",
    desc: 'Installs exactly this Azure CLI version in the build container (an installer; see <a href="/tools">Tool installation</a>). Signature: <code>InstallCli(string version)</code>, with <code>version</code> exactly <code>X.Y.Z</code>. Skips when <code>az</code> already reports that version. Otherwise it adds Microsoft\'s signed apt repository (key in <code>/etc/apt/keyrings/microsoft.gpg</code>, codename from <code>/etc/os-release</code>) and checks that <code>azure-cli=&lt;version&gt;-1~&lt;codename&gt;</code> exists; if it does not, the step fails and lists the 15 newest available versions. It installs with <code>--allow-downgrades</code>, runs <code>apt-mark hold azure-cli</code> and logs <code>az version</code>. The automatic az install never replaces it. Put it before the first <code>Azure</code>, <code>AppService</code>, <code>Functions</code> or <code>Bicep</code> step: an az that was installed automatically earlier in the run is replaced. Needs a Debian or Ubuntu image. Returns a <code>CommandStep</code>. If Microsoft has no repository for the OS codename, the step falls back like Microsoft\'s installer (Debian to <code>bookworm</code>, Ubuntu to <code>UBUNTU_CODENAME</code> or <code>jammy</code>) and logs the fallback. Every failure ends with "azure-cli &lt;version&gt; is not available: ...".',
    examples: ['Azure.InstallCli("2.90.0");\nAzure.EnsureAuthenticated();'],
    sourceFile: "Operations/AzureOperations.cs",
  },
  {
    group: "Azure",
    name: "Azure.EnsureAuthenticated",
    summary: "Authenticates to Azure using the best available method.",
    desc: "Authenticate to Azure using the best available method. Uses service principal credentials when provided (explicit arguments or AZURE_CLIENT_ID/SECRET/TENANT_ID), otherwise reuses an existing az session in the build container or runs <code>az login --use-device-code</code> inside the container (no host-side az checks or prompts). Pass requireServicePrincipal: true (or set ANDO_REQUIRE_SERVICE_PRINCIPAL) to force service principal auth and fail instead of ever using a developer's az login session. Default behavior is unchanged (fallback allowed). Every run uses a private AZURE_CONFIG_DIR inside the build container, deleted when the run ends, so the host's ~/.azure profile is never read or modified.",
    examples: [
      "Azure.EnsureAuthenticated(); // Auto-detects: SP env vars, else CLI session/interactive",
      "Azure.EnsureAuthenticated(clientId, secret, tenantId); // explicit SP, no env reliance",
      "Azure.EnsureAuthenticated(clientId, secret, tenantId, requireServicePrincipal: true); // never fall back to az login",
    ],
    sourceFile: "Operations/AzureOperations.cs",
  },
  {
    group: "Azure",
    name: "Azure.EnsureLoggedIn",
    summary: "Deprecated: verifies an Azure CLI login; use EnsureAuthenticated instead.",
    desc: "<strong>Deprecated</strong> (compile warning): use <code>Azure.EnsureAuthenticated()</code> instead. Verify the user is logged in to Azure CLI. Fails if not authenticated.",
    examples: ["// Deprecated, use Azure.EnsureAuthenticated()\nAzure.EnsureLoggedIn();"],
    sourceFile: "Operations/AzureOperations.cs",
  },
  {
    group: "Azure",
    name: "Azure.ShowAccount",
    summary: "Displays the current Azure account.",
    desc: "Display current Azure account information.",
    examples: ["Azure.ShowAccount();"],
    sourceFile: "Operations/AzureOperations.cs",
  },
  {
    group: "Azure",
    name: "Azure.LoginWithServicePrincipal",
    summary: "Logs in to Azure with a service principal.",
    desc: "Login with a Service Principal (for CI/CD). Runs against the run's private AZURE_CONFIG_DIR inside the build container, so the host's ~/.azure profile is never read or modified; it is deleted when the run ends.",
    examples: [
      "Azure.LoginWithServicePrincipal(clientId, secret, tenantId);",
      "Azure.LoginWithServicePrincipal(); // Uses AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, AZURE_TENANT_ID env vars",
    ],
    sourceFile: "Operations/AzureOperations.cs",
  },
  {
    group: "Azure",
    name: "Azure.LoginWithManagedIdentity",
    summary: "Logs in to Azure with a managed identity.",
    desc: "Login with Managed Identity (for Azure-hosted environments). Runs against the run's private AZURE_CONFIG_DIR inside the build container, so the host's ~/.azure profile is never read or modified; it is deleted when the run ends.",
    examples: [
      "Azure.LoginWithManagedIdentity(); // System-assigned",
      'Azure.LoginWithManagedIdentity("client-id"); // User-assigned',
    ],
    sourceFile: "Operations/AzureOperations.cs",
  },
  {
    group: "Azure",
    name: "Azure.SetSubscription",
    summary: "Sets the active Azure subscription.",
    desc: "Set the active Azure subscription.",
    examples: [
      'Azure.SetSubscription("subscription-id");',
      "Azure.SetSubscription(); // Uses AZURE_SUBSCRIPTION_ID env var",
    ],
    sourceFile: "Operations/AzureOperations.cs",
  },
  {
    group: "Azure",
    name: "Azure.CreateResourceGroup",
    summary: "Creates a resource group if it does not exist.",
    desc: "Create a resource group if it doesn't exist.",
    examples: ['Azure.CreateResourceGroup("my-rg", "eastus");', 'Azure.CreateResourceGroup("prod-rg", "westeurope");'],
    sourceFile: "Operations/AzureOperations.cs",
  },
  {
    group: "Azure",
    name: "Azure.Cli",
    summary: "Runs an az command and returns its output.",
    desc: "Runs <code>az</code> with the given arguments as the build's identity, in the build container. Returns a <code>CommandStep</code> whose stdout is available to later steps (<code>Value</code>, <code>Json(path)</code>, <code>ExitCode</code>). Configure it with <code>InDirectory</code>, <code>WithTimeout</code>, <code>WithEnv</code>, <code>AllowFailure</code> and <code>Quiet</code>. The Azure CLI is installed automatically in the container (Debian and Ubuntu images) before the first az step if the image does not include it.",
    examples: [
      'var show = Azure.Cli("webapp", "show", "-g", "my-rg", "-n", "my-app", "--slot", "release", "-o", "json").Quiet();\nAndo.When(() => show.Json("state") == "Running", () => Log.Info("running"));',
    ],
    sourceFile: "Operations/AzureOperations.cs",
  },
  {
    group: "Azure",
    name: "Azure.Vm.RunCommand",
    summary: "Runs a shell script on a Linux VM and returns its output.",
    desc: "Runs a shell script as root on a Linux VM with <code>az vm run-command invoke</code> and fails the step when the script exits non-zero (run-command itself exits 0). Returns a <code>StepOutput</code> whose <code>Value</code> is the script's stdout. <strong>By default only the last command's exit code counts:</strong> the script runs without <code>set -e</code>, so a command that fails in the middle passes silently when a later command succeeds. Pass <code>exitOnError: true</code> (the script then starts with <code>set -e</code>) or end commands with <code>|| exit 1</code>. With <code>set -e</code> a failing simple command ends the script, but failures inside pipelines (except the last command), <code>&amp;&amp;</code>/<code>||</code> lists and <code>if</code> conditions do not; add <code>set -o pipefail</code> (bash) for pipelines. Signature: <code>RunCommand(resourceGroup, vmName, script, TimeSpan? timeout = null, bool exitOnError = false)</code>; default timeout 30 minutes.",
    examples: [
      'Azure.Vm.RunCommand("rg-eu", "docs-vm", "/usr/local/sbin/update-worker pkg.tar.gz", TimeSpan.FromMinutes(10));',
      'Azure.Vm.RunCommand("rg-eu", "docs-vm", "systemctl stop app\\ncp -r new/ /srv/app\\nsystemctl start app", exitOnError: true);',
    ],
    sourceFile: "Operations/AzureVmOperations.cs",
  },
  {
    group: "Bicep",
    name: "Bicep.DeployToResourceGroup",
    summary: "Deploys a Bicep template to a resource group.",
    desc: 'Deploy a Bicep template to a resource group. Returns a `BicepDeployment` with typed access to outputs via `deployment.Output("name")`.',
    examples: [
      'var deployment = Bicep.DeployToResourceGroup("my-rg", "./infra/main.bicep");',
      'var deployment = Bicep.DeployToResourceGroup("my-rg", "./main.bicep", o => o\n  .WithParameterFile("./params.json")\n  .WithDeploymentSlot("staging"));\nEf.DatabaseUpdate(db, deployment.Output("sqlConnectionString"));',
      'Bicep.DeployToResourceGroup("my-rg", "./main.bicep", o => o\n  .WithParameterFile("./params.json")\n  .WithParameterFile("./params.prod.json") // later .json files override earlier ones; a .bicepparam must be the only file\n  .WithSecureParameter("edgeKey", key)); // temp 0600 file in the container, never on a command line',
    ],
    sourceFile: "Operations/BicepOperations.cs",
  },
  {
    group: "Bicep",
    name: "Bicep.DeployToSubscription",
    summary: "Deploys a Bicep template at subscription scope.",
    desc: 'Deploy a Bicep template at subscription scope. Returns a `BicepDeployment` with typed access to outputs via `deployment.Output("name")`.',
    examples: [
      'var deployment = Bicep.DeployToSubscription("eastus", "./infra/sub.bicep");',
      'var deployment = Bicep.DeployToSubscription("eastus", "./sub.bicep", o => o\n  .WithParameter("environment", "prod"));\nvar resourceGroup = deployment.Output("resourceGroupName");',
    ],
    sourceFile: "Operations/BicepOperations.cs",
  },
  {
    group: "Bicep",
    name: "Bicep.Validate",
    summary: "Validates a Bicep template against a resource group.",
    desc: "Runs <code>az deployment group validate</code>. A non-zero exit fails the step. az's JSON (which includes every parameter value) is not logged; on success the step logs <code>Validation succeeded</code>, and an <code>error</code> in the JSON fails the step with its message. Takes the same options as the deploy operations, including <code>WithSecureParameter</code> (but not together with a <code>.bicepparam</code> file). Step context is the resource group.",
    examples: [
      'Bicep.Validate("my-rg", "./infra/main.bicep");',
      'Bicep.Validate("my-rg", "./main.bicep", o => o.WithParameterFile("./params.json").WithSecureParameter("edgeKey", key));',
    ],
    sourceFile: "Operations/BicepOperations.cs",
  },
  {
    group: "Bicep",
    name: "Bicep.ValidateSubscription",
    summary: "Validates a Bicep template at subscription scope.",
    desc: "Runs <code>az deployment sub validate --location</code>. Subscription scope has no <code>--mode</code>, so <code>WithMode(DeploymentMode.Complete)</code> throws when the step is registered. az's JSON (which includes every parameter value) is not logged; on success the step logs <code>Validation succeeded</code>, and an <code>error</code> in the JSON fails the step with its message. Step context is the location.",
    examples: ['Bicep.ValidateSubscription("westeurope", "./infra/sub.bicep");'],
    sourceFile: "Operations/BicepOperations.cs",
  },
  {
    group: "Bicep",
    name: "Bicep.WhatIf",
    summary: "Previews the changes a Bicep deployment would make and returns them.",
    desc: "Runs <code>az deployment group what-if --no-pretty-print</code> and returns a <code>BicepWhatIfResult</code> that the step fills when it runs. Read it inside execution-time lambdas (<code>Ando.Require</code>, <code>Ando.Confirm(Func)</code>, <code>Ando.When</code>); reading it earlier throws. Members: <code>Changes</code> (each with <code>ResourceId</code>, <code>ChangeType</code> as az reports it, <code>PropertyChanges</code> count), <code>Summary</code> (for example <code>2 Create, 1 Modify, 30 NoChange</code>), <code>HasChanges(params string[] types)</code> (no types: anything except NoChange and Ignore), <code>OfType(type)</code> and <code>Json</code>. The step logs the summary and one line per change that is not NoChange or Ignore. A what-if with status Failed or an error fails the step with az's message. az's raw JSON is not logged (it can echo parameter values). <code>HasChanges</code> and <code>OfType</code> look at <code>changes</code> only, not at az's <code>potentialChanges</code>. Scripts that ignore the return value still work. Step context is the resource group.",
    examples: [
      'Bicep.WhatIf("my-rg", "./infra/main.bicep");',
      'var plan = Bicep.WhatIf("my-rg", "./infra/main.bicep", o => o.WithParameterFile("./params.json"));\nAndo.Require(() => !plan.HasChanges("Delete"), "The plan deletes resources.");\nAndo.Confirm(() => $"Deploy ({plan.Summary})?");\nBicep.DeployToResourceGroup("my-rg", "./infra/main.bicep", o => o.WithParameterFile("./params.json"));',
    ],
    sourceFile: "Operations/BicepOperations.cs",
  },
  {
    group: "Bicep",
    name: "Bicep.WhatIfSubscription",
    summary: "Previews a subscription-scope Bicep deployment and returns the changes.",
    desc: "Runs <code>az deployment sub what-if --location</code> and returns a <code>BicepWhatIfResult</code>; see <code>Bicep.WhatIf</code>. Step context is the location.",
    examples: [
      'var plan = Bicep.WhatIfSubscription("westeurope", "./infra/sub.bicep");\nAndo.Require(() => !plan.HasChanges("Delete"), "The plan deletes resources.");',
    ],
    sourceFile: "Operations/BicepOperations.cs",
  },
  {
    group: "Bicep",
    name: "Bicep.Build",
    summary: "Compiles a Bicep file to an ARM JSON template.",
    desc: "Compile a Bicep file to ARM JSON template.",
    examples: ['Bicep.Build("./infra/main.bicep");', 'Bicep.Build("./main.bicep", "./output/main.json");'],
    sourceFile: "Operations/BicepOperations.cs",
  },
  {
    group: "Cloudflare",
    name: "Cloudflare.UseCredentials",
    summary: "Passes explicit Cloudflare credentials to every later Cloudflare step.",
    desc: 'Uses the given API token (and account ID) for every Cloudflare step registered <strong>after</strong> this call, instead of <code>$CLOUDFLARE_API_TOKEN</code> and <code>$CLOUDFLARE_ACCOUNT_ID</code> from the environment. Not a step; call it at evaluation. Signature: <code>UseCredentials(string apiToken, string? accountId = null)</code>. The values reach each command as per-command environment variables (by name, never on the command line) and are registered for redaction. <code>EnsureAuthenticated</code> neither prompts nor reads the environment for values given here. When <code>accountId</code> is null, <code>$CLOUDFLARE_ACCOUNT_ID</code> is used as before. Without this call nothing changes. Pair it with <a href="/providers/globals#secrets"><code>Secrets.EnvFile</code></a> so the token is never exported to the whole build.',
    examples: [
      'var cf = Secrets.EnvFile(".env.secrets", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID");\nCloudflare.UseCredentials(cf["CLOUDFLARE_API_TOKEN"], cf["CLOUDFLARE_ACCOUNT_ID"]);\nCloudflare.PagesDeploy(Directory("./dist"), "my-site");',
    ],
    sourceFile: "Operations/CloudflareOperations.cs",
  },
  {
    group: "Cloudflare",
    name: "Cloudflare.EnsureAuthenticated",
    summary: "Verifies the Cloudflare API token.",
    desc: "Verify the Cloudflare API token with Cloudflare's token verification endpoint. Prompts interactively if environment variables are not set (not when <code>Cloudflare.UseCredentials</code> was called). See [authentication](/providers/cloudflare#authentication) for setup.",
    examples: ["Cloudflare.EnsureAuthenticated();"],
    sourceFile: "Operations/CloudflareOperations.cs",
  },
  {
    group: "Cloudflare",
    name: "Cloudflare.EnsurePagesProject",
    summary: "Verifies that the credentials can read a Pages project.",
    desc: 'Verify that the current Cloudflare credentials can read a specific Pages project. It only checks; it never creates anything and fails if the project does not exist. <code>PagesDeploy()</code> registers this check automatically before deploying, so call it yourself only to fail early. To create a project use <a href="/providers/cloudflare#pagescreateproject"><code>PagesCreateProject</code></a>.',
    examples: ['Cloudflare.EnsurePagesProject("my-site");'],
    sourceFile: "Operations/CloudflareOperations.cs",
  },
  {
    group: "Cloudflare",
    name: "Cloudflare.PagesDeploy",
    summary: "Deploys a directory to Cloudflare Pages.",
    desc: "Deploy a directory to Cloudflare Pages. The directory should be the build output folder. Automatically verifies Pages project access before running wrangler deploy.",
    examples: [
      'var frontend = Directory("./frontend");',
      'Cloudflare.PagesDeploy(frontend / "dist", "my-site");',
      'Cloudflare.PagesDeploy(frontend / "build", o => o\n  .WithProjectName("my-site")\n  .WithBranch("main"));',
    ],
    sourceFile: "Operations/CloudflareOperations.cs",
  },
  {
    group: "Cloudflare",
    name: "Cloudflare.PagesListProjects",
    summary: "Lists the Cloudflare Pages projects.",
    desc: "List all Cloudflare Pages projects.",
    examples: ["Cloudflare.PagesListProjects();"],
    sourceFile: "Operations/CloudflareOperations.cs",
  },
  {
    group: "Cloudflare",
    name: "Cloudflare.PagesCreateProject",
    summary: "Creates a Cloudflare Pages project.",
    desc: 'Create a new Cloudflare Pages project. Use it for first-time setup; <code>PagesDeploy()</code> does not create the project. To only verify that credentials can read an existing project, use <a href="/providers/cloudflare#ensurepagesproject"><code>EnsurePagesProject</code></a>.',
    examples: ['Cloudflare.PagesCreateProject("my-site");', 'Cloudflare.PagesCreateProject("my-site", "develop");'],
    sourceFile: "Operations/CloudflareOperations.cs",
  },
  {
    group: "Cloudflare",
    name: "Cloudflare.PagesListDeployments",
    summary: "Lists the deployments of a Pages project.",
    desc: "List deployments for a Cloudflare Pages project.",
    examples: [
      'Cloudflare.PagesListDeployments("my-site");',
      "Cloudflare.PagesListDeployments(); // Uses CLOUDFLARE_PROJECT_NAME env var",
    ],
    sourceFile: "Operations/CloudflareOperations.cs",
  },
  {
    group: "Cloudflare",
    name: "Cloudflare.PurgeCache",
    summary: "Purges the entire cache of a Cloudflare zone.",
    desc: "Purge the entire Cloudflare cache for a zone. Accepts either a Zone ID or domain name (domain is resolved automatically). Useful after deployments to ensure visitors see the latest content.",
    examples: [
      'Cloudflare.PurgeCache("example.com"); // Resolves domain to Zone ID',
      'Cloudflare.PurgeCache("zone-id-123"); // Direct Zone ID',
      "Cloudflare.PurgeCache(); // Uses CLOUDFLARE_ZONE_ID env var",
    ],
    sourceFile: "Operations/CloudflareOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.DeployZip",
    summary: "Deploys a zip file to an Azure Functions app.",
    desc: 'Deploy a function app with zip deploy. The app must already exist. <strong>Default:</strong> <code>az functionapp deployment source config-zip --name N [--resource-group RG] --src ZIP [--slot S] [--timeout &lt;seconds&gt;] --output none</code>, which supports every plan, including dedicated and Premium, Linux Consumption (storage upload plus <code>WEBSITE_RUN_FROM_PACKAGE</code>) and Flex. <strong>Opt-in OneDeploy:</strong> <code>WithOneDeploy()</code> switches to <code>az functionapp deploy --src-path ZIP --type zip [--slot S] --restart false|true --async false|true [--timeout &lt;ms&gt;]</code>. That command is preview and posts to <code>/api/publish</code>; it fits dedicated, Premium and Flex plans and is not guaranteed on Linux Consumption. Options: <code>WithDeploymentSlot</code> (<code>--slot</code>), <code>WithTimeout(TimeSpan)</code> (both paths, default 20 minutes), <code>WithOneDeploy()</code>, and, <strong>OneDeploy only</strong>, <code>WithRestart()</code> (<code>--restart true</code>; the default is false because OneDeploy restarts by default) and <code>WithNoWait()</code> (<code>--async true</code>). <strong>Behavior change:</strong> <code>WithRestart()</code> and <code>WithNoWait()</code> without <code>WithOneDeploy()</code> throw. Transient 5xx and connection errors are retried 3 times on both paths; after a timeout only OneDeploy checks <code>az functionapp log deployment show</code>, a timed-out config-zip fails. Compare <a href="/providers/appservice#deployzip"><code>AppService.DeployZip</code></a>, which always uses OneDeploy (<code>az webapp deploy</code>); Functions defaults to config-zip for plan compatibility.',
    examples: [
      'Functions.DeployZip("my-func", "./publish.zip");',
      'Functions.DeployZip(app, "out/func.zip", rg, o => o.WithDeploymentSlot("release").WithTimeout(TimeSpan.FromMinutes(30)));',
      '// OneDeploy (preview) with restart\nFunctions.DeployZip(app, "out/func.zip", rg, o => o.WithOneDeploy().WithRestart());',
    ],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.Publish",
    summary: "Publishes a function app with Azure Functions Core Tools.",
    desc: "Publish using Azure Functions Core Tools (<code>func azure functionapp publish</code>). The <code>func</code> CLI must be available. AppService has no equivalent; use <code>AppService.DeployFolder</code> there.",
    examples: [
      'Functions.Publish("my-func");',
      'Functions.Publish("my-func", "./src/MyFunc", o => o\n  .WithDeploymentSlot("staging")\n  .WithConfiguration("Release"));',
    ],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.DeployWithSwap",
    summary: "Deploys to a slot, then swaps it into production.",
    desc: 'Deploy to a slot then swap to production (zero-downtime). Same name as <a href="/providers/appservice#deploywithswap"><code>AppService.DeployWithSwap</code></a>: Functions uses config-zip (<code>az functionapp deployment source config-zip</code>) for plan compatibility, AppService uses OneDeploy (<code>az webapp deploy</code>). Uses config-zip for the deploy step.',
    examples: [
      'Functions.DeployWithSwap("my-func", "./publish.zip");',
      'Functions.DeployWithSwap("my-func", "./publish.zip", "staging", "my-rg");',
    ],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.SwapSlots",
    summary: "Swaps two deployment slots of a function app.",
    desc: 'Swap deployment slots. Returns a <code>CommandStep</code> (chain <code>.WithTimeout(...)</code>). The default timeout is 30 minutes, or <code>Ando.CommandTimeout</code> when that is longer; an explicit <code>.WithTimeout</code> always wins. Same name as <a href="/providers/appservice#swapslots"><code>AppService.SwapSlots</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).',
    examples: [
      'Functions.SwapSlots("my-func", "staging");',
      'Functions.SwapSlots("my-func", "staging", "my-rg", "production");',
    ],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.Restart",
    summary: "Restarts a function app.",
    desc: 'Restart a function app. Returns a <code>CommandStep</code>. Same name as <a href="/providers/appservice#restart"><code>AppService.Restart</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).',
    examples: ['Functions.Restart("my-func");', 'Functions.Restart("my-func", "my-rg", "staging");'],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.Show",
    summary: "Returns the function app's details as JSON.",
    desc: "Reads the function app's (or slot's) <code>az functionapp show</code> JSON. Returns a <code>CommandStep</code>; the output is quiet. Read fields at execution time with <code>Json(path)</code>. Signature: <code>Show(name, rg = null, slot = null)</code>. Same name as <a href=\"/providers/appservice#show\"><code>AppService.Show</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).",
    examples: [
      'var show = Functions.Show("my-func", "my-rg", "release");\nAndo.Require(() => show.Json("state") == "Running", "Slot is not running");',
    ],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.Start",
    summary: "Starts a function app.",
    desc: 'Start a function app. Returns a <code>CommandStep</code>. Same name as <a href="/providers/appservice#start"><code>AppService.Start</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).',
    examples: ['Functions.Start("my-func");', 'Functions.Start("my-func", slot: "staging");'],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.Stop",
    summary: "Stops a function app.",
    desc: 'Stop a function app. Returns a <code>CommandStep</code>. Same name as <a href="/providers/appservice#stop"><code>AppService.Stop</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).',
    examples: ['Functions.Stop("my-func");', 'Functions.Stop("my-func", "my-rg", "release");'],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.GetHostName",
    summary: "Returns the default host name of a function app or slot.",
    desc: "Reads the app's (or slot's) default host name with <code>az functionapp show --query defaultHostName -o tsv</code>. Returns a <code>CommandStep</code>. Signature: <code>GetHostName(name, rg = null, slot = null)</code>. Same name as <a href=\"/providers/appservice#gethostname\"><code>AppService.GetHostName</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).",
    examples: [
      'var h = Functions.GetHostName(app, rg, "release");\nHttp.WaitForHealthy(() => $"https://{h.Value}/api/health");',
    ],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.AccessRestrictions",
    summary: "Returns the access restrictions of a function app or slot as JSON.",
    desc: "Reads the app's (or slot's) access restrictions (<code>az functionapp config access-restriction show</code>). Returns a quiet <code>CommandStep</code> with JSON. Signature: <code>AccessRestrictions(name, rg = null, slot = null)</code>. Same name as <a href=\"/providers/appservice#accessrestrictions\"><code>AppService.AccessRestrictions</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).",
    examples: [
      'var rules = Functions.AccessRestrictions("my-func", "my-rg", "release");\nAndo.When(() => rules.Json("ipSecurityRestrictionsDefaultAction") == "Deny", () => Log.Info("restricted"));',
    ],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.TemporaryAccessRule",
    summary: "Adds an IP allow rule and removes it again when the block ends.",
    desc: 'Adds an Allow access rule for one IPv4 address to the function app or slot and removes it again when the enclosing block (or the run) ends, whatever happened. The removal is a finally step (<code>Functions.RemoveAccessRule</code>), followed by a check that the rule is gone. A rule with the same name is replaced. Without <code>ip</code>, uses this machine\'s public IPv4; a bare address gets <code>/32</code>. Signature: <code>TemporaryAccessRule(name, resourceGroup, slot = null, ruleName = "ando-deploy", ip = null, priority = 50)</code>. Call it directly in the <code>Ando.Block</code> that needs it: inside <code>Ando.When</code> or <code>Ando.Defer</code> the rule is removed when that body ends. Same name as <a href="/providers/appservice#temporaryaccessrule"><code>AppService.TemporaryAccessRule</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).',
    examples: [
      'Ando.Block("deploy", () =>\n{\n  Functions.TemporaryAccessRule("my-func", "my-rg", "release", "deploy-gate");\n  Functions.DeployZip("my-func", "out/func.zip", "my-rg", o => o.WithDeploymentSlot("release"));\n});',
    ],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.ListSlots",
    summary: "Lists the deployment slots of a function app.",
    desc: 'List deployment slots for a function app. Signature: <code>ListSlots(name, rg = null)</code>. Same name as <a href="/providers/appservice#listslots"><code>AppService.ListSlots</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).',
    examples: ['Functions.ListSlots("my-func");', 'Functions.ListSlots("my-func", "my-rg");'],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.CreateSlot",
    summary: "Creates a deployment slot for a function app.",
    desc: 'Create a deployment slot, optionally cloning configuration from another slot. Signature: <code>CreateSlot(name, slot, rg = null, configurationSource = null)</code>. Same name as <a href="/providers/appservice#createslot"><code>AppService.CreateSlot</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).',
    examples: [
      'Functions.CreateSlot("my-func", "staging");',
      'Functions.CreateSlot("my-func", "staging", "my-rg", "production");',
    ],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Functions",
    name: "Functions.DeleteSlot",
    summary: "Deletes a deployment slot of a function app.",
    desc: 'Delete a deployment slot. Signature: <code>DeleteSlot(name, slot, rg = null)</code>. Same name as <a href="/providers/appservice#deleteslot"><code>AppService.DeleteSlot</code></a>: same behavior, only the az subcommand differs (<code>az functionapp</code> here, <code>az webapp</code> there).',
    examples: ['Functions.DeleteSlot("my-func", "staging");', 'Functions.DeleteSlot("my-func", "staging", "my-rg");'],
    sourceFile: "Operations/FunctionsOperations.cs",
  },
  {
    group: "Archive",
    name: "Archive.Zip",
    summary: "Creates a byte-identical zip of a directory.",
    desc: "Creates a deterministic zip of a directory. Signature: <code>Zip(string sourceDir, string zipPath, Action&lt;ArchiveOptions&gt;? configure = null)</code>. Options: <code>WithTimestamp(long unixSeconds)</code> (default 315532800, 1980-01-01 UTC; <code>Zip</code> rejects earlier values and stores 2-second resolution) and <code>WithCompressionLevel(int 1..9)</code> (default 6). Use <code>Git.CommitTime</code> as the timestamp to tie the archive to the commit. The output is byte-identical for the same source tree and the same image: entries are sorted by path (<code>LC_ALL=C</code>) with directory entries included and no <code>./</code> prefix, every modification time is set to the timestamp, directories get mode 755, and files get 755 when any execute bit is set, else 644. Zip uses <code>zip -X</code> (no extra fields, no uid/gid); tar uses <code>--format=gnu --sort=name</code> with owner and group 0:0 numeric, then <code>gzip -n</code>. Symlinks, special files and file names containing a newline are rejected, and the output may not sit inside the source directory. The source tree is never modified (it is staged in a temporary copy). <code>zip</code>, <code>tar</code> and <code>gzip</code> are installed with apt if missing (Debian and Ubuntu images). Identity holds for the same zip and gzip builds, that is, the same image. Returns a <code>CommandStep</code> whose <code>Value</code> is the SHA-256 (hex) of the archive. Runs in the container. Names with dashes, spaces, quotes and backslashes are safe; names with a newline are rejected. Symlinks and special files fail with a clear message that lists up to 5. The zip path must end in <code>.zip</code>. The output may not equal the source or sit inside it (checked on resolved paths). Hardlinks are dereferenced, so the bytes equal those of a copied tree.",
    examples: [
      'Archive.Zip("artifacts/web", "artifacts/web.zip", o => o.WithTimestamp(Git.CommitTime));',
      'var sha = Archive.Zip("publish", "out/func.zip");\nAndo.Report("func.zip sha256", () => sha.Value);',
    ],
    sourceFile: "Operations/ArchiveOperations.cs",
  },
  {
    group: "Archive",
    name: "Archive.TarGz",
    summary: "Creates a byte-identical tar.gz of a directory.",
    desc: "Creates a deterministic <code>.tar.gz</code> of a directory. Signature: <code>TarGz(string sourceDir, string tarGzPath, Action&lt;ArchiveOptions&gt;? configure = null)</code>. Options: <code>WithTimestamp(long unixSeconds)</code> (default 315532800, 1980-01-01 UTC; the timestamp is applied to every entry) and <code>WithCompressionLevel(int 1..9)</code> (default 6). Use <code>Git.CommitTime</code> as the timestamp to tie the archive to the commit. The output is byte-identical for the same source tree and the same image: entries are sorted by path (<code>LC_ALL=C</code>) with directory entries included and no <code>./</code> prefix, every modification time is set to the timestamp, directories get mode 755, and files get 755 when any execute bit is set, else 644. Zip uses <code>zip -X</code> (no extra fields, no uid/gid); tar uses <code>--format=gnu --sort=name</code> with owner and group 0:0 numeric, then <code>gzip -n</code>. Symlinks, special files and file names containing a newline are rejected, and the output may not sit inside the source directory. The source tree is never modified (it is staged in a temporary copy). <code>zip</code>, <code>tar</code> and <code>gzip</code> are installed with apt if missing (Debian and Ubuntu images). Identity holds for the same zip and gzip builds, that is, the same image. Returns a <code>CommandStep</code> whose <code>Value</code> is the SHA-256 (hex) of the archive. Runs in the container. Names with dashes, spaces, quotes and backslashes are safe; names with a newline are rejected. Symlinks and special files fail with a clear message that lists up to 5. The output may not equal the source or sit inside it (checked on resolved paths). Hardlinks are dereferenced, so the bytes equal those of a copied tree.",
    examples: [
      'Archive.TarGz("artifacts/app", "artifacts/app.tar.gz", o => o.WithTimestamp(Git.CommitTime).WithCompressionLevel(9));',
    ],
    sourceFile: "Operations/ArchiveOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.DeployZip",
    summary: "Deploys a zip file to an App Service web app.",
    desc: 'Deploy an app service using zip deploy. Same name as <a href=\"/providers/functions#deployzip\"><code>Functions.DeployZip</code></a>: AppService always uses OneDeploy (<code>az webapp deploy</code>); Functions defaults to config-zip for plan compatibility and offers OneDeploy with <code>WithOneDeploy()</code>.',
    examples: [
      'AppService.DeployZip("my-app", "./publish.zip");',
      'AppService.DeployZip("my-app", "./publish.zip", "my-rg", o => o\n  .WithDeploymentSlot("staging"));',
    ],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.DeployFolder",
    summary: "Zips a published folder and deploys it to an App Service web app.",
    desc: "Zip a published folder (contents at the archive root) and deploy it with zip deploy. Use when you have a publish directory rather than a pre-built zip. Supports <code>WithDeploymentSlot</code>. Passes <code>--restart false</code> unless <code>WithRestart()</code> is set (then <code>--restart true</code>) and waits for the deployment unless <code>WithNoWait()</code> is set. Deploys use <code>az webapp deploy --type zip</code>. Installs <code>zip</code> with apt in the container if missing; for reproducible builds zip at build time and use <code>DeployZip</code>.",
    examples: [
      'AppService.DeployFolder("my-app", "dist/api");',
      'AppService.DeployFolder("my-app", "dist/api", "my-rg", o => o\n  .WithDeploymentSlot("release"));',
    ],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.DeployWithSwap",
    summary: "Deploys to a slot, then swaps it into production.",
    desc: 'Deploy to a slot then swap to production (zero-downtime). Same name as <a href=\"/providers/functions#deploywithswap\"><code>Functions.DeployWithSwap</code></a>: AppService uses OneDeploy (<code>az webapp deploy</code>), Functions uses config-zip (<code>az functionapp deployment source config-zip</code>) for plan compatibility.',
    examples: [
      'AppService.DeployWithSwap("my-app", "./publish.zip");',
      'AppService.DeployWithSwap("my-app", "./publish.zip", "staging", "my-rg");',
    ],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.SwapSlots",
    summary: "Swaps two deployment slots of a web app.",
    desc: 'Swap deployment slots. Returns a <code>CommandStep</code> (chain <code>.WithTimeout(...)</code>). The default timeout is 30 minutes, or <code>Ando.CommandTimeout</code> when that is longer; an explicit <code>.WithTimeout</code> always wins. Same name as <a href=\"/providers/functions#swapslots\"><code>Functions.SwapSlots</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).',
    examples: [
      'AppService.SwapSlots("my-app", "staging");',
      'AppService.SwapSlots("my-app", "staging", "my-rg", "production");',
      'AppService.SwapSlots("my-app", "staging", "my-rg").WithTimeout(TimeSpan.FromMinutes(45));',
    ],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.CreateSlot",
    summary: "Creates a deployment slot for a web app.",
    desc: 'Create a new deployment slot. Same name as <a href="/providers/functions#createslot"><code>Functions.CreateSlot</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).',
    examples: [
      'AppService.CreateSlot("my-app", "staging");',
      'AppService.CreateSlot("my-app", "staging", "my-rg", "production");',
    ],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.DeleteSlot",
    summary: "Deletes a deployment slot of a web app.",
    desc: 'Delete a deployment slot. Same name as <a href="/providers/functions#deleteslot"><code>Functions.DeleteSlot</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).',
    examples: ['AppService.DeleteSlot("my-app", "staging");', 'AppService.DeleteSlot("my-app", "staging", "my-rg");'],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.ListSlots",
    summary: "Lists the deployment slots of a web app.",
    desc: 'List deployment slots for an app service. Same name as <a href="/providers/functions#listslots"><code>Functions.ListSlots</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).',
    examples: ['AppService.ListSlots("my-app");', 'AppService.ListSlots("my-app", "my-rg");'],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.Restart",
    summary: "Restarts a web app.",
    desc: 'Restart an app service. Returns a <code>CommandStep</code>. Same name as <a href=\"/providers/functions#restart\"><code>Functions.Restart</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).',
    examples: ['AppService.Restart("my-app");', 'AppService.Restart("my-app", "my-rg", "staging");'],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.Start",
    summary: "Starts a web app.",
    desc: 'Start an app service. Returns a <code>CommandStep</code>. Same name as <a href=\"/providers/functions#start\"><code>Functions.Start</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).',
    examples: ['AppService.Start("my-app");', 'AppService.Start("my-app", slot: "staging");'],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.Stop",
    summary: "Stops a web app.",
    desc: 'Stop an app service. Returns a <code>CommandStep</code>. Same name as <a href=\"/providers/functions#stop\"><code>Functions.Stop</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).',
    examples: ['AppService.Stop("my-app");', 'AppService.Stop("my-app", slot: "staging");'],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.Show",
    summary: "Returns the web app's details as JSON.",
    desc: "Reads the app's (or slot's) <code>az webapp show</code> JSON. Returns a <code>CommandStep</code>; the output is quiet. Read fields at execution time with <code>Json(path)</code>. Same name as <a href=\"/providers/functions#show\"><code>Functions.Show</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).",
    examples: [
      'var show = AppService.Show("my-app", "my-rg", "release");\nAndo.Require(() => show.Json("state") == "Running", "Slot is not running");',
    ],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.GetHostName",
    summary: "Returns the default host name of a web app or slot.",
    desc: "Reads the app's (or slot's) default host name, for example <code>myapp-release.azurewebsites.net</code>. Returns a <code>CommandStep</code>. Same name as <a href=\"/providers/functions#gethostname\"><code>Functions.GetHostName</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).",
    examples: [
      'var host = AppService.GetHostName("my-app", "my-rg", "release");\nHttp.WaitForHealthy(() => $"https://{host.Value}/healthz");',
    ],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.AccessRestrictions",
    summary: "Returns the access restrictions of a web app or slot as JSON.",
    desc: "Reads the app's (or slot's) access restrictions (<code>az webapp config access-restriction show</code>). Returns a quiet <code>CommandStep</code> with JSON. Same name as <a href=\"/providers/functions#accessrestrictions\"><code>Functions.AccessRestrictions</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).",
    examples: [
      'var rules = AppService.AccessRestrictions("my-app", "my-rg", "release");\nAndo.When(() => rules.Json("ipSecurityRestrictionsDefaultAction") == "Deny", () => Log.Info("restricted"));',
    ],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "AppService",
    name: "AppService.TemporaryAccessRule",
    summary: "Adds an IP allow rule and removes it again when the block ends.",
    desc: 'Adds an Allow access rule for one IPv4 address to the app or slot and removes it again when the enclosing block (or the run) ends, whatever happened. The removal is a finally step, followed by a check that the rule is gone. A rule with the same name is replaced. Without <code>ip</code>, uses this machine\'s public IPv4; a bare address gets <code>/32</code>. Signature: <code>TemporaryAccessRule(appName, resourceGroup, slot = null, ruleName = "ando-deploy", ip = null, priority = 50)</code>. Call it directly in the <code>Ando.Block</code> that needs it: inside <code>Ando.When</code> or <code>Ando.Defer</code> the rule is removed when that body ends. Same name as <a href="/providers/functions#temporaryaccessrule"><code>Functions.TemporaryAccessRule</code></a>: same behavior, only the az subcommand differs (<code>az webapp</code> here, <code>az functionapp</code> there).',
    examples: [
      'Ando.Block("deploy", () =>\n{\n  AppService.TemporaryAccessRule("my-app", "my-rg", "release", "deploy-gate");\n  AppService.DeployFolder("my-app", "dist/api", "my-rg", o => o.WithDeploymentSlot("release"));\n});',
    ],
    sourceFile: "Operations/AppServiceOperations.cs",
  },
  {
    group: "Http",
    name: "Http.WaitForHealthy",
    summary: "Polls URLs until they report healthy.",
    desc: "Poll a URL until it returns the expected status code (default 200) or the timeout elapses. Runs in-process on the build host, so it needs no curl in the image. Use it to gate a deploy on a health check, for example before swapping a slot into production. Overloads take a <code>string</code>, an <code>IEnumerable&lt;string&gt;</code> (every URL must pass), a <code>Func&lt;string&gt;</code> or a <code>Func&lt;IEnumerable&lt;string&gt;&gt;</code> (computed at execution time). Extra options: <code>ConsecutiveSuccesses(n)</code> needs n passing checks in a row (a failure resets the count), <code>MinGapSeconds(s)</code> waits at least s seconds between counted passes, and <code>ExpectJson(path, expected)</code> requires a dotted-path value in the JSON body. <code>ExpectJson</code> applies to every URL of the call. Response expectations (on <code>HttpHealthCheckOptions</code> and, for <code>Get</code>, on <code>HttpGetOptions</code>): <code>ExpectContentType(prefix)</code> (case-insensitive prefix of the <code>Content-Type</code>), <code>ExpectBodyContains(text)</code> (ordinal) and <code>ExpectBodyMatches(regex)</code> (.NET regex syntax, 2 second timeout). On a mismatch <code>Http.Get</code> fails the step (<code>Value</code> still holds the body) and <code>WaitForHealthy</code> treats it as a failed check whose message shows the content type and the first 200 characters of the body.",
    examples: [
      'Http.WaitForHealthy(() => $"https://{host.Value}/healthz", o => o\n  .ConsecutiveSuccesses(3)\n  .MinGapSeconds(10)\n  .ExpectJson("version", "1.4.0"));',
      'Http.WaitForHealthy(new[] { "https://a.example.com/healthz", "https://a.example.com/healthz/db" });',
      'Http.WaitForHealthy("https://app.example.com/healthz");',
      'Http.WaitForHealthy("https://app.example.com/healthz/db", o => o\n  .WithTimeoutSeconds(300)\n  .WithIntervalSeconds(5));',
    ],
    sourceFile: "Operations/HttpOperations.cs",
  },
  {
    group: "Http",
    name: "Http.Get",
    summary: "Sends a GET request and returns the body and status code.",
    desc: "Sends a GET request (from the build host) and keeps the response. Returns a <code>StepOutput</code>: <code>Value</code> is the body and <code>StatusCode</code> the status code. Fails on a non-2xx status unless <code>allowAnyStatus</code> is true. Signatures: <code>Get(string url, bool allowAnyStatus = false)</code>, <code>Get(Func&lt;string&gt; url, bool allowAnyStatus = false)</code>, and the option overloads <code>Get(string url, Action&lt;HttpGetOptions&gt; configure)</code> and <code>Get(Func&lt;string&gt; url, Action&lt;HttpGetOptions&gt; configure)</code>. <code>HttpGetOptions</code> has <code>AllowAnyStatus()</code> and the response expectations. Response expectations (on <code>HttpHealthCheckOptions</code> and, for <code>Get</code>, on <code>HttpGetOptions</code>): <code>ExpectContentType(prefix)</code> (case-insensitive prefix of the <code>Content-Type</code>), <code>ExpectBodyContains(text)</code> (ordinal) and <code>ExpectBodyMatches(regex)</code> (.NET regex syntax, 2 second timeout). On a mismatch <code>Http.Get</code> fails the step (<code>Value</code> still holds the body) and <code>WaitForHealthy</code> treats it as a failed check whose message shows the content type and the first 200 characters of the body.",
    examples: [
      'var health = Http.Get("https://eu.example.com/healthz");\nAndo.Report("eu.healthz", health);',
      'var probe = Http.Get(() => $"https://{host.Value}/healthz", allowAnyStatus: true);\nAndo.Require(() => probe.StatusCode < 500, "Server error");',
      'Http.Get("https://x/", o => o.ExpectContentType("text/html").ExpectBodyContains("<title>"));',
      'Http.Get("https://x/version", o => o.AllowAnyStatus().ExpectBodyMatches(@"^\\d+\\.\\d+\\.\\d+$"));',
    ],
    sourceFile: "Operations/HttpOperations.cs",
  },
  {
    group: "Http",
    name: "Http.PublicIpV4",
    summary: "Returns this machine's public IPv4 address.",
    desc: "Looks up this machine's public IPv4 address (as seen by public services). Returns a <code>StepOutput</code> whose <code>Value</code> is the address.",
    examples: ['var ip = Http.PublicIpV4();\nAndo.Report("buildIp", ip);'],
    sourceFile: "Operations/HttpOperations.cs",
  },
  {
    group: "Nuget",
    name: "Nuget.EnsureAuthenticated",
    summary: "Ensures a NuGet API key is available for publishing.",
    desc: "Ensures NuGet API key is available for publishing. Prompts interactively if `NUGET_API_KEY` environment variable is not set. Call before Push.",
    examples: ['var app = Dotnet.Project("./src/MyLib/MyLib.csproj");\nNuget.EnsureAuthenticated();\nNuget.Push(app);'],
    sourceFile: "Operations/NugetOperations.cs",
  },
  {
    group: "Nuget",
    name: "Nuget.Pack",
    summary: "Creates a NuGet package from a project.",
    desc: "Create a NuGet package from a project. **Defaults:** Release config, output to `bin/Release`. ANDO adds `-p:SourceRevisionId=<full commit>` (the container has no .git; nothing outside a git repository) unless you call `WithSourceRevision(sha)`, `WithoutSourceRevision()` or `SkipBuild()`. The global property overrides a project-level `<SourceRevisionId>` unless `WithoutSourceRevision()` is used.",
    examples: [
      'var app = Dotnet.Project("./src/MyLib/MyLib.csproj");\nNuget.Pack(app);',
      'Nuget.Pack(app, o => o.WithVersion("1.0.0"));',
      "// Adds -p:SourceRevisionId=<sha> explicitly\nNuget.Pack(app, o => o.WithSourceRevision(Git.Commit));",
    ],
    sourceFile: "Operations/NugetOperations.cs",
  },
  {
    group: "Nuget",
    name: "Nuget.Push",
    summary: "Pushes NuGet packages to a feed.",
    desc: "Push packages to a feed. Pass a ProjectRef to push from `bin/Release/*.nupkg`, or a path/glob. **Defaults:** NuGet.org. Use <code>SkipDuplicates()</code> to avoid failure if version already exists (shows warning instead).",
    examples: [
      'var app = Dotnet.Project("./src/MyLib/MyLib.csproj");\nNuget.Pack(app);\nNuget.EnsureAuthenticated();\nNuget.Push(app, o => o.SkipDuplicates());',
      'Nuget.Push("./packages/MyLib.1.0.0.nupkg");',
    ],
    sourceFile: "Operations/NugetOperations.cs",
  },
  // Git operations - ALL run on HOST (not in container)
  {
    group: "Files",
    name: "Files.Copy",
    summary: "Copies a file or directory inside the build container.",
    desc: 'Copies a file or directory in the build container (a step; relative paths are relative to <code>/workspace</code>). Signature: <code>Copy(string source, string destination, bool optional = false)</code>. <strong>File source:</strong> copied to the destination path (overwritten if it exists); if the destination ends with <code>/</code> or is an existing directory, the file goes into that directory under its own name; otherwise the destination is the target path. <strong>Directory source:</strong> its contents are copied into the destination, like <code>cp -a src/. dst/</code>: the destination is created if missing, existing contents merge, same-named files are overwritten, and the source directory name is not added (copying <code>a</code> to <code>b</code> gives <code>b/x</code>, not <code>b/a/x</code>). Missing parent directories are created. <code>cp -a</code> preserves modes, times and symlinks. A missing source fails the step ("source not found"); with <code>optional: true</code> it is skipped with an info log. To copy between host and container, use <a href="/providers/ando#copytocontainer"><code>Ando.CopyToContainer</code></a> and <a href="/providers/ando#copyartifactstohost"><code>Ando.CopyArtifactsToHost</code></a>.',
    examples: [
      'Files.Copy("config/prod.json", "artifacts/web/config.json");',
      'Files.Copy("public", "artifacts/web", optional: true);',
    ],
    sourceFile: "Operations/FilesOperations.cs",
  },
  {
    group: "Git",
    name: "Git.Install",
    summary: "Installs git in the build container when it is missing.",
    desc: 'Installs git in the <strong>build container</strong> (unlike the other Git operations, which run on the host). Skips with an info log when <code>git</code> is already on PATH; otherwise runs <code>apt-get update &amp;&amp; apt-get install -y --no-install-recommends git ca-certificates</code> (apt) or <code>apk add --no-cache git</code> (apk), fails with an "unsupported image" message when neither exists, and logs <code>git --version</code>. Use it before commands in the container that need git, such as tests that create git repositories.',
    examples: ["Git.Install();"],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.Tag",
    summary: "Creates a git tag.",
    desc: "Creates a git tag. By default creates annotated tags. <strong>Runs on host</strong> (not in container). <code>WithMessage</code> takes a string or a <code>Func&lt;string&gt;</code>; the function is evaluated when the <code>Git.Tag</code> step runs, so the message can read <code>StepOutput</code> values produced by earlier steps.",
    examples: [
      'Git.Tag("v1.0.0");',
      'Git.Tag("v1.0.0", o => o.WithMessage("Release notes here"));',
      'Git.Tag("v1.0.0", o => o.WithMessage(() => $"v1.0.0\\n\\nsha256: {hash.Value}")); // resolved when the step runs',
      'Git.Tag("v1.0.0", o => o.AsLightweight()); // Lightweight tag',
    ],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.Push",
    summary: "Pushes the current branch to the remote.",
    desc: 'Pushes the current branch to the remote repository; it does not push tags (use <a href="/providers/git#pushtags"><code>Git.PushTags</code></a> for that). <strong>Runs on host</strong> (not in container).',
    examples: ["Git.Push();", 'Git.Push(o => o.ToRemote("upstream"));', "Git.Push(o => o.WithUpstream()); // -u flag"],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.PushTags",
    summary: "Pushes tags to the remote, skipping existing ones.",
    desc: 'Pushes tags (not the branch; use <a href="/providers/git#push"><code>Git.Push</code></a> for the current branch) to the remote repository, skipping tags that already exist on the remote. Tags are pushed individually for safety. <strong>Runs on host</strong> (not in container).',
    examples: ["Git.PushTags();", 'Git.PushTags("upstream");'],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.PushTag",
    summary: "Pushes one tag to the remote.",
    desc: 'Pushes only <code>refs/tags/&lt;tagName&gt;</code> to the remote. Signature: <code>PushTag(string tagName, string remote = "origin")</code>. Fails when the tag does not exist locally. Other local tags are not pushed (unlike <a href="/providers/git#pushtags"><code>Git.PushTags</code></a>, which stays unchanged). The step context is the tag name. <strong>Runs on host</strong> (not in container).',
    examples: ['Git.Tag($"v{version}");\nGit.PushTag($"v{version}");'],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.RemoteTags",
    summary: "Lists the tags on a remote as a step.",
    desc: 'Lists remote tags with <code>git ls-remote --tags --refs &lt;remote&gt; refs/tags/&lt;pattern&gt;</code>. Signature: <code>RemoteTags(string pattern = "*", string remote = "origin")</code>. A <strong>step</strong> that <strong>runs on the host</strong>. Returns a <code>CommandStep</code> whose <code>Value</code> is the newline-separated tag names without <code>refs/tags/</code>, empty when none match. The step context is the pattern. Of the <code>CommandStep</code> fluent methods, <code>WithTimeout</code>, <code>WithEnv</code>, <code>Quiet</code> and <code>AllowFailure</code> are honored.',
    examples: ['var remote = Git.RemoteTags("v*");\nAndo.Defer(() => Log.Info(remote.Value));'],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.Commit",
    summary: "Returns the full SHA of the commit being built.",
    desc: '<strong>Evaluated when the script loads, on the host.</strong> It is not a step: it does not appear in <code>--dry-run</code> and runs before the container exists. Full SHA of the commit being built: HEAD, or the commit given with <code>ando run --ref</code>. Property (not a method). For a step that runs in order with the other steps, use <a href="/providers/git#revparse"><code>Git.RevParse</code></a>.',
    examples: ["var commit = Git.Commit;", 'Ando.WriteManifest(Root / "artifacts", "1.4.0", Git.Commit);'],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.ShortCommit",
    summary: "Returns the short SHA of the commit being built.",
    desc: '<strong>Evaluated when the script loads, on the host.</strong> It is not a step: it does not appear in <code>--dry-run</code> and runs before the container exists. Short SHA of the commit being built. Property (not a method). For a step that runs in order with the other steps, use <a href="/providers/git#revparse"><code>Git.RevParse</code></a> with <code>shortSha: true</code>.',
    examples: ['Log.Info($"Building {Git.ShortCommit}");'],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.CommitTime",
    summary: "Returns the commit time as unix seconds.",
    desc: "<strong>Evaluated when the script loads, on the host.</strong> It is not a step: it does not appear in <code>--dry-run</code> and runs before the container exists. The commit time of the commit being built (HEAD, or the commit given with <code>ando run --ref</code>) as a <code>long</code> of unix seconds. Cached; property (not a method). Use it as a reproducible timestamp, for example <code>Archive.Zip(.., o => o.WithTimestamp(Git.CommitTime))</code>.",
    examples: ['Archive.Zip("artifacts/web", "artifacts/web.zip", o => o.WithTimestamp(Git.CommitTime));'],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.RequireClean",
    summary: "Fails the build if the working tree has uncommitted changes.",
    desc: "Fails the build before any step runs if tracked files are modified, staged or deleted, or non-ignored untracked files exist, under the given paths (the whole repository if none). With <code>--ref</code> the build uses a clean checkout, so it always passes. <code>.ando/runs/</code> has its own <code>.gitignore</code> and never counts. <strong>Runs on host</strong> at evaluation time.",
    examples: ['Git.RequireClean("src", "web", "infra", "Directory.Build.props");'],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.ChangedSince",
    summary: "Returns true if files changed since a ref.",
    desc: '<strong>Evaluated when the script loads, on the host.</strong> It is not a step: it does not appear in <code>--dry-run</code> and runs before the container exists. Returns true if any file under the paths differs between <code>sinceRef</code> and the commit being built (committed changes only). Checks the whole repository when no paths are given. Step-based counterpart: <a href="/providers/git#changedfiles"><code>Git.ChangedFiles</code></a>.',
    examples: [
      'if (Git.ChangedSince(Git.LastTag("v*") ?? "HEAD~1", "src/Worker", "services/signing"))\n{\n  Log.Info("Worker changed");\n}',
    ],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.LastTag",
    summary: "Returns the most recent tag matching a pattern.",
    desc: '<strong>Evaluated when the script loads, on the host.</strong> It is not a step: it does not appear in <code>--dry-run</code> and runs before the container exists. Returns the most recent tag reachable from the commit being built that matches the glob pattern (default <code>*</code>), or <code>null</code> when there is none. Step-based counterpart: <a href="/providers/git#latesttag"><code>Git.LatestTag</code></a>.',
    examples: ['var last = Git.LastTag("v*");'],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.RevParse",
    summary: "Resolves a revision to a SHA as a step.",
    desc: 'Resolves a revision with <code>git rev-parse [--short] &lt;rev&gt;</code>. Signature: <code>RevParse(string rev = "HEAD", bool shortSha = false)</code>. A <strong>step</strong> that <strong>runs on the host</strong> in the source root (the <code>--ref</code> worktree when set), in order with the other steps. Returns a <code>CommandStep</code> whose <code>Value</code> is the trimmed SHA; read it at execution time (for example in <code>Ando.Defer</code>, <code>Ando.When</code> or a <code>Func&lt;string&gt;</code> overload). The eager counterparts are <a href="/providers/git#commit"><code>Git.Commit</code></a> and <a href="/providers/git#shortcommit"><code>Git.ShortCommit</code></a>, which are evaluated when the script loads. Of the <code>CommandStep</code> fluent methods, <code>WithTimeout</code>, <code>WithEnv</code>, <code>Quiet</code> and <code>AllowFailure</code> are honored. Do not use <code>InDirectory</code>: it resolves to a container path, but git runs on the host.',
    examples: ['var sha = Git.RevParse(shortSha: true);\nAndo.Report("commit", () => sha.Value);'],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.LatestTag",
    summary: "Finds the most recent matching tag as a step.",
    desc: 'Finds the most recent tag reachable from HEAD that matches a glob with <code>git describe --tags --abbrev=0 --match &lt;pattern&gt; HEAD</code>. Signature: <code>LatestTag(string pattern = "*")</code>. A <strong>step</strong> that <strong>runs on the host</strong> in the source root (the <code>--ref</code> worktree when set). Returns a <code>CommandStep</code> whose <code>Value</code> is the tag. If no tag matches, <code>Value</code> is empty and the build continues (the failure is allowed). The eager counterpart is <a href="/providers/git#lasttag"><code>Git.LastTag</code></a>, evaluated when the script loads. This step ignores all the <code>CommandStep</code> fluent methods (<code>WithTimeout</code>, <code>InDirectory</code>, <code>WithEnv</code>, <code>Quiet</code>, <code>AllowFailure</code>).',
    examples: ['var t = Git.LatestTag("v*");\nAndo.When(() => t.Value != "", () => Log.Info("A release tag exists"));'],
    sourceFile: "Operations/GitOperations.cs",
  },
  {
    group: "Git",
    name: "Git.ChangedFiles",
    summary: "Lists the files changed since a ref as a step.",
    desc: 'Lists files changed between a ref and HEAD with <code>git diff --name-only &lt;sinceRef&gt; HEAD -- &lt;paths&gt;</code>. Signatures: <code>ChangedFiles(string sinceRef, params string[] paths)</code> and <code>ChangedFiles(Func&lt;string&gt; sinceRef, params string[] paths)</code>; the <code>Func</code> overload resolves the ref when the step runs, so it can use <code>Value</code> of an earlier step (its step has no context in <code>--dry-run</code>, because the ref is not known yet). A <strong>step</strong> that <strong>runs on the host</strong> in the source root (the <code>--ref</code> worktree when set). Returns a <code>CommandStep</code> whose <code>Value</code> is a newline-separated list, empty when nothing changed. An unknown ref fails the step. No paths means the whole repository. The eager counterpart is <a href="/providers/git#changedsince"><code>Git.ChangedSince</code></a>, evaluated when the script loads. Of the <code>CommandStep</code> fluent methods, <code>WithTimeout</code>, <code>WithEnv</code>, <code>Quiet</code> and <code>AllowFailure</code> are honored. Do not use <code>InDirectory</code>: it resolves to a container path, but git runs on the host.',
    examples: [
      'var t = Git.LatestTag("v*");\nvar c = Git.ChangedFiles(() => t.Value, "src/Worker");\nAndo.When(() => c.Value != "", () => Log.Info("Worker changed"));',
    ],
    sourceFile: "Operations/GitOperations.cs",
  },
  // GitHub operations
  {
    group: "GitHub",
    name: "GitHub.CreatePr",
    summary: "Creates a GitHub pull request.",
    desc: "Creates a GitHub pull request using the gh CLI. Requires GitHub authentication via `GITHUB_TOKEN` env var or `gh auth login`.",
    examples: [
      'GitHub.CreatePr(o => o\n  .WithTitle("Add new feature")\n  .WithBody("Description here")\n  .WithBase("main"));',
      'GitHub.CreatePr(o => o.WithTitle("Fix bug").AsDraft());',
    ],
    sourceFile: "Operations/GitHubOperations.cs",
  },
  {
    group: "GitHub",
    name: "GitHub.CreateRelease",
    summary: "Creates a GitHub release with optional file uploads.",
    desc: "Creates a GitHub release with optional file uploads. Automatically prefixes version with 'v' if not present. Use <code>WithFiles()</code> to upload release assets. Supports <code>path#name</code> syntax to rename files.",
    examples: [
      'GitHub.CreateRelease(o => o.WithTag("v1.0.0"));',
      'GitHub.CreateRelease(o => o\n  .WithTag("1.0.0")\n  .WithGeneratedNotes());',
      'GitHub.CreateRelease(o => o\n  .WithTag("v1.0.0")\n  .WithNotes("## Changes\\n- Fixed bug")\n  .AsPrerelease());',
      'GitHub.CreateRelease(o => o\n  .WithTag("v1.0.0")\n  .WithGeneratedNotes()\n  .WithFiles(\n    "dist/linux-x64/app#app-linux-x64",\n    "dist/win-x64/app.exe#app-win-x64.exe"\n  ));',
    ],
    sourceFile: "Operations/GitHubOperations.cs",
  },
  {
    group: "GitHub",
    name: "GitHub.PushImage",
    summary: "Deprecated: pushes a Docker image to ghcr.io.",
    desc: "Pushes a Docker image to GitHub Container Registry (ghcr.io). <strong>Deprecated:</strong> Use <code>Docker.Build</code> with <code>WithPush()</code> instead for atomic builds.",
    examples: [
      '// Use Docker.Build with WithPush() for atomic build+push\nDocker.Build("Dockerfile", o => o\n  .WithPlatforms("linux/amd64", "linux/arm64")\n  .WithTag("ghcr.io/myorg/myapp:v1.0.0")\n  .WithTag("ghcr.io/myorg/myapp:latest")\n  .WithPush());',
    ],
    sourceFile: "Operations/GitHubOperations.cs",
  },
  // Docker operations
  {
    group: "Docker",
    name: "Docker.Install",
    summary: "Installs the Docker CLI in the container.",
    desc: "Installs the Docker CLI in the container. Required before using <code>Docker.Build</code> when running with <code>--dind</code>. Skips if already installed.",
    examples: ['Docker.Install();\nDocker.Build("Dockerfile", o => o.WithTag("myapp:latest"));'],
    sourceFile: "Operations/DockerOperations.cs",
  },
  {
    group: "Docker",
    name: "Docker.IsAvailable",
    summary: "Returns true if the Docker CLI and daemon are reachable.",
    desc: "<strong>Evaluated when the script loads, on the host.</strong> It is not a step: it does not appear in <code>--dry-run</code> and runs before the container exists. Check if the Docker CLI and daemon are accessible. Returns a boolean. Useful for conditional logic in build scripts.",
    examples: [
      'if (Docker.IsAvailable()) {\n  Docker.Build("Dockerfile", o => o.WithTag("myapp:latest"));\n} else {\n  Log.Warning("Docker not available, skipping container build");\n}',
    ],
    sourceFile: "Operations/DockerOperations.cs",
  },
  {
    group: "Docker",
    name: "Docker.Build",
    summary: "Builds a Docker image with buildx and optionally pushes it.",
    desc: "Builds a Docker image using buildx. Supports single or multi-platform builds with optional push to registry. <strong>Requires <code>--dind</code> CLI flag</strong>. Call <code>Docker.Install()</code> first to install the Docker CLI. Automatically creates a buildx builder (<code>ando-builder</code>, on a pinned BuildKit image) for multi-platform builds and handles ghcr.io authentication when pushing. <strong>Recommended</strong>: Use <code>WithPush()</code> for atomic build+push to ensure both version and latest tags point to the same manifest.",
    examples: [
      '// Recommended: Atomic multi-arch build+push to ghcr.io\n// Ensures all tags point to the same manifest\nDocker.Install();\nDocker.Build("./Dockerfile", o => o\n  .WithPlatforms("linux/amd64", "linux/arm64")\n  .WithTag("ghcr.io/myorg/myapp:v1.0.0")\n  .WithTag("ghcr.io/myorg/myapp:latest")\n  .WithPush());',
      '// Single platform build with push\nDocker.Build("./src/MyApp/Dockerfile", o => o\n  .WithTag("ghcr.io/myorg/myapp:v1.0.0")\n  .WithBuildArg("VERSION", "1.0.0")\n  .WithPush());',
      '// Local build only (no push, loads into local docker)\nDocker.Build("Dockerfile", o => o.WithTag("myapp:dev"));',
    ],
    sourceFile: "Operations/DockerOperations.cs",
  },
  // DocFX operations
  {
    group: "Docfx",
    name: "Docfx.Install",
    summary: "Installs DocFX as a dotnet global tool.",
    desc: "Install DocFX as a dotnet global tool if not already installed. DocFX generates API documentation from C# XML documentation comments.",
    examples: ["Docfx.Install();"],
    sourceFile: "Operations/DocfxOperations.cs",
  },
  {
    group: "Docfx",
    name: "Docfx.GenerateDocs",
    summary: "Generates API documentation from a docfx.json file.",
    desc: "Generate API documentation from a docfx.json configuration file. Runs both 'docfx metadata' to extract API metadata and 'docfx build' to generate HTML.",
    examples: ['Docfx.GenerateDocs("./docfx.json");', "Docfx.GenerateDocs(); // Uses default ./docfx.json"],
    sourceFile: "Operations/DocfxOperations.cs",
  },
  {
    group: "Docfx",
    name: "Docfx.CopyToDirectory",
    summary: "Copies the generated documentation to a target directory.",
    desc: "Copy generated documentation from the DocFX output directory to a target directory.",
    examples: ['Docfx.CopyToDirectory("_apidocs", "./website/public/apidocs");'],
    sourceFile: "Operations/DocfxOperations.cs",
  },
  {
    group: "Docfx",
    name: "Docfx.BuildAndCopy",
    summary: "Generates documentation, copies it and cleans up in one step.",
    desc: "Generate documentation and copy it to the target directory in one step. Combines GenerateDocs, CopyToDirectory, and Cleanup. Creates a redirect index.html that points to the API namespace page.",
    examples: ['Docfx.Install();\nDocfx.BuildAndCopy("./docfx.json", "_apidocs", "./website/public/apidocs");'],
    sourceFile: "Operations/DocfxOperations.cs",
  },
  {
    group: "Docfx",
    name: "Docfx.Cleanup",
    summary: "Removes intermediate DocFX files.",
    desc: "Clean up intermediate DocFX files (api/ and output directories).",
    examples: ['Docfx.Cleanup("_apidocs");', "Docfx.Cleanup(); // Uses default _apidocs"],
    sourceFile: "Operations/DocfxOperations.cs",
  },
  {
    group: "Docfx",
    name: "Docfx.IsInstalled",
    summary: "Returns true if DocFX is installed on the host.",
    desc: "<strong>Evaluated when the script loads, on the host.</strong> It is not a step: it does not appear in <code>--dry-run</code> and runs before the container exists. Check if DocFX is installed as a dotnet global tool on the host. Returns true if available, false otherwise.",
    examples: ["if (!Docfx.IsInstalled()) {\n  Docfx.Install();\n}"],
    sourceFile: "Operations/DocfxOperations.cs",
  },
  {
    group: "Shell",
    name: "Shell.Run",
    summary: "Runs a command with arguments in the build container.",
    desc: "Runs a command with arguments in the build container, in order with the other steps. Arguments are passed as a list with no shell parsing. Fails on a non-zero exit code unless <code>AllowFailure()</code>. Returns a <code>CommandStep</code> (<code>Value</code>, <code>ExitCode</code>, <code>Json(path)</code>; fluent <code>InDirectory</code>, <code>WithTimeout</code>, <code>WithEnv</code>, <code>AllowFailure</code>, <code>Quiet</code>). Signature: <code>Run(string command, params string[] args)</code>. This is the escape hatch for one-off commands that have no ANDO operation. Prefer a first-party operation (<code>Dotnet.*</code>, <code>Npm.*</code>, <code>Http.Get</code>, <code>Git.*</code> and so on) when one exists.",
    examples: ['Shell.Run("zip", "-qr", "../web.zip", ".").InDirectory("artifacts/web");'],
    sourceFile: "Operations/ShellCommandOperations.cs",
  },
  {
    group: "Shell",
    name: "Shell.Bash",
    summary: "Runs a bash script in the build container.",
    desc: "Runs a script with <code>bash -euo pipefail -c</code> in the build container, for pipes, redirection and sourcing helper scripts. Returns a <code>CommandStep</code>. Signature: <code>Bash(string script)</code>.",
    examples: ['Shell.Bash("source scripts/lib/deploy-gates.sh && require_spa_build artifacts/web");'],
    sourceFile: "Operations/ShellCommandOperations.cs",
  },
  {
    group: "Bun",
    name: "Bun.Install",
    summary: "Installs Bun in the container.",
    desc: 'Installs Bun into <code>/usr/local/bin</code> so later steps (including MSBuild targets run by <code>Dotnet.Publish</code>) find <code>bun</code> on PATH. Skips the download when the container already has that version. Installs <code>curl</code> and <code>unzip</code> with apt if missing; needs a Debian or Ubuntu image. Signature: <code>Install(string version = "latest", string? sha256 = null)</code>. With <code>sha256</code> (the hash of the release zip for the container architecture, <code>bun-linux-x64.zip</code> or <code>bun-linux-aarch64.zip</code>; the hashes differ) <code>version</code> must be exact, the zip is downloaded from GitHub and verified, and the step fails on a mismatch.',
    examples: [
      'Bun.Install("1.2.23");',
      'Bun.Install("1.2.23", sha256: "cf0ed0a920799d576ffde4e0cae66d732bf23c2530407f26f59c7831dffe1f0e");',
    ],
    sourceFile: "Operations/ToolInstallOperations.cs",
  },
];

// Get unique provider names sorted alphabetically
export const providers = [...new Set(operations.map((op) => op.group))].sort();

// Get operations for a specific provider
export function getOperationsForProvider(provider) {
  return operations.filter((op) => op.group === provider);
}

// Get all operations sorted by provider then by name
export function getAllOperationsSorted() {
  return [...operations].sort((a, b) => {
    const groupCompare = a.group.localeCompare(b.group);
    if (groupCompare !== 0) return groupCompare;
    return a.name.localeCompare(b.name);
  });
}

// Get operations grouped by provider, sorted alphabetically
// Note: Ando and Globals groups preserve array order
export function getOperationsGroupedByProvider() {
  const grouped = {};
  for (const op of operations) {
    if (!grouped[op.group]) {
      grouped[op.group] = [];
    }
    grouped[op.group].push(op);
  }
  // Sort operations within each group by name, except Ando and Globals, which preserve array order
  for (const group of Object.keys(grouped)) {
    if (group !== "Ando" && group !== "Globals") {
      grouped[group].sort((a, b) => a.name.localeCompare(b.name));
    }
  }
  // Return as array of [provider, operations] pairs, in navigation order (providers.js)
  const order = (id) => {
    const i = providerList.findIndex((p) => p.id === id);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return Object.entries(grouped).sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]));
}

// Generate anchor ID from operation name (e.g., "Cloudflare.PagesDeploy" -> "pagesdeploy")
export function getAnchorId(name) {
  const parts = name.split(".");
  return parts[parts.length - 1].toLowerCase();
}

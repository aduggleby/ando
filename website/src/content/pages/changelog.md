---
title: Changelog
description: Release history and changelog for ANDO.
---

## 0.9.174

**2026-12-21**

- Update ANDO, the server and all examples to .NET 10 (LTS); ANDO now needs .NET 10 to run
- Fix release verification and publish builds being stopped by a timeout
- Fix .NET builds in images without ICU, and keep the .NET SDK an image already ships
- Improve reliability by always pulling fresh base images and pinning the server's build engine version
- Add a check that warns about an expiring NuGet key before releasing or publishing

## 0.9.173

**2026-12-19**

- Fix the server leaving stopped build containers behind after a build is interrupted (for example by a host reboot); it now removes them when it starts, freeing disk space

## 0.9.172

**2026-12-06**

- `Ando.Build` child builds now inherit `--cold` from the parent run, so a cold run (for example a release) no longer leaves the child's warm container running
- A `--cold` run that fails while creating its container now removes it too
- Docs: a `--cold` run killed other than with Ctrl+C (`kill`, `kill -9`, a closed terminal) leaves its container. While the build script is unchanged, the next run reuses or replaces it and `ando clean --container` removes it; after a script change only `docker rm -f` does. `ando clean --scratch` never touches containers
- Add a guarded production deploy example and make the CLI reference easier to scan

## 0.9.171

**2026-12-06**

- Add `ando clean --scratch [--older-than <age>] [--dry-run]`: lists, or removes, what the every-run sweep would take from the scratch folder, with the same selection: `ando-project-*`, `ando-release-*`, `ando-child-*` and `ando-steptree-*` entries older than the age (`0`, `30m`, `12h`, `1d`; default `1d`), and `--ref` worktrees whose lock no running ando holds (age does not apply; after removing, `git worktree prune` runs in the current repository). Removal refuses an age under one hour, since only worktrees show whether a run is live; `--dry-run` lists any age. `--all` does not include it, because the scratch folder is shared by all projects
- `ando clean --dry-run` lists what each target would remove and removes nothing (before, the flag was ignored and the artifacts were deleted). **Behavior change:** `ando clean` now refuses unknown options with exit code 1 instead of ignoring them

## 0.9.170

**2026-12-04**

- `Ando.Build` and `Ando.StepTree` now create their small temporary folders (`ando-child-*`, `ando-steptree-*`) in the ANDO scratch folder (`~/.cache/ando/tmp`, or `ANDO_TMPDIR`) instead of `/tmp`, so a full `/tmp` can no longer fail a child build or a step tree check. Leftovers of killed runs are removed after a day like the other scratch entries

## 0.9.169

**2026-11-25**

- `ando run --dry-run` no longer needs secrets: a missing required environment variable (`Env("NAME")`, or the credentials read by `Cloudflare.EnsureAuthenticated`, `Nuget.EnsureAuthenticated`, `Azure.LoginWithServicePrincipal` and similar) returns the placeholder `<NAME>` instead of failing or prompting, and after the step tree one warning lists the names (never values), at every verbosity. Placeholders are never redacted as secrets. The exit code stays 0. Real runs are unchanged. `Ando.StepTree` children stay strict, so a compared tree never contains placeholders
- Add `ando hook check [file...]`: compiles hook scripts against the hook API without running them and prints `OK` or the compile errors per file (exit code 1 on errors, 2 for a missing file). Without files it checks every hook ANDO would run, in `./scripts/` and the project root
- `ando run -f` and `ando verify -f` now refuse a hook script with exit code 2 and point to `ando hook check`, instead of compiling it as a build script with misleading errors. Only names ANDO runs as hooks are refused: `ando-pre.csando`, `ando-post.csando` and `ando-pre-`/`ando-post-<command>.csando` for bump, commit, docs, release and ship (case-sensitive); `ando-post-deploy.csando` and similar stay ordinary build scripts. `ando hook check` warns about `ando-pre-*`/`ando-post-*` files for commands that run no hooks
- Docs: hooks run only for `bump`, `commit`, `docs`, `release` and `ship`; the hooks page no longer lists `run`, `clean` and `verify` hooks, which never ran
- When a hook exists in `./scripts/` and in the project root, ANDO now warns that the root file is ignored
- **Behavior change:** the `--dry-run` step tree (and `Ando.StepTree` values) now shows `Ando.Require` as `Ando.Require (message) (checked at run time)`, so the message no longer reads like a failure. Committed trees that contain `Ando.Require` lines need updating. Other lines are unchanged
- Docs: a dry run runs the script's top-level code, so processes a script starts itself (for example through `ProcessStartInfo`) really run

## 0.9.168

**2026-11-25**

- **Behavior change:** `--ref` worktrees, the project tar copied into the build container and staged `GitHub.CreateRelease` assets now go to a disk-backed scratch folder, `$XDG_CACHE_HOME/ando/tmp` (else `~/.cache/ando/tmp`), instead of the system temp folder. A full `/tmp` (often a small shared tmpfs) made `--ref` runs fail. Set `ANDO_TMPDIR` to an absolute path to use another folder (a relative value is ignored); `TMPDIR` is ignored for these files
- When `--ref` cannot create its worktree, the error now includes git's message (for example `No space left on device`) and the free space of the scratch folder's disk
- Every run now removes what killed runs left in the scratch folder: `--ref` worktrees whose lock file no running ando holds (each worktree has one), and project tars and release folders older than a day. Only names ANDO generates are touched, so look-alike folders in a shared `ANDO_TMPDIR` (such as `ando-release-tools`) stay, and a system temp folder such as `/tmp` is never swept
- Every run warns, without failing, when ANDO's files in the scratch folder take more than 20 GB or its disk has less than 5 GB free; an unreadable scratch folder no longer fails the run

## 0.9.167

**2026-11-20**

- `Bicep.Validate` and `Bicep.ValidateSubscription` no longer print az's deployment JSON, which includes every parameter value. They log `Validation succeeded`, or the error message from the JSON when validation fails
- Add `WithParameter(name, Func<string>)` and `WithSecureParameter(name, Func<string>)` to the Bicep options: the value is resolved when the step runs, so it can come from a `StepOutput` (`o.WithSecureParameter("key", () => sshKey.Value)` with `var sshKey = Azure.Cli("vm", "show", ...).Quiet();`). A secure value is registered for redaction as soon as the Bicep step resolves it, before any command runs; the step that produced it may already have logged it, so keep that step quiet (`Azure.Cli(...).Quiet()` does; `Azure.Vm.RunCommand` cannot be quieted), and goes into the 0600 parameters file; the inline form goes on the command line and is for non-secret values only
- `Ando.Build` child builds now inherit `--no-color` from the parent run
- Add `exitOnError` to `Azure.Vm.RunCommand` (default `false`): when `true`, the script starts with `set -e`. By default the script still runs without it, so only the last command's exit code counts; use `exitOnError: true` or `|| exit 1` to stop at a failing command in the middle (`set -e` ignores failures inside pipelines, `&&`/`||` lists and `if` conditions)
- Docs: `Ando.StepTree`'s dry-run child inherits the parent's whole process environment (unlike `Ando.Build` with `WithEnv`), and `Ando.Lock` uses its own lock files, so it does not exclude other tools that `flock` a different file

## 0.9.166

**2026-11-19**

- Add `Ando.StepTree(file, profiles)`, a step whose value is the `--dry-run` step tree of another script (run on the host with the same `--ref`), so a run can check that a deploy profile still has its safety steps before it tags a release
- **Behavior change:** under `ando run --ref`, `Ando.Build` child builds now run from the project folder with the same `--ref`, instead of inside the temporary worktree. They build the same commit, and their artifacts, env file and run record stay in the project. `--yes` is now forwarded to child builds
- **Behavior change:** child builds start the same ANDO CLI as the parent (for example the source build of `./ando-dev`), not the `ando` found on PATH
- Add `WithEnv(name, value, secret)` to `Ando.Build`: the variable goes only to that child, and the child forwards only these keys into its containers. Secret-looking names and `secret: true` values are redacted in parent and child. The child's run record path is added to the parent's run record
- Add `Ando.Confirm(() => ...)`, whose message is computed when the step runs
- **Behavior change:** `Bicep.WhatIf` now runs `az deployment group what-if` and returns a result a script can gate on: `Changes`, `Summary`, `HasChanges("Delete")`, `OfType(...)` and the raw `Json`. It logs a summary and one line per change instead of az's full output. Add `Bicep.WhatIfSubscription`
- Add `Bicep.Validate` and `Bicep.ValidateSubscription`
- **Behavior change:** `WithParameterFile` can be called more than once; every file is passed in order. A `.bicepparam` file cannot be combined with another file or a secure parameter (az does not allow it), and this now fails when the script loads
- Add `WithSecureParameter(name, value)`: the value goes to a 0600 parameters file in the container and never appears on a command line or in the log. The file is removed after the command, and at the start of the next run if a run was killed
- `WithMode(DeploymentMode.Complete)` at subscription scope now fails when the script loads instead of passing a `--mode` that az rejects

## 0.9.165

**2026-11-19**

- **Behavior change:** every `ando run` now takes a lock on its build container before it touches it (before `--cold` removes a container and before the per-run Azure profile is set up). A second run of the same script in the same folder fails at once with the new exit code 9 instead of logging the first run out of Azure mid-deploy. `--dry-run` takes no lock. Lock files live in `~/.ando/locks` (`ANDO_LOCK_DIR` overrides it)
- Add `Ando.Lock(name)`, a named lock taken when the script loads and held until the run ends, for example one release at a time across scripts. Child builds started with `Ando.Build` inherit the parent's named locks. A held lock exits with code 9
- **Behavior change:** a failed artifact copy at the end of a run (refused destination, a destination that cannot be removed, a failed `docker cp`) now fails the run with exit code 1 and an `artifact-copy-failed` entry in the run record. Before, it only logged and the run exited 0
- Add `Ando.CopyToHost(containerPath, hostPath)`, a step that copies files from the build container to the host in order with the other steps, so later steps can use them
- Add `ando run --record-path-file <file>`, which writes the path of the run record to a file, so wrapper scripts no longer read it from the log
- Add `Git.PushTag(name)`, which pushes one tag, and `Git.RemoteTags(pattern)`, which lists the tags on the remote. `Git.Tag` accepts a message computed at run time (`WithMessage(() => ...)`), and `Git.ChangedFiles` accepts a ref computed at run time
- `Ef.Script` takes a `toMigration`, and an options form (`o => o.From(...).To(...)`) takes migrations computed at run time
- Add `Secrets.UserSecrets(idOrProject)`, which reads dotnet user-secrets on the host, and `Secrets.EnvFile(file, keys...)`, which reads only the named keys from an env file. Their values are redacted from all output and are not forwarded to every container command. `Secrets.EnvFile` refuses a file in the repository that is not gitignored
- Add `Cloudflare.UseCredentials(apiToken, accountId)`, which passes the Cloudflare token to later Cloudflare steps per command instead of through the environment of every command
- `Env(name)` now redacts values whose names look secret, and `Env(name, secret: true)` redacts any value. Each line of a multi-line secret is redacted on its own. `--dry-run` output is now redacted
- `ando release` and `ando ship` without a terminal and without `--all` now fail with a message to pass `--all` instead of failing while reading a key

## 0.9.164

**2026-11-12**

- Ando Server now installs the Ando CLI version that matches the server (for example 0.9.164) in the build container instead of NuGet's "latest". Right after a release NuGet's "latest" still pointed at the previous version, so build scripts using new operations failed to compile on the server. If that version is not on NuGet yet, the server falls back to the latest version and logs it

## 0.9.163

**2026-11-12**

- Add `Git.Install()`, which installs git in the build container (apt with `--no-install-recommends`, or apk) and skips when git is already present. Unlike the other `Git.*` operations it runs in the container, not on the host. ANDO's own build uses it because its unit tests create real git repositories and the default image has no git
- Fix `Playwright.Install` failing in a fresh container: it now allows at least 20 minutes (installing browsers and their system packages can take longer than the 5-minute default command timeout)
- ANDO's own E2E tests now use Playwright 1.65: the browser download of Playwright 1.57 hangs under Node 26.13.1, the new LTS that ANDO installs automatically. If your project pins Playwright 1.57 or older and its `Playwright.Install` hangs at 0%, upgrade Playwright or pin Node with `Node.Install("22")`

## 0.9.162

**2026-11-12**

- Fix relative output paths: `Dotnet.Publish` `Output("out/web")` and `Nuget.Pack` `Output("out/pkg")` strings were resolved to absolute HOST paths (in a `--ref` run the temporary worktree, for example `/tmp/ando-ref-.../out/web`) and passed to commands running in the container, so the files never reached `/workspace` and later steps reading `out/web` found nothing. Relative `Output` strings now resolve against `/workspace` in the container, in normal and `--ref` runs (`-o /workspace/out/web`). Container-absolute paths and `Root / "x"` paths are unchanged

## 0.9.161

**2026-11-12**

- **Behavior change:** `Dotnet.Build`, `Dotnet.Publish`, `Dotnet.Test` (when it builds) and `Nuget.Pack` now pass `-p:SourceRevisionId=<full commit>` on every run, so builds get `+<sha>` in `InformationalVersion`. The build container never contains `.git`, so the SDK could not fill it in before. The value is `Git.Commit` (HEAD of the source root, the commit with `--ref`); outside a git repository nothing is added. A `<SourceRevisionId>` in the project file is overridden by this global property; call the new `WithoutSourceRevision()` to opt out. New `WithSourceRevision(sha)` on the Dotnet build, test and publish options and on the Nuget pack options sets it explicitly and overrides the automatic value; `NoBuild`/`SkipBuild` runs get no automatic value
- Fix `Nuget.Pack` `WithVersion` and `WithVersionSuffix`: they passed `-p:PackageVersion` and the value as two arguments, which the SDK rejects (`MSB1009: Project file does not exist`). They now pass one `-p:PackageVersion=<v>` or `-p:VersionSuffix=<v>` argument
- Docs: state that the build container never has `.git`, so SourceLink, `git describe` and git commands inside the container do not work, while ANDO's `Git.*` operations run on the host

## 0.9.160

**2026-11-12**

- **Breaking:** `Functions.Show` now returns a quiet `CommandStep` with the `az functionapp show` JSON instead of printing it. Read fields with `Json(path)` at execution time
- **Breaking:** Remove the `DotnetSdk` global (use `Dotnet.SdkInstall()`), `Npm.Use` and `Npm.UseLatestLts`, and the nonexistent `Docker.Push` (use `Docker.Build` with `WithPush()`)
- **Deprecated:** `Azure.EnsureLoggedIn()` is obsolete and gives a compile warning; use `Azure.EnsureAuthenticated()`
- Bring `Functions` to parity with `AppService`: `GetHostName`, `AccessRestrictions`, `TemporaryAccessRule` (finally step `Functions.RemoveAccessRule`), `ListSlots`, `CreateSlot` and `DeleteSlot`; `SwapSlots` (30-minute default timeout), `Restart`, `Stop` and `Start` now return a `CommandStep`; `Functions.DeployZip` retries transient 5xx and connection errors 3 times and has a 20-minute default timeout
- **Behavior change:** `Functions.DeployZip` and `Functions.DeployWithSwap` deploy with `az functionapp deployment source config-zip` by default, which supports every plan including Linux Consumption and Flex. New `WithOneDeploy()` opts in to `az functionapp deploy --type zip` (preview). `WithRestart()` and `WithNoWait()` now require `WithOneDeploy()` and throw without it; `WithTimeout` works on both paths
- Add the step variants `Git.RevParse`, `Git.LatestTag` and `Git.ChangedFiles`, which run on the host in order with the other steps; `RevParse` and `ChangedFiles` honor `WithTimeout`, `WithEnv`, `Quiet` and `AllowFailure`. `Git.LatestTag` treats no matching tag as an empty value
- Add `Git.CommitTime` (unix seconds of the commit being built, evaluated when the script loads) and `Dotnet.ReadVersion` (reads the literal `<Version>` of a props file when the script loads)
- Add `Archive.Zip` and `Archive.TarGz`: byte-identical archives for the same tree and image, with `WithTimestamp` and `WithCompressionLevel`. They handle names with spaces, quotes and backslashes, reject newline names, symlinks and special files, require a `.zip` path for zip, refuse an output that equals or sits inside the source, and dereference hardlinks
- Add `Files.Copy` to copy a file or directory in the build container (`optional: true` skips a missing source). A file goes into the destination directory when the destination ends in `/` or is an existing directory
- Add `Azure.InstallCli` to install an exact Azure CLI version from Microsoft's signed apt repository and hold it. It falls back to bookworm (Debian) or `UBUNTU_CODENAME`/jammy (Ubuntu) when Microsoft has no repository for the codename
- Add content type and body expectations (`ExpectContentType`, `ExpectBodyContains`, `ExpectBodyMatches`) to `Http.WaitForHealthy` and to new `Http.Get(url, Action<HttpGetOptions>)` overloads, and add `DotnetPublishOptions.WithNoLogo()`
- Docs: add Globals, Archive and Files pages and a Tool installation page; label operations that are evaluated when the script loads or that run on the host (`Ando.Build`, `Git.*`); explain overlapping operations (`EnsurePagesProject` versus `PagesCreateProject`, `Push` versus `PushTags`, `Functions` versus `AppService`); group the AI-assisted commands and the AI-free `ando bump` template mode; replace examples that used nonexistent API

## 0.9.159

**2026-11-10**

- Change the `ando bump --changelog template` entry to go immediately before the first `## ` heading, so the title and intro text of `CHANGELOG.md` stay on top (no `## ` heading: appended after the content; `## ` lines in code fences are ignored)
- Add the `ando.config` settings `unreleasedHeading` (default `Unreleased`) and `keepUnreleased`: an existing Unreleased section is converted into the release with its hand-written lines first, optionally leaving a new empty Unreleased heading. `--dry-run` prints exactly the section that is written
- Document that `changelogPaths` entries are git pathspecs, so exclusions like `":!src/website"` work

## 0.9.158

**2026-11-10**

- Add an opt-in, AI-free release mode to `ando bump`. New `ando.config` settings `versionFiles`, `versionScheme` (`semver` or `year-minor-patch`), `changelog`, `changelogPaths`, `changelogFile`, `commitMessage`, `tagPrefix`, `tagPattern` and `requireClean`, and new flags `--changelog template|claude|none`, `--set`, `--suggest`, `--dry-run`, `--no-commit` and `--tag`. Without them, `bump`, `release` and `ship` behave as before
- Add a template changelog built from conventional commits since the last tag. It never starts Claude, refuses a dirty working tree and commits only the files bump changed, skips earlier release commits and inserts below YAML frontmatter
- Make `ando bump --tag` refuse when the tag already exists, and make `versionFiles` update only the single PropertyGroup `<Version>` (validated before hooks)
- Make `ando release` and `ando ship` refuse a dirty working tree in template, none or `requireClean` mode instead of running the AI commit
- Change `ando bump` to reject unknown options

## 0.9.157

**2026-11-09**

- Fix `AppService.DeployZip` and `AppService.DeployFolder` to pass `--restart false` unless `WithRestart()` is set. `az webapp deploy` restarts the site by default, which could start a slot that the script stopped on purpose; 0.9.156 sent no restart flag
- Change `ando run` to exit with 130 whenever the run was interrupted with Ctrl+C (before, a run whose cleanup finished before the forced exit could exit with 1), so scripts can tell an abort from a failure

## 0.9.156

**2026-11-09**

- Change `ando run --cold` to remove its container when the run ends, after success, failure, a first Ctrl+C and a forced exit (third Ctrl+C), so the per-run Azure profile and token cache never outlive the run. Warm runs are unchanged and keep their container
- Change `AppService.DeployZip` and `AppService.DeployFolder` to deploy with `az webapp deploy --type zip` instead of the deprecated `az webapp deployment source config-zip`. Without `WithRestart()` no restart flag is sent, so App Service restart behavior matches the old command; `WithRestart()` passes `--restart true` instead of running a separate `az webapp restart`. Deploys are synchronous (`--async false`); `WithNoWait()` now passes `--async true` (it was not accepted by the old command). `WithTimeout` is also passed to az as `--timeout`

## 0.9.155

**2026-11-06**

- Fix `Ando.CopyArtifactsToHost` and `Ando.CopyZippedArtifactsToHost` dropping the leading dot of relative paths: `.run/release` now stays `.run/release` instead of becoming `run/release`. Relative host paths resolve against the project folder like any path, so `../out` now points outside the project
- Refuse an artifact destination that is the project folder or one of its parents (for example `.` or `..`), because the copy deletes its destination first
- List each copied artifact (host path and container path) in the run record, which is now written after artifacts are copied

## 0.9.154

**2026-11-06**

- Fix `Ando.WriteManifest` and `Ando.ImportArtifacts` failing with "Argument list too long" on artifact sets of a few thousand files; the manifest and hash list are now copied into the container instead of passed as an argument
- Add `ando run --dry-run`, which evaluates the script and prints the step tree without running anything or creating a container; `ando run` now rejects unknown options instead of ignoring them, so a typo can no longer start a real run
- Keep secrets off the `docker exec` command line: container environment values are passed to Docker by name only, and the Azure service principal login and `Nuget.Push` read their secrets from environment variables. With a client secret, `az login` still receives it as an argument inside the container for the few seconds the login runs; certificate login is the only way to keep it out of every argument list. Known remaining: `Ef` operations pass `--connection <connection string>` as an argument
- Add certificate login for the Azure service principal with `AZURE_CLIENT_CERTIFICATE_PATH`
- Add `Ando.SourceRoot`, the host directory of the source tree being built (the `--ref` worktree, otherwise the project directory)
- Change `ando run --help`, `-h` and `-v` to fail as unknown options instead of being ignored; use `ando help` and `ando --version`
- Add `ando run --no-env` to skip the environment file for one run, even with `readEnv: true` in `ando.config`; it cannot be combined with `--read-env`
- Add `Ando.Cancelled`, true once the user pressed Ctrl+C, so `OnFailure` and `Finally` steps can tell a cancellation from a failure
- Fix a third Ctrl+C leaving the run's temporary Azure profile behind and writing no run record: it now removes the `--ref` worktree (best effort, at most 5 seconds) and writes the record with `"aborted": true`; the Azure profile is removed at the start of the next run, which sweeps every leftover profile
- Change `AppService.SwapSlots`, `Stop`, `Start` and `Restart` to return a `CommandStep` so you can chain `.WithTimeout(...)`; code that ignores the result still compiles. `SwapSlots` now defaults to a 30 minute timeout (or `Ando.CommandTimeout` when that is longer)
- Fix `AppService` `WithRestart()` being ignored: after a successful zip deploy it now runs `az webapp restart` for the same app, resource group and slot
- Fix `ArtifactManifest.PathOf` throwing for a directory such as `PathOf("web")`, so `AppService.DeployFolder(app, manifest.PathOf("web"))` works
- Add a `sha256` argument to `Bun.Install` that downloads the release zip for the container's architecture, verifies the hash and fails on a mismatch

## 0.9.153

**2026-11-06**

- Add `ando run --ref <commit|tag>` to build a specific commit from a temporary clean checkout, and `--yes` to accept `Ando.Confirm` prompts
- Add a step model for build scripts: `Ando.Block` with `OnFailure` and `Finally`, `Ando.Finally`, `Ando.Defer`, `Ando.When`, `Ando.Require`, `Ando.Confirm` and `Ando.Report`, so cleanup and conditions work at execution time
- Add `StepOutput` and `CommandStep` so later steps can read a step's output, exit code, HTTP status or JSON values
- Add `Shell.Run`, `Shell.Bash` and `Bun.Install`
- Add `Ando.CommandTimeout`, `Ando.CopyToContainer`, `Ando.InvocationRoot`, `Ando.WriteManifest` and `Ando.ImportArtifacts` to build once and deploy the same verified files
- Add `Azure.Cli` and `Azure.Vm.RunCommand`; the Azure CLI is now installed automatically in Debian and Ubuntu build containers, each run uses a private Azure profile inside the container, and sign-in without service principal credentials uses a device code inside the container
- Add `AppService.GetHostName`, `AppService.AccessRestrictions` and `AppService.TemporaryAccessRule`; `AppService.Show` now returns a readable result and accepts a slot
- Change `AppService.Show` to return a `CommandStep` and no longer print the JSON; read it with `.Value` or `Json()`
- Add `Http.Get`, `Http.PublicIpV4` and more `Http.WaitForHealthy` options: several or computed URLs, `ConsecutiveSuccesses`, `MinGapSeconds` and `ExpectJson`
- Add `Git.Commit`, `Git.ShortCommit`, `Git.RequireClean`, `Git.ChangedSince` and `Git.LastTag`
- Write a run record to `.ando/runs/` for every run, and redact secret-looking environment values from console output, logs and run records
- Change Ctrl+C: the first press stops the running step and the commands it left in the container, then runs on-failure and finally steps, which further presses don't interrupt; a third press exits immediately

## 0.9.152

**2026-10-13**

- Add PostgreSQL as a database option for Ando Server, alongside SQL Server
- Add a command to export and import server data, for moving an installation to a new host or database
- Add health check endpoints and optional log files for Ando Server
- Update dependencies and improve test reliability

## 0.9.151

**2026-07-11**

- Improve Azure sign-in so service credential logins no longer affect your personal Azure CLI session

## 0.9.150

**2026-07-04**

- Add website usage analytics

## 0.9.149

**2026-07-04**

- Improve Docker so reused containers are refreshed automatically when a different image is requested

## 0.9.148

**2026-07-01**

- Fix Docker compatibility so reused containers connect to the Docker socket correctly

## 0.9.147

**2026-07-01**

- Add the option to require service principal sign-in when verifying Azure authentication

## 0.9.146

**2026-06-30**

- Add the ability to wait for an HTTP service to become healthy before continuing
- Add one-step folder deployment for app services
- Fix Docker compatibility so the Docker socket mounts correctly with Docker 29

## 0.9.143

**2026-06-05**

- Improve Cloudflare authentication check to verify API tokens directly, avoiding false failures for scoped tokens

## 0.9.142

**2026-06-05**

- Limit database memory usage in Docker setups to keep local environments more stable
- Fix Cloudflare authentication preflight to validate API tokens directly instead of using `wrangler whoami`, avoiding false failures for scoped Pages tokens

## 0.9.141

**2026-06-05**

- Improve Cloudflare authentication check to verify credentials with Wrangler, matching how deployments run

## 0.9.140

**2026-06-05**

- Fix command timeouts so they now clearly report a timeout error
- Fix Cloudflare authentication preflight to use Wrangler, matching Pages deploy behavior

## 0.9.139

**2026-06-02**

- Add automatic server update detection and in-app update notifications
- Cloudflare: Add safer Cloudflare credential handling so API tokens are passed through environment variables rather than inline command arguments
- Cloudflare: Add `EnsurePagesProject(projectName)` operation to verify credentials can read a Pages project
- Cloudflare: `PagesDeploy()` automatically verifies Pages project access before running wrangler deploy
- Cloudflare: `PurgeCache()` now passes credentials via environment variables rather than inline arguments

## 0.9.138

**2026-03-25**

- Fix environment variable tracking to include all keys from env files

## 0.9.137

**2026-03-25**

- Normalize file permissions across the repository
- Internal improvements

## 0.9.136

**2026-02-20**

- Fix Docker inspect command formatting

## 0.9.135

**2026-02-20**

- Improve Docker socket resolution with multi-strategy fallback

## 0.9.134

**2026-02-20**

- Add sortable project table and improve admin dashboard

## 0.9.133

**2026-02-20**

- Add automatic version reload, copy logs button, and admin project field mapping

## 0.9.132

**2026-02-20**

- Internal improvements

## 0.9.131

**2026-02-20**

- Add real-time build status and system update notifications

## 0.9.130

**2026-02-20**

- Improve version detection when no exact tag matches the current commit

## 0.9.129

**2026-02-20**

- Add server update overlay with countdown and automatic reconnect

## 0.9.128

**2026-02-20**

- Add system health monitoring endpoint
- Improve project status grouping on the dashboard

## 0.9.127

**2026-02-20**

- Add self-update system for Ando Server

## 0.9.126

**2026-02-20**

- Migrate server API to FastEndpoints for improved performance and maintainability
- Modernize the web dashboard frontend
- Fix logging to allow nested processes to share the same log file
- Add stop-dev script for managing the development environment

## 0.9.118

**2026-02-19**

- Fix project settings and build artifact display issues
- Improve frontend reliability for container builds
- Improve E2E test stability

## 0.9.117

**2026-02-19**

- Improve git version display in build listings

## 0.9.116

**2026-02-19**

- Improve server deployment documentation to avoid hard-coded credentials

## 0.9.115

**2026-02-19**

- Fix Docker build failures caused by deleted tracked files being included in the file list

## 0.9.114

**2026-02-19**

- Add admin toggle to enable or disable new user registration
- Add granular rate limits for authentication endpoints

## 0.9.113

**2026-02-19**

- Add build status links and running indicator to the project list

## 0.9.112

**2026-02-19**

- Fix Docker file copying on systems where `tar` does not support null-delimited file lists

## 0.9.111

**2026-02-19**

- Fall back to the most recent git tag when the exact version tag is missing during version bump

## 0.9.110

**2026-02-18**

- Respect .gitignore rules when copying project files to Docker build containers

## 0.9.109

**2026-02-18**

- Add quick-start file references to the skills documentation on the website

## 0.9.108

**2026-02-12**

- Fix dark mode contrast for alerts, badges, and admin pages
- Persist data protection keys in E2E/testing environments when possible, falling back to ephemeral keys only if the keys directory is not writable

## 0.9.107

**2026-02-11**

- Fix reverse proxy forwarded headers not being applied when Caddy runs on a Docker bridge network
- Fix security stamp validation being completely bypassed during cookie authentication
- Reduce security stamp revalidation frequency to 24 hours to prevent unnecessary sign-outs
- Set data protection key lifetime to 180 days for more predictable key rotation
- Improve authentication and cookie diagnostics logging

## 0.9.106

**2026-02-11**

- Add dark mode styling to all remaining UI components and pages

## 0.9.105

**2026-02-11**

- Add dark mode with Light/Dark/System theme toggle to the server UI
- Default notification email to account email when left blank and notifications are enabled
- Improve container path resolution reliability during builds (uses cgroup in addition to HOSTNAME)
- Add validation for project settings updates

## 0.9.104

**2026-02-11**

- Add logo branding to the server login page and layout
- Rename "Ando CI" to "Ando Server" throughout the interface

## 0.9.103

**2026-02-11**

- Add real-time project list refresh via SignalR when builds are queued
- Add manual profile override option in project settings for cases where auto-detection is stale
- Scan branch filter branches (not just default branch) for profile detection
- Add inline secret value update in project settings with password manager suppression
- Add version badge sync to `ando docs` command (automatically updates version badges before running Claude)
- Show app version and attribution in the layout footer

## 0.9.102

**2026-02-11**

- Fix authentication redirects and cookie handling when running behind a reverse proxy

## 0.9.101

**2026-02-11**

- Simplify the project list layout
- Improve `Git.PushTags()` to push only new tags that don't already exist on the remote, avoiding unnecessary pushes and potential conflicts

## 0.9.100

**2026-02-11**

- Enhance build failure emails with build logs and metadata
- Only run post-hooks for `release` and `ship` commands when the command succeeds (exit code 0)
- Improve Ctrl+C handling: first press requests graceful cancellation, second press forces immediate exit

## 0.9.99

**2026-02-11**

- Add deployment status indicators and sorting to the project list page
- Improve release asset resolution for Docker-in-Docker build environments

## 0.9.98

**2026-02-11**

- Fix login redirect to use HTTP 303 See Other, preventing form resubmission on page refresh
- Add global flash messages for login success feedback

## 0.9.97

**2026-02-10**

- Add build log connection status indicator showing SignalR/polling state
- Add SignalR retry with automatic reconnection when WebSockets are blocked
- Detect `GITHUB_TOKEN` requirement for `GitHub.PushImage()` and `Docker.Build()` with `WithPush()` targeting ghcr.io
- Add auth and SignalR diagnostics logging for troubleshooting session issues

## 0.9.96

**2026-02-10**

- Internal improvements

## 0.9.95

**2026-02-10**

- Add `ship` command for running the release workflow without publishing
- Fix remember-me defaulting and extend session idle timeout

## 0.9.94

**2026-02-10**

- Fix login and registration forms resubmitting when refreshing the page

## 0.9.91

**2026-02-10**

- Automatically resolve GitHub App identity via API instead of manual configuration

## 0.9.90

**2026-02-09**

- Persist login sessions so users stay signed in across server restarts
- Default to remember-me login for a smoother authentication experience
- Add session status endpoint for improved client connectivity
- Improve project and script handling in the server

## 0.9.80

**2026-02-07**

- Automatically install Docker CLI in build containers when Docker-in-Docker mode is enabled

## 0.9.79

**2026-02-07**

- Automatically resolve host paths from container bind mounts during builds

## 0.9.78

**2026-02-07**

- Fix build commands running in the wrong directory inside containers

## 0.9.77

**2026-02-07**

- Fix API token authentication not being evaluated correctly

## 0.9.76

**2026-02-07**

- Add personal API token management for programmatic access to the server

## 0.9.75

**2026-02-07**

- Install Ando CLI from NuGet in build containers for improved reliability
- Fix URL generation in the server

## 0.9.74

**2026-02-07**

- Improve email delivery failure logging

## 0.9.73

**2026-02-07**

- Fix file permissions across build scripts and documentation

## 0.9.72

**2026-02-06**

- Fix email sender address validation and improve email service reliability

## 0.9.71

**2026-02-06**

- Fix email service registration for improved reliability
- Normalize file permissions across the project

## 0.9.70

**2026-02-06**

- Redirect to dashboard after registration instead of showing a separate success page

## 0.9.69

**2026-02-06**

- Improve Docker availability checks with specific error messages

## 0.9.68

**2026-02-06**

- Switch email delivery to Resend for improved reliability
- Improve authentication error handling

## 0.9.66

**2026-02-03**

- Add option to bypass rootless Docker validation for TrueNAS deployments

## 0.9.65

**2026-02-03**

- Add ASCII art startup banner with version info to server

## 0.9.64

**2026-02-01**

- Improve documentation for atomic Docker build and push operations

## 0.9.63

**2026-01-31**

- Add exit code to post-hook context for release command

## 0.9.62

**2026-01-31**

- Add dedicated hooks documentation page

## 0.9.61

**2026-01-31**

- Simplify email service configuration in Ando.Server
- Internal improvements

## 0.9.60

**2026-01-30**

- Add proper database migrations for Ando.Server instead of auto-creating schema
- Add TrueNAS deployment documentation for self-hosted installations

## 0.9.59

**2026-01-29**

- Add API documentation links to the LLM reference
- Internal improvements

## 0.9.58

**2026-01-29**

- Add DocFX operations for generating API documentation
- Internal improvements and test coverage enhancements

## 0.9.57

**2026-01-29**

- Simplify Docker operations by consolidating Build and Buildx into a single Build operation
- Add source code links to operation documentation on the website

## 0.9.56

**2026-01-28**

- Improve container registry operations to extract owner from image tags directly

## 0.9.55

**2026-01-28**

- Improve documentation generation to analyze recent commits for better context

## 0.9.54

**2026-01-28**

- Add support for building multi-architecture Docker images

## 0.9.53

**2026-01-28**

- Improve reliability of global tool update after publishing releases

## 0.9.52

**2026-01-28**

- Add comprehensive tests for CLI commands

## 0.9.51

**2026-01-28**

- Improve build performance by persisting caches inside containers instead of mounting from host

## 0.9.50

**2026-01-28**

- Fix validation for unknown CLI commands
- Improve post-release tool update to use specific version

## 0.9.49

**2026-01-28**

- Add AI-powered automatic changelog updates during version bumps
- Add permission checks for AI-assisted operations

## 0.9.48

**2026-01-28**

- Skip version bump during release when there are no changes since the last tag

## 0.9.47

**2026-01-28**

- Fix error output capture when commands fail, showing helpful error messages instead of empty output
- Improve timeout handling to gracefully stop long-running commands

## 0.9.46

**2026-01-26**

- Add automatic DIND (Docker-in-Docker) mode inheritance so child builds no longer prompt separately when the parent build already enabled DIND

## 0.9.45

**2026-01-26**

- Add automatic Docker-in-Docker mode inheritance for nested builds, so child builds no longer prompt for DIND confirmation when the parent build already enabled it

## 0.9.44

**2026-01-26**

- Add recursive scanning of child builds when detecting Docker-in-Docker requirements
- Add profile support for child builds, allowing different build configurations
- Add `readEnv` config option to control environment variable loading and new hook recipes

## 0.9.43

**2026-01-26**

- Improve hook configuration to support path operations on the root directory

## 0.9.42

**2026-01-26**

- Internal improvements to post-release script cleanup handling

## 0.9.41

**2026-01-26**

- Add automatic detection when Docker-in-Docker mode is needed, with an interactive prompt to enable it
- Add automatic update of the global tool after publishing a new release

## 0.9.40

**2026-01-26**

- Add option to automatically add `.env.ando` to `.gitignore` when initializing a project

## 0.9.39

**2026-01-26**

- Version bump

## 0.9.38

**2026-01-26**

- Add new `ando docs` command to open documentation in the browser
- Update website tagline and improve documentation

## 0.9.37

**2026-01-26**

- Add real-time output streaming for shell operations in build scripts
- Add new `ando docs` command for AI-assisted documentation updates
- Fix Docker-in-Docker container recreation and build verification

## 0.9.36

**2026-01-26**

- Add documentation for the release command
- Fix incorrect GitHub authentication instructions

## 0.9.35

**2026-01-24**

- Add automatic confirmation option for version bumping to enable non-interactive workflows

## 0.9.34

**2026-01-23**

- Add GitHub link badge to the documentation website landing page

## 0.9.33

**2026-01-23**

- Add AI-powered changelog generation that creates user-friendly release notes from commit messages

## 0.9.32

**2026-01-23**

- feat(bump): auto-generate changelog from git commits since last tag

## 0.9.31

**2026-01-23**

- Version bump

## 0.9.30

**2026-01-23**

- Version bump

## 0.9.29

**2026-01-23**

- Version bump

## 0.9.28

**2026-01-23**

- Version bump

## Installation

Install or update ANDO using the .NET CLI:

```bash
# Install
dotnet tool install -g ando

# Update to latest
dotnet tool update -g ando

# Check version
ando --version
```

## 0.9.27

**2026-01-23**

**Improvements:**

- Improved reliability of GitHub OAuth scope checking
  - Fixed environment variable handling when checking keyring token scopes
  - Uses bash subprocess for more reliable token isolation during scope verification

---

## 0.9.26

**2026-01-23**

**Improvements:**

- Added OAuth scope validation for `GitHub.PushImage()` operations
  - Now checks for `write:packages` scope before attempting to push to ghcr.io
  - Provides clear error message with re-authentication instructions if scope is missing
  - Run `gh auth login --scopes write:packages` to fix scope issues

---

## 0.9.25

**2026-01-23**

**Maintenance:**

- Improved version bump script with GitHub authentication check
- No user-facing changes in this release

---

## 0.9.24

**2026-01-23**

**Maintenance:**

- Version bump for release infrastructure improvements
- No user-facing changes in this release

---

## 0.9.23

**2026-01-22**

**New Features:**

- Enhanced `GitHub.CreateRelease()` with optional file uploads
  - Use `WithFiles()` to attach release assets (e.g., binaries, archives)
  - Supports `path#name` syntax to rename files (e.g., `"dist/app#app-linux-x64"`)
  - Files are uploaded as release assets alongside the release creation

**Example:**

```csharp
GitHub.CreateRelease(o => o
    .WithTag("v1.0.0")
    .WithGeneratedNotes()
    .WithFiles(
        "dist/linux-x64/app#app-linux-x64",
        "dist/win-x64/app.exe#app-win-x64.exe"
    ));
```

---

## 0.9.22

**2026-01-22**

**Maintenance:**

- Reverted SDK version and target framework to .NET 9 (9.0.200 SDK, net9.0 target framework)
  - An attempted upgrade to .NET 10 was reverted to maintain compatibility and stability
  - The project continues to use .NET 9 exclusively as per the documented requirements

---

## 0.9.21

**2026-01-22**

**New Features:**

- Added `--version` / `-v` CLI command to display the installed ANDO version
  - Usage: `ando --version` or `ando -v`

**Improvements:**

- Enhanced `Playwright.Install()` to automatically install system dependencies
  - Now runs `npx playwright install --with-deps` instead of just `npx playwright install`
  - Automatically installs required system packages (libgtk, libasound, etc.) on Linux
  - Improves reliability when running E2E tests in Docker containers
- Improved Docker-in-Docker (`--dind`) support on Linux
  - Added `host.docker.internal` hostname mapping for containers
  - Containers can now reach services on the host via `host.docker.internal`
  - Useful for E2E tests that need to connect to locally running servers
- Updated all examples to include `Ando.CopyArtifactsToHost()` for copying build outputs to host

---

## 0.9.20

**2026-01-22**

**New Features:**

- Added `Docker.IsAvailable()` method to check if Docker CLI and daemon are accessible
  - Returns `true` if Docker is available, `false` otherwise
  - Executes immediately (not registered as a step) for conditional logic in build scripts

**Improvements:**

- Enhanced E2E testing support with Docker-in-Docker mode
  - Build scripts can now detect Docker availability and conditionally run E2E tests
  - Updated main build script to use `Docker.IsAvailable()` for cleaner E2E test gating
  - Improved documentation for running E2E tests with `ando --dind` flag

**Documentation:**

- Updated Playwright E2E testing recipe with Docker-in-Docker best practices
- Clarified E2E test requirements in build script comments

---

## 0.9.19

**2026-01-22**

**New Features:**

- Added Playwright E2E testing to the main build script with automatic local/server detection
  - Tests run automatically on local builds where Docker is available
  - Tests are skipped on Ando.Server (nested Docker) by default
  - Use `-p e2e` profile to force E2E tests in any environment

**Documentation:**

- Added new Recipes section to the documentation website
  - New recipe: "Running Playwright E2E Tests" with automatic local/server detection
- Updated `llms.txt` with links to new recipe documentation
- Added `.NET Version` section to CLAUDE.md documenting the .NET 9 requirement

---

## 0.9.18

**2026-01-22**

**Improvements:**

- Added support for Resend-compatible email providers with configurable base URL in Ando.Server
  - Configure `Email__BaseUrl` to use alternative email providers like Loops or self-hosted Resend instances
  - Default base URL remains `https://api.resend.com` for standard Resend usage

---

## 0.9.17

**2026-01-22**

**Improvements:**

- Enhanced `ProjectRef` to read version directly from `.csproj` files
  - Access project version via `project.Version` property in build scripts
  - Example: `Log.Info($"Building {project.Name} version {project.Version}");`
  - Version is lazily loaded and cached for performance
  - Returns "0.0.0" if no Version element is found

---

## 0.9.16

**2026-01-22**

**Improvements:**

- Expanded tilde (`~`) to home directory for `GITHUB_PEM_PATH` in `server-install.sh`

---

## 0.9.15

**2026-01-22**

**Improvements:**

- Refactored GitHub PEM handling in `server-install.sh` for improved flexibility
  - Added option to paste PEM content directly (recommended for `curl | bash` installations)
  - Added option to use a file already uploaded to the server
  - Retained local file path option for compatibility

---

## 0.9.14

**2026-01-22**

**Bug Fixes:**

- Fixed input handling in `server-install.sh` to read from `/dev/tty` for better compatibility with piped installations

---

## 0.9.13

**2026-01-22**

**New Features:**

- Added `Docker.Install()` to install Docker CLI in the container for Docker-in-Docker builds

**Improvements:**

- Git commands now always run on the host (not in the container), fixing issues with git operations in containerized builds
- Added `WithSkipIfExists()` option to `Git.Tag()` to gracefully handle existing tags instead of failing
- Improved `Nuget.Push()` duplicate handling - now properly detects and reports when a package version already exists
- Updated GitHub CLI token extraction to support newer `gh` CLI versions

---

## 0.9.12

**2026-01-21**

**Maintenance:**

- Removed `.env.ando` files from git tracking to prevent accidental commits of local environment configuration
- Added `.env.ando` pattern to `.gitignore`

---

## 0.9.11

**2026-01-21**

**Maintenance:**

- Fixed file permissions on multiple source and documentation files

---

## 0.9.5

**2026-01-17**

**Build Profiles:**

- New `DefineProfile()` for conditional build steps
- Activate via CLI: `ando -p release` or `ando -p push,release`
- Validates profiles before execution - typos are caught early
- Profiles are passed to nested builds automatically

**New Providers:**

- **Git** - `Tag()`, `Push()`, `PushTags()`, `Add()`, `Commit()`
- **GitHub** - `CreatePr()`, `CreateRelease()`, `PushImage()` (ghcr.io)
- **Docker** - `Build()` with support for build args and platforms

**GitHub Authentication:**

- Uses `GITHUB_TOKEN` env var (CI-friendly)
- Falls back to extracting token from `gh auth login` config
- Token passed to containers automatically

---

## 0.9.4

**2026-01-17**

**Auto-Install SDK/Runtime:**

- **Dotnet** operations now automatically install .NET SDK if not present
- **Npm** operations now automatically install Node.js if not present
- Version is fetched dynamically from official APIs (.NET releases, Node.js releases)
- Cached per-build to avoid repeated API calls
- `Dotnet.SdkInstall()` and `Node.Install()` disable auto-install for explicit version control

---

## 0.9.3

**2026-01-16**

First public release.

**Providers:**

- **Ando** - Core operations (Log, Artifacts, Context)
- **Dotnet** - Build, test, publish .NET projects (includes SdkInstall)
- **Ef** - Entity Framework Core migrations
- **Npm** - npm install, ci, run, build, test
- **Node** - Install Node.js in containers
- **NuGet** - Pack and push NuGet packages
- **Azure** - Azure CLI authentication and subscription management
- **Bicep** - Deploy Azure infrastructure with Bicep templates
- **AppService** - Deploy to Azure App Service with slot swapping
- **Functions** - Deploy to Azure Functions
- **Cloudflare** - Deploy to Cloudflare Pages

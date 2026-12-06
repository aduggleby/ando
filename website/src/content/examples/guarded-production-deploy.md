---
title: Guarded Production Deploy
description: Build once from a tag, check the deploy step tree, preview the infrastructure changes, deploy to a slot, and swap back on failure.
category: Azure
tags:
  - azure
  - app-service
  - bicep
  - deployment
  - release
---

## Overview

A production deploy should fail early and clean up after itself. This example puts the safety operations of ANDO together in one script:

- `ando run --ref <tag>` builds a clean checkout of that commit.
- `Ando.Lock` keeps two releases from running at once.
- `Ando.WriteManifest` and `Ando.ImportArtifacts` make the deploy use the exact bytes of the build.
- `Ando.StepTree` compares the deploy steps with a committed file, so nobody removes a guard by accident.
- `Bicep.WhatIf` previews the infrastructure changes and asks before they are applied.
- A slot deploy with `Http.WaitForHealthy`, a swap back on failure and `Ando.Finally` cleanup.
- An optional child build with `Ando.Build` publishes the website.

The script has three profiles: `build`, `deploy` and `check`. Names such as `my-app` and `my-rg` are placeholders.

## The Script

```csharp
// ando-doc-snippet-test
// build.csando
var Build = DefineProfile("build");
var Deploy = DefineProfile("deploy");
var Check = DefineProfile("check");

const string App = "my-app";
const string Rg = "my-rg";

Ando.UseImage("mcr.microsoft.com/dotnet/sdk:10.0");
Ando.CommandTimeout(TimeSpan.FromMinutes(15));

// One build or deploy at a time. A second run exits with code 9 at once.
Ando.Lock("my-app-release");

// Compares the dry-run tree of the deploy profile with the committed file.
// ci/deploy-tree.txt is read from the checked-out commit (Ando.SourceRoot).
void CheckDeployTree()
{
    // The child gets dummy credentials, so the tree shows the service principal login on every machine.
    var actual = Ando.StepTree("build.csando", "deploy")
        .WithEnv("AZURE_CLIENT_ID", "dry-run")
        .WithEnv("AZURE_CLIENT_SECRET", "dry-run")
        .WithEnv("AZURE_TENANT_ID", "dry-run");
    Ando.Require(
        () => actual.Value.Trim() == System.IO.File.ReadAllText(System.IO.Path.Combine(Ando.SourceRoot, "ci/deploy-tree.txt")).Trim(),
        "The deploy step tree differs from ci/deploy-tree.txt. Review the change, then update the file.");
}

// ---------------------------------------------------------------- build once
if (Build)
{
    var web = Dotnet.Project("./src/WebApp/WebApp.csproj");
    Dotnet.Restore(web);
    Dotnet.Test(Dotnet.Project("./tests/WebApp.Tests/WebApp.Tests.csproj"));
    Dotnet.Publish(web, o => o.WithConfiguration(Configuration.Release).Output("out/web"));

    // The same tree and commit time give the same zip.
    Archive.Zip("out/web", "artifacts/web.zip", o => o.WithTimestamp(Git.CommitTime));

    Ando.WriteManifest("artifacts", Dotnet.ReadVersion(), Git.Commit);
    // In step order, so the tree check below sees the files on the host.
    Ando.CopyToHost("artifacts", "artifacts");

    CheckDeployTree();
}
else if (Check)
{
    CheckDeployTree();
}

// ---------------------------------------------------------------- deploy the same bytes
if (Deploy)
{
    // Verifies every file hash on the host while the script loads.
    var manifest = Ando.ImportArtifacts("artifacts");
    if (manifest.Commit != Git.Commit)
        throw new Exception($"The artifacts are from {manifest.Commit}, this run is {Git.Commit}.");

    // Never falls back to a personal az login.
    Azure.EnsureAuthenticated(requireServicePrincipal: true);

    // Preview the infrastructure changes and gate on them.
    var plan = Bicep.WhatIf(Rg, "./infra/main.bicep", o => o
        .WithParameterFile("./infra/params.prod.json"));
    Ando.Require(() => !plan.HasChanges("Delete"), "The plan deletes resources.");
    Ando.Confirm(() => $"Apply the infrastructure changes ({plan.Summary})?");
    Bicep.DeployToResourceGroup(Rg, "./infra/main.bicep", o => o
        .WithParameterFile("./infra/params.prod.json"));

    var releaseHost = AppService.GetHostName(App, Rg, "release");
    var prodHost = AppService.GetHostName(App, Rg);

    Ando.Block("deploy", () =>
    {
        // Removed again when this block ends, whatever happened.
        AppService.TemporaryAccessRule(App, Rg, "release", "deploy-gate");
        // Stops the slot when the block ends. Runs before the rule is removed.
        Ando.Finally(() => AppService.Stop(App, Rg, "release"));

        // The previous deploy stopped the slot, and a zip deploy does not restart it.
        AppService.Start(App, Rg, "release");
        AppService.DeployZip(App, manifest.PathOf("web.zip"), Rg, o => o.WithDeploymentSlot("release"));

        // The slot must report the version and commit of this build.
        Http.WaitForHealthy(
            () => new[] { $"https://{releaseHost.Value}/healthz", $"https://{releaseHost.Value}/healthz/db" },
            o => o.ConsecutiveSuccesses(3).MinGapSeconds(10)
                .ExpectJson("version", manifest.Version));

        Ando.Confirm(() => $"Swap {manifest.Version} ({manifest.Commit[..7]}) into production?");

        Ando.Block("swap", () =>
        {
            AppService.SwapSlots(App, "release", Rg);
            Http.WaitForHealthy(() => $"https://{prodHost.Value}/healthz", o => o
                .ConsecutiveSuccesses(2)
                .ExpectJson("version", manifest.Version));
        })
        .OnFailure(() => AppService.SwapSlots(App, "release", Rg)); // swap back
    });

    // Optional: publish the website with a child build.
    var publishWebsite = Env("PUBLISH_WEBSITE", required: false) == "1";
    Ando.When(() => publishWebsite, () => Ando.Build(Directory("./website"), o => o
        .WithProfile("publish")
        .WithEnv("CLOUDFLARE_API_TOKEN", Env("CLOUDFLARE_API_TOKEN"))));

    Ando.Report("version", manifest.Version);
}
```

The `Build`, `Deploy` and `Check` profiles are plain `DefineProfile` values, see [Globals](/providers/globals). The app is expected to answer `/healthz` and `/healthz/db` with JSON such as `{"version":"1.4.0"}`: `ExpectJson` applies to every URL of the call. `Dotnet.ReadVersion()` reads the single `<Version>` in `Directory.Build.props`, see [Dotnet](/providers/dotnet).

## Run From a Tag

```bash
# Build v1.4.0 once. Writes ./artifacts and checks the deploy step tree.
ando run --ref v1.4.0 -p build

# Later, deploy exactly those files.
ando run --ref v1.4.0 -p deploy
```

`--ref` checks the tag out into a temporary worktree and builds that, so edits in your working tree cannot change the result. `Git.Commit` is the commit of the tag. The deploy run compares it with the commit recorded in the manifest and stops before any step if they differ. See [Building a specific commit](/cli#building-a-specific-commit---ref).

## One Deploy at a Time

`Ando.Lock("my-app-release")` takes a named lock while the script loads and holds it until the run ends. A second build or deploy fails at once with exit code 9. It is not a step, so it does not show in `--dry-run` output, and a dry run takes no lock. Call it at the top level of the script. See [Locks](/providers/ando#locks) and [Run locks](/cli#run-locks).

## Build Once, Deploy the Same Bytes

The build run zips the publish output, writes `artifacts/manifest.json` with `Ando.WriteManifest` and copies the folder to the host. The deploy run reads it with `Ando.ImportArtifacts`. ANDO checks the SHA-256 of every file on the host while the script loads. A missing, changed or extra file stops the run before any step runs. `manifest.PathOf("web.zip")` is the path of the verified file inside the build container, and `manifest.Version` is the value recorded by the build.

## Check the Deploy Step Tree

`Ando.StepTree("build.csando", "deploy")` runs a dry run of the deploy profile and returns the step tree as text. The script compares it with `ci/deploy-tree.txt`, which is committed. If someone removes the `Ando.Confirm`, the health check or the swap back, the build run fails before you deploy.

Create the expected file from a dry run of the same tag, after its build run wrote `./artifacts` (the first build run fails the check because the file does not exist yet). The tree is the list of steps after the line `Dry run: steps that would run`, without the two-space indent:

```bash
set -o pipefail  # a failed dry run must not leave an empty file
ando run --ref v1.4.0 --dry-run -p deploy --no-color \
  | sed -n '/^Dry run: steps/,/^$/p' | sed '1d;$d' | sed 's/^  //' > ci/deploy-tree.txt
```

Review the file and commit it. The tree of this script looks like this:

```text
Ando.ImportArtifacts (artifacts -> /workspace/artifacts)
Azure.Login.ServicePrincipal
Bicep.WhatIf (my-rg)
Ando.Require (The plan deletes resources.) (checked at run time)
Ando.Confirm (decided at run time)
Bicep.DeployToResourceGroup (my-rg)
AppService.GetHostName (my-app)
AppService.GetHostName (my-app)
Block: deploy
  AppService.TemporaryAccessRule (my-app/release deploy-gate)
  AppService.Start (my-app)
  AppService.DeployZip (my-app)
  Http.WaitForHealthy
  Ando.Confirm (decided at run time)
  Block: swap
    AppService.SwapSlots (release -> production)
    Http.WaitForHealthy
    on failure:
      AppService.SwapSlots (release -> production)
  finally (runs last-registered first):
    AppService.Stop (my-app)
    AppService.RemoveAccessRule (my-app/release deploy-gate)
When (decided at run time)
Ando.Report (version)
```

The `finally` lines show the cleanup order: the slot is stopped, then the access rule is removed.

`Ando.StepTree` starts the same ANDO on the host with `--dry-run`, so none of those steps run. The script passes dummy `AZURE_*` values with `WithEnv`, so the tree shows `Azure.Login.ServicePrincipal` on every machine, with or without a login. It needs the artifacts on the host, so the build run copies them first and checks afterwards. Run only the check later with `ando run --ref v1.4.0 -p check`. When you change the deploy steps on purpose, regenerate the file and review the diff in the same commit. See [Step tree of another script](/providers/ando#step-tree-of-another-script).

## Preview Infrastructure Changes

`Bicep.WhatIf` runs `az deployment group what-if` and returns a result that is filled when the step runs. Read it only inside execution-time lambdas. `plan.HasChanges("Delete")` is true when any resource would be deleted, and `Ando.Require` fails the run in that case. `Ando.Confirm(() => ...)` shows the summary, for example `2 Create, 1 Modify, 30 NoChange`, and asks before the deploy. Use `--yes` to answer yes in unattended runs. See [Bicep](/providers/bicep#what-if).

## Slot Deploy, Swap and Cleanup

The release slot gets the new build first. Nothing reaches production until the slot reports the expected version.

- `AppService.TemporaryAccessRule` adds an Allow rule for the build host's public IP so the health check can reach a restricted slot. The rule is removed when the enclosing block ends, and the removal is verified.
- `Http.WaitForHealthy` polls the slot until three checks in a row pass, at least 10 seconds apart, and `ExpectJson("version", ...)` fails a slot that still runs the old build.
- `Ando.Confirm` asks before the swap.
- The inner `swap` block checks production after the swap. If that check fails, its `OnFailure` swaps back, so production runs the previous build again.
- `AppService.Start` starts the slot that the previous deploy stopped. Deploys do not restart a stopped slot.
- `Ando.Finally` registers `AppService.Stop` for the slot. Finally steps run last-registered first, so the slot is stopped, then the access rule is removed. They run when the block ends, also after a failure.

If the check after the swap fails, the order is: swap back, stop the slot, remove the access rule. The build still fails. See [Example: slot deploy with gates and swap-back](/providers/ando#example-slot-deploy-with-gates-and-swap-back), [App Service](/providers/appservice) and [HTTP](/providers/http).

## Publish the Website

`Ando.Build` runs a child build of `./website` on the host, with its own container. `WithEnv` sets the variable in the child only, and the child forwards only the variables you list. The value is redacted because the name looks secret. With `--ref`, the child gets the same `--ref`. Wrapping it in `Ando.When` makes the website step optional: `PUBLISH_WEBSITE=1 ando run --ref v1.4.0 -p deploy`. The token is read only when the step runs, so the step tree check does not need it.

## Check Without Secrets

```bash
ando run --ref v1.4.0 --dry-run -p deploy
```

A dry run evaluates the script and prints the step tree. It runs no step, starts no container and takes no lock. In this script `Azure.EnsureAuthenticated(requireServicePrincipal: true)` needs `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` and `AZURE_TENANT_ID`. When they are not set, the dry run uses placeholders such as `<AZURE_CLIENT_ID>` and prints one warning with the names, never values. The same applies to a required `Env("NAME")`. The artifacts must exist on the host, because `Ando.ImportArtifacts` reads the manifest while the script loads. Run the build first. `Ando.StepTree` is stricter than a plain dry run: it uses no placeholders, so a missing variable fails the check instead of ending up in the tree. See [Previewing a run](/cli#previewing-a-run---dry-run).

## See Also

- [Ando Provider](/providers/ando) - Lock, StepTree, manifests and the step model
- [Bicep Provider](/providers/bicep) - Validate, what-if and deploy
- [App Service Provider](/providers/appservice) - Slots, swaps and access rules
- [HTTP Provider](/providers/http) - Health checks
- [CLI](/cli) - `--ref`, `--dry-run` and run locks
- [Azure App Service Deployment](/examples/azure-app-service) - The basic version
- [Bicep Infrastructure](/examples/bicep-infrastructure) - Infrastructure as code

// =============================================================================
// DotnetSdkEnsurer.cs
//
// Summary: Ensures .NET SDK is installed before executing dotnet commands.
//
// This class provides automatic .NET SDK installation at execution time.
// When a build script uses Dotnet.Build() or similar operations, the ensurer
// automatically checks if the required SDK is installed and installs it if needed.
//
// The ensurer follows the same pattern as DotnetTool.EnsureInstalledAsync():
// - Tracks installation state to avoid redundant installs
// - Supports manual install flag to disable auto-install when user calls SdkInstall()
// - Keeps any SDK already present (from the image or a warm container); only installs
//   the latest SDK when there is no dotnet at all
//
// Design Decisions:
// - Lazy installation at execution time, not registration time
// - Cached installation state per build session
// - Manual install flag respects user's explicit version choice
// - Uses Debug logging for checks, Info logging for actual installations
// =============================================================================

using Ando.Execution;
using Ando.Logging;

namespace Ando.Utilities;

/// <summary>
/// Ensures .NET SDK is installed before command execution.
/// Automatically installs the latest SDK version when no dotnet is present.
/// </summary>
public class DotnetSdkEnsurer
{
    /// <summary>
    /// Shell command that installs the SDK's apt prerequisites: curl, ca-certificates and the
    /// distribution's ICU library. ICU's package name carries its version (libicu70 on Ubuntu
    /// 22.04, libicu74 on 24.04, libicu72 on Debian 12), so the newest <c>libicuNN</c> package the
    /// distribution offers is chosen instead of a fixed name. Shared with <c>Dotnet.SdkInstall</c>.
    /// </summary>
    public const string AptPrerequisitesCommand =
        "apt-get update && apt-get install -y curl ca-certificates " +
        "$(apt-cache search --names-only '^libicu[0-9]+$' | cut -d' ' -f1 | sort -V | tail -1)";

    private readonly VersionResolver _versionResolver;
    private readonly Func<ICommandExecutor> _executorFactory;
    private readonly IMessageLogger _logger;

    private bool _installed;
    private bool _manualInstallCalled;

    public DotnetSdkEnsurer(
        VersionResolver versionResolver,
        Func<ICommandExecutor> executorFactory,
        IMessageLogger logger)
    {
        _versionResolver = versionResolver;
        _executorFactory = executorFactory;
        _logger = logger;
    }

    /// <summary>
    /// Ensures the .NET SDK is installed.
    /// Skips installation if already installed or if manual install was called.
    /// </summary>
    public async Task EnsureInstalledAsync()
    {
        // Skip if already ensured this session or if user called SdkInstall() manually.
        if (_installed || _manualInstallCalled)
        {
            return;
        }

        // Any SDK already present wins: the image (e.g. mcr.microsoft.com/dotnet/sdk:10.0) or an
        // earlier install in a warm container chose it. Installing the newest channel over it
        // would move projects onto a major they do not target (an sdk:10.0 image got SDK 11, and
        // net10.0 test hosts then failed to launch). Dotnet.SdkInstall(version) picks a version.
        var checkResult = await _executorFactory().ExecuteAsync("bash",
            ["-c", "command -v dotnet >/dev/null && dotnet --version"],
            new CommandOptions());

        if (checkResult.Success)
        {
            _logger.Debug($".NET SDK {checkResult.Output?.Trim()} already installed");
            _installed = true;
            return;
        }

        var version = await _versionResolver.GetLatestDotnetSdkVersionAsync();

        // Install the SDK.
        _logger.Info($"Installing .NET SDK {version}...");

        // Use the same installation script as Dotnet.SdkInstall().
        // Installs dependencies, downloads install script, and creates symlink.
        var installScript =
            AptPrerequisitesCommand + " && " +
            $"curl -fsSL https://dot.net/v1/dotnet-install.sh | bash -s -- --channel {version} && " +
            "ln -sf $HOME/.dotnet/dotnet /usr/local/bin/dotnet";

        var installResult = await _executorFactory().ExecuteAsync("bash",
            ["-c", installScript],
            new CommandOptions());

        if (installResult.Success)
        {
            _logger.Debug($".NET SDK {version} installed successfully");
        }
        else
        {
            _logger.Warning($".NET SDK {version} installation may have failed: {installResult.Error}");
        }

        _installed = true;
    }

    /// <summary>
    /// Marks that a manual SDK install was called (via Dotnet.SdkInstall()).
    /// This disables automatic installation since the user wants a specific version.
    /// </summary>
    public void MarkManualInstallCalled()
    {
        _manualInstallCalled = true;
    }

    /// <summary>
    /// Indicates whether the ensurer has already ensured installation.
    /// </summary>
    public bool IsInstalled => _installed;

    /// <summary>
    /// Indicates whether manual install was called.
    /// </summary>
    public bool ManualInstallCalled => _manualInstallCalled;

    // For testing: reset state.
    internal void Reset()
    {
        _installed = false;
        _manualInstallCalled = false;
    }
}

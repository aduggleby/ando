// =============================================================================
// StaleContainerSweeper.cs
//
// Summary: Removes stopped build containers Ando left behind on the host Docker.
//
// A build killed mid-run (typically by the nightly VM reboot) leaves its warm
// build container (ando-workspace-<hash>, created by the Ando CLI) and any
// docker compose e2e helpers (ando-e2e-*) behind as exited containers, and
// nothing else removes them. They hold gigabytes of caches.
//
// Design Decisions:
// - Strictly scoped: only exited containers that carry the label
//   ando.managed=true or whose name is exactly ando-workspace-<8 hex> or one of
//   the fixed e2e helper names. Every other container is left alone.
// - Only containers that stopped more than a grace period ago, so a build that
//   is running right now never loses a helper or its logs.
// - Never fatal: Docker being unavailable only logs.
// =============================================================================

using System.Diagnostics;
using System.Globalization;
using System.Text.RegularExpressions;

namespace Ando.Server.BuildExecution;

/// <summary>Runs a docker CLI command; abstracted so the sweep is testable without Docker.</summary>
public interface IDockerCommandRunner
{
    Task<DockerCommandResult> RunAsync(IReadOnlyList<string> args, CancellationToken cancellationToken);
}

public sealed record DockerCommandResult(int ExitCode, string Output);

/// <summary>Runs the real docker CLI.</summary>
public sealed class DockerCommandRunner : IDockerCommandRunner
{
    public async Task<DockerCommandResult> RunAsync(IReadOnlyList<string> args, CancellationToken cancellationToken)
    {
        var startInfo = new ProcessStartInfo
        {
            FileName = "docker",
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        foreach (var arg in args)
        {
            startInfo.ArgumentList.Add(arg);
        }

        using var process = Process.Start(startInfo)
            ?? throw new InvalidOperationException("Failed to start docker process");
        var stdout = process.StandardOutput.ReadToEndAsync(cancellationToken);
        var stderr = process.StandardError.ReadToEndAsync(cancellationToken);
        await process.WaitForExitAsync(cancellationToken);
        return new DockerCommandResult(process.ExitCode, await stdout + await stderr);
    }
}

/// <summary>Removes exited containers that Ando owns and that no running build needs.</summary>
public sealed partial class StaleContainerSweeper
{
    /// <summary>Label the Ando CLI puts on the build containers it creates.</summary>
    public const string OwnerLabel = "ando.managed";

    /// <summary>How long a container must have been stopped before it is removed.</summary>
    public static readonly TimeSpan DefaultGracePeriod = TimeSpan.FromMinutes(10);

    private readonly IDockerCommandRunner _docker;
    private readonly ILogger<StaleContainerSweeper> _logger;

    public StaleContainerSweeper(IDockerCommandRunner docker, ILogger<StaleContainerSweeper> logger)
    {
        _docker = docker;
        _logger = logger;
    }

    // ando-workspace-<8 hex> is the Ando CLI's warm container for a build run from /workspace;
    // the e2e names are the container_name entries of tests/docker-compose.test*.yml.
    [GeneratedRegex("^ando-(workspace-[0-9a-f]{8}|e2e-(server|postgres|sqlserver))$")]
    private static partial Regex OwnedNamePattern();

    /// <summary>Returns true when a container with this name and label value belongs to Ando.</summary>
    public static bool IsOwned(string name, string? label) =>
        label == "true" || OwnedNamePattern().IsMatch(name.TrimStart('/'));

    /// <summary>Removes stale containers and returns the names removed.</summary>
    public async Task<IReadOnlyList<string>> SweepAsync(DateTimeOffset now, TimeSpan gracePeriod, CancellationToken cancellationToken)
    {
        var removed = new List<string>();

        var list = await _docker.RunAsync(["ps", "-a", "--filter", "status=exited", "--format", "{{.ID}}"], cancellationToken);
        if (list.ExitCode != 0)
        {
            _logger.LogWarning("Stale container sweep skipped: docker ps failed: {Output}", list.Output.Trim());
            return removed;
        }

        var ids = list.Output.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (ids.Length == 0)
        {
            return removed;
        }

        var inspect = await _docker.RunAsync(
            [
                "inspect", "--format",
                "{{.Id}}\t{{.Name}}\t{{index .Config.Labels \"" + OwnerLabel + "\"}}\t{{.State.Status}}\t{{.State.FinishedAt}}",
                .. ids,
            ],
            cancellationToken);
        if (inspect.ExitCode != 0)
        {
            _logger.LogWarning("Stale container sweep skipped: docker inspect failed: {Output}", inspect.Output.Trim());
            return removed;
        }

        foreach (var line in inspect.Output.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var fields = line.Split('\t');
            if (fields.Length != 5 || fields[3] != "exited")
            {
                continue;
            }

            var name = fields[1].TrimStart('/');
            if (!IsOwned(name, fields[2]))
            {
                continue;
            }

            if (!DateTimeOffset.TryParse(fields[4], CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var finished)
                || now - finished < gracePeriod)
            {
                continue;
            }

            // -v also drops anonymous volumes; named compose volumes are kept.
            var rm = await _docker.RunAsync(["rm", "-v", fields[0]], cancellationToken);
            if (rm.ExitCode == 0)
            {
                removed.Add(name);
                _logger.LogInformation("Removed stale container {Name} (stopped {Finished:u})", name, finished);
            }
            else
            {
                _logger.LogWarning("Could not remove stale container {Name}: {Output}", name, rm.Output.Trim());
            }
        }

        return removed;
    }
}

/// <summary>Sweeps once at service start, which is right after the host (and its Docker) came back up.</summary>
public sealed class StaleContainerSweepService : BackgroundService
{
    private readonly StaleContainerSweeper _sweeper;
    private readonly ILogger<StaleContainerSweepService> _logger;

    public StaleContainerSweepService(StaleContainerSweeper sweeper, ILogger<StaleContainerSweepService> logger)
    {
        _sweeper = sweeper;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Yield(); // never delay host startup
            var removed = await _sweeper.SweepAsync(DateTimeOffset.UtcNow, StaleContainerSweeper.DefaultGracePeriod, stoppingToken);
            if (removed.Count > 0)
            {
                _logger.LogInformation("Stale container sweep removed {Count} container(s)", removed.Count);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Normal shutdown.
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Stale container sweep failed.");
        }
    }
}

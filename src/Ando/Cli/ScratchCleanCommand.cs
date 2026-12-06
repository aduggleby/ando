// =============================================================================
// ScratchCleanCommand.cs
//
// Summary: `ando clean --scratch`: lists, and on request removes, what the
// every-run scratch sweep would take.
//
// It uses the sweep's own selection (HostScratch.FindOldEntries for
// ando-project-*, ando-release-*, ando-child-* and ando-steptree-* by age;
// RefWorktree.SweepStaleAsync for ando-ref-* worktrees by lock), so a drill
// that lists a killed run's leftovers exercises the code that deletes them.
// Only ando-ref-* entries have a lock that shows a live run, so removal refuses
// an age under MinRemoveAge; a dry run lists any age.
// =============================================================================

using Ando.Execution;
using Ando.Logging;

namespace Ando.Cli;

/// <summary>Lists or removes leftovers of killed runs in the ANDO scratch folder.</summary>
internal static class ScratchCleanCommand
{
    /// <summary>Youngest age that may be removed: younger entries may belong to a running ando.</summary>
    internal static readonly TimeSpan MinRemoveAge = TimeSpan.FromHours(1);

    /// <summary>Largest accepted age (about ten years), so the cutoff date never overflows.</summary>
    internal static readonly TimeSpan MaxAge = TimeSpan.FromDays(3650);

    /// <summary>
    /// Lists (<paramref name="dryRun"/>) or removes the age-swept entries in <paramref name="root"/> at
    /// least <paramref name="olderThan"/> old and the stale --ref worktrees. After removing, prunes
    /// the worktree records of <paramref name="repoRoot"/> when given. Returns the exit code:
    /// 0, or 1 when removal was refused or an entry could not be removed.
    /// </summary>
    internal static async Task<int> ExecuteAsync(
        string root, TimeSpan olderThan, bool dryRun, string? repoRoot, IBuildLogger logger)
    {
        if (!dryRun && olderThan < MinRemoveAge)
        {
            logger.Error($"--older-than {FormatAge(olderThan)} could remove files of an ando that is running now. " +
                $"Removal needs at least {FormatAge(MinRemoveAge)}; add --dry-run to only list them.");
            return 1;
        }

        logger.Info($"Scratch folder: {root}");
        if (HostScratch.IsSystemTemp(root))
        {
            logger.Info($"This is a system temp folder, which ANDO never sweeps, so nothing is listed or removed. Set {HostScratch.EnvVar} to an absolute path to use another folder.");
            return 0;
        }
        if (!Directory.Exists(root))
        {
            logger.Info("The folder does not exist: nothing to clean.");
            return 0;
        }

        var verb = dryRun ? "Would remove" : "Removed";
        var failures = 0;
        var done = 0;

        var entries = HostScratch.FindOldEntries(root, olderThan);
        logger.Info($"Leftovers older than {FormatAge(olderThan)} (ando-project-*, ando-release-*, ando-child-*, ando-steptree-*): {entries.Count}");
        long total = 0;
        foreach (var entry in entries)
        {
            var size = HostScratch.EntrySize(entry);
            var age = FormatAge(DateTime.UtcNow - entry.LastWriteTimeUtc);
            if (dryRun || HostScratch.TryDelete(entry))
            {
                total += size;
                done++;
                logger.Info($"  {verb}: {entry.FullName} ({age} old, {FormatSize(size)})");
            }
            else
            {
                failures++;
                logger.Warning($"  Could not remove: {entry.FullName}");
            }
        }

        // Worktrees go by their lock, never by age: a held one belongs to a running ando.
        var worktrees = RefWorktree.ListWorktrees(root);
        var stale = worktrees.Where(w => w.State == RefWorktree.WorktreeState.Stale).ToList();
        logger.Info($"--ref worktrees (ando-ref-*): {worktrees.Count}, stale: {stale.Count}");
        foreach (var (path, state) in worktrees.Where(w => w.State != RefWorktree.WorktreeState.Stale))
        {
            logger.Info(state == RefWorktree.WorktreeState.Held
                ? $"  Kept (held by a running ando): {path}"
                : $"  Kept (no lock file, never swept): {path}");
        }
        var staleSizes = stale.ToDictionary(
            w => w.Path, w => Directory.Exists(w.Path) ? HostScratch.EntrySize(new DirectoryInfo(w.Path)) : 0);
        if (!dryRun && stale.Count > 0)
        {
            await RefWorktree.SweepStaleAsync(root, repoRoot: null, logger);
        }
        foreach (var (path, _) in stale)
        {
            if (dryRun || (!Directory.Exists(path) && !File.Exists(path + ".lock")))
            {
                done++;
                total += staleSizes[path];
                logger.Info($"  {verb} (stale): {path}");
            }
            else
            {
                failures++;
                logger.Warning($"  Could not remove: {path}");
            }
        }

        if (!dryRun && repoRoot != null)
        {
            if (await RefWorktree.PruneAsync(repoRoot, logger))
                logger.Info($"Pruned the git worktree records of {repoRoot}.");
            else
                logger.Warning($"git worktree prune failed in {repoRoot}.");
        }

        logger.Info($"{verb} {done} {(done == 1 ? "entry" : "entries")} ({FormatSize(total)})." +
            (dryRun ? " Nothing was removed (--dry-run)." : ""));
        return failures > 0 ? 1 : 0;
    }

    /// <summary>
    /// Parses an --older-than value: <c>0</c>, or a whole number with unit <c>m</c>, <c>h</c> or <c>d</c>
    /// (for example <c>30m</c>, <c>12h</c>, <c>1d</c>).
    /// </summary>
    internal static bool TryParseAge(string? value, out TimeSpan age)
    {
        age = TimeSpan.Zero;
        if (value == "0") return true;
        if (string.IsNullOrEmpty(value) || value.Length < 2) return false;
        if (!int.TryParse(value[..^1], System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var n))
        {
            return false;
        }
        double minutes = value[^1] switch { 'm' => n, 'h' => n * 60.0, 'd' => n * 1440.0, _ => -1 };
        if (minutes < 0 || minutes > MaxAge.TotalMinutes) return false;
        age = TimeSpan.FromMinutes(minutes);
        return true;
    }

    internal static string FormatAge(TimeSpan age)
    {
        if (age < TimeSpan.Zero) age = TimeSpan.Zero;
        if (age.TotalDays >= 1) return age.Hours == 0 ? $"{(int)age.TotalDays}d" : $"{(int)age.TotalDays}d {age.Hours}h";
        if (age.TotalHours >= 1) return age.Minutes == 0 ? $"{(int)age.TotalHours}h" : $"{(int)age.TotalHours}h {age.Minutes}m";
        return $"{(int)age.TotalMinutes}m";
    }

    private static string FormatSize(long bytes) => bytes switch
    {
        >= 1024L * 1024 * 1024 => HostScratch.Gb(bytes),
        >= 1024 * 1024 => $"{bytes / (1024.0 * 1024):0.0} MB",
        >= 1024 => $"{bytes / 1024.0:0.0} KB",
        _ => $"{bytes} B",
    };
}

// =============================================================================
// ScratchCleanCommandTests.cs
//
// Summary: Tests for `ando clean --scratch`: the listing and removal of what the
// every-run scratch sweep would take, the age guard, --ref worktrees by lock,
// and the clean command line checks.
// =============================================================================

using Ando.Cli;
using Ando.Execution;
using Ando.Tests.TestFixtures;

namespace Ando.Tests.Unit.Cli;

[Trait("Category", "Unit")]
public class ScratchCleanCommandTests : IDisposable
{
    private const string Hex = "0123456789abcdef0123456789abcdef";
    private readonly string _root = Directory.CreateTempSubdirectory("ando-scratchclean-").FullName;
    private readonly TestLogger _logger = new();

    public void Dispose() => Directory.Delete(_root, recursive: true);

    private string Dir(string name, TimeSpan age)
    {
        var path = Path.Combine(_root, name);
        Directory.CreateDirectory(path);
        File.WriteAllText(Path.Combine(path, "f.txt"), "data");
        Directory.SetLastWriteTimeUtc(path, DateTime.UtcNow - age);
        return path;
    }

    private string FileEntry(string name, TimeSpan age)
    {
        var path = Path.Combine(_root, name);
        File.WriteAllText(path, "data");
        File.SetLastWriteTimeUtc(path, DateTime.UtcNow - age);
        return path;
    }

    [Fact]
    public async Task DryRun_ListsEveryLeftoverAtAgeZero_AndRemovesNothing()
    {
        var child = Dir($"ando-child-{Hex}", TimeSpan.FromMinutes(1));
        var tar = FileEntry($"ando-project-{Hex}.tar", TimeSpan.FromSeconds(5));
        var lookAlike = Dir("ando-release-tools", TimeSpan.FromDays(3));

        var exit = await ScratchCleanCommand.ExecuteAsync(_root, TimeSpan.Zero, dryRun: true, repoRoot: null, _logger);

        exit.ShouldBe(0);
        _logger.InfoMessages.ShouldContain(m => m.Contains("Would remove: " + child));
        _logger.InfoMessages.ShouldContain(m => m.Contains("Would remove: " + tar));
        _logger.InfoMessages.ShouldNotContain(m => m.Contains(lookAlike));
        Directory.Exists(child).ShouldBeTrue();
        File.Exists(tar).ShouldBeTrue();
    }

    [Fact]
    public async Task Remove_TakesOnlyEntriesOlderThanTheAge()
    {
        var old = Dir($"ando-steptree-{Hex}", TimeSpan.FromHours(3));
        var young = Dir($"ando-release-{Hex.Replace('0', 'a')}", TimeSpan.FromMinutes(10));

        var exit = await ScratchCleanCommand.ExecuteAsync(_root, TimeSpan.FromHours(2), dryRun: false, repoRoot: null, _logger);

        exit.ShouldBe(0);
        Directory.Exists(old).ShouldBeFalse();
        Directory.Exists(young).ShouldBeTrue();
    }

    [Fact]
    public async Task Remove_RefusesAnAgeUnderOneHour_AndRemovesNothing()
    {
        var child = Dir($"ando-child-{Hex}", TimeSpan.FromDays(2));

        var exit = await ScratchCleanCommand.ExecuteAsync(_root, TimeSpan.FromMinutes(59), dryRun: false, repoRoot: null, _logger);

        exit.ShouldBe(1);
        _logger.ErrorMessages.ShouldContain(m => m.Contains("--dry-run"));
        Directory.Exists(child).ShouldBeTrue();
    }

    [Fact]
    public async Task Worktrees_GoByLock_StaleRemoved_HeldAndLockless_Kept()
    {
        var stale = Dir("ando-ref-0123456789ab-01234567", TimeSpan.Zero);
        File.WriteAllText(stale + ".lock", "");
        var held = Dir("ando-ref-0123456789ab-89abcdef", TimeSpan.Zero);
        using var heldLock = new FileStream(held + ".lock", FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        var noLock = Dir("ando-ref-0123456789ab-aaaaaaaa", TimeSpan.FromDays(5));

        RefWorktree.ListWorktrees(_root).ShouldBe(
        [
            (stale, RefWorktree.WorktreeState.Stale),
            (held, RefWorktree.WorktreeState.Held),
            (noLock, RefWorktree.WorktreeState.NoLock),
        ], ignoreOrder: true);

        var dry = await ScratchCleanCommand.ExecuteAsync(_root, TimeSpan.FromDays(1), dryRun: true, repoRoot: null, _logger);
        dry.ShouldBe(0);
        Directory.Exists(stale).ShouldBeTrue();
        _logger.InfoMessages.ShouldContain(m => m.Contains("Would remove (stale): " + stale));

        var exit = await ScratchCleanCommand.ExecuteAsync(_root, TimeSpan.FromDays(1), dryRun: false, repoRoot: null, _logger);

        exit.ShouldBe(0);
        Directory.Exists(stale).ShouldBeFalse();
        File.Exists(stale + ".lock").ShouldBeFalse();
        Directory.Exists(held).ShouldBeTrue();
        Directory.Exists(noLock).ShouldBeTrue(); // age never applies to worktrees
    }

    [Fact]
    public async Task SystemTemp_IsNeverListedOrSwept()
    {
        var exit = await ScratchCleanCommand.ExecuteAsync(Path.GetTempPath(), TimeSpan.Zero, dryRun: true, repoRoot: null, _logger);

        exit.ShouldBe(0);
        _logger.InfoMessages.ShouldContain(m => m.Contains("system temp folder"));
        _logger.InfoMessages.ShouldNotContain(m => m.Contains("Would remove:"));
    }

    [Fact]
    public void FindOldEntries_MatchesTheSweep()
    {
        var old = Dir($"ando-child-{Hex}", TimeSpan.FromDays(2));
        var young = FileEntry($"ando-project-files-{Hex}.lst", TimeSpan.FromHours(1));

        HostScratch.FindOldEntries(_root, HostScratch.SweepAge).Select(e => e.FullName).ShouldBe([old]);
        HostScratch.SweepOldFiles(_root);
        Directory.Exists(old).ShouldBeFalse();
        File.Exists(young).ShouldBeTrue();
    }

    [Theory]
    [InlineData("0", 0)]
    [InlineData("30m", 30)]
    [InlineData("12h", 720)]
    [InlineData("1d", 1440)]
    [InlineData("3650d", 3650 * 1440)]
    public void TryParseAge_Accepts(string value, int minutes)
    {
        ScratchCleanCommand.TryParseAge(value, out var age).ShouldBeTrue();
        age.ShouldBe(TimeSpan.FromMinutes(minutes));
    }

    [Theory]
    [InlineData("1")]
    [InlineData("-1h")]
    [InlineData("1.5h")]
    [InlineData("h")]
    [InlineData("2w")]
    [InlineData("")]
    [InlineData("99999999d")]
    [InlineData("3651d")]
    public void TryParseAge_Rejects(string value)
    {
        ScratchCleanCommand.TryParseAge(value, out _).ShouldBeFalse();
    }

    [Theory]
    [InlineData(new[] { "clean" }, null)]
    [InlineData(new[] { "clean", "--scratch", "--older-than", "0", "--dry-run" }, null)]
    [InlineData(new[] { "clean", "--all", "-f", "x.csando" }, null)]
    [InlineData(new[] { "clean", "--scrach" }, "Unknown option for clean: --scrach")]
    [InlineData(new[] { "clean", "--older-than", "1d" }, "only with --scratch")]
    [InlineData(new[] { "clean", "--scratch", "--older-than", "1w" }, "--older-than 1w")]
    [InlineData(new[] { "clean", "--scratch", "--older-than" }, "--older-than needs a value")]
    public void FindCleanFlagError(string[] args, string? expected)
    {
        var error = AndoCli.FindCleanFlagError(args);
        if (expected == null) error.ShouldBeNull();
        else error!.ShouldContain(expected);
    }
}

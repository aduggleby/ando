// =============================================================================
// StaleContainerSweeperTests.cs
//
// Summary: Unit tests for StaleContainerSweeper.
//
// Verifies only exited, Ando-owned containers older than the grace period are
// removed, and that other containers and Docker failures are left alone.
// =============================================================================

using Ando.Server.BuildExecution;
using Microsoft.Extensions.Logging.Abstractions;

namespace Ando.Server.Tests.Unit.BuildExecution;

public class StaleContainerSweeperTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 18, 12, 0, 0, TimeSpan.Zero);
    private static readonly TimeSpan Grace = TimeSpan.FromMinutes(10);

    private sealed class FakeDocker : IDockerCommandRunner
    {
        public List<string> Inspect { get; } = [];
        public int PsExit { get; set; }
        public List<IReadOnlyList<string>> Calls { get; } = [];

        public Task<DockerCommandResult> RunAsync(IReadOnlyList<string> args, CancellationToken cancellationToken)
        {
            Calls.Add(args);
            return Task.FromResult(args[0] switch
            {
                "ps" => new DockerCommandResult(PsExit, string.Join('\n', Inspect.Select((_, i) => $"id{i}"))),
                "inspect" => new DockerCommandResult(0, string.Join('\n', Inspect)),
                _ => new DockerCommandResult(0, ""),
            });
        }

        public List<string> Removed => Calls.Where(c => c[0] == "rm").Select(c => c[^1]).ToList();
    }

    private static string Row(string id, string name, string label = "", string status = "exited", string? finished = null) =>
        $"{id}\t/{name}\t{label}\t{status}\t{finished ?? Now.AddHours(-9).ToString("O")}";

    private static async Task<(IReadOnlyList<string> Names, FakeDocker Docker)> Sweep(params string[] rows)
    {
        var docker = new FakeDocker();
        docker.Inspect.AddRange(rows);
        var names = await new StaleContainerSweeper(docker, NullLogger<StaleContainerSweeper>.Instance)
            .SweepAsync(Now, Grace, CancellationToken.None);
        return (names, docker);
    }

    [Fact]
    public async Task RemovesWorkspaceAndE2eContainersByName()
    {
        var (names, docker) = await Sweep(
            Row("id0", "ando-workspace-3422a11e"),
            Row("id1", "ando-e2e-server"),
            Row("id2", "ando-e2e-postgres"),
            Row("id3", "ando-e2e-sqlserver"));

        names.ShouldBe(["ando-workspace-3422a11e", "ando-e2e-server", "ando-e2e-postgres", "ando-e2e-sqlserver"]);
        docker.Removed.ShouldBe(["id0", "id1", "id2", "id3"]);
    }

    [Fact]
    public async Task RemovesContainerWithOwnerLabelEvenWithOtherName()
    {
        var (names, _) = await Sweep(Row("id0", "ando-myrepo-0123abcd", label: "true"));

        names.ShouldBe(["ando-myrepo-0123abcd"]);
    }

    [Theory]
    [InlineData("postgres")]
    [InlineData("ando-server")]
    [InlineData("ando-workspace-xyz")]
    [InlineData("ando-workspace-3422a11e-extra")]
    [InlineData("my-ando-e2e-server")]
    [InlineData("ando-e2e-other")]
    public async Task LeavesForeignContainersAlone(string name)
    {
        var (names, docker) = await Sweep(Row("id0", name));

        names.ShouldBeEmpty();
        docker.Removed.ShouldBeEmpty();
    }

    [Fact]
    public async Task LeavesLabelWithOtherValueAlone()
    {
        var (names, _) = await Sweep(Row("id0", "something", label: "false"));

        names.ShouldBeEmpty();
    }

    [Fact]
    public async Task LeavesRecentlyStoppedContainerAlone()
    {
        var (names, _) = await Sweep(
            Row("id0", "ando-workspace-3422a11e", finished: Now.AddMinutes(-2).ToString("O")),
            Row("id1", "ando-e2e-server", finished: Now.AddMinutes(-11).ToString("O")));

        names.ShouldBe(["ando-e2e-server"]);
    }

    [Fact]
    public async Task LeavesNonExitedContainerAlone()
    {
        var (names, _) = await Sweep(Row("id0", "ando-workspace-3422a11e", status: "running"));

        names.ShouldBeEmpty();
    }

    [Fact]
    public async Task OnlyListsExitedContainers()
    {
        var (_, docker) = await Sweep(Row("id0", "ando-workspace-3422a11e"));

        docker.Calls[0].ShouldBe(["ps", "-a", "--filter", "status=exited", "--format", "{{.ID}}"]);
    }

    [Fact]
    public async Task DockerFailureRemovesNothing()
    {
        var docker = new FakeDocker { PsExit = 1 };
        docker.Inspect.Add(Row("id0", "ando-workspace-3422a11e"));

        var names = await new StaleContainerSweeper(docker, NullLogger<StaleContainerSweeper>.Instance)
            .SweepAsync(Now, Grace, CancellationToken.None);

        names.ShouldBeEmpty();
        docker.Removed.ShouldBeEmpty();
    }
}

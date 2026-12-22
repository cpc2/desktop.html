using System.Text.Json.Nodes;
using DesktopHtml.Core;
using DesktopHtml.Core.Logging;

namespace DesktopHtml.Tests;

public sealed class LogServiceTests
{
    [Fact]
    public async Task ParallelWriters_LoseNothing()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(temp.Path);
        // Two instances stand in for the desktop and a CLI command running next to it.
        var writers = new[] { new LogService(paths), new LogService(paths) };

        await Task.WhenAll(Enumerable.Range(0, 8).Select(worker => Task.Run(async () =>
        {
            for (var i = 0; i < 50; i++)
            {
                await writers[worker % 2].InfoAsync("test", $"worker {worker} line {i}");
            }
        })));

        var lines = writers[0].ReadLines(5000);
        Assert.Equal(400, lines.Count);
        Assert.All(lines, line => Assert.NotNull(System.Text.Json.Nodes.JsonNode.Parse(line)));
    }

    [Fact]
    public async Task WriteAndReadLines_ReturnsRecentEntries()
    {
        using var temp = TempDirectory.Create();
        var service = new LogService(CreatePaths(temp.Path));

        await service.InfoAsync("test", "first");
        await service.ErrorAsync("test", "second", new JsonObject { ["code"] = 5 });

        var lines = service.ReadLines(1);

        Assert.Single(lines);
        Assert.Contains("second", lines[0]);
    }

    [Fact]
    public async Task Log_RotatesInsteadOfGrowingForever()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(temp.Path);
        var service = new LogService(paths, maxFileBytes: 2_000);

        for (var i = 0; i < 100; i++)
        {
            await service.InfoAsync("test", $"entry {i}");
        }

        Assert.True(Directory.GetFiles(paths.LogsDirectory).Length == 2);
        Assert.All(Directory.GetFiles(paths.LogsDirectory), file => Assert.True(new FileInfo(file).Length < 3_000));
        Assert.Contains("entry 99", service.ReadLines(1)[0]);
    }

    [Fact]
    public async Task EntriesBelowMinimumLevel_AreDropped()
    {
        using var temp = TempDirectory.Create();
        var service = new LogService(CreatePaths(temp.Path));

        await service.DebugAsync("test", "noise");
        await service.WarningAsync("test", "signal");

        Assert.Contains("signal", Assert.Single(service.ReadLines()));
    }

    private static AppPaths CreatePaths(string root)
    {
        return new AppPaths(
            root,
            Path.Combine(root, "config.json"),
            Path.Combine(root, "state.json"),
            Path.Combine(root, "logs"),
            Path.Combine(root, "skins"),
            Path.Combine(root, "storage"),
            Path.Combine(root, "backups"),
            Path.Combine(root, "webview2"));
    }
}

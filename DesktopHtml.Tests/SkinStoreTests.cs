using DesktopHtml.Core;
using DesktopHtml.Core.Backups;
using DesktopHtml.Core.Configuration;
using DesktopHtml.Core.Skins;

namespace DesktopHtml.Tests;

public sealed class SkinStoreTests
{
    [Fact]
    public async Task InstallAsync_CopiesValidSkinIntoAppData()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");

        var manifest = await new SkinStore(paths).InstallAsync(source, overwrite: false);

        Assert.Equal("example.valid", manifest.Id);
        Assert.True(File.Exists(Path.Combine(paths.SkinsDirectory, "example.valid", "manifest.json")));
        Assert.True(File.Exists(Path.Combine(paths.SkinsDirectory, "example.valid", "index.html")));
    }

    [Fact]
    public async Task InstallAsync_RequiresForceToOverwriteInstalledSkin()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");
        var store = new SkinStore(paths);

        await store.InstallAsync(source, overwrite: false);

        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            store.InstallAsync(source, overwrite: false));
        Assert.Contains("--force", ex.Message);

        await store.InstallAsync(source, overwrite: true);
    }

    [Fact]
    public async Task InstallAsync_WithBackupService_BacksUpOverwrittenSkin()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");
        var backupService = new BackupService(paths, "test");
        var store = new SkinStore(paths, backupService: backupService);

        await store.InstallAsync(source, overwrite: false);
        await File.WriteAllTextAsync(Path.Combine(paths.SkinsDirectory, "example.valid", "old.txt"), "old");
        await store.InstallAsync(source, overwrite: true);

        var backup = Assert.Single(await backupService.ListAsync());
        Assert.Equal(BackupKinds.Skin, backup.Kind);
        Assert.True(File.Exists(Path.Combine(paths.BackupsDirectory, backup.Id, "payload", "old.txt")));
    }

    [Fact]
    public async Task ActivateAsync_UpdatesRuntimeConfig()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");
        var store = new SkinStore(paths);
        await store.InstallAsync(source, overwrite: false);
        var config = ConfigService.CreateDefault();

        await store.ActivateAsync(config, "example.valid", "index.html");

        Assert.Equal("single-monitor", config.Skins.ActiveMode);
        Assert.Equal("example.valid", config.Skins.ActiveSkinId);
        Assert.Equal("index.html", config.Skins.Entry);
    }

    [Fact]
    public async Task ActivateAsync_InPerMonitorMode_ShowsTheSkinOnEveryMonitor()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var store = new SkinStore(paths);
        await store.InstallAsync(CreateSkin(temp.Path, "example.old", "Old Skin"), overwrite: false);
        await store.InstallAsync(CreateSkin(temp.Path, "example.new", "New Skin"), overwrite: false);
        var config = ConfigService.CreateDefault();
        await store.AssignMonitorAsync(config, @"\\.\DISPLAY1", "example.old", "index.html");

        await store.ActivateAsync(config, "example.new", "index.html");

        Assert.Equal("per-monitor", config.Skins.ActiveMode);
        Assert.Equal("example.new", config.Skins.ActiveSkinId);
        // One monitor with an assignment of its own, and one without.
        Assert.Equal("example.new", (await store.ResolveForMonitorAsync(config, @"\\.\DISPLAY1")).Manifest.Id);
        Assert.Equal("example.new", (await store.ResolveForMonitorAsync(config, @"\\.\DISPLAY2")).Manifest.Id);
    }

    [Fact]
    public async Task AssignMonitorAsync_ResolvesAssignedMonitorSkin()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");
        var store = new SkinStore(paths);
        await store.InstallAsync(source, overwrite: false);
        var config = ConfigService.CreateDefault();

        await store.AssignMonitorAsync(config, @"\\.\DISPLAY2", "example.valid", "index.html");
        var resolved = await store.ResolveForMonitorAsync(config, @"\\.\DISPLAY2");

        Assert.Equal("per-monitor", config.Skins.ActiveMode);
        Assert.Equal("example.valid", config.Skins.PerMonitor[@"\\.\DISPLAY2"].SkinId);
        Assert.Equal("example.valid", resolved.Manifest.Id);
    }

    [Fact]
    public async Task ResolveForMonitorAsync_FallsBackToActiveSkin()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");
        var store = new SkinStore(paths);
        await store.InstallAsync(source, overwrite: false);
        var config = ConfigService.CreateDefault();
        await store.ActivateAsync(config, "example.valid", "index.html");

        var resolved = await store.ResolveForMonitorAsync(config, @"\\.\DISPLAY3");

        Assert.Equal("example.valid", resolved.Manifest.Id);
    }

    [Fact]
    public async Task AssignSpanningAsync_UpdatesSpanningConfig()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");
        var store = new SkinStore(paths);
        await store.InstallAsync(source, overwrite: false);
        var config = ConfigService.CreateDefault();

        await store.AssignSpanningAsync(config, "example.valid", "index.html", [@"\\.\DISPLAY2", @"\\.\DISPLAY3"]);
        var resolved = await store.ResolveSpanningAsync(config);

        Assert.Equal("spanning", config.Skins.ActiveMode);
        Assert.Equal("example.valid", config.Skins.Spanning.SkinId);
        Assert.Equal("index.html", config.Skins.Spanning.Entry);
        Assert.Equal([@"\\.\DISPLAY2", @"\\.\DISPLAY3"], config.Skins.Spanning.Monitors);
        Assert.Equal("example.valid", resolved.Manifest.Id);
    }

    [Fact]
    public void SetActiveMode_RejectsUnknownMode()
    {
        var store = new SkinStore(CreatePaths(Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"))));
        var config = ConfigService.CreateDefault();

        Assert.Throws<InvalidOperationException>(() => store.SetActiveMode(config, "banana"));
    }

    [Fact]
    public async Task InstallAsync_InstallsFromZipPackage()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.zipped", "Zipped Skin");
        var zipPath = Path.Combine(temp.Path, "example.zipped-0.1.0.zip");
        System.IO.Compression.ZipFile.CreateFromDirectory(source, zipPath, System.IO.Compression.CompressionLevel.Fastest, includeBaseDirectory: false);

        var manifest = await new SkinStore(paths).InstallAsync(zipPath, overwrite: false);

        Assert.Equal("example.zipped", manifest.Id);
        Assert.True(File.Exists(Path.Combine(paths.SkinsDirectory, "example.zipped", "index.html")));
    }

    [Fact]
    public async Task InstallAsync_InstallsFromZipWithWrappingDirectory()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.wrapped", "Wrapped Skin");
        var zipPath = Path.Combine(temp.Path, "wrapped.zip");
        System.IO.Compression.ZipFile.CreateFromDirectory(source, zipPath, System.IO.Compression.CompressionLevel.Fastest, includeBaseDirectory: true);

        var manifest = await new SkinStore(paths).InstallAsync(zipPath, overwrite: false);

        Assert.Equal("example.wrapped", manifest.Id);
        Assert.True(File.Exists(Path.Combine(paths.SkinsDirectory, "example.wrapped", "manifest.json")));
    }

    [Fact]
    public async Task Delete_Succeeds_WhenSkinExistsAndIsNotInUse()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");
        var store = new SkinStore(paths);
        await store.InstallAsync(source, overwrite: false);
        var config = ConfigService.CreateDefault();
        config.Skins.ActiveSkinId = "some-other-skin";

        var storageDir = Path.Combine(paths.StorageDirectory, "example.valid");
        Directory.CreateDirectory(storageDir);
        File.WriteAllText(Path.Combine(storageDir, "data.json"), "{}");

        Assert.True(Directory.Exists(Path.Combine(paths.SkinsDirectory, "example.valid")));

        // Permanent delete keeps test runs from filling the user's Recycle Bin.
        store.Delete(config, "example.valid", toRecycleBin: false);

        Assert.False(Directory.Exists(Path.Combine(paths.SkinsDirectory, "example.valid")));
        Assert.False(Directory.Exists(storageDir));
    }

    [Fact]
    public void Delete_Throws_WhenSkinDoesNotExist()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var store = new SkinStore(paths);
        var config = ConfigService.CreateDefault();

        Assert.Throws<DirectoryNotFoundException>(() => store.Delete(config, "nonexistent"));
    }

    [Fact]
    public async Task Delete_Throws_WhenSkinIsActive()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");
        var store = new SkinStore(paths);
        await store.InstallAsync(source, overwrite: false);
        var config = ConfigService.CreateDefault();
        config.Skins.ActiveSkinId = "example.valid";

        var ex = Assert.Throws<InvalidOperationException>(() => store.Delete(config, "example.valid"));
        Assert.Contains("active skin", ex.Message);
    }

    [Fact]
    public async Task Delete_Throws_WhenSkinIsAssignedToMonitor()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");
        var store = new SkinStore(paths);
        await store.InstallAsync(source, overwrite: false);
        var config = ConfigService.CreateDefault();
        config.Skins.ActiveSkinId = "some-other-skin";
        config.Skins.PerMonitor[@"\\.\DISPLAY2"] = new MonitorSkinAssignment
        {
            SkinId = "example.valid"
        };

        var ex = Assert.Throws<InvalidOperationException>(() => store.Delete(config, "example.valid"));
        Assert.Contains("assigned to one or more monitors", ex.Message);
    }

    [Fact]
    public async Task Delete_Throws_WhenSkinIsAssignedToSpanning()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var source = CreateSkin(temp.Path, "example.valid", "Example Skin");
        var store = new SkinStore(paths);
        await store.InstallAsync(source, overwrite: false);
        var config = ConfigService.CreateDefault();
        config.Skins.ActiveSkinId = "some-other-skin";
        config.Skins.Spanning.SkinId = "example.valid";

        var ex = Assert.Throws<InvalidOperationException>(() => store.Delete(config, "example.valid"));
        Assert.Contains("assigned to spanning mode", ex.Message);
    }

    [Fact]
    public async Task ArrangeAsync_DecidesEveryScreenAtOnce_AndKeepsUnpluggedOnes()
    {
        using var temp = TempDirectory.Create();
        var paths = CreatePaths(Path.Combine(temp.Path, "appdata"));
        var store = new SkinStore(paths);
        await store.InstallAsync(CreateSkin(temp.Path, "example.valid", "Example Skin"), overwrite: false);
        var config = ConfigService.CreateDefault();
        config.Skins.PerMonitor["unplugged"] = new MonitorSkinAssignment { SkinId = "some-other-skin" };

        await store.ArrangeAsync(config, new Dictionary<string, MonitorSkinAssignment>
        {
            ["main"] = new() { SkinId = "example.valid" },
            ["side"] = new() { SkinId = MonitorSkinAssignment.Nothing }
        }, "main");

        Assert.Equal("per-monitor", config.Skins.ActiveMode);
        Assert.Equal("example.valid", config.Skins.ActiveSkinId);
        Assert.Equal("index.html", config.Skins.PerMonitor["main"].Entry);
        Assert.True(config.Skins.PerMonitor["side"].IsNothing);
        Assert.Equal("some-other-skin", config.Skins.PerMonitor["unplugged"].SkinId);
    }

    [Fact]
    public async Task ArrangeAsync_ChangesNothingWhenOneSkinIsMissing()
    {
        using var temp = TempDirectory.Create();
        var store = new SkinStore(CreatePaths(Path.Combine(temp.Path, "appdata")));
        await store.InstallAsync(CreateSkin(temp.Path, "example.valid", "Example Skin"), overwrite: false);
        var config = ConfigService.CreateDefault();

        await Assert.ThrowsAnyAsync<Exception>(() => store.ArrangeAsync(config, new Dictionary<string, MonitorSkinAssignment>
        {
            ["main"] = new() { SkinId = "example.valid" },
            ["side"] = new() { SkinId = "example.missing" }
        }, "main"));

        Assert.Empty(config.Skins.PerMonitor);
    }

    [Fact]
    public async Task ActivateAsync_LeavesEmptyScreensEmpty_UnlessAllAre()
    {
        using var temp = TempDirectory.Create();
        var store = new SkinStore(CreatePaths(Path.Combine(temp.Path, "appdata")));
        await store.InstallAsync(CreateSkin(temp.Path, "example.valid", "Example Skin"), overwrite: false);
        var config = ConfigService.CreateDefault();
        await store.AssignMonitorAsync(config, "main", "example.valid", null);
        await store.AssignMonitorAsync(config, "side", MonitorSkinAssignment.Nothing, null);

        await store.ActivateAsync(config, "example.valid", null);
        Assert.True(config.Skins.PerMonitor["side"].IsNothing);

        config.Skins.PerMonitor.Remove("main");
        await store.ActivateAsync(config, "example.valid", null);
        Assert.Equal("example.valid", config.Skins.PerMonitor["side"].SkinId);
    }

    [Fact]
    public void ReleaseLeftovers_ForgetsChoicesNoScreenShows()
    {
        using var temp = TempDirectory.Create();
        var store = new SkinStore(CreatePaths(temp.Path));
        var config = ConfigService.CreateDefault();
        config.Skins.ActiveMode = "per-monitor";
        config.Skins.ActiveSkinId = "example.old";
        config.Skins.Spanning.SkinId = "example.old";
        config.Skins.PerMonitor["main"] = new MonitorSkinAssignment { SkinId = "example.shown", Entry = "index.html" };

        // The second monitor has no assignment, so it still shows the active skin.
        Assert.True(store.ReleaseLeftovers(config, "example.old", ["main", "side"]));
        Assert.Null(config.Skins.Spanning.SkinId);
        Assert.Equal("example.old", config.Skins.ActiveSkinId);

        Assert.True(store.ReleaseLeftovers(config, "example.old", ["main"]));
        Assert.Equal("example.shown", config.Skins.ActiveSkinId);
        Assert.False(store.ReleaseLeftovers(config, "example.old", ["main"]));
    }

    private static string CreateSkin(string root, string id, string name)
    {
        var skinRoot = Path.Combine(root, "source-skin");
        Directory.CreateDirectory(skinRoot);
        File.WriteAllText(Path.Combine(skinRoot, "manifest.json"), $$"""
{
  "schemaVersion": 1,
  "id": "{{id}}",
  "name": "{{name}}",
  "version": "0.1.0",
  "author": "test",
  "entry": "index.html",
  "permissions": {
    "fullTrust": true,
    "network": true,
    "rawExecution": true
  }
}
""");
        File.WriteAllText(Path.Combine(skinRoot, "index.html"), "<!doctype html><title>test</title>");
        return skinRoot;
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

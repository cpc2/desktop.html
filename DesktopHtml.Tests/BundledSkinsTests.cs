using DesktopHtml.Core;
using DesktopHtml.Core.Skins;

namespace DesktopHtml.Tests;

public sealed class BundledSkinsTests : IDisposable
{
    private const string Id = BundledSkins.DefaultId;
    private readonly TempDirectory _temp = TempDirectory.Create();
    private readonly AppPaths _paths;
    private readonly string _source;

    public BundledSkinsTests()
    {
        var home = Path.Combine(_temp.Path, "home");
        _paths = new AppPaths(home, "", "", "", Path.Combine(home, "skins"), "", "", "");
        _source = Path.Combine(_temp.Path, "app-skins");
        Ship("one");
    }

    public void Dispose() => _temp.Dispose();

    [Fact]
    public async Task EverySkinInTheRepository_IsValid()
    {
        var directories = Directory.GetDirectories(Repository.Skins);
        Assert.True(directories.Length >= 4);

        foreach (var directory in directories)
        {
            var result = await new SkinValidator().ValidateAsync(directory, strict: true);
            Assert.True(result.IsValid, $"{Path.GetFileName(directory)}: {string.Join("; ", result.Errors)}");
            Assert.Equal(Path.GetFileName(directory), result.Manifest?.Id);
        }
    }

    [Fact]
    public void DeskHelper_IsTheSameInEverySkin()
    {
        var copies = Directory.GetFiles(Repository.Skins, "desk.js", SearchOption.AllDirectories).Select(File.ReadAllText).ToArray();
        Assert.Equal(5, copies.Length);
        Assert.Single(copies.Distinct());
    }

    [Fact]
    public void Install_UpdatesAnUntouchedSkin()
    {
        Install();
        Assert.Equal("one", Installed());

        Ship("two");
        Install();
        Assert.Equal("two", Installed());
    }

    [Fact]
    public void Install_LeavesAnEditedSkinAlone()
    {
        Install();
        File.WriteAllText(InstalledFile, "mine");
        Ship("two");
        Install();
        Assert.Equal("mine", Installed());
    }

    [Fact]
    public void Install_LeavesASkinThatWasThereBefore()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(InstalledFile)!);
        File.WriteAllText(InstalledFile, "mine");
        Install();
        Ship("two");
        Install();
        Assert.Equal("mine", Installed());
    }

    [Fact]
    public void Install_DoesNotBringBackADeletedSkin()
    {
        Install();
        Directory.Delete(Path.GetDirectoryName(InstalledFile)!, recursive: true);
        Ship("two");
        Install();
        Assert.False(File.Exists(InstalledFile));
    }

    [Fact]
    public async Task Fallback_ComesFromTheApp()
    {
        var skin = await new BundledSkins(_paths, Repository.Skins).ResolveFallbackAsync();
        Assert.StartsWith(Repository.Skins, skin.Directory);
    }

    private string InstalledFile => Path.Combine(_paths.SkinsDirectory, Id, "index.html");

    private string Installed() => File.ReadAllText(InstalledFile);

    private void Install() => new BundledSkins(_paths, _source).Install();

    private void Ship(string content)
    {
        var directory = Path.Combine(_source, Id);
        Directory.CreateDirectory(directory);
        File.WriteAllText(Path.Combine(directory, "manifest.json"), "{}");
        File.WriteAllText(Path.Combine(directory, "index.html"), content);
        // Two writes in the same clock tick would otherwise look like the same file.
        File.SetLastWriteTimeUtc(Path.Combine(directory, "index.html"), DateTime.UtcNow.AddMinutes(content.Length + content[0]));
    }
}

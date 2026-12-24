using DesktopHtml.Core;
using DesktopHtml.Core.Skins;

namespace DesktopHtml.Tests;

public sealed class SkinPreviewStoreTests : IDisposable
{
    private readonly TempDirectory _temp = TempDirectory.Create();
    private readonly SkinPreviewStore _store;
    private readonly string _skin;

    public SkinPreviewStoreTests()
    {
        _store = new SkinPreviewStore(new AppPaths(_temp.Path, "", "", "", "", "", "", ""));
        _skin = Path.Combine(_temp.Path, "skin");
        Directory.CreateDirectory(_skin);
    }

    public void Dispose() => _temp.Dispose();

    [Theory]
    [InlineData(@"\\.\DISPLAY1", true, "primary")]
    [InlineData(@"\\.\DISPLAY1", false, "DISPLAY1")]
    [InlineData("span", false, "span")]
    [InlineData(@"..\..", false, "screen")]
    public void ScreenName_IsAlwaysAFileName(string monitorId, bool isPrimary, string expected) =>
        Assert.Equal(expected, SkinPreviewStore.ScreenName(monitorId, isPrimary));

    [Fact]
    public async Task Describe_PutsThePrimaryFirst_AndPrefersPicturesTakenHere()
    {
        File.WriteAllText(Path.Combine(_skin, "preview.jpg"), "shipped");
        File.WriteAllText(Path.Combine(_skin, "preview-second.png"), "shipped");
        Assert.Equal(["primary:True", "second:True"], Describe());

        await _store.SaveAsync("example", "DISPLAY1", [1], [2]);
        Assert.Equal(["primary:True", "DISPLAY1:False"], Describe());

        await _store.SaveAsync("example", "primary", [1], [2]);
        Assert.Equal(["primary:False", "DISPLAY1:False"], Describe());

        _store.Delete("example");
        Assert.Equal(["primary:True", "second:True"], Describe());
    }

    private string[] Describe() => _store.Describe("example", _skin)
        .Select(picture => $"{picture!["screen"]}:{picture["shipped"]!.GetValue<bool>()}")
        .ToArray();
}

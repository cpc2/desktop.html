using System.Text.RegularExpressions;
using DesktopHtml.Core.Skins;

namespace DesktopHtml.Tests;

public sealed class SkinScaffoldServiceTests
{
    [Theory]
    [InlineData("blank")]
    [InlineData("sampler")]
    [InlineData("vitrail")]
    [InlineData("counterweight")]
    [InlineData("keeper")]
    [InlineData("long-dog")]
    [InlineData("cut-and-paste")]
    [InlineData("rabbits")]
    public async Task ScaffoldAsync_CreatesValidSkin(string template)
    {
        using var temp = TempDirectory.Create();
        var target = Path.Combine(temp.Path, template);

        var result = await new SkinScaffoldService(Repository.Skins).ScaffoldAsync("example.scaffold", target, template);
        var validation = await new SkinValidator().ValidateAsync(result.Directory, strict: true);

        Assert.Equal("example.scaffold", result.SkinId);
        Assert.Equal(template, result.Template);
        Assert.Equal("example.scaffold", validation.Manifest?.Id);
        Assert.True(validation.IsValid, string.Join(Environment.NewLine, validation.Errors));
        Assert.Contains("manifest.json", result.Files);
        Assert.Contains("index.html", result.Files);
        Assert.Contains("AGENTS.md", result.Files);
        if (template == "rabbits")
        {
            Assert.Contains("rabbits-theme.js", result.Files);
        }
    }

    [Fact]
    public async Task ScaffoldAsync_TypesCoverTheWholeBridge()
    {
        using var temp = TempDirectory.Create();
        var result = await new SkinScaffoldService().ScaffoldAsync("example.types", temp.Path, "blank");
        var types = await File.ReadAllTextAsync(Path.Combine(result.Directory, "desktop.d.ts"));

        var script = await File.ReadAllTextAsync(Path.Combine(Repository.Root, "DesktopHtml.App", "DesktopBridgeBootstrap.cs"));
        var bridge = script[script.IndexOf("window.desktop = {", StringComparison.Ordinal)..];
        var methods = Regex.Matches(bridge, @"^\s+(\w+): .*=>", RegexOptions.Multiline).Select(match => match.Groups[1].Value).ToArray();

        Assert.True(methods.Length > 70, $"Found only {methods.Length} methods.");
        Assert.All(methods, method => Assert.Matches($@"\b{method}\(", types));
    }

    [Fact]
    public async Task ScaffoldAsync_RejectsNonEmptyDirectoryWithoutOverwrite()
    {
        using var temp = TempDirectory.Create();
        var target = Path.Combine(temp.Path, "skin");
        Directory.CreateDirectory(target);
        await File.WriteAllTextAsync(Path.Combine(target, "existing.txt"), "keep me");

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            new SkinScaffoldService().ScaffoldAsync("example.scaffold", target, "blank"));
    }
}

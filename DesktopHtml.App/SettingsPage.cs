namespace DesktopHtml.App;

/// <summary>The settings UI: the files in Settings/, embedded into the executable.</summary>
internal static class SettingsPage
{
    private const string Prefix = "Settings/";

    /// <summary>Writes the page to a folder and returns the file to open.</summary>
    public static async Task<string> WriteAsync(string directory)
    {
        Directory.CreateDirectory(directory);
        var assembly = typeof(SettingsPage).Assembly;
        foreach (var name in assembly.GetManifestResourceNames().Where(name => name.StartsWith(Prefix, StringComparison.Ordinal)))
        {
            await using var source = assembly.GetManifestResourceStream(name)!;
            await using var target = File.Create(Path.Combine(directory, name[Prefix.Length..]));
            await source.CopyToAsync(target);
        }

        return Path.Combine(directory, "index.html");
    }
}

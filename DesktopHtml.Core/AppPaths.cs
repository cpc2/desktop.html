namespace DesktopHtml.Core;

public sealed record AppPaths(
    string Root,
    string ConfigFile,
    string StateFile,
    string LogsDirectory,
    string SkinsDirectory,
    string StorageDirectory,
    string BackupsDirectory,
    string WebViewUserDataDirectory)
{
    /// <summary>Points a second, isolated instance at its own data folder (testing, trying out skins).</summary>
    public const string HomeVariable = "DESKTOP_HTML_HOME";

    public static AppPaths CreateDefault()
    {
        var home = Environment.GetEnvironmentVariable(HomeVariable);
        var root = !string.IsNullOrWhiteSpace(home)
            ? Path.GetFullPath(home)
            : Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "desktop-html");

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

    public void EnsureCreated()
    {
        Directory.CreateDirectory(Root);
        Directory.CreateDirectory(LogsDirectory);
        Directory.CreateDirectory(SkinsDirectory);
        Directory.CreateDirectory(StorageDirectory);
        Directory.CreateDirectory(BackupsDirectory);
        Directory.CreateDirectory(WebViewUserDataDirectory);
    }
}

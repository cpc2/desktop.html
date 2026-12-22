namespace DesktopHtml.App;

/// <summary>Serves the settings UI from SettingsPage.html, which is embedded
/// into the executable.</summary>
public static class SettingsPage
{
    // Read on demand: the settings window is rarely opened, so its page should not stay in memory.
    public static string Html
    {
        get
        {
            using var stream = typeof(SettingsPage).Assembly.GetManifestResourceStream("DesktopHtml.App.SettingsPage.html")
                ?? throw new InvalidOperationException("Embedded resource 'DesktopHtml.App.SettingsPage.html' is missing.");
            using var reader = new StreamReader(stream);
            return reader.ReadToEnd();
        }
    }
}

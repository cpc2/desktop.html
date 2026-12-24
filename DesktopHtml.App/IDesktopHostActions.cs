using System.Text.Json.Nodes;
using DesktopHtml.Core.Placement;
using DesktopHtml.Core.Skins;

namespace DesktopHtml.App;

/// <summary>What skins, the tray menu, and the CLI can ask of the running host. Callable from any thread.</summary>
internal interface IDesktopHostActions
{
    Task ReloadSkinAsync();
    Task ReloadMonitorSkinAsync(string monitorId);

    /// <summary>Makes the in-memory configuration take effect.</summary>
    Task RefreshHostWindowsAsync();

    /// <summary>Picks up a config.json written by another process, and reloads the given skin if it is showing.</summary>
    Task ReloadConfigAsync(string? changedSkinId);

    Task OpenSettingsAsync();
    Task OpenLogsAsync();
    Task SetSafeModeAsync(bool enabled);
    Task<PlacementDiagnostics> GetPlacementDiagnosticsAsync();
    Task<PlacementReapplyResult> ReapplyPlacementAsync(string reason);
    Task ExitAsync();

    /// <summary>
    /// Photographs a skin for the settings window. Without an id, every skin on the desktop as it looks right now;
    /// one that is not on the desktop runs unseen for a few seconds.
    /// </summary>
    Task TakePreviewsAsync(string? skinId);

    void ShowNotification(string title, string message);
    void ReportWebViewFailure(Exception exception);

    // Developer tools. A null monitor means the first one showing a skin (or all, for the console).
    Task<JsonNode?> EvaluateAsync(string? monitorId, string script);
    Task<byte[]> CaptureScreenshotAsync(string? monitorId);
    Task<ConsoleEntry[]> ReadConsoleAsync(string? monitorId, int maxEntries);
    Task<PerfReport> MeasureAsync(TimeSpan duration);
}

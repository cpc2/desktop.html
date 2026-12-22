using DesktopHtml.Core.Monitors;

namespace DesktopHtml.Core.Placement;

public sealed record PlacementDiagnostics(
    string ConfiguredPlacementMode,
    string FallbackPlacementMode,
    bool AvoidTaskbar,
    bool ShowInAltTab,
    bool ShowInTaskbar,
    IReadOnlyList<MonitorSnapshot> Monitors,
    ShellWindowDiagnostics ShellWindows,
    IReadOnlyList<HostWindowDiagnostics> HostWindows,
    bool WorkerWAttachmentAvailable,
    ShellSnapshot ShellSnapshot,
    bool ShellReady,
    string ShellSignature,
    DateTimeOffset? LastPlacementReapplyUtc,
    string? LastPlacementReapplyReason);

public sealed record PlacementReapplyResult(
    bool Reapplied,
    string Reason,
    int WindowCount,
    DateTimeOffset TimestampUtc,
    ShellSnapshot ShellSnapshot);

public sealed record ShellWindowDiagnostics(
    WindowInfo? Progman,
    WindowInfo? ShellDllDefView,
    IReadOnlyList<WindowInfo> WorkerWs,
    WindowInfo? WallpaperWorkerW);

public sealed record WindowInfo(
    long Handle,
    string HandleHex,
    string ClassName,
    string Title,
    long? ParentHandle,
    string? ParentHandleHex);

public sealed record HostWindowDiagnostics(
    string Handle,
    string? MonitorId,
    string Title,
    DesktopRectangle TargetBounds,
    DesktopRectangle? ActualBounds,
    string RequestedPlacementMode,
    string AppliedPlacementMode,
    bool IsTopmost,
    bool WorkerWAttached,
    string? ParentHandle,
    string? LastPlacementError);

public sealed record PlacementApplyResult(
    string AppliedPlacementMode,
    DesktopRectangle TargetBounds,
    bool WorkerWAttached,
    string? Error);

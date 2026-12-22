using DesktopHtml.Core.Ipc;

namespace DesktopHtml.Core.Skins;

public sealed record SkinDevResult(
    bool Installed,
    bool Activated,
    bool Reloaded,
    string? SkinId,
    string? Entry,
    SkinValidationResult Validation,
    RuntimeCommandResponse? ReloadResponse);

/// <summary>One line of a running skin's console, including uncaught errors and failed resource loads.</summary>
public sealed record ConsoleEntry(
    DateTimeOffset Timestamp,
    string? MonitorId,
    string SkinId,
    string Level,
    string Text,
    string? Source);

public sealed record SkinPerf(
    string? MonitorId,
    string SkinId,
    bool Rendering,
    double? Fps,
    double? ScriptMsPerSecond,
    double? JsHeapMb,
    int? DomNodes);

public sealed record ProcessPerf(int ProcessCount, double PrivateMb, double CpuPercent);

/// <summary>What the desktop costs right now. CPU is percent of one core.</summary>
public sealed record PerfReport(
    double Seconds,
    ProcessPerf Host,
    ProcessPerf WebView,
    IReadOnlyList<SkinPerf> Skins);

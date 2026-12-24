using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using DesktopHtml.App.Native;
using DesktopHtml.App.WebView;
using DesktopHtml.Core.Monitors;
using DesktopHtml.Core.Serialization;
using DesktopHtml.Core.Skins;

namespace DesktopHtml.App;

/// <summary>The borderless window that shows a skin on one monitor (or across several).</summary>
internal sealed class SkinWindow : WebViewWindow
{
    private const nint SizeMinimized = 1;
    private const nint HwndBottom = 1;
    private const int MaxConsoleEntries = 500;

    private static readonly TimeSpan SettleTime = TimeSpan.FromSeconds(5);

    private readonly DesktopPlacementService _placement;
    private readonly Queue<ConsoleEntry> _console = new();
    private long _readySince;
    private bool _rendering = true;
    private int _keepRendering;
    private double? _frameRate;
    private bool _freezeAnimations;

    public SkinWindow(AppServices services, ResolvedSkin skin, MonitorSnapshot? monitor, DesktopPlacementService placement)
        : base(services)
    {
        Skin = skin;
        Monitor = monitor;
        _placement = placement;

        var bounds = TargetBounds;
        CreateHandle(
            Title,
            Win32.WsPopup | Win32.WsClipChildren,
            Win32.WsExToolWindow,
            new NativeRect { Left = bounds.Left, Top = bounds.Top, Right = bounds.Right, Bottom = bounds.Bottom },
            // An owned window stays off the taskbar without being a tool window.
            owner: UiThread.ServiceWindowHandle);
    }

    /// <summary>Raised when Windows minimizes the desktop, which "Show desktop" does to every window.</summary>
    public event Action? Minimized;

    public ResolvedSkin Skin { get; }
    public MonitorSnapshot? Monitor { get; private set; }
    public string? MonitorId => Monitor?.Id;
    public string Title => Monitor is null ? "desktop.html" : $"desktop.html - {Monitor.Id}";
    public DesktopRectangle TargetBounds =>
        DesktopPlacementService.ResolveTargetBounds(Monitor, Services.Config.Desktop.AvoidTaskbar);

    /// <summary>
    /// Keeps the window below all others even when it is clicked, like the real desktop.
    /// Off while "Show desktop" is active or the window lives inside Explorer's.
    /// </summary>
    public bool PinnedToBottom { get; set; }

    public bool IsRendering => _rendering;

    protected override ResolvedSkin BridgeSkin => Skin;
    protected override string LogName => Title;

    public void ApplyPlacement()
    {
        if (Handle != 0)
        {
            _placement.ApplyPlacement(this, Services.Config);
        }
    }

    public void ApplyMonitor(MonitorSnapshot? monitor, bool showDesktop)
    {
        Monitor = monitor;
        Win32.SetWindowText(Handle, Title);
        if (showDesktop)
        {
            _placement.ApplyShowDesktopPlacement(this, Services.Config);
        }
        else
        {
            ApplyPlacement();
        }
    }

    public void NotifyMonitorsChanged(IReadOnlyList<MonitorSnapshot> monitors) => Bridge?.NotifyMonitorsChanged(monitors);

    public void NotifyDesktopVisibility(bool visible) => Bridge?.NotifyDesktopVisibility(visible);

    public void Reload()
    {
        if (View is { } view)
        {
            view.Reload();
        }
        else
        {
            _ = OpenAsync();
        }
    }

    /// <summary>
    /// Stops or resumes drawing. The page keeps running (bridge events, timers
    /// at a reduced rate), but renders no frames and hands memory back.
    /// </summary>
    public void SetRendering(bool rendering)
    {
        if (_rendering == rendering)
        {
            return;
        }

        _rendering = rendering;
        ApplyRendering();
    }

    /// <summary>Caps the skin's animation frames, or lifts the cap with null.</summary>
    public void SetFrameRate(double? framesPerSecond, bool freezeAnimations)
    {
        if (_frameRate == framesPerSecond && _freezeAnimations == freezeAnimations)
        {
            return;
        }

        _frameRate = framesPerSecond;
        PostFrameRate();
        if (_freezeAnimations != freezeAnimations)
        {
            _freezeAnimations = freezeAnimations;
            _ = ApplyAnimationsAsync();
        }
    }

    /// <summary>Runs JavaScript in the page, console style: top-level await works and promises are awaited.</summary>
    public async Task<JsonNode?> EvaluateAsync(string script)
    {
        const string group = "desktop-html";
        var view = RequireView();
        var result = await CallAsync("Runtime.evaluate", Json.Obj(
            ("expression", script),
            ("objectGroup", group),
            ("awaitPromise", true),
            ("userGesture", true),
            ("replMode", true)));
        try
        {
            if (result?["subtype"]?.GetValue<string>() == "promise")
            {
                return ToValue(await CallAsync("Runtime.awaitPromise", Json.Obj(
                    ("promiseObjectId", result["objectId"]),
                    ("returnByValue", true))));
            }

            // Objects come back as references first; ask for their contents.
            return ToValue(result?["objectId"] is not { } reference ? result : await CallAsync("Runtime.callFunctionOn", Json.Obj(
                ("objectId", reference),
                ("functionDeclaration", "function() { return this; }"),
                ("returnByValue", true))));
        }
        finally
        {
            await view.CallDevToolsAsync("Runtime.releaseObjectGroup", Json.Obj(("objectGroup", group)).ToJsonString());
        }

        // NaN and the like have no JSON form; their text is the next best thing.
        static JsonNode? ToValue(JsonNode? result) =>
            result?["value"]?.DeepClone() ?? result?["unserializableValue"]?.DeepClone();

        async Task<JsonNode?> CallAsync(string method, JsonObject parameters)
        {
            var response = JsonNode.Parse(await view.CallDevToolsAsync(method, parameters.ToJsonString()))!;
            if (response["exceptionDetails"] is { } failure)
            {
                throw new InvalidOperationException(
                    failure["exception"]?["description"]?.GetValue<string>()
                    ?? failure["exception"]?["value"]?.ToJsonString()
                    ?? failure["text"]?.GetValue<string>()
                    ?? "The script failed.");
            }

            return response["result"];
        }
    }

    /// <summary>Captures what the skin draws, even while other windows cover it.</summary>
    public Task<byte[]> CaptureScreenshotAsync() => WhileRenderingAsync(async () =>
    {
        var response = await RequireView().CallDevToolsAsync("Page.captureScreenshot", """{"format":"png"}""");
        using var document = JsonDocument.Parse(response);
        return document.RootElement.GetProperty("data").GetBytesFromBase64();
    });

    /// <summary>Photographs the skin for the settings window, even while other windows cover it.</summary>
    public Task<SkinPicture> PhotographAsync() => WhileRenderingAsync(async () =>
    {
        // A page that has only just loaded is still blank, or halfway through its entrance.
        var asked = Stopwatch.GetTimestamp();
        while (Handle != 0
            && Stopwatch.GetElapsedTime(_readySince == 0 ? asked : _readySince) is var age
            && age < SettleTime)
        {
            await Task.Delay(SettleTime - age);
        }

        return await TakePictureAsync();
    });

    private async Task<T> WhileRenderingAsync<T>(Func<Task<T>> capture)
    {
        _keepRendering++;
        try
        {
            ApplyRendering();
            return await capture();
        }
        finally
        {
            _keepRendering--;
            ApplyRendering();
        }
    }

    public async Task<PageCounters> ReadCountersAsync()
    {
        var view = RequireView();
        await view.CallDevToolsAsync("Performance.enable", "{}");
        using var document = JsonDocument.Parse(await view.CallDevToolsAsync("Performance.getMetrics", "{}"));
        var metrics = document.RootElement.GetProperty("metrics").EnumerateArray()
            .ToDictionary(metric => metric.GetProperty("name").GetString()!, metric => metric.GetProperty("value").GetDouble());
        var frames = await EvaluateAsync("window.desktop._frames");
        return new PageCounters(
            metrics.GetValueOrDefault("ScriptDuration"),
            metrics.GetValueOrDefault("JSHeapUsedSize"),
            (int)metrics.GetValueOrDefault("Nodes"),
            frames?.GetValue<double>() ?? 0);
    }

    public IReadOnlyList<ConsoleEntry> ReadConsole(int maxEntries) => _console.TakeLast(maxEntries).ToArray();

    protected override DesktopBridgeDispatcher CreateBridge() => new(Services, Skin, () => Monitor);

    protected override Task NavigateAsync(WebView.WebView view)
    {
        ApplyRendering();
        view.Navigate(new Uri(Skin.EntryFile).AbsoluteUri);
        return Task.CompletedTask;
    }

    protected override void OnPageReady()
    {
        _readySince = Stopwatch.GetTimestamp();
        PostFrameRate();
        if (_freezeAnimations)
        {
            _ = ApplyAnimationsAsync();
        }
    }

    protected override void OnConsoleMessage(string messageJson)
    {
        using var document = JsonDocument.Parse(messageJson);
        var message = document.RootElement.GetProperty("bridgeConsole");
        var entry = new ConsoleEntry(
            DateTimeOffset.Now,
            MonitorId,
            Skin.Manifest.Id,
            message.GetProperty("level").GetString() ?? "log",
            message.GetProperty("text").GetString() ?? "",
            message.TryGetProperty("source", out var source) ? source.GetString() : null);

        if (_console.Count == MaxConsoleEntries)
        {
            _console.Dequeue();
        }

        _console.Enqueue(entry);
        if (entry.Level == "error")
        {
            _ = Services.Log.ErrorAsync("skin", entry.Text, Json.Obj(
                ("skinId", entry.SkinId), ("monitorId", entry.MonitorId), ("source", entry.Source)));
        }
    }

    protected override void OnOpenFailed(Exception exception) => Services.Actions.ReportWebViewFailure(exception);

    protected override unsafe nint OnMessage(uint message, nint wParam, nint lParam)
    {
        switch (message)
        {
            case Win32.WmWindowPosChanging when PinnedToBottom:
                var position = (Win32.WindowPos*)lParam;
                if ((position->Flags & Win32.SwpNoZOrder) == 0)
                {
                    position->InsertAfter = HwndBottom;
                }

                break;
            case Win32.WmSize when wParam == SizeMinimized:
                Minimized?.Invoke();
                return 0;
            case Win32.WmDpiChanged:
                // The desktop fills its monitor in physical pixels, so the size
                // Windows suggests is wrong. Deferred because this arrives in
                // the middle of the move that crossed monitors.
                UiThread.Post(ApplyPlacement);
                return 0;
            case Win32.WmClose:
                return 0; // Alt+F4 on the desktop must not remove it
            case Win32.WmDestroy:
                _placement.Forget(Handle);
                break;
        }

        return base.OnMessage(message, wParam, lParam);
    }

    private void ApplyRendering()
    {
        var visible = _rendering || _keepRendering > 0;
        if (Bridge is { } bridge)
        {
            bridge.Paused = !_rendering;
        }

        // Restore memory before showing, trim it after hiding.
        if (visible)
        {
            View?.SetLowMemory(false);
        }

        View?.SetVisible(visible);
        if (!visible)
        {
            View?.SetLowMemory(true);
        }
    }

    private void PostFrameRate() => Post(string.Create(
        CultureInfo.InvariantCulture,
        $$"""{"type":"bridgeFrameRate","fps":{{_frameRate ?? 0}}}"""));

    private async Task ApplyAnimationsAsync()
    {
        try
        {
            if (View is { } view)
            {
                await view.CallDevToolsAsync(_freezeAnimations ? "Animation.enable" : "Animation.disable", "{}");
                await view.CallDevToolsAsync("Animation.setPlaybackRate", _freezeAnimations ? """{"playbackRate":0}""" : """{"playbackRate":1}""");
            }
        }
        catch (Exception ex)
        {
            _ = Services.Log.WarningAsync("performance", "Could not change the animation speed.", Json.Obj(("error", ex.Message)));
        }
    }

    private WebView.WebView RequireView() =>
        View ?? throw new InvalidOperationException($"The skin on {MonitorId ?? "the desktop"} is not loaded yet.");
}

/// <summary>Running totals read from a page; the difference of two readings gives a rate.</summary>
internal sealed record PageCounters(double ScriptSeconds, double HeapBytes, int Nodes, double Frames);

using System.Runtime.InteropServices;
using System.Text.Json;
using DesktopHtml.App.Native;
using DesktopHtml.App.WebView;
using DesktopHtml.Core.Serialization;
using DesktopHtml.Core.Skins;

namespace DesktopHtml.App;

/// <summary>A window filled by one web view with the desktop bridge attached. UI thread only.</summary>
internal abstract class WebViewWindow(AppServices services) : NativeWindow
{
    private const int MaxRecoveriesPerMinute = 3;

    private readonly Queue<DateTime> _recoveries = new();
    private WebViewMessenger? _messenger;
    private bool _opening;

    protected AppServices Services { get; } = services;
    protected WebView.WebView? View { get; private set; }
    protected DesktopBridgeDispatcher? Bridge { get; private set; }

    protected abstract ResolvedSkin BridgeSkin { get; }
    protected abstract string LogName { get; }
    protected abstract DesktopBridgeDispatcher CreateBridge();
    protected abstract Task NavigateAsync(WebView.WebView view);

    /// <summary>Called when the page can receive messages, before queued ones are delivered.</summary>
    protected virtual void OnPageReady()
    {
    }

    protected virtual void OnConsoleMessage(string messageJson)
    {
    }

    protected virtual void OnOpenFailed(Exception exception)
    {
    }

    /// <summary>Creates the view and loads the page. Safe to call again after the browser died.</summary>
    public async Task OpenAsync()
    {
        if (_opening)
        {
            return;
        }

        _opening = true;
        try
        {
            var view = await Services.Browser.CreateWebViewAsync(Handle);
            if (Handle == 0)
            {
                view.Dispose(); // closed while the browser was starting
                return;
            }

            CloseView();
            View = view;
            view.SetBackground(0x10, 0x13, 0x16);
            ResizeView();

            var bridge = CreateBridge();
            var messenger = new WebViewMessenger(view);
            Bridge = bridge;
            _messenger = messenger;

            // A reload restarts the page; terminal sessions, watchers, and
            // stats subscriptions belong to the old page and must not leak.
            messenger.NavigationStarting += bridge.ResetPageState;
            messenger.Ready += OnPageReady;
            bridge.OnPostMessage += message => UiThread.Post(() => PostToPage(messenger, message));
            view.MessageReceived += (message, files) => _ = HandleMessageAsync(bridge, messenger, message, files);
            view.ProcessFailed += OnProcessFailed;
            view.AddStartupScript(DesktopBridgeBootstrap.Script);
            await NavigateAsync(view);
        }
        catch (Exception) when (Handle == 0)
        {
            // The output disappeared while WebView2 was initializing.
        }
        catch (Exception ex)
        {
            _ = Services.Log.ErrorAsync("webview", "Could not open the web view.", Json.Obj(
                ("window", LogName), ("error", ex.Message)));
            OnOpenFailed(ex);
        }
        finally
        {
            _opening = false;
        }
    }

    public void Post(string messageJson)
    {
        if (_messenger is { } messenger)
        {
            PostToPage(messenger, messageJson);
        }
    }

    /// <summary>Photographs the page, once to look at closely and once as a thumbnail.</summary>
    public async Task<SkinPicture> TakePictureAsync()
    {
        const int width = 1600, smallWidth = 640;
        var view = View ?? throw new InvalidOperationException("The page is not loaded yet.");
        using var metrics = JsonDocument.Parse(await view.CallDevToolsAsync("Page.getLayoutMetrics", "{}"));
        var css = metrics.RootElement.GetProperty("cssVisualViewport");
        var device = metrics.RootElement.GetProperty("visualViewport");
        var (cssWidth, cssHeight) = (css.GetProperty("clientWidth").GetDouble(), css.GetProperty("clientHeight").GetDouble());
        // The result is as large as the clip in device pixels, times the scale.
        var pixelWidth = Math.Max(device.GetProperty("clientWidth").GetDouble(), cssWidth);
        return new SkinPicture(await CaptureAsync(width), await CaptureAsync(smallWidth));

        async Task<byte[]> CaptureAsync(int targetWidth)
        {
            var scale = Math.Min(1, targetWidth / pixelWidth);
            var parameters = Json.Obj(
                ("format", "jpeg"),
                ("quality", 84),
                ("clip", Json.Obj(("x", 0), ("y", 0), ("width", cssWidth), ("height", cssHeight), ("scale", scale))));
            using var response = JsonDocument.Parse(await view.CallDevToolsAsync("Page.captureScreenshot", parameters.ToJsonString()));
            return response.RootElement.GetProperty("data").GetBytesFromBase64();
        }
    }

    protected override nint OnMessage(uint message, nint wParam, nint lParam)
    {
        switch (message)
        {
            case Win32.WmSize:
                ResizeView();
                break;
            case Win32.WmMove:
                View?.NotifyMoved();
                break;
            case Win32.WmSetFocus:
                View?.Focus();
                return 0;
            case Win32.WmDestroy:
                CloseView();
                break;
        }

        return base.OnMessage(message, wParam, lParam);
    }

    private void ResizeView()
    {
        if (View is not null && !Win32.IsIconic(Handle) && Win32.GetClientRect(Handle, out var rect))
        {
            View.SetBounds(rect.Width, rect.Height);
        }
    }

    private void CloseView()
    {
        Bridge?.Dispose();
        Bridge = null;
        _messenger = null;
        View?.Dispose();
        View = null;
    }

    private async Task HandleMessageAsync(
        DesktopBridgeDispatcher bridge, WebViewMessenger messenger, string message, IReadOnlyList<string> files)
    {
        if (messenger.TryHandleHello(message))
        {
            return;
        }

        if (message.StartsWith("{\"bridgeConsole\"", StringComparison.Ordinal))
        {
            OnConsoleMessage(message);
            return;
        }

        var response = await bridge.DispatchAsync(message, files).ConfigureAwait(false);
        UiThread.Post(() => PostToPage(messenger, response));
    }

    /// <summary>
    /// Posts a message to the page unless it is gone. Background event sources
    /// (stats timer, terminal output, media) can queue posts that run after the
    /// window closed or its browser was replaced.
    /// </summary>
    private void PostToPage(WebViewMessenger messenger, string messageJson)
    {
        if (messenger != _messenger)
        {
            return;
        }

        try
        {
            messenger.Post(messageJson);
        }
        catch (COMException)
        {
            // The browser is going away; OnProcessFailed deals with it.
        }
    }

    private void OnProcessFailed(WebViewFailure failure)
    {
        _ = Services.Log.ErrorAsync("webview", "A browser process failed.", Json.Obj(
            ("window", LogName), ("skinId", BridgeSkin.Manifest.Id), ("failure", failure.ToString())));

        // The GPU and utility processes are restarted by the browser itself.
        if (failure is not (WebViewFailure.BrowserExited or WebViewFailure.RendererExited))
        {
            return;
        }

        var now = DateTime.UtcNow;
        while (_recoveries.TryPeek(out var oldest) && now - oldest > TimeSpan.FromMinutes(1))
        {
            _recoveries.Dequeue();
        }

        if (_recoveries.Count >= MaxRecoveriesPerMinute)
        {
            _ = Services.Log.ErrorAsync("webview", "Giving up on a page that keeps crashing. Reload it to try again.", Json.Obj(
                ("window", LogName), ("skinId", BridgeSkin.Manifest.Id)));
            return;
        }

        _recoveries.Enqueue(now);
        if (failure == WebViewFailure.BrowserExited)
        {
            Services.Browser.OnBrowserExited();
            // Not from inside the failing view's own callback.
            UiThread.Post(() =>
            {
                CloseView();
                if (Handle != 0)
                {
                    _ = OpenAsync();
                }
            });
        }
        else
        {
            UiThread.Post(() => View?.Reload());
        }
    }
}

/// <summary>Two JPEG files of the same page.</summary>
internal sealed record SkinPicture(byte[] Large, byte[] Small);

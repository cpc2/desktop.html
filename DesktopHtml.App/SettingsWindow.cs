using DesktopHtml.App.Native;
using DesktopHtml.App.WebView;
using DesktopHtml.Core.Monitors;
using DesktopHtml.Core.Skins;

namespace DesktopHtml.App;

/// <summary>The settings UI: an ordinary window around the page in Settings/, which uses the same bridge as skins.</summary>
internal sealed class SettingsWindow : WebViewWindow
{
    private const int DwmUseImmersiveDarkMode = 20;
    private const int DwmCaptionColor = 35;
    private const double DefaultDpi = 96;

    private readonly ResolvedSkin _skin;

    public unsafe SettingsWindow(AppServices services, ResolvedSkin skin)
        : base(services)
    {
        _skin = skin;
        var scale = Win32.GetDpiForSystem() / DefaultDpi;
        var width = (int)(1240 * scale);
        var height = (int)(880 * scale);
        var area = DesktopPlacementService.ResolveTargetBounds(null, avoidTaskbar: true);
        width = Math.Min(width, area.Width);
        height = Math.Min(height, area.Height);
        var left = area.Left + Math.Max(0, (area.Width - width) / 2);
        var top = area.Top + Math.Max(0, (area.Height - height) / 2);

        CreateHandle(
            "desktop.html settings",
            Win32.WsOverlappedWindow | Win32.WsClipChildren,
            0,
            new NativeRect { Left = left, Top = top, Right = left + width, Bottom = top + height });

        var dark = 1;
        _ = Win32.DwmSetWindowAttribute(Handle, DwmUseImmersiveDarkMode, &dark, sizeof(int));
        var wall = 0x171613; // the page's dark wall, #131617 as BGR, goes on into the title bar
        _ = Win32.DwmSetWindowAttribute(Handle, DwmCaptionColor, &wall, sizeof(int));
    }

    public event Action? Closed;

    protected override ResolvedSkin BridgeSkin => _skin;
    protected override string LogName => "settings";

    public void NotifyMonitorsChanged(IReadOnlyList<MonitorSnapshot> monitors) => Bridge?.NotifyMonitorsChanged(monitors);

    public void Show()
    {
        Win32.ShowWindow(Handle, Win32.IsIconic(Handle) ? 9 : 5);
        Win32.SetForegroundWindow(Handle);
    }

    protected override DesktopBridgeDispatcher CreateBridge() => new(Services, _skin);

    protected override async Task NavigateAsync(WebView.WebView view)
    {
        // Served from a real file. NavigateToString loads the page as a data:
        // URI with an opaque origin, and WebView2 drops such pages' early
        // postMessage calls, so the initial data load would never arrive.
        File.Delete(Path.Combine(Services.Paths.Root, "settings.html")); // where versions before 0.4 kept it
        var file = await SettingsPage.WriteAsync(Path.Combine(Services.Paths.Root, "settings"));
        view.Navigate(new Uri(file).AbsoluteUri);
    }

    protected override void OnOpenFailed(Exception exception)
    {
        if (View is { } view)
        {
            view.NavigateToString(ErrorPage.Create("desktop.html settings failed to load", exception));
        }
        else
        {
            Services.Actions.ReportWebViewFailure(exception);
        }
    }

    protected override unsafe nint OnMessage(uint message, nint wParam, nint lParam)
    {
        switch (message)
        {
            case Win32.WmGetMinMaxInfo:
                var scale = Win32.GetDpiForWindow(Handle) / DefaultDpi;
                ((Win32.MinMaxInfo*)lParam)->MinTrackSize = new NativePoint { X = (int)(760 * scale), Y = (int)(520 * scale) };
                return 0;
            case Win32.WmDpiChanged:
                var suggested = (NativeRect*)lParam;
                Win32.SetWindowPos(
                    Handle, 0, suggested->Left, suggested->Top, suggested->Width, suggested->Height,
                    Win32.SwpNoZOrder | Win32.SwpNoActivate);
                return 0;
            case Win32.WmDestroy:
                Closed?.Invoke();
                break;
        }

        return base.OnMessage(message, wParam, lParam);
    }
}

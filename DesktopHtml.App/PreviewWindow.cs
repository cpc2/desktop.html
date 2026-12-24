using DesktopHtml.App.Native;
using DesktopHtml.App.WebView;
using DesktopHtml.Core.Monitors;
using DesktopHtml.Core.Skins;

namespace DesktopHtml.App;

/// <summary>
/// Runs a skin that is not on the desktop just long enough to photograph it.
/// The window is as big as the primary monitor and sits outside every screen,
/// the page is muted, and its bridge can look but not touch. UI thread only.
/// </summary>
internal sealed class PreviewWindow : WebViewWindow
{
    private static readonly TimeSpan OpenTimeout = TimeSpan.FromSeconds(20);
    // Long enough for entrances to finish; skins that keep moving look right at any time.
    private static readonly TimeSpan SettleTime = TimeSpan.FromSeconds(5);

    private readonly ResolvedSkin _skin;
    private readonly MonitorSnapshot _monitor;
    private readonly TaskCompletionSource _ready = new(TaskCreationOptions.RunContinuationsAsynchronously);

    private PreviewWindow(AppServices services, ResolvedSkin skin, MonitorSnapshot monitor, DesktopRectangle desktop)
        : base(services)
    {
        _skin = skin;
        _monitor = monitor;
        var bounds = DesktopPlacementService.ResolveTargetBounds(monitor, services.Config.Desktop.AvoidTaskbar);
        var left = desktop.Left - bounds.Width - 64;
        CreateHandle(
            "desktop.html preview",
            Win32.WsPopup | Win32.WsClipChildren,
            Win32.WsExToolWindow | Win32.WsExNoActivate,
            new NativeRect { Left = left, Top = desktop.Top, Right = left + bounds.Width, Bottom = desktop.Top + bounds.Height },
            owner: UiThread.ServiceWindowHandle);
    }

    protected override ResolvedSkin BridgeSkin => _skin;
    protected override string LogName => "preview";

    public static async Task<SkinPicture> PhotographAsync(
        AppServices services, ResolvedSkin skin, MonitorSnapshot monitor, DesktopRectangle desktop)
    {
        var window = new PreviewWindow(services, skin, monitor, desktop);
        try
        {
            Win32.ShowWindow(window.Handle, Win32.SwShowNoActivate);
            await window.OpenAsync();
            await window._ready.Task.WaitAsync(OpenTimeout);
            await Task.Delay(SettleTime);
            return await window.TakePictureAsync();
        }
        finally
        {
            window.Destroy();
        }
    }

    protected override DesktopBridgeDispatcher CreateBridge() => new(Services, _skin, () => _monitor, lookOnly: true);

    protected override Task NavigateAsync(WebView.WebView view)
    {
        view.SetMuted(true);
        view.Navigate(new Uri(_skin.EntryFile).AbsoluteUri);
        return Task.CompletedTask;
    }

    protected override void OnPageReady() => _ready.TrySetResult();

    protected override void OnOpenFailed(Exception exception) => _ready.TrySetException(exception);
}

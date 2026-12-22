using DesktopHtml.App.WebView;
using DesktopHtml.Core;

namespace DesktopHtml.App;

/// <summary>Owns the one browser process group behind all windows and replaces it if it dies. UI thread only.</summary>
internal sealed class BrowserHost(AppPaths paths)
{
    private Task<WebViewEnvironment>? _environment;

    public uint ProcessId { get; private set; }

    /// <summary>
    /// Begins starting the browser without waiting for it. This is the slowest
    /// part of showing a desktop, so it runs while everything else is set up.
    /// </summary>
    public void Start() => _environment ??= WebViewEnvironment.CreateAsync(paths.WebViewUserDataDirectory);

    public async Task<WebView.WebView> CreateWebViewAsync(nint window)
    {
        Start();
        var environment = _environment!;
        try
        {
            var view = await (await environment).CreateWebViewAsync(window);
            ProcessId = view.BrowserProcessId;
            return view;
        }
        catch
        {
            Discard(environment);
            throw;
        }
    }

    /// <summary>Forgets a browser that exited so the next view starts a new one.</summary>
    public void OnBrowserExited() => Discard(_environment);

    private void Discard(Task<WebViewEnvironment>? environment)
    {
        if (_environment == environment)
        {
            _environment = null;
        }
    }
}

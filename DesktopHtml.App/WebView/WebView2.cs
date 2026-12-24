using System.Runtime.InteropServices;

namespace DesktopHtml.App.WebView;

/// <summary>One WebView2 browser process group, shared by all windows.</summary>
internal sealed unsafe class WebViewEnvironment
{
    private const int CreateControllerSlot = 3;
    private const int BrowserVersionSlot = 5;

    /// <summary>
    /// Whoever awaits a WebView2 call goes on only after the callback has returned.
    /// Closing a view from inside its own callback crashes the process.
    /// </summary>
    internal const TaskCreationOptions AfterCallback = TaskCreationOptions.RunContinuationsAsynchronously;

    private readonly ComPtr _environment;

    private WebViewEnvironment(ComPtr environment) => _environment = environment;

    /// <summary>Starts the browser. Must be called on the UI thread; completion arrives through its message loop.</summary>
    public static Task<WebViewEnvironment> CreateAsync(string userDataFolder)
    {
        var completion = new TaskCompletionSource<WebViewEnvironment>(AfterCallback);
        var callback = ComCallback.Create((hr, environment) =>
        {
            if ((int)hr < 0 || environment == 0)
            {
                completion.TrySetException(Failure((int)hr, "WebView2 could not start"));
                return;
            }

            completion.TrySetResult(new WebViewEnvironment(ComPtr.AddRef((void*)environment)));
        });

        try
        {
            Check(CreateCoreWebView2EnvironmentWithOptions(null, userDataFolder, null, callback), "WebView2 could not start");
        }
        catch (Exception ex)
        {
            completion.TrySetException(ex);
        }
        finally
        {
            ComCallback.ReleasePointer(callback);
        }

        return completion.Task;
    }

    public string BrowserVersion
    {
        get
        {
            char* text;
            var hr = ((delegate* unmanaged<void*, char**, int>)_environment.Slot(BrowserVersionSlot))(_environment.Pointer, &text);
            return hr < 0 ? "" : ComPtr.TakeString(text);
        }
    }

    public Task<WebView> CreateWebViewAsync(nint window)
    {
        var completion = new TaskCompletionSource<WebView>(AfterCallback);
        var callback = ComCallback.Create((hr, controller) =>
        {
            if ((int)hr < 0 || controller == 0)
            {
                completion.TrySetException(Failure((int)hr, "WebView2 could not create a view"));
                return;
            }

            completion.TrySetResult(new WebView(ComPtr.AddRef((void*)controller)));
        });

        try
        {
            Check(
                ((delegate* unmanaged<void*, nint, void*, int>)_environment.Slot(CreateControllerSlot))(_environment.Pointer, window, callback),
                "WebView2 could not create a view");
        }
        catch (Exception ex)
        {
            completion.TrySetException(ex);
        }
        finally
        {
            ComCallback.ReleasePointer(callback);
        }

        return completion.Task;
    }

    internal static void Check(int hr, string message)
    {
        if (hr < 0)
        {
            throw Failure(hr, message);
        }
    }

    internal static COMException Failure(int hr, string message) =>
        new($"{message} (0x{hr:X8}: {Marshal.GetExceptionForHR(hr)?.Message ?? "unknown error"}).", hr);

    [DllImport("WebView2Loader.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int CreateCoreWebView2EnvironmentWithOptions(
        string? browserExecutableFolder,
        string? userDataFolder,
        void* options,
        void* completedHandler);
}

/// <summary>
/// One web view: its controller (placement, visibility) and its page. Numbers
/// are vtable slots from WebView2.h; COM guarantees they never change. All
/// members must be used from the UI thread.
/// </summary>
internal sealed unsafe class WebView : IDisposable
{
    private static readonly Guid Controller2 = new("c979903e-d4ca-4228-92eb-47ee3fa96eab");
    private static readonly Guid Page8 = new("E9632730-6E1E-43AB-B7B8-7B2C9E62E094");
    private static readonly Guid MessageArgs2 = new("06fc7ab7-c90c-4297-9389-33ca01cf6d5e");
    private static readonly Guid MessageFile = new("f2c19559-6bc1-4583-a757-90021be9afec");
    private static readonly Guid Page19 = new("6921f954-79b0-437f-a997-c85811897c68");

    private readonly ComPtr _controller;
    private readonly ComPtr _page;
    private readonly ComPtr? _page19;

    internal WebView(ComPtr controller)
    {
        _controller = controller;
        void* page;
        WebViewEnvironment.Check(
            ((delegate* unmanaged<void*, void**, int>)controller.Slot(25))(controller.Pointer, &page),
            "WebView2 did not provide a page");
        _page = new ComPtr(page);
        _page19 = _page.TryQuery(Page19);

        Subscribe(7, (_, args) => NavigationStarting?.Invoke(GetUInt64((void*)args, 9)));
        Subscribe(15, (_, args) => NavigationCompleted?.Invoke(GetUInt64((void*)args, 5)));
        Subscribe(25, (_, args) => ProcessFailed?.Invoke((WebViewFailure)GetInt32((void*)args, 3)));
        Subscribe(34, (_, args) =>
        {
            char* json;
            if (((delegate* unmanaged<void*, char**, int>)(*(void***)args)[4])((void*)args, &json) >= 0)
            {
                MessageReceived?.Invoke(ComPtr.TakeString(json), GetFiles((void*)args));
            }
        });
    }

    public event Action<ulong>? NavigationStarting;
    public event Action<ulong>? NavigationCompleted;
    public event Action<WebViewFailure>? ProcessFailed;

    /// <summary>A message from the page, and the paths of the files it attached.</summary>
    public event Action<string, IReadOnlyList<string>>? MessageReceived;

    public bool IsAlive => _controller.IsAlive;

    public uint BrowserProcessId
    {
        get
        {
            uint id;
            return ((delegate* unmanaged<void*, uint*, int>)_page.Slot(37))(_page.Pointer, &id) < 0 ? 0 : id;
        }
    }

    /// <summary>Hidden views stop rendering, stop requestAnimationFrame, and throttle timers.</summary>
    public void SetVisible(bool visible) =>
        ((delegate* unmanaged<void*, int, int>)_controller.Slot(4))(_controller.Pointer, visible ? 1 : 0);

    public void SetBounds(int width, int height)
    {
        var bounds = new Rect { Right = width, Bottom = height };
        ((delegate* unmanaged<void*, Rect, int>)_controller.Slot(6))(_controller.Pointer, bounds);
    }

    public void Focus() => ((delegate* unmanaged<void*, int, int>)_controller.Slot(12))(_controller.Pointer, 0);

    public void NotifyMoved() => ((delegate* unmanaged<void*, int>)_controller.Slot(23))(_controller.Pointer);

    /// <summary>The color shown before the page paints, instead of a white flash.</summary>
    public void SetBackground(byte red, byte green, byte blue)
    {
        using var controller = _controller.TryQuery(Controller2);
        if (controller is not null)
        {
            var color = (uint)(0xFF | (red << 8) | (green << 16) | (blue << 24));
            ((delegate* unmanaged<void*, uint, int>)controller.Slot(27))(controller.Pointer, color);
        }
    }

    /// <summary>Asks the browser to give memory back while nobody is looking.</summary>
    public void SetLowMemory(bool low)
    {
        if (_page19 is not null)
        {
            ((delegate* unmanaged<void*, int, int>)_page19.Slot(120))(_page19.Pointer, low ? 1 : 0);
        }
    }

    public void SetMuted(bool muted)
    {
        using var page = _page.TryQuery(Page8);
        if (page is not null)
        {
            ((delegate* unmanaged<void*, int, int>)page.Slot(84))(page.Pointer, muted ? 1 : 0);
        }
    }

    public void Navigate(string uri) => CallWithString(5, uri, "Navigation failed");

    public void NavigateToString(string html) => CallWithString(6, html, "Navigation failed");

    public void Reload() =>
        WebViewEnvironment.Check(((delegate* unmanaged<void*, int>)_page.Slot(31))(_page.Pointer), "Reload failed");

    public void PostJson(string json) => CallWithString(32, json, "Posting a message to the page failed");

    /// <summary>Installs a script that runs in every document before the page's own scripts.</summary>
    public void AddStartupScript(string script)
    {
        fixed (char* text = script)
        {
            WebViewEnvironment.Check(
                ((delegate* unmanaged<void*, char*, void*, int>)_page.Slot(27))(_page.Pointer, text, null),
                "Installing the bridge script failed");
        }
    }

    /// <summary>Calls a Chrome DevTools Protocol method and returns its JSON result.</summary>
    public Task<string> CallDevToolsAsync(string method, string parametersJson)
    {
        var completion = new TaskCompletionSource<string>(WebViewEnvironment.AfterCallback);
        var callback = ComCallback.Create((hr, result) =>
        {
            var text = result == 0 ? "" : new string((char*)result);
            if ((int)hr < 0)
            {
                completion.TrySetException(WebViewEnvironment.Failure((int)hr, $"{method} failed: {text}"));
            }
            else
            {
                completion.TrySetResult(text);
            }
        });

        try
        {
            fixed (char* name = method, parameters = parametersJson)
            {
                WebViewEnvironment.Check(
                    ((delegate* unmanaged<void*, char*, char*, void*, int>)_page.Slot(36))(_page.Pointer, name, parameters, callback),
                    $"{method} failed");
            }
        }
        finally
        {
            ComCallback.ReleasePointer(callback);
        }

        return completion.Task;
    }

    public void Dispose()
    {
        if (!_controller.IsAlive)
        {
            return;
        }

        _ = ((delegate* unmanaged<void*, int>)_controller.Slot(24))(_controller.Pointer);
        _page19?.Dispose();
        _page.Dispose();
        _controller.Dispose();
    }

    // Pages may not know where a dropped file is, but they can hand it over and the browser tells the host.
    private static IReadOnlyList<string> GetFiles(void* args)
    {
        using var message = ComPtr.AddRef(args);
        using var message2 = message.TryQuery(MessageArgs2);
        void* view;
        if (message2 is null
            || ((delegate* unmanaged<void*, void**, int>)message2.Slot(6))(message2.Pointer, &view) < 0
            || view is null)
        {
            return [];
        }

        using var objects = new ComPtr(view);
        uint count;
        if (((delegate* unmanaged<void*, uint*, int>)objects.Slot(3))(objects.Pointer, &count) < 0)
        {
            return [];
        }

        var paths = new List<string>();
        for (uint i = 0; i < count; i++)
        {
            void* value;
            if (((delegate* unmanaged<void*, uint, void**, int>)objects.Slot(4))(objects.Pointer, i, &value) < 0 || value is null)
            {
                continue;
            }

            using var item = new ComPtr(value);
            using var file = item.TryQuery(MessageFile);
            char* path;
            if (file is not null && ((delegate* unmanaged<void*, char**, int>)file.Slot(3))(file.Pointer, &path) >= 0)
            {
                paths.Add(ComPtr.TakeString(path));
            }
        }

        return paths;
    }

    private void Subscribe(int slot, ComCallback.Handler handler)
    {
        long token;
        var callback = ComCallback.Create(handler);
        try
        {
            WebViewEnvironment.Check(
                ((delegate* unmanaged<void*, void*, long*, int>)_page.Slot(slot))(_page.Pointer, callback, &token),
                "Subscribing to a WebView2 event failed");
        }
        finally
        {
            ComCallback.ReleasePointer(callback);
        }
    }

    private void CallWithString(int slot, string value, string failure)
    {
        fixed (char* text = value)
        {
            WebViewEnvironment.Check(((delegate* unmanaged<void*, char*, int>)_page.Slot(slot))(_page.Pointer, text), failure);
        }
    }

    private static ulong GetUInt64(void* args, int slot)
    {
        ulong value = 0;
        _ = ((delegate* unmanaged<void*, ulong*, int>)(*(void***)args)[slot])(args, &value);
        return value;
    }

    private static int GetInt32(void* args, int slot)
    {
        int value = 0;
        _ = ((delegate* unmanaged<void*, int*, int>)(*(void***)args)[slot])(args, &value);
        return value;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }
}

/// <summary>COREWEBVIEW2_PROCESS_FAILED_KIND.</summary>
internal enum WebViewFailure
{
    BrowserExited = 0,
    RendererExited = 1,
    RendererUnresponsive = 2,
    FrameRendererExited = 3,
    UtilityExited = 4,
    SandboxHelperExited = 5,
    GpuExited = 6
}

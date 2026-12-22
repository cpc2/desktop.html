using System.Collections.Concurrent;

namespace DesktopHtml.App.Native;

/// <summary>
/// The single thread that owns every window and web view. A hidden top-level
/// window carries queued work, timers, and system broadcasts; when nothing is
/// happening the thread sleeps in GetMessage and costs nothing.
/// </summary>
internal static unsafe class UiThread
{
    private const uint WmRunQueued = Win32.WmApp + 1;

    private static readonly ConcurrentQueue<Action> Queue = new();
    private static ServiceWindow? _window;
    private static int _threadId;
    private static int _wakePosted;

    /// <summary>Unhandled exceptions from callbacks; they are reported, never fatal.</summary>
    public static event Action<Exception>? UnhandledException;

    /// <summary>System broadcasts (display, power, session, Explorer restart) delivered to the service window.</summary>
    public static event Action<uint, nint, nint>? SystemMessage;

    /// <summary>Receives hotkeys, tray callbacks, and broadcasts.</summary>
    public static nint ServiceWindowHandle => _window?.Handle ?? 0;

    public static bool IsCurrent => Environment.CurrentManagedThreadId == _threadId;

    public static void Initialize()
    {
        _threadId = Environment.CurrentManagedThreadId;
        _window = new ServiceWindow();
        SynchronizationContext.SetSynchronizationContext(new Context());
    }

    public static int Run()
    {
        Win32.Message message;
        while (Win32.GetMessage(&message, 0, 0, 0) > 0)
        {
            Win32.TranslateMessage(&message);
            Win32.DispatchMessage(&message);
        }

        return (int)message.WParam;
    }

    public static void Quit(int exitCode) => Post(() => Win32.PostQuitMessage(exitCode));

    public static void Post(Action action)
    {
        Queue.Enqueue(action);
        if (Interlocked.Exchange(ref _wakePosted, 1) == 0)
        {
            Win32.PostMessage(ServiceWindowHandle, WmRunQueued, 0, 0);
        }
    }

    public static Task InvokeAsync(Action action) =>
        InvokeAsync(() =>
        {
            action();
            return true;
        });

    public static Task<T> InvokeAsync<T>(Func<T> function)
    {
        var completion = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        void Run()
        {
            try
            {
                completion.SetResult(function());
            }
            catch (Exception ex)
            {
                completion.SetException(ex);
            }
        }

        if (IsCurrent)
        {
            Run();
        }
        else
        {
            Post(Run);
        }

        return completion.Task;
    }

    public static void ReportException(Exception exception) => UnhandledException?.Invoke(exception);

    private static void RunQueued()
    {
        Volatile.Write(ref _wakePosted, 0);
        // Bounded so a flood of posts cannot starve input and paint messages.
        for (var i = 0; i < 256 && Queue.TryDequeue(out var action); i++)
        {
            try
            {
                action();
            }
            catch (Exception ex)
            {
                ReportException(ex);
            }
        }

        if (!Queue.IsEmpty && Interlocked.Exchange(ref _wakePosted, 1) == 0)
        {
            Win32.PostMessage(ServiceWindowHandle, WmRunQueued, 0, 0);
        }
    }

    private sealed class Context : SynchronizationContext
    {
        public override void Post(SendOrPostCallback callback, object? state) => UiThread.Post(() => callback(state));

        public override void Send(SendOrPostCallback callback, object? state) =>
            InvokeAsync(() => callback(state)).GetAwaiter().GetResult();

        public override SynchronizationContext CreateCopy() => this;
    }

    private sealed class ServiceWindow : NativeWindow
    {
        public ServiceWindow()
        {
            CreateHandle("desktop-html-service", Win32.WsPopup, Win32.WsExToolWindow, default);
        }

        protected override nint OnMessage(uint message, nint wParam, nint lParam)
        {
            switch (message)
            {
                case WmRunQueued:
                    RunQueued();
                    return 0;
                case Win32.WmTimer:
                    UiTimer.Dispatch((nuint)wParam);
                    return 0;
                case Win32.WmClose:
                    return 0;
            }

            SystemMessage?.Invoke(message, wParam, lParam);
            return message == Win32.WmPowerBroadcast ? 1 : base.OnMessage(message, wParam, lParam);
        }
    }
}

/// <summary>A coalescing window timer that fires on the UI thread. Restarting it postpones the next tick.</summary>
internal sealed class UiTimer(Action tick)
{
    private static readonly Dictionary<nuint, UiTimer> Active = new();
    private static nuint _nextId = 1;

    private readonly nuint _id = _nextId++;

    public bool IsRunning { get; private set; }

    public void Start(TimeSpan interval)
    {
        Active[_id] = this;
        IsRunning = true;
        Win32.SetTimer(UiThread.ServiceWindowHandle, _id, (uint)interval.TotalMilliseconds, 0);
    }

    public void Stop()
    {
        if (IsRunning)
        {
            IsRunning = false;
            Active.Remove(_id);
            Win32.KillTimer(UiThread.ServiceWindowHandle, _id);
        }
    }

    internal static void Dispatch(nuint id)
    {
        if (Active.TryGetValue(id, out var timer))
        {
            timer.Tick();
        }
    }

    private void Tick() => tick();
}

using System.Runtime.InteropServices;
using DesktopHtml.App.Native;

namespace DesktopHtml.App;

/// <summary>Reports foreground changes so the host can react to Show Desktop (Win+D).</summary>
internal sealed unsafe class DesktopRevealService : IDisposable
{
    private const uint EventSystemForeground = 0x0003;
    private const uint SkipOwnProcess = 0x0002;

    private static DesktopRevealService? _instance;
    private nint _hook;

    /// <summary>Raised with the new foreground window and whether it is Explorer's desktop.</summary>
    public event Action<nint, bool>? ForegroundChanged;

    public bool Start()
    {
        _instance = this;
        _hook = SetWinEventHook(EventSystemForeground, EventSystemForeground, 0, &OnWinEvent, 0, 0, SkipOwnProcess);
        return _hook != 0;
    }

    [UnmanagedCallersOnly]
    private static void OnWinEvent(nint hook, uint eventType, nint window, int objectId, int childId, uint thread, uint time)
    {
        try
        {
            if (window != 0)
            {
                _instance?.ForegroundChanged?.Invoke(window, IsDesktop(window));
            }
        }
        catch (Exception ex)
        {
            UiThread.ReportException(ex);
        }
    }

    private static bool IsDesktop(nint window)
    {
        for (; window != 0; window = GetParent(window))
        {
            if (Win32.GetClassName(window) is "Progman" or "WorkerW" or "SHELLDLL_DefView")
            {
                return true;
            }
        }

        return false;
    }

    public void Dispose()
    {
        if (_hook != 0)
        {
            UnhookWinEvent(_hook);
            _hook = 0;
        }

        _instance = null;
    }

    [DllImport("user32.dll")]
    private static extern nint SetWinEventHook(
        uint first, uint last, nint module,
        delegate* unmanaged<nint, uint, nint, int, int, uint, uint, void> procedure,
        uint process, uint thread, uint flags);

    [DllImport("user32.dll")]
    private static extern bool UnhookWinEvent(nint hook);

    [DllImport("user32.dll")]
    private static extern nint GetParent(nint window);
}

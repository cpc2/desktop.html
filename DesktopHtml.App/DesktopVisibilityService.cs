using System.Runtime.InteropServices;
using DesktopHtml.App.Native;
using DesktopHtml.Core.Monitors;

namespace DesktopHtml.App;

/// <summary>
/// Knows whether each desktop surface is hidden behind other windows, so the
/// host can stop rendering pixels nobody sees. Window events trigger a
/// recount; while a surface is covered, the covering windows themselves are
/// watched so uncovering it is noticed at once. Changes that raise no event
/// (such as a window maximized by its own button) are caught by the host's
/// periodic <see cref="Refresh"/>. UI thread only.
/// </summary>
internal sealed unsafe class DesktopVisibilityService : IDisposable
{
    private const uint EventForeground = 0x0003;
    private const uint EventMoveSizeEnd = 0x000B;
    private const uint EventMinimizeStart = 0x0016;
    private const uint EventMinimizeEnd = 0x0017;
    private const uint EventObjectDestroy = 0x8001;
    private const uint EventObjectHide = 0x8003;
    private const uint EventObjectLocationChange = 0x800B;
    private const uint EventObjectCloaked = 0x8017;
    private const uint EventObjectUncloaked = 0x8018;
    private const int DwmExtendedFrameBounds = 9;
    private const int DwmCloaked = 14;
    private const int GwlExStyle = -20;

    // Shell surfaces that span the screen without hiding the wallpaper.
    private static readonly HashSet<string> ShellClasses = new(StringComparer.Ordinal)
    {
        "Progman", "WorkerW", "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow",
        "MultitaskingViewFrame", "TaskSwitcherWnd", "ForegroundStaging", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"
    };

    // While one of these has focus, windows are miniatures and the desktop shows between them.
    private static readonly HashSet<string> TaskViewClasses = new(StringComparer.Ordinal)
    {
        "XamlExplorerHostIslandWindow", "MultitaskingViewFrame", "TaskSwitcherWnd"
    };

    private static DesktopVisibilityService? _instance;

    private readonly Func<IEnumerable<DesktopRectangle>> _surfaces;
    private readonly List<nint> _hooks = new();
    private readonly List<nint> _coverHooks = new();
    private readonly UiTimer _debounce;
    private readonly HashSet<nint> _coveringWindows = new();
    private readonly Dictionary<DesktopRectangle, bool> _covered = new();

    public DesktopVisibilityService(Func<IEnumerable<DesktopRectangle>> surfaces)
    {
        _instance = this;
        _surfaces = surfaces;
        _debounce = new UiTimer(() =>
        {
            _debounce!.Stop();
            Refresh();
        });

        Hook(_hooks, EventForeground, EventForeground);
        Hook(_hooks, EventMoveSizeEnd, EventMoveSizeEnd);
        Hook(_hooks, EventMinimizeStart, EventMinimizeEnd);
        Hook(_hooks, EventObjectCloaked, EventObjectUncloaked);
    }

    /// <summary>Raised when any surface became covered or visible.</summary>
    public event Action? Changed;

    public bool IsCovered(DesktopRectangle surface) => _covered.GetValueOrDefault(surface);

    public void Refresh()
    {
        var surfaces = _surfaces().Distinct().ToArray();
        var previous = new Dictionary<DesktopRectangle, bool>(_covered);
        var previousWindows = _coveringWindows.ToHashSet();
        _covered.Clear();
        _coveringWindows.Clear();

        var handles = new List<nint>();
        var rectangles = new List<DesktopRectangle>();
        if (!TaskViewClasses.Contains(Win32.GetClassName(Win32.GetForegroundWindow())))
        {
            CollectOpaqueWindows(handles, rectangles);
        }

        foreach (var surface in surfaces)
        {
            var needed = CoverageCalculator.CountNeededToCover(surface, rectangles);
            _covered[surface] = needed is not null;
            for (var i = 0; i < needed; i++)
            {
                if (Intersects(surface, rectangles[i]))
                {
                    _coveringWindows.Add(handles[i]);
                }
            }
        }

        if (!previousWindows.SetEquals(_coveringWindows))
        {
            WatchCoveringWindows();
        }

        if (surfaces.Any(surface => previous.GetValueOrDefault(surface) != _covered[surface]))
        {
            Changed?.Invoke();
        }
    }

    public void Dispose()
    {
        Unhook(_hooks);
        Unhook(_coverHooks);
        _debounce.Stop();
        _instance = null;
    }

    private static bool Intersects(DesktopRectangle a, DesktopRectangle b) =>
        a.Left < b.Right && b.Left < a.Right && a.Top < b.Bottom && b.Top < a.Bottom;

    private void WatchCoveringWindows()
    {
        Unhook(_coverHooks);
        foreach (var thread in _coveringWindows
            .Select(window => (Thread: Win32.GetWindowThreadProcessId(window, out var process), Process: process))
            .Where(owner => owner.Thread != 0)
            .Distinct())
        {
            Hook(_coverHooks, EventObjectDestroy, EventObjectHide, thread.Process, thread.Thread);
            Hook(_coverHooks, EventObjectLocationChange, EventObjectLocationChange, thread.Process, thread.Thread);
        }
    }

    private void OnEvent(uint eventType, nint window, int objectId)
    {
        if (eventType is >= EventObjectDestroy and <= EventObjectLocationChange)
        {
            // Object events also describe carets, controls, and the cursor.
            if (objectId == 0 && _coveringWindows.Contains(window))
            {
                Refresh();
            }

            return;
        }

        if (objectId == 0 || eventType < EventObjectDestroy)
        {
            if (_coveringWindows.Count > 0)
            {
                Refresh(); // something may just have been revealed: do not wait
            }

            _debounce.Start(TimeSpan.FromMilliseconds(250));
        }
    }

    private static void CollectOpaqueWindows(List<nint> handles, List<DesktopRectangle> rectangles)
    {
        var state = GCHandle.Alloc((handles, rectangles));
        try
        {
            EnumWindows(&OnWindow, GCHandle.ToIntPtr(state));
        }
        finally
        {
            state.Free();
        }
    }

    [UnmanagedCallersOnly]
    private static int OnWindow(nint window, nint parameter)
    {
        var (handles, rectangles) = ((List<nint>, List<DesktopRectangle>))GCHandle.FromIntPtr(parameter).Target!;
        if (TryGetOpaqueBounds(window, out var bounds))
        {
            handles.Add(window);
            rectangles.Add(bounds);
        }

        return 1;
    }

    private static bool TryGetOpaqueBounds(nint window, out DesktopRectangle bounds)
    {
        bounds = new DesktopRectangle(0, 0, 0, 0);
        if (!Win32.IsWindowVisible(window) || Win32.IsIconic(window))
        {
            return false;
        }

        // Layered and click-through windows are overlays; the desktop may show through them.
        var style = (uint)Win32.GetWindowLongPtr(window, GwlExStyle);
        if ((style & (Win32.WsExLayered | Win32.WsExTransparent)) != 0)
        {
            return false;
        }

        // Suspended store apps and windows on other virtual desktops are "visible" but cloaked.
        int cloaked;
        if (Win32.DwmGetWindowAttribute(window, DwmCloaked, &cloaked, sizeof(int)) >= 0 && cloaked != 0)
        {
            return false;
        }

        NativeRect rect;
        if (Win32.DwmGetWindowAttribute(window, DwmExtendedFrameBounds, &rect, sizeof(NativeRect)) < 0
            || rect.Width < 100 || rect.Height < 100)
        {
            return false;
        }

        Win32.GetWindowThreadProcessId(window, out var processId);
        if (processId == Environment.ProcessId || ShellClasses.Contains(Win32.GetClassName(window)))
        {
            return false;
        }

        bounds = new DesktopRectangle(rect.Left, rect.Top, rect.Width, rect.Height);
        return true;
    }

    private static void Hook(List<nint> hooks, uint first, uint last, uint process = 0, uint thread = 0)
    {
        var hook = SetWinEventHook(first, last, 0, &OnWinEvent, process, thread, 0);
        if (hook != 0)
        {
            hooks.Add(hook);
        }
    }

    private static void Unhook(List<nint> hooks)
    {
        foreach (var hook in hooks)
        {
            UnhookWinEvent(hook);
        }

        hooks.Clear();
    }

    [UnmanagedCallersOnly]
    private static void OnWinEvent(nint hook, uint eventType, nint window, int objectId, int childId, uint thread, uint time)
    {
        try
        {
            _instance?.OnEvent(eventType, window, objectId);
        }
        catch (Exception ex)
        {
            UiThread.ReportException(ex);
        }
    }

    [DllImport("user32.dll")]
    private static extern nint SetWinEventHook(
        uint first, uint last, nint module,
        delegate* unmanaged<nint, uint, nint, int, int, uint, uint, void> procedure,
        uint process, uint thread, uint flags);

    [DllImport("user32.dll")]
    private static extern bool UnhookWinEvent(nint hook);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(delegate* unmanaged<nint, nint, int> callback, nint parameter);
}

using System.ComponentModel;
using System.Runtime.InteropServices;

namespace DesktopHtml.Core.Monitors;

public sealed class MonitorService
{
    public IReadOnlyList<MonitorSnapshot> GetMonitors()
    {
        if (!OperatingSystem.IsWindows())
        {
            return Array.Empty<MonitorSnapshot>();
        }

        var monitors = new List<MonitorSnapshot>();
        Win32Exception? enumerationError = null;

        var ok = NativeMethods.EnumDisplayMonitors(
            IntPtr.Zero,
            IntPtr.Zero,
            (monitorHandle, _, _, _) =>
            {
                var info = new NativeMethods.MonitorInfoEx();
                info.Size = Marshal.SizeOf<NativeMethods.MonitorInfoEx>();

                if (!NativeMethods.GetMonitorInfo(monitorHandle, ref info))
                {
                    // A display can disappear mid-enumeration. Don't throw through the native callback.
                    enumerationError = new Win32Exception(Marshal.GetLastWin32Error());
                    return false;
                }

                var deviceName = info.DeviceName.TrimEnd('\0');
                monitors.Add(new MonitorSnapshot(
                    string.IsNullOrWhiteSpace(deviceName) ? $"MONITOR{monitors.Count + 1}" : deviceName,
                    deviceName,
                    ToRectangle(info.Monitor),
                    ToRectangle(info.WorkArea),
                    (info.Flags & NativeMethods.MonitorInfoPrimary) != 0,
                    GetDpiScale(monitorHandle)));

                return true;
            },
            IntPtr.Zero);

        if (enumerationError is not null)
        {
            throw enumerationError;
        }

        if (!ok)
        {
            throw new Win32Exception(Marshal.GetLastWin32Error());
        }

        return monitors
            .OrderByDescending(monitor => monitor.IsPrimary)
            .ThenBy(monitor => monitor.Bounds.Left)
            .ThenBy(monitor => monitor.Bounds.Top)
            .ToArray();
    }

    // GetMonitors returns a stable primary-first order. Treat the full snapshot as
    // significant, including changes to a different display in a spanning layout.
    public static MonitorLayoutChange CompareLayout(
        IReadOnlyList<MonitorSnapshot> applied,
        IReadOnlyList<MonitorSnapshot> current)
    {
        if (current.Count(monitor => monitor.IsPrimary) != 1
            || current.Select(monitor => monitor.Id).Distinct(StringComparer.OrdinalIgnoreCase).Count() != current.Count
            || current.Any(monitor => monitor.Bounds.Width <= 0 || monitor.Bounds.Height <= 0
                || monitor.WorkArea.Width <= 0 || monitor.WorkArea.Height <= 0))
        {
            return MonitorLayoutChange.Incomplete;
        }

        return current.SequenceEqual(applied) ? MonitorLayoutChange.Unchanged : MonitorLayoutChange.Changed;
    }

    public DesktopRectangle GetVirtualDesktopBounds()
    {
        return GetVirtualBounds(GetMonitors());
    }

    public static DesktopRectangle GetVirtualBounds(
        IEnumerable<MonitorSnapshot> monitors,
        bool useWorkArea = false)
    {
        var snapshots = monitors.ToArray();
        if (snapshots.Length == 0)
        {
            return new DesktopRectangle(0, 0, 0, 0);
        }

        var rectangles = snapshots.Select(monitor => useWorkArea ? monitor.WorkArea : monitor.Bounds).ToArray();
        var left = rectangles.Min(rectangle => rectangle.Left);
        var top = rectangles.Min(rectangle => rectangle.Top);
        var right = rectangles.Max(rectangle => rectangle.Right);
        var bottom = rectangles.Max(rectangle => rectangle.Bottom);

        return new DesktopRectangle(left, top, right - left, bottom - top);
    }

    private static double GetDpiScale(IntPtr monitorHandle)
    {
        try
        {
            if (NativeMethods.GetDpiForMonitor(monitorHandle, NativeMethods.MdtEffectiveDpi, out var dpiX, out _) == 0
                && dpiX > 0)
            {
                return dpiX / 96.0;
            }
        }
        catch (Exception ex) when (ex is DllNotFoundException or EntryPointNotFoundException)
        {
        }

        return 1.0;
    }

    private static DesktopRectangle ToRectangle(NativeMethods.Rect rect) =>
        new(rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top);

    private static class NativeMethods
    {
        public const int MonitorInfoPrimary = 0x00000001;
        public const int MdtEffectiveDpi = 0;

        [DllImport("shcore.dll")]
        public static extern int GetDpiForMonitor(IntPtr monitorHandle, int dpiType, out uint dpiX, out uint dpiY);

        public delegate bool MonitorEnumProc(
            IntPtr monitorHandle,
            IntPtr deviceContext,
            IntPtr rect,
            IntPtr data);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool EnumDisplayMonitors(
            IntPtr deviceContext,
            IntPtr clipRect,
            MonitorEnumProc callback,
            IntPtr data);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        public static extern bool GetMonitorInfo(IntPtr monitorHandle, ref MonitorInfoEx monitorInfo);

        [StructLayout(LayoutKind.Sequential)]
        public struct Rect
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
        public struct MonitorInfoEx
        {
            public int Size;
            public Rect Monitor;
            public Rect WorkArea;
            public int Flags;

            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string DeviceName;
        }
    }
}

using System.ComponentModel;
using System.Runtime.InteropServices;

namespace DesktopHtml.App.Native;

/// <summary>Base for the app's few windows: one shared window class routed to instances.</summary>
internal abstract unsafe class NativeWindow
{
    private const string ClassName = "DesktopHtmlWindow";

    private static readonly Dictionary<nint, NativeWindow> Windows = new();
    private static readonly nint BackgroundBrush = Win32.CreateSolidBrush(0x161310); // #101316 as BGR
    private static NativeWindow? _creating;
    private static bool _registered;

    public nint Handle { get; private set; }

    /// <summary>The app icon, or 0 when running from a build without one.</summary>
    public static nint AppIcon { get; } = Win32.LoadIcon(Win32.GetModuleHandle(null), 32512);

    protected void CreateHandle(string title, uint style, uint exStyle, NativeRect bounds, nint owner = 0)
    {
        Register();
        _creating = this;
        try
        {
            var handle = Win32.CreateWindowEx(
                exStyle, ClassName, title, style,
                bounds.Left, bounds.Top, bounds.Width, bounds.Height,
                owner, 0, Win32.GetModuleHandle(null), 0);
            if (handle == 0)
            {
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not create a window.");
            }
        }
        finally
        {
            _creating = null;
        }
    }

    public void Destroy()
    {
        if (Handle != 0)
        {
            Win32.DestroyWindow(Handle);
        }
    }

    protected virtual nint OnMessage(uint message, nint wParam, nint lParam)
    {
        if (message == Win32.WmEraseBackground)
        {
            Win32.GetClientRect(Handle, out var rect);
            Win32.FillRect(wParam, &rect, BackgroundBrush);
            return 1;
        }

        return Win32.DefWindowProc(Handle, message, wParam, lParam);
    }

    private static void Register()
    {
        if (_registered)
        {
            return;
        }

        fixed (char* name = ClassName)
        {
            var windowClass = new Win32.WindowClass
            {
                Size = (uint)sizeof(Win32.WindowClass),
                Procedure = &Procedure,
                Instance = Win32.GetModuleHandle(null),
                Cursor = Win32.LoadCursor(0, 32512),
                Icon = AppIcon,
                SmallIcon = AppIcon,
                ClassName = name
            };

            if (Win32.RegisterClassEx(&windowClass) == 0)
            {
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not register the window class.");
            }
        }

        _registered = true;
    }

    [UnmanagedCallersOnly]
    private static nint Procedure(nint handle, uint message, nint wParam, nint lParam)
    {
        if (!Windows.TryGetValue(handle, out var window))
        {
            if (_creating is not { } creating)
            {
                return Win32.DefWindowProc(handle, message, wParam, lParam);
            }

            window = creating;
            window.Handle = handle;
            Windows[handle] = window;
        }

        try
        {
            var result = window.OnMessage(message, wParam, lParam);
            if (message == Win32.WmDestroy)
            {
                Windows.Remove(handle);
                window.Handle = 0;
            }

            return result;
        }
        catch (Exception ex)
        {
            UiThread.ReportException(ex);
            return Win32.DefWindowProc(handle, message, wParam, lParam);
        }
    }
}

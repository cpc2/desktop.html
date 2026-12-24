using System.Runtime.InteropServices;

namespace DesktopHtml.App.Native;

[StructLayout(LayoutKind.Sequential)]
internal struct NativeRect
{
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;

    public readonly int Width => Right - Left;
    public readonly int Height => Bottom - Top;
}

[StructLayout(LayoutKind.Sequential)]
internal struct NativePoint
{
    public int X;
    public int Y;
}

/// <summary>Win32 declarations shared by the window, tray, clipboard, and visibility code.</summary>
internal static unsafe class Win32
{
    public const uint WmDestroy = 0x0002;
    public const uint WmMove = 0x0003;
    public const uint WmSize = 0x0005;
    public const uint WmSetFocus = 0x0007;
    public const uint WmClose = 0x0010;
    public const uint WmEraseBackground = 0x0014;
    public const uint WmSettingChange = 0x001A;
    public const uint WmGetMinMaxInfo = 0x0024;
    public const uint WmWindowPosChanging = 0x0046;
    public const uint WmDisplayChange = 0x007E;
    public const uint WmNcActivate = 0x0086;
    public const uint WmTimer = 0x0113;
    public const uint WmPowerBroadcast = 0x0218;
    public const uint WmWtsSessionChange = 0x02B1;
    public const uint WmDpiChanged = 0x02E0;
    public const uint WmHotkey = 0x0312;
    public const uint WmApp = 0x8000;

    public const uint WsPopup = 0x80000000;
    public const uint WsClipChildren = 0x02000000;
    public const uint WsOverlappedWindow = 0x00CF0000;
    public const uint WsExToolWindow = 0x00000080;
    public const uint WsExNoActivate = 0x08000000;
    public const int SwShowNoActivate = 4;
    public const uint WsExLayered = 0x00080000;
    public const uint WsExTransparent = 0x00000020;

    public const uint SwpNoSize = 0x0001;
    public const uint SwpNoMove = 0x0002;
    public const uint SwpNoZOrder = 0x0004;
    public const uint SwpNoActivate = 0x0010;

    public delegate nint WindowProcedure(nint window, uint message, nint wParam, nint lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct WindowClass
    {
        public uint Size;
        public uint Style;
        public delegate* unmanaged<nint, uint, nint, nint, nint> Procedure;
        public int ClassExtra;
        public int WindowExtra;
        public nint Instance;
        public nint Icon;
        public nint Cursor;
        public nint Background;
        public char* MenuName;
        public char* ClassName;
        public nint SmallIcon;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Message
    {
        public nint Window;
        public uint Id;
        public nint WParam;
        public nint LParam;
        public uint Time;
        public NativePoint Point;
        public uint Private;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct WindowPos
    {
        public nint Window;
        public nint InsertAfter;
        public int X;
        public int Y;
        public int Width;
        public int Height;
        public uint Flags;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MinMaxInfo
    {
        public NativePoint Reserved;
        public NativePoint MaxSize;
        public NativePoint MaxPosition;
        public NativePoint MinTrackSize;
        public NativePoint MaxTrackSize;
    }

    [DllImport("user32.dll", EntryPoint = "RegisterClassExW", SetLastError = true)]
    public static extern ushort RegisterClassEx(WindowClass* windowClass);

    [DllImport("user32.dll", EntryPoint = "CreateWindowExW", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern nint CreateWindowEx(
        uint exStyle, string className, string title, uint style,
        int x, int y, int width, int height, nint parent, nint menu, nint instance, nint parameter);

    [DllImport("user32.dll", EntryPoint = "DefWindowProcW")]
    public static extern nint DefWindowProc(nint window, uint message, nint wParam, nint lParam);

    [DllImport("user32.dll")]
    public static extern bool DestroyWindow(nint window);

    [DllImport("user32.dll", EntryPoint = "GetMessageW")]
    public static extern int GetMessage(Message* message, nint window, uint min, uint max);

    [DllImport("user32.dll")]
    public static extern bool TranslateMessage(Message* message);

    [DllImport("user32.dll", EntryPoint = "DispatchMessageW")]
    public static extern nint DispatchMessage(Message* message);

    [DllImport("user32.dll", EntryPoint = "PostMessageW")]
    public static extern bool PostMessage(nint window, uint message, nint wParam, nint lParam);

    [DllImport("user32.dll")]
    public static extern void PostQuitMessage(int exitCode);

    [DllImport("user32.dll")]
    public static extern nuint SetTimer(nint window, nuint id, uint milliseconds, nint procedure);

    [DllImport("user32.dll")]
    public static extern bool KillTimer(nint window, nuint id);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(nint window, int command);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(nint window);

    [DllImport("user32.dll")]
    public static extern nint GetForegroundWindow();

    [DllImport("user32.dll", EntryPoint = "SetWindowTextW", CharSet = CharSet.Unicode)]
    public static extern bool SetWindowText(nint window, string text);

    [DllImport("user32.dll")]
    public static extern bool GetClientRect(nint window, out NativeRect rect);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(nint window, out NativeRect rect);

    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(nint window, nint insertAfter, int x, int y, int width, int height, uint flags);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(nint window);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(nint window);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    public static extern nint GetWindowLongPtr(nint window, int index);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(nint window, out uint processId);

    [DllImport("user32.dll")]
    public static extern uint GetDpiForWindow(nint window);

    [DllImport("user32.dll")]
    public static extern uint GetDpiForSystem();

    [DllImport("user32.dll", EntryPoint = "LoadCursorW")]
    public static extern nint LoadCursor(nint instance, nint name);

    [DllImport("user32.dll", EntryPoint = "LoadIconW")]
    public static extern nint LoadIcon(nint instance, nint name);

    [DllImport("user32.dll", EntryPoint = "RegisterWindowMessageW", CharSet = CharSet.Unicode)]
    public static extern uint RegisterWindowMessage(string name);

    [DllImport("user32.dll", EntryPoint = "MessageBoxW", CharSet = CharSet.Unicode)]
    public static extern int MessageBox(nint owner, string text, string caption, uint type);

    [DllImport("user32.dll")]
    public static extern int FillRect(nint deviceContext, NativeRect* rect, nint brush);

    [DllImport("user32.dll", EntryPoint = "GetClassNameW")]
    private static extern int GetClassNameCore(nint window, char* buffer, int capacity);

    public static string GetClassName(nint window)
    {
        var buffer = stackalloc char[256];
        return new string(buffer, 0, GetClassNameCore(window, buffer, 256));
    }

    [DllImport("gdi32.dll")]
    public static extern nint CreateSolidBrush(uint color);

    [DllImport("kernel32.dll", EntryPoint = "GetModuleHandleW", CharSet = CharSet.Unicode)]
    public static extern nint GetModuleHandle(string? name);

    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(nint window, int attribute, void* value, int size);

    [DllImport("dwmapi.dll")]
    public static extern int DwmSetWindowAttribute(nint window, int attribute, void* value, int size);
}

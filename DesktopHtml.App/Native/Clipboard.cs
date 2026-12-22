using System.ComponentModel;
using System.Runtime.InteropServices;

namespace DesktopHtml.App.Native;

/// <summary>The three clipboard shapes skins use: text, copied files, and images.</summary>
internal static unsafe class Clipboard
{
    private const uint CfBitmap = 2;
    private const uint CfUnicodeText = 13;
    private const uint CfHdrop = 15;
    private const uint GmemMoveable = 0x0002;

    public static string GetText() => Read(() =>
    {
        var handle = GetClipboardData(CfUnicodeText);
        var text = handle == 0 ? null : GlobalLock(handle);
        if (text is null)
        {
            return "";
        }

        try
        {
            return new string((char*)text);
        }
        finally
        {
            GlobalUnlock(handle);
        }
    });

    public static void SetText(string text)
    {
        var size = (nuint)((text.Length + 1) * sizeof(char));
        var memory = GlobalAlloc(GmemMoveable, size);
        var target = (char*)GlobalLock(memory);
        text.CopyTo(new Span<char>(target, text.Length));
        target[text.Length] = '\0';
        GlobalUnlock(memory);

        Read(() =>
        {
            EmptyClipboard();
            if (SetClipboardData(CfUnicodeText, memory) == 0)
            {
                GlobalFree(memory);
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not write to the clipboard.");
            }

            return true; // the clipboard owns the memory now
        });
    }

    public static IReadOnlyList<string> GetFiles() => Read<IReadOnlyList<string>>(() =>
    {
        var drop = GetClipboardData(CfHdrop);
        if (drop == 0)
        {
            return [];
        }

        var files = new List<string>();
        var count = DragQueryFile(drop, uint.MaxValue, null, 0);
        for (uint i = 0; i < count; i++)
        {
            var buffer = new char[DragQueryFile(drop, i, null, 0) + 1];
            fixed (char* path = buffer)
            {
                _ = DragQueryFile(drop, i, path, (uint)buffer.Length);
                files.Add(new string(path));
            }
        }

        return files;
    });

    /// <summary>The clipboard image as PNG bytes, or null.</summary>
    public static byte[]? GetImage() => Read(() =>
    {
        // Browsers and screenshot tools offer the original PNG, transparency included.
        var png = GetClipboardData(RegisterClipboardFormat("PNG"));
        if (png != 0 && GlobalLock(png) is var data && data is not null)
        {
            try
            {
                return new ReadOnlySpan<byte>(data, checked((int)GlobalSize(png))).ToArray();
            }
            finally
            {
                GlobalUnlock(png);
            }
        }

        var bitmap = GetClipboardData(CfBitmap);
        return bitmap == 0 ? null : PngImage.FromBitmap(bitmap);
    });

    private static T Read<T>(Func<T> action)
    {
        // Another application may hold the clipboard for a moment.
        for (var attempt = 0; !OpenClipboard(UiThread.ServiceWindowHandle); attempt++)
        {
            if (attempt == 10)
            {
                throw new Win32Exception(Marshal.GetLastWin32Error(), "The clipboard is in use by another application.");
            }

            Thread.Sleep(15);
        }

        try
        {
            return action();
        }
        finally
        {
            CloseClipboard();
        }
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool OpenClipboard(nint window);

    [DllImport("user32.dll")]
    private static extern bool CloseClipboard();

    [DllImport("user32.dll")]
    private static extern bool EmptyClipboard();

    [DllImport("user32.dll")]
    private static extern nint GetClipboardData(uint format);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern nint SetClipboardData(uint format, nint memory);

    [DllImport("user32.dll", EntryPoint = "RegisterClipboardFormatW", CharSet = CharSet.Unicode)]
    private static extern uint RegisterClipboardFormat(string name);

    [DllImport("kernel32.dll")]
    private static extern nint GlobalAlloc(uint flags, nuint size);

    [DllImport("kernel32.dll")]
    private static extern nint GlobalFree(nint memory);

    [DllImport("kernel32.dll")]
    private static extern void* GlobalLock(nint memory);

    [DllImport("kernel32.dll")]
    private static extern bool GlobalUnlock(nint memory);

    [DllImport("kernel32.dll")]
    private static extern nuint GlobalSize(nint memory);

    [DllImport("shell32.dll", EntryPoint = "DragQueryFileW")]
    private static extern uint DragQueryFile(nint drop, uint index, char* buffer, uint capacity);
}

using System.Runtime.InteropServices;
using DesktopHtml.App.Native;

namespace DesktopHtml.App;

/// <summary>
/// System-wide hotkeys for skins via RegisterHotKey. Registrations are owned
/// by callers (the bridge dispatcher scopes them to the page and releases them
/// on reload). UI thread only.
/// </summary>
internal sealed class HotkeyService
{
    private const uint ModAlt = 0x0001;
    private const uint ModControl = 0x0002;
    private const uint ModShift = 0x0004;
    private const uint ModWin = 0x0008;
    private const uint ModNoRepeat = 0x4000;
    private const int ErrorHotkeyAlreadyRegistered = 1409;

    private readonly Dictionary<int, Action> _handlers = new();
    private int _nextId = 1;

    public HotkeyService()
    {
        UiThread.SystemMessage += (message, wParam, _) =>
        {
            if (message == Win32.WmHotkey && _handlers.TryGetValue((int)wParam, out var pressed))
            {
                pressed();
            }
        };
    }

    /// <summary>Registers a hotkey. Throws when the combination is taken.</summary>
    public int Register(IReadOnlyList<string> modifiers, string key, Action pressed)
    {
        var flags = ModNoRepeat;
        foreach (var modifier in modifiers)
        {
            flags |= modifier.ToLowerInvariant() switch
            {
                "alt" => ModAlt,
                "ctrl" or "control" => ModControl,
                "shift" => ModShift,
                "win" or "meta" or "super" => ModWin,
                _ => throw new InvalidOperationException($"Unknown hotkey modifier '{modifier}'. Use ctrl, alt, shift, or win.")
            };
        }

        var id = _nextId++;
        if (!RegisterHotKey(UiThread.ServiceWindowHandle, id, flags, ParseKey(key)))
        {
            var error = Marshal.GetLastWin32Error();
            throw new InvalidOperationException(error == ErrorHotkeyAlreadyRegistered
                ? $"Hotkey '{string.Join("+", modifiers)}+{key}' is already registered by another application."
                : $"Hotkey registration failed (error {error}).");
        }

        _handlers[id] = pressed;
        return id;
    }

    public bool Unregister(int hotkeyId) =>
        _handlers.Remove(hotkeyId) && UnregisterHotKey(UiThread.ServiceWindowHandle, hotkeyId);

    private static uint ParseKey(string key)
    {
        var normalized = key.Trim().ToUpperInvariant();

        if (normalized.Length == 1)
        {
            var ch = normalized[0];
            if (ch is >= 'A' and <= 'Z' or >= '0' and <= '9')
            {
                return ch;
            }
        }

        if (normalized.Length is 2 or 3 && normalized[0] == 'F' &&
            int.TryParse(normalized[1..], out var fn) && fn is >= 1 and <= 24)
        {
            return (uint)(0x6F + fn); // VK_F1 = 0x70
        }

        return normalized switch
        {
            "SPACE" => 0x20,
            "ENTER" or "RETURN" => 0x0D,
            "TAB" => 0x09,
            "ESCAPE" or "ESC" => 0x1B,
            "BACKSPACE" => 0x08,
            "INSERT" => 0x2D,
            "DELETE" => 0x2E,
            "HOME" => 0x24,
            "END" => 0x23,
            "PAGEUP" => 0x21,
            "PAGEDOWN" => 0x22,
            "UP" => 0x26,
            "DOWN" => 0x28,
            "LEFT" => 0x25,
            "RIGHT" => 0x27,
            "PRINTSCREEN" => 0x2C,
            "PAUSE" => 0x13,
            _ => throw new InvalidOperationException($"Unknown hotkey key '{key}'. Use a letter, digit, F1-F24, or a named key (space, enter, escape, arrows, ...).")
        };
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool RegisterHotKey(nint window, int id, uint modifiers, uint virtualKey);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UnregisterHotKey(nint window, int id);
}

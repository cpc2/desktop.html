using System.Runtime.InteropServices;
using DesktopHtml.App.Native;
using DesktopHtml.Core.Configuration;
using DesktopHtml.Core.Logging;
using DesktopHtml.Core.Serialization;

namespace DesktopHtml.App;

/// <summary>The notification-area icon: menu, balloon notifications. UI thread only.</summary>
internal sealed class TrayService : IDisposable
{
    private const uint TrayMessage = Win32.WmApp + 2;
    private const nint LeftDoubleClick = 0x0203;
    private const nint RightButtonUp = 0x0205;
    private const uint NimAdd = 0, NimModify = 1, NimDelete = 2;
    private const uint NifMessage = 0x01, NifIcon = 0x02, NifTip = 0x04, NifState = 0x08, NifInfo = 0x10;
    private const uint NisHidden = 0x01;
    private const uint MfChecked = 0x0008, MfSeparator = 0x0800;
    private const uint TpmRightButton = 0x0002, TpmReturnCommand = 0x0100;

    private readonly IDesktopHostActions _hostActions;
    private readonly DesktopHtmlConfig _config;
    private readonly LogService _log;
    private readonly uint _taskbarCreated = Win32.RegisterWindowMessage("TaskbarCreated");

    public TrayService(IDesktopHostActions hostActions, DesktopHtmlConfig config, LogService log)
    {
        _hostActions = hostActions;
        _config = config;
        _log = log;
        UiThread.SystemMessage += OnSystemMessage;
        Update(NimAdd);
    }

    /// <summary>Applies the configured visibility and the active skin's name.</summary>
    public void Refresh() => Update(NimModify);

    /// <summary>Shows a balloon notification from the tray icon (desktop.notify).</summary>
    public unsafe void ShowNotification(string title, string message)
    {
        var data = CreateData(NifInfo);
        Copy(string.IsNullOrWhiteSpace(title) ? "desktop.html" : title, data.InfoTitle, 64);
        Copy(string.IsNullOrWhiteSpace(message) ? " " : message, data.Info, 256);
        Shell_NotifyIcon(NimModify, &data);
    }

    public unsafe void Dispose()
    {
        UiThread.SystemMessage -= OnSystemMessage;
        var data = CreateData(0);
        Shell_NotifyIcon(NimDelete, &data);
    }

    private unsafe void Update(uint action)
    {
        var data = CreateData(NifMessage | NifIcon | NifTip | NifState);
        data.CallbackMessage = TrayMessage;
        data.Icon = NativeWindow.AppIcon;
        data.StateMask = NisHidden;
        data.State = _config.App.ShowTrayIcon ? 0 : NisHidden;
        var skin = string.IsNullOrWhiteSpace(_config.Skins.ActiveSkinId) ? "No active skin" : _config.Skins.ActiveSkinId;
        Copy($"desktop.html - {skin}", data.Tip, 64);
        Shell_NotifyIcon(action, &data);
    }

    private void OnSystemMessage(uint message, nint wParam, nint lParam)
    {
        if (message == _taskbarCreated)
        {
            Update(NimAdd); // Explorer restarted and forgot every icon
        }
        else if (message == TrayMessage && lParam == LeftDoubleClick)
        {
            _ = RunAsync("openSettings", _hostActions.OpenSettingsAsync);
        }
        else if (message == TrayMessage && lParam == RightButtonUp)
        {
            ShowMenu();
        }
    }

    private void ShowMenu()
    {
        var menu = CreatePopupMenu();
        AppendMenu(menu, 0, 1, "Open Settings");
        AppendMenu(menu, 0, 2, "Reload Skin");
        AppendMenu(menu, _config.App.SafeMode ? MfChecked : 0, 3, "Safe Mode");
        AppendMenu(menu, 0, 4, "Open Logs");
        AppendMenu(menu, MfSeparator, 0, null);
        AppendMenu(menu, 0, 5, "Exit");

        GetCursorPos(out var cursor);
        // Without a foreground window the menu would not close on an outside click.
        Win32.SetForegroundWindow(UiThread.ServiceWindowHandle);
        var command = TrackPopupMenu(menu, TpmRightButton | TpmReturnCommand, cursor.X, cursor.Y, 0, UiThread.ServiceWindowHandle, 0);
        DestroyMenu(menu);

        _ = command switch
        {
            1 => RunAsync("openSettings", _hostActions.OpenSettingsAsync),
            2 => RunAsync("reloadSkin", _hostActions.ReloadSkinAsync),
            3 => RunAsync("safeMode", () => _hostActions.SetSafeModeAsync(!_config.App.SafeMode)),
            4 => RunAsync("openLogs", _hostActions.OpenLogsAsync),
            5 => RunAsync("exit", _hostActions.ExitAsync),
            _ => Task.CompletedTask
        };
    }

    private async Task RunAsync(string action, Func<Task> callback)
    {
        try
        {
            _ = _log.InfoAsync("tray", "Tray command.", Json.Obj(("action", action)));
            await callback();
        }
        catch (Exception ex)
        {
            _ = _log.ErrorAsync("tray", "Tray command failed.", Json.Obj(("action", action), ("error", ex.Message)));
        }
    }

    private static unsafe NotifyIconData CreateData(uint flags) => new()
    {
        Size = (uint)sizeof(NotifyIconData),
        Window = UiThread.ServiceWindowHandle,
        Id = 1,
        Flags = flags
    };

    private static unsafe void Copy(string text, char* target, int capacity)
    {
        var length = Math.Min(text.Length, capacity - 1);
        text.AsSpan(0, length).CopyTo(new Span<char>(target, length));
        target[length] = '\0';
    }

    [StructLayout(LayoutKind.Sequential)]
    private unsafe struct NotifyIconData
    {
        public uint Size;
        public nint Window;
        public uint Id;
        public uint Flags;
        public uint CallbackMessage;
        public nint Icon;
        public fixed char Tip[128];
        public uint State;
        public uint StateMask;
        public fixed char Info[256];
        public uint TimeoutOrVersion;
        public fixed char InfoTitle[64];
        public uint InfoFlags;
        public Guid Item;
        public nint BalloonIcon;
    }

    [DllImport("shell32.dll", EntryPoint = "Shell_NotifyIconW")]
    private static extern unsafe bool Shell_NotifyIcon(uint message, NotifyIconData* data);

    [DllImport("user32.dll")]
    private static extern nint CreatePopupMenu();

    [DllImport("user32.dll", EntryPoint = "AppendMenuW", CharSet = CharSet.Unicode)]
    private static extern bool AppendMenu(nint menu, uint flags, nuint id, string? text);

    [DllImport("user32.dll")]
    private static extern int TrackPopupMenu(nint menu, uint flags, int x, int y, int reserved, nint window, nint rect);

    [DllImport("user32.dll")]
    private static extern bool DestroyMenu(nint menu);

    [DllImport("user32.dll")]
    private static extern bool GetCursorPos(out NativePoint point);
}

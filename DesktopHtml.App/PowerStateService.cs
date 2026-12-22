using System.Runtime.InteropServices;
using DesktopHtml.App.Native;

namespace DesktopHtml.App;

/// <summary>Whether anyone can see the desktop at all (screen on, session unlocked) and what powers the PC.</summary>
internal sealed unsafe class PowerStateService
{
    private const nint PowerStatusChange = 0x000A;
    private const nint PowerSettingChange = 0x8013;
    private const nint SessionLock = 7;
    private const nint SessionUnlock = 8;
    private static readonly Guid SessionDisplayStatus = new("2b84c20e-ad23-4ddf-93db-05ffbd7efca5");

    public PowerStateService()
    {
        OnBattery = ReadOnBattery();
        var setting = SessionDisplayStatus;
        RegisterPowerSettingNotification(UiThread.ServiceWindowHandle, &setting, 0);
        WTSRegisterSessionNotification(UiThread.ServiceWindowHandle, 0);
        UiThread.SystemMessage += OnSystemMessage;
    }

    public bool DisplayOff { get; private set; }
    public bool Locked { get; private set; }
    public bool OnBattery { get; private set; }

    /// <summary>The screen or session state changed.</summary>
    public event Action? Changed;

    /// <summary>AC was connected or disconnected, or the battery level changed.</summary>
    public event Action? PowerStatusChanged;

    private void OnSystemMessage(uint message, nint wParam, nint lParam)
    {
        if (message == Win32.WmWtsSessionChange && wParam is SessionLock or SessionUnlock)
        {
            Locked = wParam == SessionLock;
            Changed?.Invoke();
        }
        else if (message == Win32.WmPowerBroadcast && wParam == PowerStatusChange)
        {
            OnBattery = ReadOnBattery();
            PowerStatusChanged?.Invoke();
        }
        else if (message == Win32.WmPowerBroadcast && wParam == PowerSettingChange && *(Guid*)lParam == SessionDisplayStatus)
        {
            // POWERBROADCAST_SETTING: GUID, DWORD length, then the value; 0 means off.
            DisplayOff = *(int*)(lParam + sizeof(Guid) + sizeof(uint)) == 0;
            Changed?.Invoke();
        }
    }

    private static bool ReadOnBattery()
    {
        var status = stackalloc byte[12];
        return GetSystemPowerStatus(status) && status[0] == 0;
    }

    [DllImport("kernel32.dll")]
    private static extern bool GetSystemPowerStatus(byte* status);

    [DllImport("user32.dll")]
    private static extern nint RegisterPowerSettingNotification(nint recipient, Guid* setting, uint flags);

    [DllImport("wtsapi32.dll")]
    private static extern bool WTSRegisterSessionNotification(nint window, uint flags);
}

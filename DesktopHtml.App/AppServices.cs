using DesktopHtml.Core;
using DesktopHtml.Core.Configuration;
using DesktopHtml.Core.Logging;
using DesktopHtml.Core.SystemInfo;

namespace DesktopHtml.App;

/// <summary>What every window and bridge connection needs from the running host.</summary>
internal sealed record AppServices(
    AppPaths Paths,
    DesktopHtmlConfig Config,
    LogService Log,
    IDesktopHostActions Actions,
    HotkeyService Hotkeys,
    PowerStateService Power,
    SystemStatsService Stats,
    BrowserHost Browser);

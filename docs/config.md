# desktop.html Config Reference

desktop.html stores runtime config at:

```text
%AppData%\desktop-html\config.json
```

The CLI is the preferred way for agents to inspect and patch config.

```powershell
desktop-html config get --json
```

## Shape

```json
{
  "schemaVersion": 1,
  "app": {
    "startWithWindows": false,
    "showTrayIcon": true,
    "safeMode": false,
    "logLevel": "info"
  },
  "desktop": {
    "placementMode": "behind-normal-windows",
    "fallbackPlacementMode": "behind-normal-windows",
    "avoidTaskbar": true,
    "showInAltTab": false,
    "showInTaskbar": false
  },
  "performance": {
    "pauseWhenFullscreenAppActive": true,
    "pauseWhenOnBattery": false,
    "targetFrameRate": null
  },
  "skins": {
    "activeMode": "single-monitor",
    "activeSkinId": "desktop-html.sampler",
    "entry": "index.html",
    "perMonitor": {},
    "spanning": {
      "skinId": "desktop-html.sampler",
      "entry": "index.html",
      "monitors": []
    }
  }
}
```

`skins.perMonitor` maps monitor ids to `{ "skinId", "entry" }`. The skin id `none` leaves that monitor to Windows' own desktop. Monitors that are not listed show `activeSkinId`.

`performance` decides when skins draw:

- `pauseWhenFullscreenAppActive`: stop drawing a skin while other windows hide it completely, whether by one fullscreen or maximized window or several. Scripts keep running and events keep arriving; only frames stop. The skin draws again as soon as part of it shows.
- `pauseWhenOnBattery`: on battery power, hold CSS animations still and limit `requestAnimationFrame` to about one frame a second.
- `targetFrameRate`: limit `requestAnimationFrame` to this many frames a second; `null` follows the display.

`app.logLevel` is `debug`, `info`, `warn`, or `error`. `debug` also logs every successful bridge call.

Set the environment variable `DESKTOP_HTML_HOME` to use another folder than `%AppData%\desktop-html`. That instance has its own config, skins, and browser profile and can run next to the normal one, which is handy for tests.

## Notes for Agents

- Prefer skin CLI commands over directly editing config.
- Use `skin activate` to switch skins. In per-monitor mode it puts the skin on every monitor and stays in that mode; otherwise it selects single-monitor mode.
- Use `monitor assign` for per-monitor mode, or to give one monitor a different skin.
- Use `monitor span` for spanning mode.
- Use `config set app.safeMode false --json` to leave safe mode from CLI.
- `config patch`, `config set`, safe-mode toggles, startup toggles, and monitor assignment changes automatically create config backups when an existing config file is present.
- Use `backup list --json` and `backup restore <backup-id> --json` to inspect or restore backups under `%AppData%\desktop-html\backups`.
- Avoid writing personal paths into sample skins unless the skin is explicitly personal/local-only.

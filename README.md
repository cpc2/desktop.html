I should preface this by saying this is "vibe coded", I haven't touched any code myself. It also allows you to run any command from the skin, so use this at your own risk. I had this done for my personal use because I think a desktop works best as a fully customizable website. Codex wrote the rest of this readme so I don't swear by it, but it should explain more in detail how it works and how to set it up.

---

# desktop.html

`desktop.html` is a Windows 11 desktop runtime that loads trusted local HTML/CSS/JavaScript skins into a WebView2-powered desktop surface.

What it does:

- A small native host (C# compiled ahead of time, no .NET runtime needed) with WebView2 windows sized to monitor work areas, with single-monitor, per-monitor, and spanning modes.
- Conservative desktop placement service with no-taskbar/no-Alt-Tab Stage A placement, WorkerW/Progman opt-in experiment, fallback, diagnostics, and shell-change reapply.
- AppData config under `%AppData%/desktop-html/config.json`.
- Six [bundled skins](#skins), installed under `%AppData%/desktop-html/skins`, yours to change.
- Promise-based `window.desktop` bridge bootstrap.
- Initial bridge methods: `getRuntimeInfo`, `getVersion`, `getCapabilities`, `getConfig`, `setConfigPatch`, monitor geometry APIs, `log`, path/url open helpers, `shellExecute`, `run`, `runCommandLine`, `runPowerShell`, file helpers, storage helpers, clipboard helpers, diagnostics helpers, and host commands such as `reloadSkin` and `exit`.
- Skins stop drawing while other windows cover them, and an optional frame-rate limit.
- Agent tools: screenshot, console output, JavaScript evaluation, and performance numbers of the running desktop from the command line.
- CLI commands for status, placement diagnostics/reapply, monitor listing, monitor assignment, skin listing, skin validation, skin install, skin activation, version, and safe mode toggling.
- Tray menu controls for settings, skin reload, safe mode, logs, and exit.
- A settings window laid out like a light table: your screens on the wall as they look right now, every skin as a slide below. Drag a slide onto a screen, or stretch it across all of them. Pictures of every skin, undo for every change, a history that says what changed, live memory and processor use, and a readable log.
- Current-user Windows startup registration through `desktop-html startup on|off`.

## Skins

| | |
| --- | --- |
| ![Sampler](docs/site-assets/screenshots/1.jpg) **Sampler**, the default: your Desktop worked in cross-stitch on linen. The clock is unpicked and stitched again every minute, and the house keeps the seasons. | ![Vitrail](docs/site-assets/screenshots/2.jpg) **Vitrail**: a stained-glass window lit by WebGL. The sun is a clock, the glass changes colour through the day, and the pointer is a lamp behind it. |
| ![Counterweight](docs/site-assets/screenshots/3.jpg) **Counterweight**: an exhibition of mobiles in painted sheet metal. They hang, turn and settle by their own physics; move the pointer to stir the air. | ![Cut & Paste](docs/site-assets/screenshots/4.jpg) **Cut & Paste**: a collage of magazine cuttings with a clipping editor, and a newsroom on the second monitor. |
| ![The Keeper](docs/site-assets/screenshots/5.jpg) **The Keeper**: a figure engraved in white lines on black holds out every item in one of its hands. The halo is the clock, type and the hands that don't match close into fists, and a hand you never open turns to stone. | ![The Keeper on the second monitor](docs/site-assets/screenshots/6.jpg) On a second monitor its head prints the day: for everything you open, a slip with a saint, a prophecy and a barcode. |
| ![The Long Dog](docs/site-assets/screenshots/7.jpg) **The Long Dog**: one absurdly long dachshund, folded back and forth, with everything on your Desktop balanced on its back. It wears the time round its middle, birds move in on things you never touch, and it can be scratched. Programs without a face become things a dog would carry, and anything can be dressed up as something else or as a picture of your own. | ![The Long Dog on the second monitor](docs/site-assets/screenshots/8.jpg) Its head lives on the second monitor. Open something and the news ripples along the whole dog until it gets there, lands on its nose and is remarked upon. Five things and it sneezes. The day hangs on a washing line behind it: calendar, headlines, a picture, the weather and a market knitted into a scarf. The dog dresses for the weather. |

They read your real Desktop, show something else on a second monitor, and stop drawing when nothing moves. Sampler, Vitrail, Counterweight and The Keeper work offline. Cut & Paste fetches fonts, headlines, weather and pictures; The Long Dog fetches headlines, weather, a picture and a market for its washing line, and any of it can be taken down. Pick one in the settings window or with `desktop-html skin activate desktop-html.vitrail`, or start your own from one with `skin scaffold my.skin --template vitrail`.

An app update also updates bundled skins you haven't touched. Edited ones are left alone, and deleted ones stay deleted.

## Settings

![The settings window: two screens on a dark wall above a light table of skins](docs/site-assets/screenshots/settings.jpg)

Double-click the tray icon to open it, or run `desktop-html open-settings`.

## Install

Download the latest `DesktopHtml-win-Setup.exe` from the [releases page](https://github.com/cpc2/desktop.html/releases) and run it. The installer adds a Start Menu entry, and the app keeps itself up to date automatically by checking GitHub releases on startup.

Releases are cut by pushing a version tag (for example `v0.2.0`); a GitHub Actions workflow builds, packages with [Velopack](https://velopack.io), and publishes the release.

## Build

```powershell
dotnet build .\desktop-html.sln
dotnet test .\desktop-html.sln
dotnet publish .\DesktopHtml.App -c Release -o .\publish
```

`publish` produces the native program and needs the C++ build tools of Visual Studio ("Desktop development with C++"). `build` is enough for development but starts slower and uses more memory.

## Documentation

- [Project website](https://cpc2.github.io/desktop.html/)
- [Skin authoring guide](docs/skin-authoring.md)
- [Bridge API reference](docs/bridge-api.md)
- [CLI reference](docs/cli.md)
- [Config reference](docs/config.md)
- [Security and trust model](docs/security.md)
- [Security notice](SECURITY.md)
- [Agent skin prompt](docs/agent-skin-prompt.md)

## Run

```powershell
.\publish\desktop-html.exe
```

`desktop-html.com` next to it is the same program for the command line:

```powershell
.\publish\desktop-html.com status
.\publish\desktop-html.com skin scaffold my.skin --out .\my-skin
.\publish\desktop-html.com skin dev .\my-skin --watch
.\publish\desktop-html.com skin screenshot --out shot.png
```

See the [CLI reference](docs/cli.md) for the rest.

## Trust Model

desktop.html skins are local programs written in HTML, CSS, and JavaScript. They can open files, run commands, start applications, and access network resources through the desktop bridge. Only install skins from sources you trust.

## License

desktop.html is licensed under GPL-3.0-or-later. The photos in Cut & Paste come from Wikimedia Commons under their own licences, listed in its [credits](skins/collage.cut-and-paste/CREDITS.md).

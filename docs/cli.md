# desktop.html CLI Reference

The app is also the command line. Examples here say `desktop-html`; use the full path or add its folder to `PATH`:

- Installed: `%LocalAppData%\DesktopHtml\current\desktop-html.com`
- Built from source: `.\publish\desktop-html.com` (see the README)

`desktop-html.com` is the program to use from terminals, scripts, and agents: it waits, prints, and returns an exit code. `desktop-html.exe` is the same program for the Start menu, where a console window would be in the way. Typing `desktop-html` picks the `.com`.

A running desktop picks up everything these commands change right away.

Most commands support `--json` for agent-friendly output.

## Common Skin Workflow

```powershell
desktop-html skin validate .\my-skin --json
desktop-html skin install .\my-skin --force --json
desktop-html skin activate my.skin --entry index.html --json
```

## Skin Authoring Toolkit

These commands help create and iterate on skins from the CLI.

```powershell
desktop-html skin scaffold my.skin --template sampler --json
desktop-html skin scaffold my.rabbits --template rabbits --json
desktop-html skin validate .\my-skin --strict --json
desktop-html skin dev .\my-skin --entry index.html --watch --json
desktop-html skin pack .\my-skin --out .\dist --json
desktop-html skin install .\dist\my.skin-0.1.0.zip --force --json
```

Implemented behavior:

- `skin scaffold`: starts a skin from the `blank` template, a copy of a bundled skin (`sampler`, `vitrail`, `counterweight`, `keeper`, `long-dog`, `cut-and-paste`) or `rabbits`, with an `AGENTS.md` for coding agents and a `desktop.d.ts` with types for the whole bridge.
- `skin validate --strict`: checks missing referenced assets, obvious local JavaScript syntax errors, and warns on private absolute paths or remote assets.
- `skin dev`: validates, installs, activates, and reloads a skin folder. With `--watch`, it repeats on file changes until Ctrl+C. The version that was installed before is backed up once, when the command starts.
- `skin pack`: validates and zips a skin into `<id>-<version>.zip` (`--out` accepts a folder or a `.zip` path; `--force` overwrites).
- `skin install` accepts either a skin folder or a `.zip` package produced by `skin pack`.

## Seeing and Testing a Running Skin

These talk to the running desktop, so an agent can check its work without looking at the screen. `--monitor DISPLAY1` picks a monitor; the default is the primary one, and for `console` all of them.

```powershell
desktop-html skin screenshot --out shot.png
desktop-html skin console --lines 50
desktop-html skin eval "document.title"
desktop-html skin eval "desktop.listDesktopItems()"
desktop-html skin eval .\check.js --timeout 60
desktop-html perf --seconds 5
```

- `skin screenshot` captures what the skin draws, also while other windows cover it.
- `skin console` shows recent console output, uncaught errors, unhandled rejections, and files that failed to load.
- `skin eval` runs JavaScript in the page: an expression, a file, or `-` for standard input. Top-level `await` works and promises are awaited. A thrown error prints its stack and exits with 1.
- `perf` measures CPU and memory of the host and the browser, and per monitor the frames a skin asks for, script time, heap, and DOM size.

## Status and Diagnostics

```powershell
desktop-html status --json
desktop-html monitor list --json
desktop-html placement diagnostics --json
desktop-html logs --lines 100 --json
```

`placement diagnostics --json` is the best non-visual check that host windows exist and placement is working.

## Monitor Assignment

```powershell
desktop-html monitor assign "\\.\DISPLAY1" my.skin --entry index.html --json
desktop-html monitor clear "\\.\DISPLAY1" --json
desktop-html monitor mode single-monitor --json
desktop-html monitor span my.skin --monitors "\\.\DISPLAY1,\\.\DISPLAY2" --entry index.html --json
```

## Runtime Host Commands

These require desktop.html to be running:

```powershell
desktop-html ping --json
desktop-html open-settings --json
desktop-html skin reload --json
desktop-html placement reapply --json
desktop-html exit --json
```

If no host is running, host-only commands return:

```text
Could not connect to a running desktop.html process. Is desktop.html open?
```

## Config and Startup

```powershell
desktop-html config get --json
desktop-html config set app.safeMode false --json
desktop-html startup status --json
desktop-html startup on --json
desktop-html startup off --json
```

## Updates

Installed builds (from the GitHub releases installer) update themselves automatically: the app checks GitHub releases shortly after startup, downloads any newer version, and restarts to apply it. `update check` reports the current state without applying anything:

```powershell
desktop-html update check --json
```

Dev builds (anything not installed by the Velopack installer) report `"installed": false` and are never auto-updated.

## Backups and Recovery

Backups live under `%AppData%\desktop-html\backups` as plain folders with a `manifest.json` and payload files.

```powershell
desktop-html backup list --json
desktop-html backup create config --reason manual --json
desktop-html backup create skin --skin-id my.skin --reason before-overwrite --json
desktop-html backup create storage --skin-id my.skin --reason before-clear --json
desktop-html backup restore <backup-id> --json
desktop-html backup prune --keep 20 --json
```

`config patch`, `config set`, safe-mode toggles, startup toggles, monitor assignment changes, forced skin overwrites, and storage clears create backups automatically when there is existing data to protect.

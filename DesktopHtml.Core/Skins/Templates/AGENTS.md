# Working on this skin

This folder is a desktop.html skin: a web page that is the user's Windows
desktop. There is no build step and no framework. Everything a browser can do
is available, plus `window.desktop`, which reaches files, programs, terminals,
media, hotkeys and the rest of the PC. `desktop.d.ts` lists all of it.

## Work with the real desktop

With desktop.html running, from this folder:

    desktop-html skin dev . --watch       install, activate, reload on every save
    desktop-html skin screenshot --out shot.png
    desktop-html skin console             console output, errors, failed loads
    desktop-html skin eval "document.querySelectorAll('.icon').length"
    desktop-html perf                     CPU, memory and frame rate

Look at a screenshot and the console after every visible change. `eval` awaits
promises, so `desktop-html skin eval "desktop.listDesktopItems()"` shows the
exact data a call returns. All commands take `--json`, and `--monitor DISPLAY1`
picks a monitor.

## Rules

- Keep every file inside this folder and link to it with relative paths.
- Keep `id` in `manifest.json` stable; stored data belongs to it.
- Do not hardcode personal paths. `desktop.listDesktopItems()` is live.
- The page runs all day. Prefer events (`desktop.watch`, `subscribeSystemStats`,
  `media.subscribe`) to polling, and stop `requestAnimationFrame` when nothing
  moves: an idle skin should cost no CPU at all.
- One skin can run on several monitors at once. Use `getCurrentMonitor()` and
  handle the `monitorsChanged` event.
- Bridge calls can fail. Catch, and show the user something useful.
- Finish with `desktop-html skin validate . --strict`.

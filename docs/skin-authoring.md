# desktop.html Skin Authoring Guide

This guide is for humans and coding agents creating local desktop.html skins.

desktop.html skins are trusted local HTML apps. A skin is just a folder with a `manifest.json` file and at least one HTML entrypoint. The runtime does not know what an icon, launcher, panel, shelf, or widget is. Your HTML owns the whole visual model.

## Minimal Folder

```text
my-skin/
  manifest.json
  index.html
  style.css
  script.js
  assets/
```

## Manifest

`manifest.json` must be valid JSON. Comments and trailing commas are accepted by the validator, but plain JSON is preferred for portability.

```json
{
  "schemaVersion": 1,
  "id": "example.my-skin",
  "name": "My Skin",
  "version": "0.1.0",
  "author": "Unknown",
  "description": "A local desktop.html skin.",
  "entry": "index.html",
  "entries": {
    "main": "index.html"
  },
  "minimumDesktopHtmlVersion": "0.1.0",
  "permissions": {
    "fullTrust": true,
    "network": true,
    "rawExecution": true
  }
}
```

Required fields:

- `schemaVersion`: positive integer.
- `id`: stable skin id, usually reverse-domain or `author.skin-name`.
- `name`: display name.
- `entry`: relative path to the default HTML entrypoint.

Important validation rules:

- Entrypoints must be relative paths inside the skin folder.
- Entrypoints cannot be absolute paths.
- Entrypoints cannot contain `..`.
- Every declared entrypoint file must exist.

### Permissions block

The `permissions` block is **declarative, not enforced**: every skin runs with
full trust regardless of what it declares. Its purpose is honesty — `skin
validate` and the settings UI surface the declarations so users can see what a
skin says it uses before installing it.

- `fullTrust`: the skin uses local file/system APIs beyond its own storage.
- `network`: the skin calls `httpFetch` or loads remote resources.
- `rawExecution`: the skin runs commands (`run`, `runPowerShell`, terminal sessions, ...).

Declare only what you actually use; a launcher that never shells out should set
`rawExecution` to `false` so users know that.

## HTML and JavaScript

The runtime injects `window.desktop` before your scripts run. Bridge calls are async and return Promises.

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My Skin</title>
  <link rel="stylesheet" href="./style.css">
</head>
<body>
  <button id="notepad" type="button">Open Notepad</button>
  <script src="./script.js"></script>
</body>
</html>
```

```js
async function boot() {
  if (!window.desktop) {
    document.body.textContent = "window.desktop is not available.";
    return;
  }

  const runtime = await window.desktop.getRuntimeInfo();
  console.log(runtime.appVersion);
}

document.getElementById("notepad").addEventListener("dblclick", async () => {
  await window.desktop.shellExecute({ file: "notepad.exe", showWindow: "normal" });
});

boot().catch(error => {
  console.error(error);
});
```

## Recommended UX Patterns

- Use `button` elements for launchable items so keyboard focus and click handling are sane.
- Prefer one explicit launch action, such as double-click or a visible Launch button.
- Avoid re-rendering or replacing a clicked element between `click` and `dblclick`; it can interrupt double-click recognition.
- Store skin-local preferences with `window.desktop.storage`.
- Keep text within bounds and make layouts responsive to monitor size.
- Treat every bridge call as fallible and show friendly errors.

## Local Storage

Skin storage is isolated by skin id and stored under AppData.

```js
const count = Number(await window.desktop.storage.get("count") || 0);
await window.desktop.storage.set("count", count + 1);
await window.desktop.storage.remove("count");
await window.desktop.storage.clear();
```

## Embedded Terminals

Do not hand-roll an ANSI parser. Copy the shared terminal widget from
`samples/_lib/` (wrapper + vendored xterm.js, all local files) into your skin's
`vendor/` folder and you get a full ConPTY terminal — prompts, colors, vim/htop,
paste, resize — in a few lines:

```js
const term = new TopwebTerminal(containerEl, {
  command: "wsl.exe",          // or powershell.exe / cmd.exe
  args: ["--cd", "~"],
  theme: { background: "rgba(0,0,0,0)" },
});
term.onExit(() => term.write("\r\n[exited — press Enter to restart]\r\n"));
await term.start();
```

See `samples/_lib/README.md` and the glyph skin for a complete integration.

## Start From a Bundled Skin

The [bundled skins](../skins) are plain HTML, CSS and JavaScript without a build step. Copy one under your own id:

```powershell
desktop-html skin scaffold my.skin --template vitrail
desktop-html skin dev .\my.skin --watch
```

Sampler, Vitrail, Counterweight, The Keeper and The Long Dog share `desk.js`, which does the plumbing every launcher needs and leaves the looks to the skin: `Desk.readItems()` lists the Desktop with names and icons, `Desk.watch()` follows changes, `Desk.open()` opens an item, `Desk.role()` tells whether this window is the main monitor or another one, and `Desk.hotspot()` adds an accessible button over something drawn on a canvas. Opened in an ordinary browser, it supplies a made-up Desktop, so a skin can be designed and screenshotted without showing anyone's files. Try `index.html?at=21:30&count=20` or `?role=second`.

The Keeper's hands, head and vessels are sculpted in Python as distance fields and baked into `hand.js` and `sculpture.js`; the scripts are in [`tools/keeper`](../tools/keeper) (`pip install numpy scipy scikit-image pillow`, then `python bake.py` and `python bake_solids.py`).

They also show the habit that matters most on a desktop: draw while something moves, then stop. A `requestAnimationFrame` loop that never ends keeps the processor busy all day.

## Live Desktop Launchers

Launcher-style skins should prefer the live desktop listing API instead of hardcoding every icon. This lets the skin reflect the current user's Desktop plus the Public Desktop shortcuts that Windows shows for every user.

```js
const { items } = await window.desktop.listDesktopItems();

function launchPlan(item) {
  if (item.isDirectory) return ["openFolder", item.fullPath];
  if (item.name.toLowerCase().endsWith(".lnk")) return ["openShortcut", item.fullPath];
  if (item.name.toLowerCase().endsWith(".url")) return ["openPath", item.fullPath];
  return ["openFile", item.fullPath];
}
```

Static or generated icon lists are still fine for deliberately curated skins, but avoid private absolute paths unless the skin is meant only for that one machine.

## Optional Hundred Rabbits Themes

Skins may opt into the Hundred Rabbits 9-color SVG theme convention by including a local `rabbits-theme.js` helper. This is skin-side only; the runtime does not enforce or inject global theme behavior.

Scaffold a starter:

```powershell
desktop-html skin scaffold my.rabbits --template rabbits --json
```

The helper exposes:

```js
const theme = window.DesktopHtmlRabbitsTheme.createController({
  target: document.documentElement,
  storageKey: "rabbits-theme",
  defaultTheme,
  onLoad: activeTheme => render(activeTheme)
});

await theme.start();
await theme.load(svgTextOrThemeObject);
theme.openFilePicker();
theme.enableDropImport(document.body);
```

Themes must provide `background`, `f_high`, `f_med`, `f_low`, `f_inv`, `b_high`, `b_med`, `b_low`, and `b_inv`. The helper injects compatible variables such as `--background` and namespaced aliases such as `--rabbits-background`, persists with `window.desktop.storage` when available, and parses imported SVG as text without injecting the SVG markup.

## Multi-Monitor Behavior

Use monitor APIs instead of hardcoding display geometry.

```js
const current = await window.desktop.getCurrentMonitor();
const monitors = await window.desktop.getMonitors();
const virtualBounds = await window.desktop.getVirtualDesktopBounds();
```

In per-monitor mode, choose the content from the host's monitor assignment.
Use the WebView's viewport for sizing. Comparing `window.screenX` or
`window.screenY` with physical monitor bounds can select the wrong screen
when scaling changes. A primary display swap may leave both viewport sizes
unchanged, so handle monitor changes as well as resizes.

```js
function render(monitor) {
  if (monitor.id === "span") return renderSpanningBoard(monitor);
  if (monitor.isPrimary) renderIcons();
  else renderWidgets();
}

desktop.onEvent(event => {
  if (event.type === "monitorsChanged") render(event.currentMonitor);
});
render(await desktop.getCurrentMonitor());
```

## Validate and Install

From the repository root:

```powershell
desktop-html skin validate .\path\to\my-skin --json
desktop-html skin install .\path\to\my-skin --force --json
desktop-html skin activate example.my-skin --entry index.html --json
```

A running desktop shows the result right away. While you work, `skin dev` does all three on every save, and these show what happened:

```powershell
desktop-html skin dev .\path\to\my-skin --watch
desktop-html skin screenshot --out shot.png
desktop-html skin console
desktop-html perf
```

## A Picture for the Settings Window

The settings window shows every skin as a slide. It can photograph a skin itself, but until then it uses `preview.jpg` (or `.png`, `.webp`) from the skin folder, about 1280 × 720. Add `preview-second.jpg` if the skin shows something else on another monitor. Do not ship a picture of a real Desktop: it shows the names of someone's files.

## Agent Checklist

Before handing a skin back:

- `manifest.json` has a stable unique `id`.
- `entry` points to an existing HTML file.
- All CSS/JS/assets are relative to the skin folder.
- No private absolute paths are hardcoded unless the user explicitly asked for a local-only personal skin.
- Launch buttons call the bridge only from clear user actions.
- `skin validate` passes.
- `skin console` shows no errors, and a screenshot looks right on every monitor.
- `perf` shows close to 0% CPU when nothing on the desktop moves.
- The skin is installed with `skin install --force`.

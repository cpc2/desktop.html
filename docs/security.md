# desktop.html Security and Trust Model

desktop.html skins are full-trust local programs written in HTML, CSS, and JavaScript.

Installing a skin is equivalent to running local software from that skin author. A skin can:

- Open files, folders, URLs, and shortcuts.
- Run programs and scripts.
- Read and write local files through bridge APIs.
- Access network resources using browser APIs.
- Store data under `%AppData%\desktop-html`.

## Agent Rules

When generating a skin:

- Do not hide raw execution behind surprising UI.
- Do not run commands on page load.
- Only run bridge launch/execution calls after a clear user action.
- Avoid destructive file operations unless the user explicitly requested them.
- Prefer visible launch buttons, double-click launchers, or context actions.
- Make any local absolute paths obvious in the UI or docs.

## Third-Party Skins

Only install skins from sources you trust. The settings window says so before it adds one, but v1 does not sandbox skins.

## Pictures of Skins

The settings window shows what each skin looks like on your own Desktop. Those pictures stay in `%AppData%\desktop-html\previews`. Skins that are on a screen are photographed while the window is open; any other skin only runs when you ask for its picture. It then runs out of sight for a few seconds, muted, and can read and make web requests as usual but not open, run, write, or change anything.

## Safe Mode

Safe mode disables active skin windows and opens settings only. It is useful if a skin is broken or hostile.

CLI:

```powershell
desktop-html safe-mode on
desktop-html safe-mode off
```

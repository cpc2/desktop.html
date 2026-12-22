# Agent Prompt for Creating a desktop.html skin

Use this when asking another coding agent to create a desktop.html skin.

```text
Create a desktop.html skin in this repository.

Read these docs first:
- docs/skin-authoring.md
- docs/bridge-api.md
- docs/security.md

Requirements:
- Create a new folder under samples/<skin-name>.
- Include manifest.json, index.html, style.css, and script.js.
- Use plain HTML/CSS/JavaScript, no framework unless explicitly requested.
- The manifest id must be unique and stable.
- Do not hardcode private absolute paths unless I explicitly request a personal local skin.
- For launcher-style skins, prefer `window.desktop.listDesktopItems()` over a hardcoded icon list so the UI reflects the live user and Public Desktop contents.
- Use window.desktop only after clear user actions for launching or raw execution.
- Make the UI visually polished, responsive, and usable as a desktop surface.
- Validate with:
  desktop-html skin validate .\samples\<skin-name> --json
- Install with:
  desktop-html skin install .\samples\<skin-name> --force --json
- With desktop.html running, check your work with:
  desktop-html skin screenshot --out shot.png
  desktop-html skin console
  desktop-html perf
- Do not claim it looks right unless you looked at a screenshot.
```

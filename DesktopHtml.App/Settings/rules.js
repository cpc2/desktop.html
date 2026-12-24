"use strict";

/* How the desktop behaves, and what it costs. */

const Rules = {
  timer: null,

  render(glass) {
    const { config, startup, runtime } = Desk;
    const { app, desktop: placing, performance } = config;
    const patch = (part, key) => value => Desk.set({ [part]: { [key]: value } }, "Changed.");

    glass.append(h("div.sheet", {},
      h("section", {},
        h("h2", {}, "Starting"),
        this.box("Start with Windows",
          startup.disabledByWindows ? "Windows' own Startup apps list has it switched off. Ticking this switches it back on." : "The desktop is there when you sign in.",
          startup.enabled, async value => {
            await desktop.setStartupEnabled(value);
            await refresh();
            say(value ? "It starts with Windows." : "It no longer starts with Windows.");
          }),
        this.box("Show the icon by the clock",
          "Without it, open desktop.html from the Start menu to get back here.",
          app.showTrayIcon, patch("app", "showTrayIcon")),
        this.box("Safe mode",
          "Takes every skin off the screens and keeps this window. Useful when a skin misbehaves.",
          app.safeMode, value => Desk.set({ app: { safeMode: value } }, value ? "Every skin is off." : "Skins are back on."))),

      h("section", {},
        h("h2", {}, "Drawing"),
        this.box("Rest while covered",
          "A skin stops drawing while other windows hide it completely, and goes on when you can see it.",
          performance.pauseWhenFullscreenAppActive, patch("performance", "pauseWhenFullscreenAppActive")),
        this.box("Hold still on battery",
          "Nothing moves by itself on battery power. The desktop still works.",
          performance.pauseWhenOnBattery, patch("performance", "pauseWhenOnBattery")),
        h("div.rule", {},
          h("div.words", {}, h("strong", {}, "Frames a second"), h("span", {}, "How often a moving skin may draw, at most.")),
          h("div.pick", { role: "group", "aria-label": "Frames a second" },
            [[null, "Screen"], [60, "60"], [30, "30"], [15, "15"]].map(([rate, label]) => h("button", {
              "aria-pressed": String((performance.targetFrameRate || null) === rate),
              onclick: () => attempt(() => patch("performance", "targetFrameRate")(rate))
            }, label)))),
        this.box("Leave room for the taskbar",
          "Otherwise skins also fill the strip behind it.",
          placing.avoidTaskbar, patch("desktop", "avoidTaskbar"))),

      h("section.cost", { id: "cost" }),

      h("section", {},
        h("h2", {}, "Files"),
        this.file("Settings", runtime.configPath, "A few more choices live in here.", () => desktop.revealInExplorer(runtime.configPath)),
        this.file("Skins, saved data and pictures", runtime.appDataRoot, null, () => desktop.openFolder(runtime.appDataRoot)))));
    this.showCost();
    this.keepMeasuring();
  },

  box(name, about, on, change) {
    return h("label.rule", {},
      h("input", { type: "checkbox", checked: !!on, onchange: event => attempt(() => change(event.target.checked)) }),
      h("span.tickbox", {}, icon("check")),
      h("div.words", {}, h("strong", {}, name), h("span", {}, about)));
  },

  file(name, path, about, open) {
    return h("div.rule", {},
      h("div.words", {}, h("strong", {}, name), h("code", {}, path), about ? h("span", {}, about) : null),
      h("button", { onclick: () => attempt(open) }, "Show"));
  },

  showCost() {
    const place = $("cost");
    if (!place) return;
    if (Desk.config.app.safeMode) {
      place.replaceChildren(h("h2", {}, "What it costs now"), h("p", {}, "Nothing is running in safe mode."));
      return;
    }
    const cost = Wall.cost;
    if (!cost) {
      place.replaceChildren(h("h2", {}, "What it costs now"), h("p", {}, "Measuring\u2026"));
      return;
    }
    const megabytes = value => `${Math.round(value)} MB`;
    const percent = value => `${value.toFixed(1)}%`;
    place.replaceChildren(
      h("h2", {}, "What it costs now"),
      h("table", {},
        h("thead", {}, h("tr", {}, h("th", {}), h("th", {}, "Memory"), h("th", {}, "One core"))),
        h("tbody", {},
          h("tr", {}, h("th", {}, "desktop.html itself"), h("td", {}, megabytes(cost.host.privateMb)), h("td", {}, percent(cost.host.cpuPercent))),
          h("tr", {}, h("th", {}, "The browser drawing the skins"), h("td", {}, megabytes(cost.webView.privateMb)), h("td", {}, percent(cost.webView.cpuPercent))))),
      h("table", {},
        h("thead", {}, h("tr", {}, h("th", {}), h("th", {}, "Frames a second"), h("th", {}, "Script"), h("th", {}, "Its own memory"))),
        h("tbody", {}, cost.skins.map(skin => h("tr", {},
          h("th", {}, Desk.nameOf(skin.skinId), h("small", {}, sentence(Desk.monitor(skin.monitorId)?.label || "all screens"))),
          h("td", {}, !skin.rendering ? "resting" : skin.fps ?? "\u2013"),
          h("td", {}, skin.scriptMsPerSecond === null ? "\u2013" : `${skin.scriptMsPerSecond} ms/s`),
          h("td", {}, skin.jsHeapMb === null ? "\u2013" : megabytes(skin.jsHeapMb)))))),
      h("p", {}, "This window is part of the browser's share while it is open."));
  },

  /** Only while someone is looking at the numbers. */
  keepMeasuring() {
    if (this.timer) return;
    const again = async () => {
      if (View.tab !== "rules") {
        this.timer = null;
        return;
      }
      if (!document.hidden && document.hasFocus()) await Wall.measure(2);
      this.timer = setTimeout(again, 3000);
    };
    this.timer = setTimeout(again, 0);
  }
};

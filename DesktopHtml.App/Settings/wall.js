"use strict";

/* The dark wall: every screen, to scale, with what it shows. */

const Wall = {
  cost: null,

  render() {
    const { monitors, config, runtime } = Desk;
    const off = config.app.safeMode;
    const left = Math.min(...monitors.map(m => m.bounds.left));
    const top = Math.min(...monitors.map(m => m.bounds.top));
    const width = Math.max(...monitors.map(m => m.bounds.left + m.bounds.width)) - left;
    const height = Math.max(...monitors.map(m => m.bounds.top + m.bounds.height)) - top;

    const map = h("div.map", {},
      monitors.map(monitor => this.screen(monitor, {
        x: (monitor.bounds.left - left) / width, y: (monitor.bounds.top - top) / height,
        w: monitor.bounds.width / width, h: monitor.bounds.height / height
      }, off)));

    const captions = h("div.captions", {}, [...monitors].sort((a, b) => a.bounds.left - b.bounds.left).map(monitor => this.caption(monitor, off)));

    $("wall").replaceChildren(
      h("div.sign", {}, h("strong", {}, "desktop.html"), h("span", {}, runtime.appVersion)),
      h("div.stage", { vars: { w: width, h: height, n: monitors.length } }, map,
        monitors.length > 1 && !off ? this.stretchZone() : null,
        captions),
      h("div.meter", {}, off
        ? [h("span", {}, "Safe mode: no skins are running."),
          h("button.go", { onclick: () => attempt(() => Desk.set({ app: { safeMode: false } }, "Skins are back on.")) }, "Turn skins on")]
        : this.meter()));
  },

  screen(monitor, box, off) {
    const shown = off ? null : Desk.showing(monitor);
    const skin = shown && Desk.skin(shown.skinId);
    const picture = skin && pictureFor(skin, monitor, shown.stretched);
    const place = { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` };
    const image = picture && `url("${picture.small}")`;
    // Stretched over several screens, each shows its own part of the one picture.
    const part = shown?.stretched && picture ? {
      backgroundSize: `${100 / box.w}% ${100 / box.h}%`,
      backgroundPosition: `${box.w < 1 ? box.x / (1 - box.w) * 100 : 0}% ${box.h < 1 ? box.y / (1 - box.h) * 100 : 0}%`
    } : {};
    const words = off ? "Off" : !shown ? "Windows' own desktop" : !skin ? `${shown.skinId} is missing` : picture ? "" : skin.name;

    const node = h("div.screen", { style: place, data: { id: monitor.id }, vars: { image: image || "none" } },
      image ? h("i.spill", {}) : null,
      h(image ? "button.picture" : "button.picture.empty", {
        style: part,
        "aria-label": `${sentence(monitor.label)}: ${skin?.name || words}`,
        disabled: !skin,
        onclick: () => skin && Slides.open(skin.id)
      }, words ? h("span", {}, words) : null));
    dropTarget(node, monitor.id);
    return node;
  },

  caption(monitor, off) {
    const shown = off ? null : Desk.showing(monitor);
    const skin = shown && Desk.skin(shown.skinId);
    return h(shown ? "div.caption" : "div.caption.off", {},
      Desk.monitors.length > 1 ? plate(monitor.number) : null,
      h("div", {},
        h("strong", {}, skin?.name || (shown ? shown.skinId : off ? "No skin" : "Nothing")),
        h("span", {}, `${sentence(monitor.label)}${shown?.stretched ? ", stretched" : ""}`)),
      shown ? h("button.bare", {
        title: `Reload what is on ${monitor.label}`, "aria-label": `Reload what is on ${monitor.label}`,
        onclick: () => attempt(async () => {
          await desktop.reloadSkin(shown.stretched ? null : monitor.id);
          say("Reloaded.");
          photographSoon();
        })
      }, icon("reload")) : null,
      shown && Desk.monitors.length > 1 ? h("button.bare", {
        title: `Take it off ${monitor.label}`, "aria-label": `Take it off ${monitor.label}`,
        onclick: () => attempt(() => Desk.place(null, monitor.id))
      }, icon("close")) : null);
  },

  stretchZone() {
    const zone = h("div.stretch", {}, "Stretch across all screens");
    dropTarget(zone, "stretched");
    return zone;
  },

  meter() {
    if (!this.cost) return h("span.quiet", {}, "Measuring\u2026");
    const { host, webView } = this.cost;
    return [
      h("dl", {}, h("dt", {}, "Memory"), h("dd", {}, `${Math.round(host.privateMb + webView.privateMb)} MB`)),
      h("dl", {}, h("dt", {}, "Processor"), h("dd", { title: "Of one core" }, `${(host.cpuPercent + webView.cpuPercent).toFixed(1)}%`))
    ];
  },

  async measure(seconds = 2) {
    if (Desk.config.app.safeMode) return;
    try {
      this.cost = await desktop.measurePerformance(seconds);
      const meter = document.querySelector("#wall .meter");
      if (meter && !Desk.config.app.safeMode) meter.replaceChildren(...[this.meter()].flat());
      Rules.showCost();
    } catch {
      // A skin that is just loading has no numbers yet.
    }
  }
};

/* ---- dragging a slide onto a screen ---- */

let dragged = null;

function dropTarget(node, where) {
  node.addEventListener("dragover", event => {
    if (!dragged) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    node.classList.add("over");
  });
  node.addEventListener("dragleave", event => {
    if (!node.contains(event.relatedTarget)) node.classList.remove("over");
  });
  node.addEventListener("drop", event => {
    if (!dragged) return;
    event.preventDefault();
    node.classList.remove("over");
    const id = dragged;
    attempt(() => Desk.place(id, where));
  });
}

"use strict";

/* Every change that was backed up, told as what changed, with the way back. */

const History = {
  kept: null,
  limit: 60,
  everything: false,
  snapshots: new Map(),

  async load() {
    const kept = await desktop.getBackups();
    const root = Desk.runtime.appDataRoot;
    const wanted = kept.filter(backup => backup.kind === "config").slice(0, this.limit + 1);
    await Promise.all(wanted.map(async backup => {
      if (this.snapshots.has(backup.id)) return;
      try {
        this.snapshots.set(backup.id, await desktop.readJson(`${root}\\backups\\${backup.id}\\payload\\config.json`));
      } catch {
        this.snapshots.set(backup.id, null);
      }
    }));
    this.kept = kept;
  },

  render(glass) {
    if (!this.kept) {
      glass.append(h("p.quiet", {}, "Reading\u2026"));
      this.load().then(() => View.tab === "history" && View.draw()).catch(complain);
      return;
    }

    const words = View.search.toLowerCase();
    const entries = this.entries().filter(entry => !words || entry.text.toLowerCase().includes(words));
    const visible = entries.filter(entry => this.everything || !entry.same);
    const hidden = entries.length - visible.length;
    const days = Map.groupBy(visible, entry => day(entry.when));

    glass.append(h("div.sheet.history", {},
      visible.length ? null : h("p", {}, words ? `Nothing in the last changes mentions "${View.search}".` : "Nothing has been changed yet. Every change will be listed here, with a way back."),
      [...days].map(([name, items]) => h("section", {}, h("h2", {}, name), items.map(entry => this.row(entry)))),
      h("div.row.foot", {},
        this.kept.length > this.limit ? h("button", { onclick: () => { this.limit += 100; this.kept = null; View.draw(); } }, "Show older changes") : null,
        hidden ? h("button", { onclick: () => { this.everything = true; View.draw(); } }, `Show ${hidden} that changed nothing you can see`) : null,
        h("button", { onclick: () => attempt(() => this.save()) }, "Save the settings as they are now"),
        this.kept.length > 50 ? h("button", { onclick: () => attempt(() => this.prune()) }, "Clear out old ones") : null)));
  },

  /** A backup holds what was there before a change; what came after is in the next newer one, or in use now. */
  entries() {
    let after = Desk.config;
    return this.kept.slice(0, this.limit).map(backup => {
      const when = new Date(backup.createdUtc);
      const skinId = backup.relativeTargetPath.split("/")[1];
      if (backup.kind === "skin") {
        return { backup, when, skinId, text: `${Desk.nameOf(skinId)} was replaced by another version`, action: "Bring the old one back" };
      }
      if (backup.kind === "storage") {
        return { backup, when, skinId, text: `What ${Desk.nameOf(skinId)} had saved was put aside`, action: "Bring it back" };
      }
      const before = this.snapshots.get(backup.id);
      if (!before) return { backup, when, text: "Settings that can no longer be read", same: true };
      const changes = difference(before, after);
      after = before;
      const byHand = backup.reason === "settings-saved";
      return {
        backup, when, before, action: "Back to before",
        same: !changes.length && !byHand,
        text: byHand ? "You saved the settings" : changes.length ? changes.join(". ") : "Nothing you can see changed"
      };
    });
  },

  row(entry) {
    return h("div.change", {},
      h("time", {}, clock(entry.when)),
      entry.before ? this.screens(entry.before) : this.skin(entry.skinId),
      h("p", {}, entry.text, entry.before ? h("small", {}, `Before: ${this.layout(entry.before)}`) : null),
      entry.action ? h("button", { onclick: () => attempt(() => this.restore(entry)) }, entry.action) : null);
  },

  /** What the screens looked like before the change, in miniature. */
  screens(config) {
    return h("div.before", { "aria-hidden": "true" }, [...Desk.monitors].sort((a, b) => a.bounds.left - b.bounds.left).map(monitor => {
      const shown = config.app?.safeMode ? null : Desk.showing(monitor, config);
      const picture = shown && pictureFor(Desk.skin(shown.skinId), monitor);
      return h("i", { style: picture ? { backgroundImage: `url("${picture.small}")` } : {} });
    }));
  },

  skin(id) {
    const picture = mainPicture(Desk.skin(id));
    return h("div.before", { "aria-hidden": "true" }, h("i", { style: picture ? { backgroundImage: `url("${picture.small}")` } : {} }));
  },

  layout(config) {
    const names = Desk.monitors.map(monitor => {
      const shown = Desk.showing(monitor, config);
      return shown ? Desk.nameOf(shown.skinId) : "nothing";
    });
    return config.app?.safeMode ? "safe mode" : new Set(names).size === 1 ? names[0] : names.join(", ");
  },

  async restore(entry) {
    const answer = await ask({
      title: entry.before ? `Go back to ${day(entry.when).toLowerCase()}, ${clock(entry.when)}?` : `${entry.action}?`,
      body: entry.before
        ? `Your screens would show: ${this.layout(entry.before)}. All other settings go back too. How it is now stays in History.`
        : "What is there now goes into History first.",
      yes: "Go back"
    });
    if (!answer) return;
    await desktop.restoreBackup(entry.backup.id);
    if (!entry.before) await desktop.reloadSkin();
    await refresh();
    say("Done.");
    photographSoon();
  },

  async save() {
    await desktop.createBackup({ kind: "config", reason: "settings-saved" });
    this.kept = null;
    View.draw();
    say("Saved.");
  },

  async prune() {
    const extra = this.kept.length - 50;
    const answer = await ask({
      title: `Delete the ${extra} oldest?`,
      body: "The newest 50 stay. The others are gone for good, not in the Recycle Bin.",
      yes: `Delete ${extra}`, danger: true
    });
    if (!answer) return;
    await desktop.pruneBackups(50);
    this.kept = null;
    View.draw();
    say(`${extra} old ones deleted.`);
  }
};

/** What differs between two configs, as sentences without their full stop. */
function difference(before, after) {
  const changes = [];
  const shown = config => Desk.monitors.map(monitor => Desk.showing(monitor, config));
  const [old, now] = [shown(before), shown(after)];
  const name = own => own ? `${Desk.nameOf(own.skinId)}${own.stretched ? " (stretched)" : ""}` : "nothing";
  const moved = Desk.monitors.filter((_, i) => name(old[i]) !== name(now[i]) || old[i]?.entry !== now[i]?.entry);
  if (moved.length) {
    const at = monitor => Desk.monitors.indexOf(monitor);
    const same = moved.every(m => name(now[at(m)]) === name(now[at(moved[0])]) && name(old[at(m)]) === name(old[at(moved[0])]));
    const tell = (monitor, where) => {
      const [from, to] = [old[at(monitor)], now[at(monitor)]];
      if (name(from) === name(to)) return `${sentence(where)} changed to another page of ${name(to)}`;
      return !to ? `${name(from)} was taken off ${where}` : !from ? `${name(to)} went up on ${where}` : `${name(to)} replaced ${name(from)} on ${where}`;
    };
    if (same) changes.push(tell(moved[0], moved.length === Desk.monitors.length && moved.length > 1 ? "every screen" : list(moved.map(m => m.label))));
    else changes.push(...moved.map(m => tell(m, m.label)));
  }
  const flips = [
    ["app", "startWithWindows", "Start with Windows"], ["app", "showTrayIcon", "The icon by the clock"], ["app", "safeMode", "Safe mode"],
    ["performance", "pauseWhenFullscreenAppActive", "Rest while covered"], ["performance", "pauseWhenOnBattery", "Hold still on battery"],
    ["desktop", "avoidTaskbar", "Room for the taskbar"]
  ];
  for (const [part, key, label] of flips) {
    if (!!before[part]?.[key] !== !!after[part]?.[key]) changes.push(`${label} was switched ${after[part]?.[key] ? "on" : "off"}`);
  }
  const rate = config => config.performance?.targetFrameRate || null;
  if (rate(before) !== rate(after)) changes.push(rate(after) ? `Frames were limited to ${rate(after)} a second` : "Frames follow the screen again");
  return changes;
}

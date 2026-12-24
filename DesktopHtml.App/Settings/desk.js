"use strict";

/* What the app knows, and the ways to change it. */

const Desk = {
  config: null, runtime: null, monitors: [], skins: [], startup: null,

  async load() {
    const [runtime, config, monitors, skins, startup] = await Promise.all([
      desktop.getRuntimeInfo(), desktop.getConfig(), desktop.getMonitors(),
      desktop.getInstalledSkinDetails(), desktop.getStartupStatus()
    ]);
    Object.assign(this, { runtime, config, skins, startup });
    this.monitors = nameMonitors(monitors);
  },

  skin(id) { return this.skins.find(skin => skin.id === id) || null; },
  nameOf(id) { return this.skin(id)?.name || id; },
  monitor(id) { return this.monitors.find(monitor => monitor.id === id) || null; },

  /** Which skin a monitor shows under a config: { skinId, entry, stretched } or null for Windows' own desktop. */
  showing(monitor, config = this.config) {
    const { activeMode, activeSkinId, entry, perMonitor, spanning } = config.skins;
    if (activeMode === "spanning") {
      const chosen = (spanning.monitors || []).filter(id => this.monitor(id));
      return !chosen.length || chosen.includes(monitor.id)
        ? { skinId: spanning.skinId || activeSkinId, entry: spanning.entry, stretched: true }
        : null;
    }
    if (activeMode === "per-monitor") {
      const own = perMonitor?.[monitor.id];
      if (own?.skinId === "none") return null;
      return own?.skinId ? { skinId: own.skinId, entry: own.entry } : { skinId: activeSkinId, entry };
    }
    return monitor.isPrimary ? { skinId: activeSkinId, entry } : null;
  },

  monitorsWith(skinId) {
    return this.monitors.filter(monitor => this.showing(monitor)?.skinId === skinId);
  },

  /** Monitors that have a skin assigned but are not plugged in. */
  absent() {
    return Object.entries(this.config.skins.perMonitor || {})
      .filter(([id, own]) => !this.monitor(id) && own.skinId && own.skinId !== "none")
      .map(([id, own]) => ({ id, skinId: own.skinId }));
  },

  /** Puts a skin (or, with null, nothing) on one monitor, on "all" of them, or "stretched" across them. */
  async place(skinId, where, entry = null) {
    const name = skinId && this.nameOf(skinId);
    let done;
    if (where === "stretched") {
      await desktop.configureSpanning(skinId, { entry, monitors: [] });
      done = `${name} stretches across your screens.`;
    } else {
      const wanted = {};
      for (const monitor of this.monitors) {
        const now = this.showing(monitor);
        wanted[monitor.id] = where === "all" || where === monitor.id
          ? { skinId: skinId || "none", entry }
          : { skinId: now?.skinId || "none", entry: now?.entry ?? null };
      }
      await desktop.arrangeMonitors(wanted);
      const place = where === "all" ? "every screen" : this.monitor(where).label;
      done = skinId ? `${name} is on ${place}.` : `${sentence(place)} shows Windows' own desktop.`;
    }
    const undo = await this.undoOfLast();
    await refresh();
    say(done, { undo });
    if (skinId) photographSoon();
  },

  /** Every change to the config is preceded by a backup, which makes the newest one the way back. */
  async undoOfLast() {
    const newest = (await desktop.getBackups()).find(backup => backup.kind === "config");
    return newest && (async () => {
      try {
        await desktop.restoreBackup(newest.id);
        await refresh();
        say("Back to how it was.");
        photographSoon();
      } catch (error) {
        complain(error);
      }
    });
  },

  async set(patch, words) {
    await desktop.setConfigPatch(patch);
    const undo = await this.undoOfLast();
    await refresh();
    if (words) say(words, { undo });
  }
};

const sentence = text => text.charAt(0).toUpperCase() + text.slice(1);

/** Runs something a button asked for; failures are said aloud and the page shows the truth again. */
async function attempt(action) {
  try {
    await action();
  } catch (error) {
    complain(error);
    await refresh().catch(() => {});
  }
}

/** People know their screens by where they stand, not by \\.\DISPLAY2. */
function nameMonitors(monitors) {
  const main = monitors.find(monitor => monitor.isPrimary) || monitors[0];
  const middle = rect => [rect.left + rect.width / 2, rect.top + rect.height / 2];
  const others = monitors.filter(monitor => monitor !== main)
    .sort((a, b) => a.bounds.left - b.bounds.left || a.bounds.top - b.bounds.top);
  const seen = {};
  const named = others.map(monitor => {
    const [x, y] = middle(monitor.bounds);
    const [mainX, mainY] = middle(main.bounds);
    const sideways = Math.abs(x - mainX) / main.bounds.width >= Math.abs(y - mainY) / main.bounds.height;
    const side = sideways ? (x < mainX ? "left" : "right") : (y < mainY ? "upper" : "lower");
    seen[side] = (seen[side] || 0) + 1;
    return { ...monitor, label: `the ${side} screen${seen[side] > 1 ? ` (${seen[side]})` : ""}` };
  });
  return [main && { ...main, label: others.length ? "the main screen" : "your screen" }, ...named]
    .filter(Boolean)
    .map((monitor, i) => ({ ...monitor, number: i + 1, file: monitor.isPrimary ? "primary" : monitor.id.replace(/^[\\.]+/, "") }));
}

/** The picture of a skin as it looks on a monitor, or the nearest there is. */
function pictureFor(skin, monitor, stretched) {
  const pictures = skin?.previews || [];
  if (stretched) return pictures.find(picture => picture.screen === "span") || null;
  return pictures.find(picture => picture.screen === monitor.file)
    || (!monitor.isPrimary && pictures.find(picture => picture.screen !== "primary" && picture.screen !== "span"))
    || pictures.find(picture => picture.screen !== "span")
    || null;
}

const mainPicture = skin => skin?.previews?.find(picture => picture.screen !== "span") || skin?.previews?.[0] || null;

/** A new skin needs a moment to arrive before it is worth photographing. */
function photographSoon() {
  // One to have something to show, one when even a slow entrance is over.
  photographSoon.timers?.forEach(clearTimeout);
  photographSoon.timers = [6000, 20000].map(delay => setTimeout(async () => {
    try {
      await desktop.takeSkinPreviews();
      await refresh();
    } catch {
      // No picture this time; the old one stays.
    }
  }, delay));
}

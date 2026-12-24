"use strict";

/* What went wrong, and everything else that was written down. */

const Log = {
  lines: null,
  everything: false,

  async load() {
    const lines = await desktop.getLogs({ maxLines: 2000 });
    this.lines = lines.map(line => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    }).filter(Boolean).reverse();
  },

  render(glass) {
    if (!this.lines) {
      glass.append(h("p.quiet", {}, "Reading\u2026"));
      this.load().then(() => View.tab === "log" && View.draw()).catch(complain);
      return;
    }

    const wrong = line => line.level === "error" || line.level === "warning" || line.level === "warn";
    const words = View.search.toLowerCase();
    const found = this.lines.filter(line => (this.everything || wrong(line)) && (!words || JSON.stringify(line).toLowerCase().includes(words)));
    const days = Map.groupBy(this.fold(found).slice(0, 300), entry => day(new Date(entry.line.timestamp)));
    const since = this.lines.at(-1);

    glass.append(h("div.sheet.log", {},
      h("div.row", {},
        h("div.pick", { role: "group", "aria-label": "What to show" },
          h("button", { "aria-pressed": String(!this.everything), onclick: () => { this.everything = false; View.draw(); } }, "Problems"),
          h("button", { "aria-pressed": String(this.everything), onclick: () => { this.everything = true; View.draw(); } }, "Everything")),
        h("button", { onclick: () => attempt(() => desktop.openLogs()) }, "Open the log folder")),
      found.length ? null : h("p", {}, words ? `Nothing here mentions "${View.search}".`
        : `Nothing has gone wrong${since ? ` since ${day(new Date(since.timestamp)).toLowerCase()}, ${clock(new Date(since.timestamp))}` : ""}.`),
      [...days].map(([name, entries]) => h("section", {}, h("h2", {}, name), entries.map(entry => this.row(entry, wrong(entry.line)))))));
  },

  /** The same line many times in a row is one line with a count. */
  fold(lines) {
    const entries = [];
    for (const line of lines) {
      const key = `${line.message}|${JSON.stringify(line.data?.error ?? line.data?.method ?? "")}`;
      if (entries.at(-1)?.key === key) entries.at(-1).count++;
      else entries.push({ key, line, count: 1 });
    }
    return entries;
  },

  row({ line, count }, bad) {
    const { error, skinId, ...rest } = line.data || {};
    const details = Object.entries(rest).filter(([, value]) => value !== null)
      .map(([key, value]) => `${key}: ${typeof value === "object" ? JSON.stringify(value) : value}`).join(", ");
    return h(bad ? "div.entry.bad" : "div.entry", {},
      h("time", {}, clock(new Date(line.timestamp))),
      h("p", {},
        h("strong", {}, skinId ? `${Desk.nameOf(skinId)}: ` : null, line.message, count > 1 ? h("em", {}, ` ${count} times`) : null),
        error ? h("span", {}, String(error)) : null,
        details ? h("small", {}, details) : null));
  }
};

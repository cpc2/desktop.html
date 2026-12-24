"use strict";

/* The light table: every skin as a slide, and one of them up close. */

const Slides = {
  openId: null,
  picture: 0,
  shooting: null,

  open(id) {
    this.openId = id;
    this.picture = 0;
    show("skins");
  },

  close() {
    const id = this.openId;
    this.openId = null;
    show("skins");
    document.querySelector(`.slide[data-id="${CSS.escape(id)}"] .film`)?.focus();
  },

  found() {
    const words = View.search.toLowerCase().split(/\s+/).filter(Boolean);
    return Desk.skins.filter(skin => {
      const text = `${skin.name} ${skin.id} ${skin.author || ""} ${skin.description || ""}`.toLowerCase();
      return words.every(word => text.includes(word));
    });
  },

  render(glass) {
    const skin = this.openId && Desk.skin(this.openId);
    if (skin) {
      glass.append(this.closeUp(skin));
      return;
    }
    this.openId = null;
    const found = this.found();
    if (!found.length) {
      glass.append(h("div.nothing", {},
        h("p", {}, Desk.skins.length ? `No skin matches "${View.search}".` : "There are no skins yet."),
        h("button", { onclick: Desk.skins.length ? () => View.find("") : addSkin }, Desk.skins.length ? "Show all skins" : "Add a skin")));
      return;
    }
    // What is on a screen lies first; the rest is in alphabetical order.
    const rank = item => Desk.config.app.safeMode ? 1 : Math.min(...Desk.monitorsWith(item.id).map(m => m.number), 99);
    found.sort((a, b) => rank(a) - rank(b));
    glass.append(h("div.slides", {}, found.map((item, i) => this.slide(item, i))));
  },

  slide(skin, i) {
    const on = Desk.monitorsWith(skin.id);
    const picture = mainPicture(skin);
    const node = h("article.slide", { data: { id: skin.id }, draggable: !skin.problem, vars: { marks: Desk.monitors.length > 1 ? on.length : 0 } },
      h("button.film", {
        style: picture ? { backgroundImage: `url("${picture.small}")` } : {},
        "aria-label": `${skin.name}${on.length ? `, on ${list(on.map(m => m.label))}` : ""}`,
        onclick: () => this.open(skin.id)
      }, picture ? null : h("span", {}, this.shooting === skin.id ? "Taking its picture\u2026" : skin.problem ? "Does not load" : "No picture yet")),
      h("div.mount", {},
        h("strong", {}, skin.name),
        h("span", { title: skin.problem || skin.description || "" }, skin.problem || skin.description || skin.id)),
      on.length ? h("div.marks", {}, loop.around(i), Desk.monitors.length > 1 ? h("div.numbers", {}, on.map((m, n) => [n ? plus() : null, digit(m.number)])) : null) : null,
      skin.problem ? h("div.marks.struck", {}, cross()) : null,
      skin.problem ? null : h("div.put", {}, this.places(skin, "Put on ")));

    node.addEventListener("dragstart", event => {
      dragged = skin.id;
      event.dataTransfer.effectAllowed = "copy";
      event.dataTransfer.setData("text/plain", skin.name);
      const film = node.querySelector(".film");
      event.dataTransfer.setDragImage(film, film.offsetWidth / 2, film.offsetHeight / 2);
      document.body.classList.add("carrying");
    });
    node.addEventListener("dragend", () => {
      dragged = null;
      document.body.classList.remove("carrying");
    });
    return node;
  },

  /** One button per screen, so a skin goes up without being dragged. */
  places(skin, prefix) {
    const here = Desk.monitorsWith(skin.id);
    const put = (where, label, words) => h("button", {
      title: `Put on ${words}`, "aria-label": `Put ${skin.name} on ${words}`,
      onclick: () => attempt(() => Desk.place(skin.id, where))
    }, label);
    if (Desk.monitors.length === 1) {
      return here.length ? [] : [put("all", "Put it up", "your screen")];
    }
    return [
      prefix ? h("span", {}, prefix) : null,
      Desk.monitors.map(monitor => here.includes(monitor) ? null : put(monitor.id, String(monitor.number), monitor.label)),
      here.length === Desk.monitors.length ? null : put("all", "All", "every screen")
    ];
  },

  /* ---- one skin up close ---- */

  closeUp(skin) {
    const pictures = skin.previews || [];
    const picture = pictures[Math.min(this.picture, pictures.length - 1)];
    const order = this.found();
    const at = order.findIndex(item => item.id === skin.id);
    const step = by => {
      this.openId = order[(at + by + order.length) % order.length].id;
      this.picture = 0;
      View.draw();
    };

    return h("div.closeup", {},
      h("div.light", {},
        h("div.trail", {},
          h("button.bare", { onclick: () => this.close() }, icon("back"), "All skins"),
          order.length > 1 && at >= 0 ? h("div", {},
            h("button.bare", { title: "Previous skin", "aria-label": "Previous skin", onclick: () => step(-1) }, icon("back")),
            h("button.bare", { title: "Next skin", "aria-label": "Next skin", onclick: () => step(1) }, icon("next"))) : null),
        picture ? this.largePicture(skin, picture) : h("div.large.empty", {},
          h("p", {}, skin.problem ? "This skin does not load, so there is nothing to show." : "Nobody has taken a picture of this skin yet.")),
        h("div.strip", {},
          pictures.length > 1 ? pictures.map((item, i) => h("button.frame", {
            style: { backgroundImage: `url("${item.small}")` },
            "aria-pressed": String(item === picture),
            "aria-label": pictureName(item),
            title: pictureName(item),
            onclick: () => { this.picture = i; View.draw(); }
          })) : null,
          skin.problem ? null : h("button.shoot", { disabled: !!this.shooting, onclick: () => this.shoot([skin]) },
            icon("camera"), this.shooting === skin.id ? "Taking it\u2026" : picture ? "Take a new picture" : "Take a picture"))),
      this.facts(skin));
  },

  /** The large picture, with a loupe under the pointer. */
  largePicture(skin, picture) {
    const zoom = 2.4;
    const loupe = h("i.loupe", { style: { backgroundImage: `url("${picture.image}")` } });
    const frame = h("div.large", {}, h("img", { src: picture.image, alt: `${skin.name}, ${pictureName(picture).toLowerCase()}`, draggable: false }), loupe);
    frame.addEventListener("pointermove", event => {
      const box = frame.getBoundingClientRect();
      const [x, y] = [event.clientX - box.left, event.clientY - box.top];
      const radius = loupe.offsetWidth / 2;
      loupe.style.transform = `translate(${x - radius}px, ${y - radius}px)`;
      loupe.style.backgroundSize = `${box.width * zoom}px ${box.height * zoom}px`;
      loupe.style.backgroundPosition = `${radius - x * zoom}px ${radius - y * zoom}px`;
    });
    return frame;
  },

  facts(skin) {
    const on = Desk.monitorsWith(skin.id);
    const pages = pagesOf(skin);
    const inUse = usesOf(skin.id);
    const permissions = skin.permissions || {};
    return h("div.facts", {},
      h("h1", {}, skin.name),
      h("p.by", {}, [skin.author && skin.author !== "Unknown" ? `By ${skin.author}` : null, skin.version ? `version ${skin.version}` : null].filter(Boolean).join(", ")),
      skin.problem
        ? h("p.trouble", {}, skin.problem)
        : h("p.about", {}, skin.description || "Its author left no description."),

      skin.problem ? null : h("section", {},
        h("h2", {}, on.length ? `On ${list(on.map(m => m.label))}` : "Not on any screen"),
        Desk.monitors.length > 1 ? this.miniMap(skin) : null,
        h("div.row", {},
          Desk.monitors.length === 1
            ? on.length ? null : h("button.go", { onclick: () => attempt(() => Desk.place(skin.id, "all")) }, "Put it up")
            : [
              on.length === Desk.monitors.length && !Desk.showing(on[0]).stretched ? null
                : h("button.go", { onclick: () => attempt(() => Desk.place(skin.id, "all")) }, "Put on every screen"),
              h("button", { onclick: () => attempt(() => Desk.place(skin.id, "stretched")) }, "Stretch across them")
            ]),
        pages.length > 1 && on.length ? h("label.page", {}, "Page",
          h("select", {
            onchange: event => attempt(async () => {
              const shown = Desk.showing(on[0]);
              if (shown.stretched) return Desk.place(skin.id, "stretched", event.target.value);
              const page = event.target.value;
              const wanted = Object.fromEntries(on.map(m => [m.id, { skinId: skin.id, entry: page }]));
              await desktop.arrangeMonitors(wanted);
              await refresh();
              say(`${skin.name} shows ${page}.`);
              photographSoon();
            })
          }, pages.map(page => h("option", { value: page.path, selected: Desk.showing(on[0]).entry === page.path }, page.name)))) : null),

      h("section", {},
        h("h2", {}, "Change it"),
        h("button.line", { onclick: () => attempt(() => desktop.openSkinFolder(skin.id)) }, icon("folder"), "Open its folder"),
        skin.problem ? null : h("button.line", { onclick: () => attempt(() => copySkin(skin)) }, icon("copy"), "Make a copy to work on"),
        h("button.line", { onclick: () => attempt(() => briefAgent(skin)) }, icon("agent"), "Copy a brief for a coding agent")),

      h("section", {},
        h("h2", {}, "What it keeps and does"),
        h("ul", {},
          h("li", {}, `${bytes(skin.sizeBytes)} of files, ${bytes(skin.storageBytes)} saved while in use.`),
          skin.problem ? null : h("li", {}, permissions.network ? "Says it goes online." : "Says it stays offline."),
          h("li", {}, "Like every skin, it can open files and run programs.")),
        skin.storageBytes ? h("button.line", { onclick: () => attempt(() => forgetSaved(skin)) }, icon("broom"), "Clear what it saved") : null,
        h("button.line.danger", {
          disabled: inUse.length > 0,
          onclick: () => attempt(() => deleteSkin(skin))
        }, icon("trash"), inUse.length ? h("span", {}, "Delete", h("small", {}, `Not while ${list(inUse)}`)) : "Delete"),
        inUse.absent ? h("button.line", { onclick: () => attempt(() => forgetAbsent(skin.id)) }, icon("close"), "Forget the unplugged screens") : null));
  },

  miniMap(skin) {
    const { monitors } = Desk;
    const left = Math.min(...monitors.map(m => m.bounds.left)), top = Math.min(...monitors.map(m => m.bounds.top));
    const width = Math.max(...monitors.map(m => m.bounds.left + m.bounds.width)) - left;
    const height = Math.max(...monitors.map(m => m.bounds.top + m.bounds.height)) - top;
    return h("div.minimap", { vars: { w: width, h: height } }, monitors.map((monitor, i) => {
      const shown = Desk.showing(monitor)?.skinId === skin.id;
      return h("button", {
        "aria-pressed": String(shown),
        title: shown ? `Take it off ${monitor.label}` : `Put it on ${monitor.label}`,
        "aria-label": shown ? `Take it off ${monitor.label}` : `Put it on ${monitor.label}`,
        style: {
          left: `${(monitor.bounds.left - left) / width * 100}%`, top: `${(monitor.bounds.top - top) / height * 100}%`,
          width: `${monitor.bounds.width / width * 100}%`, height: `${monitor.bounds.height / height * 100}%`
        },
        onclick: () => attempt(() => Desk.place(shown ? null : skin.id, monitor.id))
      }, h("span", {}, String(monitor.number)), shown ? loop.of(i) : null);
    }));
  },

  /* ---- pictures ---- */

  missing() {
    return Desk.skins.filter(skin => !skin.problem && !skin.previews?.length);
  },

  /** Skins that are not on a screen run out of sight for a few seconds each, so they go one after another. */
  async shoot(skins) {
    if (this.shooting) return;
    this.stopped = false;
    const failed = [];
    for (const [i, skin] of skins.entries()) {
      if (this.stopped) break;
      this.shooting = skin.id;
      this.progress = skins.length > 1 ? `Picture ${i + 1} of ${skins.length}` : null;
      View.draw();
      try {
        await desktop.takeSkinPreviews(skin.id);
        Desk.skins = await desktop.getInstalledSkinDetails();
      } catch (error) {
        failed.push(skins.length > 1 ? skin.name : `${skin.name}: ${error.message}`);
      }
    }
    this.shooting = this.progress = null;
    View.draw();
    Wall.render();
    if (failed.length) complain(`No picture of ${list(failed)}`);
  }
};

const pictureName = picture => ({
  primary: "On the main screen", second: "On another screen", span: "Stretched across all screens"
})[picture.screen] || `On ${Desk.monitors.find(m => m.file === picture.screen)?.label || "another screen"}`;

/** A manifest can name several pages; the config stores their paths. */
function pagesOf(skin) {
  const pages = new Map([[skin.entry || "index.html", null]]);
  for (const [name, path] of Object.entries(skin.entries || {})) {
    if (!pages.get(path)) pages.set(path, name);
  }
  return [...pages].map(([path, name]) => ({ path, name: name ? `${sentence(name)} (${path})` : path }));
}

/** Why a skin cannot be deleted right now, in words. */
function usesOf(skinId) {
  const { skins } = Desk.config;
  const words = [];
  const on = Desk.monitorsWith(skinId);
  if (on.length) words.push(`it is on ${list(on.map(m => m.label))}`);
  const absent = Desk.absent().filter(own => own.skinId === skinId);
  if (absent.length) words.push(absent.length === 1 ? "a screen that is not plugged in uses it" : `${absent.length} screens that are not plugged in use it`);
  if (!on.length && skins.activeSkinId === skinId && Object.values(skins.perMonitor).every(own => own.skinId === "none")) {
    words.push("new screens would show it");
  }
  words.absent = absent.length > 0;
  return words;
}

async function forgetAbsent(skinId) {
  for (const own of Desk.absent().filter(own => own.skinId === skinId)) {
    await desktop.clearMonitorSkin(own.id);
  }
  await refresh();
  say("Forgotten.");
}

async function deleteSkin(skin) {
  const answer = await ask({
    title: `Delete ${skin.name}?`,
    body: "Its folder and everything it saved go to the Recycle Bin.",
    yes: "Delete", danger: true
  });
  if (!answer) return;
  await desktop.deleteSkin(skin.id);
  Slides.openId = null;
  await refresh();
  say(`${skin.name} is in the Recycle Bin.`);
}

async function forgetSaved(skin) {
  const answer = await ask({
    title: `Clear what ${skin.name} saved?`,
    body: "Its own settings and layout start over. A copy goes into History first, so this can be undone there.",
    yes: "Clear", danger: true
  });
  if (!answer) return;
  await desktop.clearSkinStorage(skin.id);
  if (Desk.monitorsWith(skin.id).length) await desktop.reloadSkin();
  await refresh();
  say(`${skin.name} starts over.`);
}

const idFrom = name => `my.${name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "skin"}`;

async function copySkin(skin) {
  const answer = await ask({
    title: `Copy ${skin.name}`,
    body: "You get the same skin under a new name, to change as you like. The original stays as it is.",
    yes: "Copy",
    fields: [{ name: "name", label: "Name", value: `My ${skin.name.replace(/^The /, "")}` }]
  });
  if (!answer) return;
  const id = idFrom(answer.name);
  await desktop.copySkin(skin.id, id, answer.name.trim());
  await refresh();
  Slides.open(id);
  say(`${answer.name.trim()} is ready to change.`);
}

async function briefAgent(skin) {
  await desktop.clipboard.writeText([
    `Work on the desktop.html skin "${skin.name}" in this folder:`,
    skin.skinPath,
    "",
    "It is an HTML page shown as my Windows desktop, with my files and programs available through window.desktop.",
    "Read AGENTS.md and desktop.d.ts there first if they exist; https://github.com/cpc2/desktop.html/tree/main/docs explains the rest.",
    `While you work: \`desktop-html skin console\` shows its errors, \`desktop-html skin screenshot\` shows how it looks, and \`desktop-html skin validate "${skin.skinPath}"\` checks it.`,
    "It must draw nothing while nothing moves.",
    "",
    "What I want: "
  ].join("\n"));
  say("Copied. Paste it to your agent and finish the last line.");
}

/* ---- adding skins ---- */

async function addSkin() {
  let choice = null;
  const pick = (what, ...words) => h("button.choice", { onclick: () => { choice = what; $("ask").close(""); } }, ...words);
  await ask({
    title: "Add a skin",
    body: [
      "You can also drop a skin's folder or .zip file anywhere on this window.",
      h("div.choices", {},
        pick("folder", icon("folder"), h("strong", {}, "From a folder")),
        pick("file", icon("copy"), h("strong", {}, "From a .zip file")),
        pick("new", icon("plus"), h("strong", {}, "Start an empty one"))),
      h("p.warning", {}, "A skin is a program: it can read your files, run things and go online. Only add ones you trust.")
    ]
  });
  if (choice === "new") return newSkin();
  if (!choice) return;
  const path = await desktop.pickPath({
    kind: choice, extension: "zip", title: choice === "folder" ? "Choose the skin's folder" : "Choose the skin's .zip file"
  });
  if (path) await install(path);
}

async function install(path) {
  let added;
  try {
    added = await desktop.installSkinFromFolder(path, { overwrite: false });
  } catch (error) {
    const known = /Skin '(.+?)' is already installed/.exec(error.message);
    if (!known) throw error;
    const answer = await ask({
      title: `Replace ${Desk.nameOf(known[1])}?`,
      body: "You already have this skin. The version you have goes into History, and what it saved stays.",
      yes: "Replace"
    });
    if (!answer) return;
    added = await desktop.installSkinFromFolder(path, { overwrite: true });
    if (Desk.monitorsWith(added.id).length) await desktop.reloadSkin();
  }
  await refresh();
  Slides.open(added.id);
  say(`${added.name} is on the table.`);
}

async function newSkin() {
  const answer = await ask({
    title: "Start an empty skin",
    body: "You get a small working page that lists your Desktop, with notes for whoever builds on it.",
    yes: "Start",
    fields: [{ name: "name", label: "Name", value: "My skin" }]
  });
  if (!answer) return;
  const id = idFrom(answer.name.replace(/^my\s+/i, ""));
  await desktop.createSkin(id);
  await refresh();
  Slides.open(id);
  say("There it is. Open its folder, or hand it to an agent.");
}

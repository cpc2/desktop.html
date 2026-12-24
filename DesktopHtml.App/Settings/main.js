"use strict";

/* The table's edge, moving between its parts, and starting up. */

const TABS = { skins: ["Skins", Slides], rules: ["Behavior", Rules], history: ["History", History], log: ["Log", Log] };

const View = {
  tab: sessionStorage.getItem("tab") in TABS ? sessionStorage.getItem("tab") : "skins",
  search: "",

  draw() {
    const glass = $("glass");
    // Everything is drawn anew, so what had the focus is found again by its name.
    const focused = glass.contains(document.activeElement) ? document.activeElement : null;
    const label = focused?.getAttribute("aria-label") || focused?.textContent;
    const at = glass.scrollTop;
    glass.replaceChildren();
    glass.dataset.tab = this.tab;
    TABS[this.tab][1].render(glass);
    glass.scrollTop = at;
    if (label) {
      [...glass.querySelectorAll("button, input, select")]
        .find(node => (node.getAttribute("aria-label") || node.textContent) === label)?.focus({ preventScroll: true });
    }
    this.drawEdge();
  },

  drawEdge() {
    $("tabs").replaceChildren(...Object.entries(TABS).map(([id, [name]]) => h("button", {
      "aria-current": id === this.tab ? "page" : null,
      onclick: () => { Slides.openId = null; show(id); }
    }, name)));

    const missing = this.tab === "skins" && !Slides.openId ? Slides.missing() : [];
    const searching = document.activeElement?.id === "search";
    const lit = document.documentElement.dataset.lamp === "on";
    const tools = [
      Slides.shooting && Slides.progress
        ? h("button", { onclick: () => { Slides.stopped = true; } }, `${Slides.progress}. Stop`)
        : missing.length && !Slides.shooting
          ? h("button", { onclick: () => Slides.shoot(missing), title: "Take pictures of the skins that have none. Each runs out of sight for a few seconds." }, icon("camera"),
            h("span", {}, missing.length === 1 ? "Take the missing picture" : `Take ${missing.length} missing pictures`))
          : null,
      this.tab === "rules" || Slides.openId ? null : h("label.search", {}, icon("search"),
        h("input", {
          id: "search", type: "search", value: this.search, placeholder: "Search", "aria-label": "Search", spellcheck: "false",
          oninput: event => this.find(event.target.value)
        })),
      this.tab === "skins" ? h("button.go", { onclick: () => attempt(addSkin) }, icon("plus"), "Add a skin") : null,
      h("button.bare", {
        id: "lamp", title: lit ? "Switch the light off" : "Switch the light on", "aria-label": lit ? "Switch the light off" : "Switch the light on",
        onclick: switchLamp
      }, icon("lamp"))
    ].filter(Boolean);
    if (searching && tools.some(tool => tool.matches(".search"))) {
      // Typing goes on in the same field; only what is around it changes.
      const old = $("search").closest("label");
      const i = tools.findIndex(tool => tool.matches(".search"));
      tools[i] = old;
      old.querySelector("input").value = this.search;
      for (const child of [...$("tools").children]) if (child !== old) child.remove();
      old.before(...tools.slice(0, i));
      old.after(...tools.slice(i + 1));
      return;
    }
    $("tools").replaceChildren(...tools);
  },

  find(words) {
    this.search = words;
    if (document.activeElement?.id !== "search" && $("search")) $("search").value = words;
    this.draw();
  }
};

function show(tab) {
  const moved = tab !== View.tab;
  View.tab = tab;
  if (moved) View.search = "";
  sessionStorage.setItem("tab", tab);
  if (tab === "history") History.kept = null;
  if (tab === "log") Log.lines = null;
  $("glass").scrollTop = 0;
  View.draw();
}

/** Reads everything again and redraws what is on view. */
async function refresh() {
  await Desk.load();
  History.kept = null;
  Wall.render();
  View.draw();
  setTimeout(() => Wall.measure(1), 1500);
}

function switchLamp() {
  const root = document.documentElement;
  root.dataset.lamp = root.dataset.lamp === "on" ? "off" : "on";
  localStorage.setItem("lamp", root.dataset.lamp);
  if (root.dataset.lamp === "on") {
    $("table").classList.remove("striking");
    void $("table").offsetWidth;
    $("table").classList.add("striking");
  }
  View.drawEdge();
}

/* ---- dropping a skin from Explorer ---- */

const carriesFiles = event => !dragged && event.dataTransfer?.types.includes("Files");

addEventListener("dragover", event => {
  if (!carriesFiles(event)) return;
  event.preventDefault();
  $("dropzone").hidden = false;
});
addEventListener("dragleave", event => {
  if (!event.relatedTarget) $("dropzone").hidden = true;
});
addEventListener("drop", event => {
  if (!carriesFiles(event)) return;
  event.preventDefault();
  $("dropzone").hidden = true;
  const files = event.dataTransfer.files;
  attempt(async () => {
    const paths = await desktop.getDroppedPaths(files);
    if (!paths.length) throw new Error("That could not be read. Use Add a skin instead.");
    for (const path of paths) await install(path);
  });
});

/* ---- keys ---- */

addEventListener("keydown", event => {
  if ($("ask").open) return;
  const typing = event.target.matches("input[type=search], input[type=text], select");
  if (event.key === "Escape") {
    if (View.search) View.find("");
    else if (Slides.openId) Slides.close();
  } else if ((event.key === "/" && !typing) || (event.key === "f" && event.ctrlKey)) {
    if ($("search")) {
      event.preventDefault();
      $("search").focus();
    }
  } else if (Slides.openId && !typing && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
    document.querySelector(event.key === "ArrowLeft" ? '[aria-label="Previous skin"]' : '[aria-label="Next skin"]')?.click();
  }
});

matchMedia("(prefers-color-scheme: dark)").addEventListener("change", event => {
  if (localStorage.getItem("lamp")) return;
  document.documentElement.dataset.lamp = event.matches ? "off" : "on";
  View.drawEdge();
});

/* ---- starting ---- */

desktop.onEvent(event => {
  if (event.type === "monitorsChanged") refresh().catch(complain);
});

// Changes made elsewhere (the tray menu, the command line) show up on coming back.
addEventListener("focus", () => {
  if (Desk.config && !Slides.shooting && !$("ask").open) refresh().catch(() => {});
});

refresh()
  .then(async () => {
    if (Desk.config.app.safeMode) return;
    await desktop.takeSkinPreviews();
    Desk.skins = await desktop.getInstalledSkinDetails();
    Wall.render();
    if (!document.querySelector("#search:focus")) View.draw();
  })
  .catch(error => {
    if (!Desk.config) $("glass").replaceChildren(h("div.nothing", {}, h("p", {}, "The settings could not be read."), h("p", {}, error.message)));
    else complain(error);
  });

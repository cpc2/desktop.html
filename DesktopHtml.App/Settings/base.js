"use strict";

/* Small tools every part of the page uses. */

const $ = id => document.getElementById(id);

/** h("button.go", { onclick }, "text", child, ...) */
function h(what, props, ...children) {
  const [tag, ...classes] = what.split(".");
  const node = document.createElement(tag || "div");
  if (classes.length) node.className = classes.join(" ");
  if (tag === "button") node.type = "button";
  if (props instanceof Node || typeof props !== "object" || props === null) {
    children.unshift(props);
    props = {};
  }
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "style") Object.assign(node.style, value);
    else if (key === "vars") for (const [name, v] of Object.entries(value)) node.style.setProperty(`--${name}`, v);
    else if (key === "data") Object.assign(node.dataset, value);
    else if (key in node && typeof value !== "string") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

function svg(markup, box, className) {
  const holder = document.createElement("div");
  holder.innerHTML = `<svg viewBox="${box}" class="${className || ""}" aria-hidden="true">${markup}</svg>`;
  return holder.firstChild;
}

const ICONS = {
  reload: "M4.2 9a6 6 0 1 1 1.6 5.1M4 4.6V9h4.4",
  folder: "M2.8 15.5v-11h5l1.8 2h7.6v9z",
  close: "M5 5l10 10M15 5L5 15",
  back: "M12 4l-6 6 6 6",
  next: "M8 4l6 6-6 6",
  camera: "M2.8 6.2h3.6l1.3-2h4.6l1.3 2h3.6v9.6H2.8zM10 13.4a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4z",
  plus: "M10 4v12M4 10h12",
  search: "M8.8 14a5.2 5.2 0 1 0 0-10.4 5.2 5.2 0 0 0 0 10.4zM12.6 12.6l4 4",
  lamp: "M6.4 10.6a5 5 0 1 1 7.2 0c-.9.9-1.2 1.6-1.2 2.6H7.6c0-1-.3-1.7-1.2-2.6zM8 16.2h4",
  copy: "M7 7V3.5h9.5V13H13M3.5 7H13v9.5H3.5z",
  broom: "M11 3v6M6.5 9h9l1 7.5h-11zM9 12.5v4M12.5 12.5v4",
  trash: "M4 5.8h12M8 5.8V3.8h4v2M5.4 5.8l.8 10.7h7.6l.8-10.7",
  agent: "M3.5 4.5h13v8.5H9l-3.5 3v-3h-2zM7 8.7h6"
};

const icon = name => svg(`<path d="${ICONS[name]}"/>`, "0 0 20 20", "icon");

/* ---- marks in red wax pencil: always "this is what you chose" ---- */

const LOOPS = [
  "M60 2C24-2 1 14 2 51c1 37 28 48 56 46 30-2 41-20 40-52C97 13 76 2 42 6",
  "M38 3C12 4 1 26 2 54c2 34 26 44 54 43 28-1 43-16 42-49C97 14 72 0 34 4",
  "M66 4C34-3 3 6 2 47c-1 38 22 51 52 50 32 0 45-14 44-48C97 16 82 3 50 3"
];

const DIGITS = {
  1: "M7 7l6-5v20", 2: "M4 7c1-7 12-6 11 1C14 13 5 16 4 21l12-1", 3: "M4 4c5-4 12 0 10 4-1 3-5 3-6 3 5-1 9 2 7 7-2 4-9 5-12 1",
  4: "M11 2L3 14h14M12 8v14", 5: "M15 3H6L5 11c5-3 11 0 10 6-1 5-8 6-11 3", 6: "M13 2C6 6 3 12 4 17c1 5 10 6 11 0 1-6-8-7-11-1"
};

/* Around a whole slide: a quick rounded box whose end runs past its start. */
const BOXES = [
  "M22 3C50 .5 80 1 93 3.5c5 3 5 20 5 46 0 27-1 41-5 45-10 4-70 4-87 1-4-3-4.5-18-4.5-45C1.5 24 2 9 6 4.5 12 1.5 28 .5 41 4",
  "M70 2C45 0 18 1 7 4 2 8 2 24 2 50c0 28 1 40 5 44 12 4 72 5 86 1 5-4 5-20 5-46 0-24 0-40-5-44C86 1.5 72 .5 56 5",
  "M12 5C30 1 76 .5 92 4c6 4 6 22 6 45 0 26-1 42-6 46-14 4-74 3-85-1C2 90 2 74 2 50 2 26 3 12 6 6 11 1 22 1 34 2.5"
];

const loop = seed => svg(`<path vector-effect="non-scaling-stroke" d="${LOOPS[seed % LOOPS.length]}"/>`, "0 0 100 100", "wax loop");
loop.of = seed => {
  const mark = loop(seed);
  mark.setAttribute("preserveAspectRatio", "none");
  return mark;
};
loop.around = seed => {
  const mark = svg(`<path vector-effect="non-scaling-stroke" d="${BOXES[seed % BOXES.length]}"/>`, "0 0 100 100", "wax loop");
  mark.setAttribute("preserveAspectRatio", "none");
  return mark;
};
const plus = () => svg('<path d="M3 12h11M8.5 6.5v11"/>', "0 0 17 24", "wax digit plus");
const digit = number => svg(`<path d="${DIGITS[number] || DIGITS[1]}"/>`, "0 0 20 24", "wax digit");
const cross = () => {
  const mark = svg('<path vector-effect="non-scaling-stroke" d="M6 8C34 30 66 66 95 93M93 6C70 32 34 62 5 95"/>', "0 0 100 100", "wax loop");
  mark.setAttribute("preserveAspectRatio", "none");
  return mark;
};
const tick = () => svg('<path d="M2 11c3 2 4 5 6 9C10 12 15 5 23 1"/>', "0 0 24 22", "wax tick");

/* ---- words ---- */

function bytes(value) {
  if (!value) return "nothing";
  if (value < 1024) return `${value} bytes`;
  if (value < 1048576) return `${Math.round(value / 1024)} KB`;
  return `${(value / 1048576).toFixed(value < 10485760 ? 1 : 0)} MB`;
}

const clock = date => date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function day(date) {
  const start = value => new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const ago = Math.round((start(new Date()) - start(date)) / 86400000);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  return date.toLocaleDateString([], {
    weekday: "long", day: "numeric", month: "long",
    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric"
  });
}

const list = words => words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

/* ---- telling and asking ---- */

/** Says what happened. An undo, when there is one, stays long enough to be reached. */
function say(text, { bad = false, undo = null } = {}) {
  const note = $("note");
  note.replaceChildren(h("span", {}, text));
  if (undo) {
    note.append(h("button", { onclick: () => { note.classList.remove("shown"); undo(); } }, "Undo"));
  }
  note.classList.toggle("bad", bad);
  note.classList.add("shown");
  clearTimeout(say.timer);
  say.timer = setTimeout(() => note.classList.remove("shown"), bad || undo ? 9000 : 3200);
}

const complain = error => say(error?.message || String(error), { bad: true });

/** A question in the middle of the window. Resolves to the form's values, or null when it is called off. */
function ask({ title, body, yes, danger = false, fields = [] }) {
  const dialog = $("ask");
  const form = h("form", { method: "dialog" },
    h("h2", {}, title),
    [].concat(body || []).map(line => line instanceof Node ? line : h("p", {}, line)),
    fields.map(field => h("label", {}, h("span", {}, field.label),
      h("input", {
        name: field.name, value: field.value || "", spellcheck: "false", autocomplete: "off", required: true,
        pattern: field.pattern, title: field.hint, oninput: field.input
      }))),
    h("div.answers", {},
      h("button", { onclick: () => dialog.close("") }, "Cancel"),
      yes ? h(danger ? "button.danger" : "button.go", { type: "submit", value: "yes" }, yes) : null));
  form.addEventListener("submit", event => {
    event.preventDefault();
    dialog.close("yes");
  });
  dialog.replaceChildren(form);
  dialog.returnValue = "";
  dialog.showModal();
  (form.querySelector("input") || form.querySelector(".answers button")).focus();
  form.querySelector("input")?.select();
  return new Promise(resolve => dialog.addEventListener("close", () =>
    resolve(dialog.returnValue === "yes" ? Object.fromEntries(new FormData(form)) : null), { once: true }));
}

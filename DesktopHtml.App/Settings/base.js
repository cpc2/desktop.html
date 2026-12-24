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
  check: "M4 10.5l4 4 8-9",
  agent: "M3.5 4.5h13v8.5H9l-3.5 3v-3h-2zM7 8.7h6"
};

const icon = name => svg(`<path d="${ICONS[name]}"/>`, "0 0 20 20", "icon");

/** The number of a screen, on a plate shaped like one. */
const plate = number => h("span.plate", {}, String(number));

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

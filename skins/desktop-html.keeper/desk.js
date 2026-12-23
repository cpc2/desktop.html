// What every skin needs from the PC, in one place: the Desktop's items with clean names and trimmed icons, live
// updates, which monitor this is, a context menu and a clock. The drawing lives in skin.js.
//
// Opened in an ordinary browser it makes up a Desktop, so a skin can be worked on without desktop.html running.
//   ?count=12   how many made-up items      ?role=second   pretend to be the second monitor
//   ?at=21:40   pretend it is this time     ?still         skip the entrance
(function () {
  'use strict';
  const query = new URLSearchParams(location.search);
  const bridge = window.desktop || null;
  const listeners = [];
  const icons = new Map(); // path + date -> canvas, so a change on the Desktop doesn't fetch every icon again
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const order = { bin: 0, folder: 1, app: 2, link: 3, file: 4 };

  const canvas = (w, h = w) => Object.assign(document.createElement('canvas'), { width: Math.max(1, w), height: Math.max(1, h) });

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('unreadable icon'));
      image.src = url;
    });
  }

  /** Many programs ship a small icon in the corner of a big empty square: crop to what is drawn, on a square. */
  function trim(source) {
    const w = source.naturalWidth || source.width, h = source.naturalHeight || source.height;
    const full = canvas(w, h), g = full.getContext('2d', { willReadFrequently: true });
    g.drawImage(source, 0, 0);
    const px = g.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 24) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < 0) return null;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, side = Math.max(bw, bh), out = canvas(256), o = out.getContext('2d');
    o.imageSmoothingEnabled = side > 40; // tiny icons stay crisp when enlarged
    o.imageSmoothingQuality = 'high';
    const k = 256 / side;
    o.drawImage(full, x0, y0, bw, bh, (256 - bw * k) / 2, (256 - bh * k) / 2, bw * k, bh * k);
    return out;
  }

  /** For an item without a usable icon: its initial on a plain disc. */
  function monogram(name) {
    const c = canvas(256), g = c.getContext('2d');
    let hue = 0;
    for (const ch of name) hue = (hue * 31 + ch.codePointAt(0)) % 360;
    g.fillStyle = `hsl(${hue} 45% 42%)`;
    g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill();
    g.fillStyle = '#f6efe0'; g.font = '600 150px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText([...name][0]?.toUpperCase() || '?', 128, 138);
    return c;
  }

  function pictogram(glyph) {
    const c = canvas(320), g = c.getContext('2d');
    g.font = '220px "Segoe UI Emoji"'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(glyph, 160, 172);
    return trim(c);
  }

  // ---------------------------------------------------------------- made-up Desktop for previews
  const DEMO = [['Recycle Bin', '🗑️', 'bin'], ['Letters', '💌', 'folder'], ['Field notes', '📒', 'folder'], ['Recipes', '🍋', 'folder'],
    ['Photographs', '📷', 'folder'], ['Paint', '🎨', 'app'], ['Music', '🎻', 'app'], ['Globe', '🌍', 'app'], ['Chess', '♟️', 'app'],
    ['Weather', '⛅', 'app'], ['Aquarium', '🐠', 'app'], ['Garden planner', '🌻', 'app'], ['Terminal', '🖥️', 'app'], ['Telescope', '🔭', 'app'],
    ['Radio', '📻', 'app'], ['Dictionary', '📕', 'app'], ['Mail', '📮', 'app'], ['Rocket', '🚀', 'app'], ['Kite', '🪁', 'app'], ['Toolbox', '🧰', 'app'],
    ['Fox', '🦊', 'app'], ['Mushrooms', '🍄', 'app'], ['Tram timetable', '🚋', 'link'], ['Lighthouse', '⛵', 'link'], ['Budget.xlsx', '📊', 'file'],
    ['Novel, draft 7.docx', '📝', 'file'], ['Tea', '🫖', 'app'], ['Owl', '🦉', 'app'], ['Arcade', '🕹️', 'app'], ['Theatre', '🎭', 'app'],
    ['Cactus', '🌵', 'app'], ['Umbrella', '☂️', 'app'], ['Whale', '🐳', 'app'], ['Keys', '🗝️', 'app'], ['Cherries', '🍒', 'app'], ['Dice', '🎲', 'app'],
    ['Violin lessons', '🎼', 'folder'], ['Bakery', '🥐', 'link'], ['Beetle', '🐞', 'app'], ['Volcano', '🌋', 'link'], ['Parrot', '🦜', 'app'],
    ['Microscope', '🔬', 'app'], ['Crab', '🦀', 'app'], ['Carousel', '🎠', 'app'], ['Ferry', '⛴️', 'link'], ['Clay', '🏺', 'app'],
    ['Accordion', '🪗', 'app'], ['Pears', '🍐', 'file'], ['Snail', '🐌', 'app'], ['Lantern', '🏮', 'app'], ['Puzzle', '🧩', 'app'], ['Boots', '🥾', 'file']];

  function demoItems() {
    return DEMO.slice(0, +query.get('count') || 32).map(([name, glyph, kind]) => {
      return { id: name, path: name, name: name.replace(/\.\w+$/, ''), kind, icon: pictogram(glyph) || monogram(name) };
    });
  }

  // ---------------------------------------------------------------- the real one
  const kindOf = (e) => e.isDirectory ? 'folder' : /\.(lnk|exe|appref-ms)$/i.test(e.name) ? 'app' : /\.(url|website)$/i.test(e.name) ? 'link' : 'file';

  async function iconFor(entry, name) {
    if (entry.kind === 'bin') return pictogram('\u{1F5D1}\uFE0F') || monogram(name); // it isn't a file, so it has no file icon
    const key = `${entry.fullPath}|${entry.lastWriteTime}`;
    if (!icons.has(key)) {
      icons.set(key, (async () => {
        for (const size of ['jumbo', 'large']) {
          try {
            const url = await bridge.getIcon(entry.fullPath, size);
            const icon = url && trim(await loadImage(url));
            if (icon) return icon;
          } catch { /* try the next size */ }
        }
        return monogram(name);
      })());
    }
    return icons.get(key);
  }

  async function readItems() {
    if (!bridge?.listDesktopItems) return demoItems();
    const { items } = await bridge.listDesktopItems();
    const entries = [{ name: 'Recycle Bin', fullPath: 'shell:RecycleBinFolder', kind: 'bin' }, ...items]
      .filter((e) => !/^(desktop\.ini|thumbs\.db|~\$.*|\..*)$/i.test(e.name));
    const list = await Promise.all(entries.map(async (e) => {
      const name = e.isDirectory || e.kind ? e.name : e.name.replace(/\.(lnk|url|website|exe|appref-ms)$/i, '');
      return { id: e.fullPath, path: e.fullPath, name, kind: e.kind || kindOf(e), icon: await iconFor(e, name) };
    }));
    return list.sort((a, b) => order[a.kind] - order[b.kind] || collator.compare(a.name, b.name));
  }

  async function open(item) {
    if (!bridge) return;
    try {
      if (item.kind === 'bin') await bridge.run('explorer.exe', [item.path], { waitForExit: false });
      else await bridge.openPath(item.path);
    } catch (error) {
      bridge.notify?.(`Couldn't open ${item.name}`, error.message)?.catch?.(() => {});
    }
  }

  /** 'main' shows the Desktop's items. 'second' is another monitor running the same skin next to it. */
  async function role() {
    if (query.get('role')) return query.get('role');
    if (!bridge?.getCurrentMonitor) return 'main';
    try {
      const [here, all, config] = await Promise.all([bridge.getCurrentMonitor(), bridge.getMonitors(), bridge.getConfig()]);
      if (here.isPrimary || here.id === 'span' || all.length < 2) return 'main';
      const skins = config.skins || {};
      if ((skins.activeMode || 'single-monitor') !== 'per-monitor') return 'main';
      const mine = document.location.pathname.split('/').slice(-2)[0];
      const of = (id) => skins.perMonitor?.[id]?.skinId ?? skins.activeSkinId;
      const main = all.find((m) => m.isPrimary);
      return main && of(main.id) && decodeURIComponent(mine) !== of(main.id) ? 'main' : 'second';
    } catch { return 'main'; }
  }

  function now() {
    const d = new Date(), at = /^(\d+):(\d+)$/.exec(query.get('at') || '');
    if (at) d.setHours(+at[1], +at[2], 0, 0);
    return d;
  }

  /** Calls back at the start of every minute, and nothing in between. */
  function everyMinute(callback) {
    const next = () => setTimeout(() => { callback(now()); next(); }, 60000 - (Date.now() % 60000) + 20);
    next();
  }

  // ---------------------------------------------------------------- context menu (styled by the skin: .menu)
  let menu = null;
  function closeMenu() { menu?.remove(); menu = null; }
  function openMenu(x, y, entries) {
    closeMenu();
    menu = document.createElement('div');
    menu.className = 'menu';
    menu.setAttribute('role', 'menu');
    for (const [label, action] of entries) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.setAttribute('role', 'menuitem');
      b.addEventListener('click', () => { closeMenu(); action(); });
      menu.append(b);
    }
    document.body.append(menu);
    menu.style.left = `${Math.min(x, innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${Math.min(y, innerHeight - menu.offsetHeight - 8)}px`;
    menu.firstChild.focus({ preventScroll: true });
  }
  addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
  addEventListener('blur', closeMenu);
  addEventListener('keydown', (e) => {
    if (!menu) return;
    if (e.key === 'Escape') closeMenu();
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      const all = [...menu.children], at = all.indexOf(document.activeElement);
      all[(at + step + all.length) % all.length].focus(); e.preventDefault();
    }
  });

  /** One transparent button per item over the drawing: pointer, keyboard and screen readers all work through it. */
  function hotspot(item, { enter, leave, menu: extra = [], open: opening }) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'spot'; b.setAttribute('aria-label', item.name); b.title = item.name;
    b.addEventListener('pointerenter', enter); b.addEventListener('pointerleave', leave);
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) enter(); }); b.addEventListener('blur', leave);
    b.addEventListener('click', () => { opening?.(); open(item); });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      openMenu(e.clientX, e.clientY, [['Open', () => { opening?.(); open(item); }],
        ...(item.kind === 'bin' ? [] : [['Show in Explorer', () => bridge?.revealInExplorer(item.path)]]), ...extra]);
    });
    return b;
  }

  async function watch(callback) {
    if (!bridge?.watch) return;
    let timer = 0;
    bridge.onEvent((e) => {
      if (e.type === 'fileSystemChanged') { clearTimeout(timer); timer = setTimeout(async () => callback(await readItems()), 600); }
      if (e.type === 'monitorsChanged') listeners.forEach((f) => f());
    });
    try {
      const { desktopPath, publicDesktopPath } = await bridge.listDesktopItems();
      for (const path of [desktopPath, publicDesktopPath]) if (path) await bridge.watch(path);
    } catch (error) { console.warn('The Desktop is not being watched:', error.message); }
  }

  const store = {
    async get(key, fallback) { try { return (bridge ? await bridge.storage.get(key) : JSON.parse(localStorage.getItem(key))) ?? fallback; } catch { return fallback; } },
    async set(key, value) { try { await (bridge ? bridge.storage.set(key, value) : localStorage.setItem(key, JSON.stringify(value))); } catch { /* not worth stopping for */ } },
  };

  /** Seeded random numbers, so a drawing comes out the same every time. */
  function random(seed) {
    let s = seed >>> 0;
    return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function hash(text) { let h = 2166136261; for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 16777619); return h >>> 0; }

  /** Runs once after the window has stopped changing size. */
  function resized(callback) {
    let timer = 0, w = innerWidth, h = innerHeight;
    const check = () => { clearTimeout(timer); timer = setTimeout(() => { if (innerWidth !== w || innerHeight !== h) { w = innerWidth; h = innerHeight; callback(); } }, 250); };
    addEventListener('resize', check); listeners.push(check);
  }

  addEventListener('contextmenu', (e) => e.preventDefault());

  window.Desk = {
    bridge, query, canvas, role, readItems, watch, open, now, everyMinute, openMenu, closeMenu, hotspot, store, random, hash, resized,
    still: query.has('still') || matchMedia('(prefers-reduced-motion: reduce)').matches,
    settings: () => bridge?.openSettings(),
  };
})();

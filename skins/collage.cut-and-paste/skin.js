// Cut & Paste: the Windows desktop as a magazine-cutout collage.
//
// The board spans both monitors. The primary one holds the apps as four spreads (art.js), each glued onto a torn
// sheet of Wikimedia Commons ephemera; the other is the newsroom (clock, calendar,
// picture of the day, market chart, BBC cuttings; data and drawing in newsroom.js).
// Every Desktop item is a Commons photo cut out with Collage Studio's AI
// and then printed, cut, crumpled and taped at load time by Collage Studio's paper engine in the
// treatment art.js gives it, with a typewriter label. Items art.js doesn't know are printed by kind (ART.kinds):
// pictures as themselves, folders, documents, archives… from a Commons stand-in, programs from their Windows icon
// die-cut like a sticker. Files dropped onto the board land on the Desktop there. A light layer (Collage Studio's
// lit.js) slides reflections over glossy paper as the mouse moves.
//
// drag: move · click: open · right-click: a menu (edit, re-cut, take off the board…) · R over a clipping: re-cut it
// right-click the board: change board · the "re-cut" scrap: re-cut everything · Shift+right-click board: tidy up
(function () {
  'use strict';
  const E = window.CollageEngine;
  const ART = window.ART;
  const bridge = window.desktop || null;
  const CLIPS = window.CLIPPINGS || {};
  const renderScale = () => Math.min(2, window.devicePixelRatio || 1);
  const R = renderScale(); // render px per board (CSS) px
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // bump when the composition changes so old drags don't fight the new layout. v5 saves spots as fractions of their
  // screen (fx, fy), so a layout made on a 1080p monitor holds on a 4K one; v4 saved board px (see migrateLayout).
  const LAYOUT_KEY = 'layout-v5';
  // the screen layout-v4's px (and older hand-overs) were saved on: the 1080p monitors, less the taskbar on the apps one
  const LEGACY_SCREEN = { apps: { w: 1920, h: 1040 }, news: { w: 1920, h: 1080 } };

  const $ = (id) => document.getElementById(id);
  const boardCanvas = $('board'), layer = $('pieces'), litCanvas = $('lit'), tip = $('tip'), toastEl = $('toast');

  // ------------------------------------------------------------------ small utils
  function hash(s) { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; }
  function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const jit = (r, a) => (r() - 0.5) * 2 * a;
  // yield between expensive renders (a timer, not rAF, so loading carries on while the window is hidden)
  const nextFrame = () => new Promise((r) => setTimeout(r, 0));
  const displayName = (name) => name.replace(/\.(lnk|url)$/i, '');
  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }
  function log(level, msg, data) { try { bridge?.log?.(level, msg, data); } catch {} }

  const store = {
    async get(k) {
      try { if (bridge) return await bridge.storage.get(k); } catch {}
      try { return JSON.parse(localStorage.getItem('cnp.' + k)); } catch { return null; }
    },
    async set(k, v) {
      try { if (bridge) return await bridge.storage.set(k, v); } catch {}
      try { localStorage.setItem('cnp.' + k, JSON.stringify(v)); } catch {}
    },
  };

  function loadImage(src) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
  }
  function toCanvas(im) {
    const c = E.makeCanvas(im.naturalWidth || im.width, im.naturalHeight || im.height);
    c.getContext('2d').drawImage(im, 0, 0);
    return c;
  }
  // your own edits from the clipping editor: custom[label] = { art, pic, rect }; the picture itself is in 'pic:<label>'
  let custom = {};
  // your newsroom widget settings from the widget editor (right-click a widget), on top of ART.newsroom
  let widgets = {};
  const srcCache = new Map();
  /** a bundled Commons clipping: by name, or 'kind:folder' for the stand-in every folder gets (clippings/@folder) */
  const bundled = (name) => CLIPS[name] || (name.startsWith('kind:') ? CLIPS['@' + name.slice(5)] : null) || null;
  function clipCanvas(name) {
    if (!srcCache.has(name)) {
      srcCache.set(name, (async () => {
        const own = !!custom[name]?.pic, url = own ? await store.get('pic:' + name) : bundled(name)?.src;
        if (!url) return null;
        const c = toCanvas(await loadImage(url));
        if (!(own ? custom[name].rect : bundled(name)?.rect) && !name.startsWith('~')) {
          hardenAlpha(c);
          // your own cutouts may still carry specks from before the editor cleaned them (the bundled ones are clean)
          if (own) window.ClippingEditor?.despeckle(c);
        }
        return c;
      })());
    }
    return srcCache.get(name);
  }
  /** Make a cutout's alpha crisp (solid or clear). WebP compression leaves half-transparent speckle inside the
   *  picture, and the paper engine reads every half-transparent pixel as edge, so cuts that go into the picture
   *  (hand cut, torn) would eat it all. The engine draws its own smooth edge anyway. */
  function hardenAlpha(c) {
    const ctx = c.getContext('2d', { willReadFrequently: true }), img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
    for (let j = 3; j < d.length; j += 4) d[j] = d[j] >= 128 ? 255 : 0;
    ctx.putImageData(img, 0, 0);
    return c;
  }
  /** where a clipping's picture came from: a Commons credit, or your own picture */
  function clipMeta(label) {
    const c = custom[label];
    return c?.pic ? { credit: { own: true }, rect: !!c.rect } : { credit: bundled(label), rect: !!bundled(label)?.rect };
  }

  // ------------------------------------------------------------------ screen geometry
  // 'apps' is the primary monitor, 'news' another one; both are rectangles in page px (either may be null).
  // - desktop.html's per-monitor mode (the usual way): one window per monitor, each running this skin. The window
  //   on the primary monitor is the apps screen, the other one the newsroom, so clicking one never raises the other.
  // - spanning mode: one window across both, holding both screens.
  // - one monitor: apps only. In a browser, ?screens=2 (or a very wide window) splits the window into a left newsroom
  //   and a right apps screen, and ?role=news shows the newsroom alone.
  let W, H, S = 1;
  const SCREENS = { apps: null, news: null };
  const q = new URLSearchParams(location.search), forced = +q.get('screens'), role = q.get('role');
  let hostMonitor, MONS = [];
  async function measure() {
    // The host keeps the same id for the lifetime of a per-monitor window. Its primary flag
    // can change without a resize. Never intersect browser screenX/Y (CSS px) with Win32 px.
    if (bridge?.getCurrentMonitor && !forced) {
      if (!hostMonitor || hostMonitor.id === 'span') hostMonitor = await bridge.getCurrentMonitor();
      const monitors = await bridge.getMonitors();
      if (!hostMonitor || monitors.filter(m => m.isPrimary).length !== 1) throw new Error('Incomplete display layout');
      MONS = monitors;
    }
    const w = window.innerWidth, h = window.innerHeight;
    const current = MONS.find(m => m.id === hostMonitor?.id) || hostMonitor;
    const full = { x: 0, y: 0, w, h };
    if (current?.id === 'span') {
      // Map the physical work areas into this one WebView's CSS coordinate system.
      const span = current.workArea || current.bounds;
      const rects = [];
      for (const m of MONS) {
        const b = m.workArea || m.bounds;
        const x = Math.max(0, b.left - span.left), y = Math.max(0, b.top - span.top);
        const right = Math.min(span.width, b.left + b.width - span.left);
        const bottom = Math.min(span.height, b.top + b.height - span.top);
        if (right <= x || bottom <= y) continue;
        rects.push({ x: x * w / span.width, y: y * h / span.height,
          w: (right - x) * w / span.width, h: (bottom - y) * h / span.height, primary: m.isPrimary });
      }
      if (rects.length > 1) {
        const apps = rects.find(r => r.primary) || rects[0];
        return { apps, news: rects.find(r => r !== apps) };
      }
    }
    if (!role && (forced === 2 || (!current && w / h > 2.4))) {
      return { apps: { ...full, x: w / 2, w: w / 2 }, news: { ...full, w: w / 2 } };
    }
    const news = role === 'news' || (!role && current?.isPrimary === false);
    return news ? { apps: null, news: full } : { apps: full, news: null };
  }
  async function setupScreens() {
    // Avoid reading the wrong role's layout while the host is still switching displays.
    while (!SCREENS.apps && !SCREENS.news) {
      try { Object.assign(SCREENS, await measure()); }
      catch (err) {
        log('warn', 'Waiting for screen assignment: ' + err);
        await new Promise(resolve => setTimeout(resolve, 1200));
      }
    }
    W = window.innerWidth; H = window.innerHeight;
    const main = SCREENS.apps || SCREENS.news;
    S = clamp(Math.min(main.w / 1920, main.h / 1080), 0.55, 2);
    // editors and the scissors open over the apps screen only (editor.css)
    for (const [k, v] of Object.entries({ ax: main.x, ay: main.y, aw: main.w, ah: main.h })) document.documentElement.style.setProperty('--' + k, v + 'px');
    const roles = [SCREENS.apps && 'apps', SCREENS.news && 'newsroom'].filter(Boolean).join(' + ');
    log('info', `role: ${roles} on ${hostMonitor?.id || 'preview'} at ${W}x${H} (${R}x)`);

    // Keep the live board (and its storage key) unchanged until reload. Even a taskbar-sized
    // difference moves the bottom row. Wait for the viewport to settle and any editor to close.
    const initial = JSON.stringify(SCREENS);
    let timer, revision = 0;
    function scheduleCheck() {
      clearTimeout(timer);
      const request = ++revision;
      timer = setTimeout(async () => {
        try {
          const next = await measure();
          if (request !== revision || !window.innerWidth || !window.innerHeight) return;
          if (initial === JSON.stringify(next) && R === renderScale()) return;
          if (modalOpen() || drag || saveTimer) { scheduleCheck(); return; }
          log('info', 'Screen layout changed, reprinting the board.', { before: SCREENS, after: next });
          location.reload();
        } catch (err) { log('warn', 'Screen check failed', { message: String(err) }); scheduleCheck(); }
      }, 1200);
    }
    window.addEventListener('resize', scheduleCheck);
    bridge?.onEvent?.(ev => { if (ev.type === 'monitorsChanged') scheduleCheck(); });
    // Older desktop.html builds don't signal primary-only changes.
    if (hostMonitor) {
      const capabilities = await bridge.getCapabilities?.().catch(() => []);
      if (!capabilities?.includes('monitorsChanged')) setInterval(scheduleCheck, 6000);
    }
  }
  // each window keeps its own layout, so the two per-monitor windows never overwrite each other's drags
  const layoutKey = () => LAYOUT_KEY + (SCREENS.apps ? '' : ':news');
  /** a board point as fractions of a screen (what layouts and hand-overs save), and back */
  const toFrac = (sc, x, y) => ({ fx: +((x - sc.x) / sc.w).toFixed(5), fy: +((y - sc.y) / sc.h).toFixed(5) });
  const fromFrac = (sc, v) => ({ x: sc.x + v.fx * sc.w, y: sc.y + v.fy * sc.h });
  /** an old px spot (x, y relative to its screen, saved on `ref`) as fractions; new spots pass through */
  const fracOf = (v, ref) => (v && v.fx == null && Number.isFinite(v.x) ? (({ x, y, ...rest }) => ({ ...rest, fx: x / ref.w, fy: y / ref.h }))(v) : v);
  const zoneRect = (rect, screen = 'apps') => {
    const sc = SCREENS[screen] || SCREENS.apps || SCREENS.news;
    return { x: sc.x + rect[0] * sc.w, y: sc.y + rect[1] * sc.h, w: rect[2] * sc.w, h: rect[3] * sc.h };
  };

  // ------------------------------------------------------------------ the board
  const BOARDS = [
    ART.board,
    { kind: 'kraft', color: '#a98058', grain: 1 },
    { kind: 'cork', color: '#c39a6b', grain: 1 },
    { kind: 'linen', color: '#3a3f46', grain: 1 },
    { kind: 'paper', color: '#ebe4d6', grain: 1 },
  ];
  let boardIdx = 0;
  const B = { w: 1, h: 1, relief: null };
  function renderBoardNow() {
    B.w = W; B.h = H;
    const b = BOARDS[boardIdx % BOARDS.length];
    const t = b.kind === 'wood' ? window.WoodBoard.render(B.w, B.h, b) : E.renderBoard(B.w, B.h, b.color, b.grain, b.kind);
    boardCanvas.width = B.w; boardCanvas.height = B.h;
    const ctx = boardCanvas.getContext('2d');
    ctx.drawImage(t.canvas, 0, 0);
    // a soft vignette on each screen, as if each were lit by its own desk lamp
    for (const sc of [SCREENS.apps, SCREENS.news].filter(Boolean)) {
      const { x, y, w, h } = sc;
      const g = ctx.createRadialGradient(x + w * 0.45, y + h * 0.4, Math.min(w, h) * 0.2, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.75);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(20,10,0,0.38)');
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    }
    B.relief = t.relief;
    lit?.setTexture('board', t.relief);
    litCanvas.width = Math.round(B.w * R); litCanvas.height = Math.round(B.h * R);
    dirty = true;
  }

  // ------------------------------------------------------------------ light
  // the glossy reflections that slide over shiny paper as the mouse moves: off unless art.js asks for them
  const lit = ART.reflections ? E.createLit(litCanvas) : null;
  if (lit) lit.onrestore = () => { dirty = true; };
  let dirty = true;

  // ------------------------------------------------------------------ printing
  function lookFor(name) {
    const custom = ART.looks[name];
    if (custom) return { look: { ...E.lookFor(custom.base), ...custom, preset: 'custom' }, finish: E.LOOK_PRESETS[custom.base].finish };
    if (typeof name === 'object') return { look: { ...E.lookFor(name.base), ...name, preset: 'custom' }, finish: E.LOOK_PRESETS[name.base].finish };
    return { look: E.lookFor(name), finish: E.LOOK_PRESETS[name].finish };
  }

  /** The engine's full look / paper / edge settings for print options (a preset name each, plus *Extra overrides). */
  function printSettings(opts) {
    const { look, finish } = lookFor(opts.look);
    Object.assign(look, opts.lookExtra);
    const paper = { ...E.DEFAULT_PAPER, ...finish, ...E.PAPER_PRESETS[opts.paper || 'glued'], preset: opts.paper, seed: opts.seed, ...(opts.paperExtra || {}) };
    const edge = { ...E.DEFAULT_EDGE, ...E.EDGE_PRESETS[opts.edge], preset: opts.edge, seed: opts.seed, ...(opts.edgeExtra || {}) };
    return { look, paper, edge };
  }

  /** Run a source canvas through the paper engine so it comes out `target` board px on its long side. */
  function printPiece(src, target, opts) {
    const unit = Math.max(src.width, src.height) / target; // source px per board px
    const { look, paper, edge } = printSettings(opts);
    // sizes inside the engine are in board px; keep them in step with the screen
    for (const k of ['border']) edge[k] *= S;
    const q = Math.min(1, R / unit);
    const res = E.renderPiece({ src, look, edge, paper, unit, q });
    const rq = q * unit; // render px per board px actually achieved (less than R when the source is small)
    return { canvas: res.canvas, relief: res.relief, w: res.canvas.width / rq, h: res.canvas.height / rq };
  }

  /** Lay printed parts out in one canvas pair: parts = [{p: printed, x, y, a}] in board px around 0,0. */
  function compose(parts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const { p, x, y, a = 0 } of parts) {
      const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
      const hw = (p.w * c + p.h * s) / 2, hh = (p.w * s + p.h * c) / 2;
      x0 = Math.min(x0, x - hw); x1 = Math.max(x1, x + hw); y0 = Math.min(y0, y - hh); y1 = Math.max(y1, y + hh);
    }
    const w = x1 - x0, h = y1 - y0;
    const canvas = E.makeCanvas(w * R, h * R), relief = E.makeCanvas(w * R, h * R);
    for (const [cv, key] of [[canvas, 'canvas'], [relief, 'relief']]) {
      const ctx = cv.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      for (const { p, x, y, a = 0 } of parts) {
        ctx.save();
        ctx.translate((x - x0) * R, (y - y0) * R);
        ctx.rotate(a);
        ctx.drawImage(p[key], (-p.w / 2) * R, (-p.h / 2) * R, p.w * R, p.h * R);
        ctx.restore();
      }
    }
    return { canvas, relief, w, h, ox: -x0 - w / 2, oy: -y0 - h / 2 };
  }

  async function textSource(params) {
    await E.ensureFonts(params);
    return E.renderTextSource({ font: 'Courier Prime', color: ART.palette.ink, bg: ART.palette.cream, italic: false, upper: false, padding: 0.3, seed: 1, ...params });
  }

  // ------------------------------------------------------------------ labels
  // One label system for the whole board: typewriter strips on cream, a few red or mustard ones for emphasis,
  // ransom letters for the odd shouty one, or just the letters written straight on. The editor can change the
  // font (not for ransom, which mixes its own) and the size.
  const isLight = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return 0.299 * r + 0.587 * g + 0.114 * b > 160; };
  /** color: the paper of a 'colour' strip, or the ink of 'letters' */
  async function makeLabel(text, style, r, seed, { font, scale = 1, color } = {}) {
    const P = ART.palette;
    let src, h = 23, look = 'photo';
    if (style === 'ransom') {
      src = await textSource({ text, mode: 'ransom', seed }); h = 34; look = 'magazine';
    } else if (style === 'colour' || style === 'red') {
      // a strip of coloured paper (art.js's red unless you picked one), its letters cream or ink, whichever reads
      const bg = color || P.red;
      src = await textSource({ text, mode: 'label', font: font || 'Archivo Black', color: isLight(bg) ? P.ink : P.cream, bg, upper: true, padding: 0.32, seed }); h = 22; look = 'magazine';
    } else if (style === 'mustard') {
      src = await textSource({ text, mode: 'label', font: font || 'Courier Prime', color: P.ink, bg: P.mustard, seed }); h = 23;
    } else if (style === 'letters') {
      src = await textSource({ text, mode: 'plain', font: font || 'Permanent Marker', color: color || P.ink, padding: 0.12, seed }); h = 30; look = 'original';
    } else {
      src = await textSource({ text, mode: 'label', font: font || 'Courier Prime', color: P.ink, bg: P.cream, seed });
    }
    h *= S * scale;
    const target = Math.max(src.width, src.height) * (h / src.height);
    const plain = style === 'ransom' || style === 'letters';
    return printPiece(src, Math.min(target, 230 * S * Math.max(1, scale)), {
      look, edge: plain ? 'clean' : 'scissors', paper: pick(r, ['fresh', 'glued']), seed,
      edgeExtra: { shadow: style === 'letters' ? 0.12 : 0.35, rough: 0.3, wobble: 0.06 },
    });
  }

  // ------------------------------------------------------------------ desktop item clippings
  function artFor(label) {
    const own = custom[label]?.art;
    return own ? { ...ART.items[label], ...own } : ART.items[label] || null;
  }
  // ------------------------------------------------------------------ kinds: items art.js doesn't name
  // (ART.kinds) a folder, a picture, a document… or 'program' for anything else; null for a clipping you added
  const extOf = (name) => (/\.([^.\\/]+)$/.exec(name)?.[1] || '').toLowerCase();
  function kindOf(item) {
    if (item.extra || item.special) return null;
    if (item.isDirectory) return 'folder';
    const ext = extOf(item.name);
    return Object.keys(ART.kinds).find((k) => ART.kinds[k].ext?.includes(ext)) || 'program';
  }
  const kindKey = (k) => 'kind:' + k;
  /** how an item's kind is printed: art.js's kinds, with your "Edit all …" changes on top */
  const kindArt = (k) => ({ ...ART.kinds[k]?.art, ...custom[kindKey(k)]?.art });
  const defaultArt = (item) => ({ zone: item.isDirectory ? 'machines' : 'out', look: 'magazine', edge: 'sticker', size: 100, ...kindArt(kindOf(item)) });

  /** Crop a canvas to where it isn't (nearly) transparent; null when there's nothing there. */
  function trimAlpha(c, min = 40) {
    const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0, j = 3; y < c.height; y++) for (let x = 0; x < c.width; x++, j += 4) if (d[j] > min) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y;
    }
    if (x1 < 0) return null;
    const out = E.makeCanvas(x1 - x0 + 1, y1 - y0 + 1);
    out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    return out;
  }
  /** Scale a small picture up in doubling steps (smoother than one big jump), with a clear margin around it.
   *  crisp: hard square pixels first, for small icons that were drawn pixel by pixel and would only blur. */
  function enlarge(c, long, pad = 0.06, crisp = false) {
    let cur = c;
    if (crisp) {
      const n = Math.max(1, Math.floor(long / Math.max(c.width, c.height))), big = E.makeCanvas(c.width * n, c.height * n), ctx = big.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(c, 0, 0, big.width, big.height);
      cur = big;
    }
    while (Math.max(cur.width, cur.height) * 2 <= long) {
      const n = E.makeCanvas(cur.width * 2, cur.height * 2), ctx = n.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(cur, 0, 0, n.width, n.height);
      cur = n;
    }
    const k = long / Math.max(cur.width, cur.height), w = cur.width * k, h = cur.height * k, m = long * pad;
    const out = E.makeCanvas(w + m * 2, h + m * 2), ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cur, m, m, w, h);
    return out;
  }

  /** A program's Windows icon as a cutout, so it's printed and die-cut like any other clipping. An app that has
   *  no big icon comes back from 'jumbo' as its 32 or 48 px icon in the top-left corner of an empty 256 px square;
   *  trimmed to what's actually drawn, the bigger of 'jumbo' and 'extralarge' is the best there is. */
  async function iconSource(item) {
    if (!bridge?.getIcon || !item.fullPath) return null;
    const get = (size) => bridge.getIcon(item.fullPath, size).then((url) => url && loadImage(url)).then((im) => im && trimAlpha(toCanvas(im))).catch(() => null);
    const [best] = (await Promise.all([get('jumbo'), get('extralarge')])).filter(Boolean).sort((a, b) => b.width * b.height - a.width * a.height);
    // the soft drop shadow Windows icons carry would come out as a grey halo inside the sticker rim
    return best ? hardenAlpha(enlarge(best, 360, 0.06, Math.max(best.width, best.height) <= 64)) : null;
  }

  // ------------------------------------------------------------------ pictures on the Desktop, printed as themselves
  // A skin is a file:// page, so a picture loaded straight from the disk would taint every canvas it's drawn on
  // (the paper engine reads pixels). Its bytes come in through PowerShell instead, one file at a time, and are
  // kept (shrunk) for as long as the board is up.
  const IMAGE_MAX = 1400, IMAGE_BYTES = 40e6;
  const MIME = { jpg: 'jpeg', jpeg: 'jpeg', jfif: 'jpeg', png: 'png', gif: 'gif', webp: 'webp', bmp: 'bmp', avif: 'avif', svg: 'svg+xml', ico: 'x-icon' };
  const imageCache = new Map();
  let readQueue = Promise.resolve();
  const psQuote = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  function readFileBase64(path) {
    const job = readQueue.then(async () => {
      const res = await bridge.runPowerShell(`[Convert]::ToBase64String([IO.File]::ReadAllBytes(${psQuote(path)}))`, { captureOutput: true, waitForExit: true });
      if (res?.exitCode) throw new Error((res.standardError || '').trim().slice(0, 200) || 'PowerShell failed');
      return (res?.standardOutput || '').trim();
    });
    readQueue = job.catch(() => {});
    return job;
  }
  /** { canvas, alpha: true when it has a transparent background (printed as a cutout) } or null */
  function imageSource(item) {
    const stamp = `${item.fullPath}|${item.size}|${item.lastWriteTime}`;
    if (!imageCache.has(stamp)) {
      imageCache.set(stamp, (async () => {
        if (!bridge?.runPowerShell || !(item.size <= IMAGE_BYTES)) return null;
        try {
          const b64 = await readFileBase64(item.fullPath);
          if (!b64) return null;
          const im = await loadImage(`data:image/${MIME[extOf(item.name)] || 'png'};base64,${b64}`);
          const w = im.naturalWidth || im.width || 600, h = im.naturalHeight || im.height || 600, k = Math.min(1, IMAGE_MAX / Math.max(w, h));
          const c = E.makeCanvas(w * k, h * k), ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(im, 0, 0, c.width, c.height);
          const d = ctx.getImageData(0, 0, c.width, c.height).data;
          let clear = 0;
          for (let j = 3; j < d.length; j += 16) if (d[j] < 128) clear++;
          const alpha = clear > d.length / 16 * 0.03;
          return { canvas: alpha ? hardenAlpha(trimAlpha(c) || c) : c, alpha };
        } catch (err) {
          log('warn', 'couldn’t read a picture', { path: item.fullPath, message: String(err) });
          return null;
        }
      })());
    }
    return imageCache.get(stamp);
  }

  /** What an item is printed from, first one found: your own picture or its bundled Commons one (`own`), the
   *  picture file itself, its kind's picture (yours from "Edit all …", else the Commons stand-in), its icon.
   *  skipOwn leaves the item's own picture out (the kind editor's preview). from: what it came from. */
  async function sourceOf(item, key, skipOwn = false) {
    const own = skipOwn ? null : await clipCanvas(key);
    if (own) return { src: own, ...clipMeta(key), from: 'own' };
    const kind = kindOf(item);
    if (kind === 'image') {
      const im = await imageSource(item);
      if (im) return { src: im.canvas, rect: !im.alpha, credit: { own: true }, from: 'image' };
    }
    const kp = kind && (await clipCanvas(kindKey(kind)));
    if (kp) return { src: kp, ...clipMeta(kindKey(kind)), from: 'kind' };
    const icon = await iconSource(item);
    return icon ? { src: icon, rect: false, credit: null, from: 'icon' } : { src: null, rect: false, credit: null, from: 'none' };
  }

  // the edges that would cut into the picture cut or tear just outside it instead, leaving a slim paper margin:
  // going in by their usual 6-20 px eats thin things (spokes, stems, line drawings) away on a cutout, and a good
  // part of a small photo. A negative Border in the editor's fine-tuning still cuts in, if that's what you want.
  const OUTSIDE = { scissors: { rough: 0.22, wobble: 0.1, border: 2.5 }, 'hand cut': { wobble: 0.35, border: 2 }, torn: { border: 5 }, 'torn raw': { border: 5 } };
  /** An item's print options: its presets, the cutout rule, its tape, then any fine-tuning from the editor
   *  (A.lookTweak / paperTweak / edgeTweak) on top. `paper` is the roll for "auto" paper. */
  function itemPrintOpts(A, { paper }) {
    const tape = A.tape && A.tape !== 'none' ? { tape: A.tape, tapeKind: 'paper', tapeColor: '#ece2c4' } : {};
    const tight = OUTSIDE[A.edge] || {};
    return {
      look: A.look, edge: A.edge,
      paper: A.paper && A.paper !== 'auto' ? A.paper : paper,
      lookExtra: A.lookTweak, paperExtra: A.paperTweak,
      edgeExtra: { borderColor: ART.palette.rim, ...tight, ...tape, ...A.edgeTweak },
    };
  }

  // A clipping's key for its art and picture: the Desktop item's name, or 'extra:<id>' for one you added yourself
  // (right-click the board). Added clippings are { name, fullPath: what it opens (a path, a link or ''), extra: id }.
  // the Recycle Bin isn't a file on the Desktop, so it's put on the board by hand; it opens the real one
  const RECYCLE_BIN = { name: 'Recycle Bin', fullPath: 'shell:RecycleBinFolder', isDirectory: false, special: 'recycle-bin' };
  const keyOf = (item) => (item.extra ? 'extra:' + item.extra : displayName(item.name));
  const itemId = (item) => (item.extra ? 'item:extra:' + item.extra : 'item:' + item.fullPath);
  let hidden = [], extras = []; // [{ id, name }] taken off the board · [{ id, name, target }] added to it
  let desktopDir = null; // the Desktop folder, where dropped files go (from listDesktopItems)

  /** over (the editor's preview): { A, pic: null (same picture) or { src, rect }, skipOwn: preview the kind's
   *  picture rather than the item's own } instead of what's saved */
  async function artForItem(item, salt, over = null) {
    const key = keyOf(item), label = displayName(item.name);
    const A = over?.A || artFor(key) || defaultArt(item);
    const seed = (hash(key) + salt * 7919) >>> 0 || 1;
    const r = rng(seed);
    const meta = over?.pic ? { src: over.pic.src, credit: { own: true }, rect: over.pic.rect } : await sourceOf(item, key, over?.skipOwn);
    const src = meta.src;
    const parts = [];
    let photo = null;
    if (src) {
      // size by area so a long thin pickaxe doesn't come out a sliver
      const aspect = Math.max(src.width, src.height) / Math.min(src.width, src.height);
      const size = A.size * 1.08 * S * clamp(Math.sqrt(aspect) * 0.85, 1, 1.45) * (1 + jit(r, 0.04));
      const paper = pick(r, ['glued', 'glued', 'handled', 'fresh']);
      photo = printPiece(src, size, { ...itemPrintOpts(A, { paper }), seed });
      parts.push({ p: photo, x: 0, y: 0, a: 0 });
    }
    // your own wording is kept longer than an item's name before it's cut short
    const words = A.labelText?.trim() || label, max = A.labelText?.trim() ? 40 : 24;
    const text = words.length > max ? words.slice(0, max - 1) + '…' : words;
    if ((A.label !== 'none' && !A.labelHidden) || !photo) {
      const style = A.label && A.label !== 'none' ? A.label : 'type';
      const lab = await makeLabel(style === 'ransom' && text.length > 12 ? text.toLowerCase() : text, style, r, seed + 1,
        { font: A.labelFont && A.labelFont !== 'default' ? A.labelFont : null, scale: A.labelSize || 1, color: A.labelColor });
      if (photo) {
        // the label overlaps the bottom of the picture, pushed to one side the way you'd glue it
        const side = r() < 0.5 ? -1 : 1;
        parts.push({ p: lab, x: side * Math.max(0, photo.w - lab.w) * (0.18 + r() * 0.2), y: photo.h / 2 - lab.h * 0.55, a: jit(r, 0.06) });
      } else {
        parts.push({ p: lab, x: 0, y: 0, a: 0 });
      }
    }
    const art = compose(parts);
    art.credit = meta.credit;
    // the hover card's second line: your own words, else the photo's credit (nothing for your own pictures)
    art.sub = A.subtitle?.trim() || creditLine(meta.credit);
    art.zone = A.zone;
    art.hero = !!A.hero;
    art.tilt = A.hero ? jit(r, 3.5) : jit(r, 7);
    return art;
  }

  // ------------------------------------------------------------------ pieces on the board
  const pieces = []; // back to front
  let zTop = 1000;
  let layout = {}, salts = {};

  function alphaMap(canvas) {
    const k = Math.min(1, 160 / Math.max(canvas.width, canvas.height));
    const c = E.makeCanvas(canvas.width * k, canvas.height * k), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
    return { a, w: c.width, h: c.height };
  }

  function setArt(p, art) {
    p.art = art; p.w = art.w; p.h = art.h;
    p.alpha = p.fixed ? null : alphaMap(art.canvas);
    p.el.replaceChildren(art.canvas);
    p.el.style.width = art.w + 'px'; p.el.style.height = art.h + 'px';
    lit?.setTexture(p.id, art.relief);
    dirty = true;
  }

  /** opts: kind, x, y, angle, z, fixed (decor: no hit-testing, not saved), title, sub, onOpen, onClick, onReveal */
  function addPiece(id, art, opts) {
    const el = document.createElement('div');
    el.className = 'piece' + (opts.fixed ? ' decor' : '');
    layer.appendChild(el);
    const sc = (opts.screen && SCREENS[opts.screen]) || screenOf(opts.kind);
    let saved = opts.fixed ? null : layout[id];
    // a saved spot off its own screen (dragged past the edge of a window before moving between screens existed)
    // would leave it out of sight: forget it, and the piece is packed in again
    if (saved && !(saved.fx >= 0 && saved.fy >= 0 && saved.fx <= 1 && saved.fy <= 1)) { saved = null; delete layout[id]; }
    const at = saved && fromFrac(sc, saved);
    const p = {
      id, el, kind: opts.kind, fixed: !!opts.fixed, item: opts.item || null, zone: opts.zone || null, title: opts.title, sub: opts.sub || '', def: opts.def || null,
      screen: opts.screen || null,
      onOpen: opts.onOpen || null, onClick: opts.onClick || null, onReveal: opts.onReveal || null,
      x: at ? at.x : opts.x, y: at ? at.y : opts.y, angle: saved?.angle ?? opts.angle ?? art.tilt ?? 0,
      z: saved?.z ?? opts.z ?? zTop++, placed: !!saved, lift: 0, liftGoal: 0,
      intro: calm ? 1 : 0, introDelay: opts.delay || 0, swing: 0,
      home: { x: opts.x, y: opts.y, angle: opts.angle ?? art.tilt ?? 0 }, // where "tidy up" puts it back
    };
    if (!opts.fixed) zTop = Math.max(zTop, p.z + 1);
    pieces.push(p);
    setArt(p, art);
    sortPieces();
    return p;
  }

  function removePiece(p) {
    p.el.remove();
    lit?.drop(p.id);
    pieces.splice(pieces.indexOf(p), 1);
    dirty = true;
  }

  function sortPieces() {
    pieces.sort((a, b) => a.z - b.z);
    pieces.forEach((p, i) => { p.el.style.zIndex = i + 1; });
  }

  // positions are saved as fractions of the piece's own screen, so they hold whether the board is one window per
  // monitor or one spanning both, and whatever the monitor's resolution and scaling
  const screenOf = (kind) => (kind === 'news' || kind === 'clock' ? SCREENS.news : SCREENS.apps) || SCREENS.apps || SCREENS.news;
  const screenOfPiece = (p) => (p.screen && SCREENS[p.screen]) || screenOf(p.kind);
  let saveTimer;
  function saveLayout() {
    for (const p of pieces) {
      if (p.fixed || !p.placed) continue;
      const sc = screenOfPiece(p);
      // t: the hand-over this spot came from (moving between screens), so it isn't applied over your later drags
      layout[p.id] = { ...toFrac(sc, p.x, p.y), angle: +p.angle.toFixed(2), z: p.z, t: layout[p.id]?.t };
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      store.set(layoutKey(), layout);
    }, 400);
  }

  // ------------------------------------------------------------------ composition: packing clippings into a spread
  const zones = new Map(); // id -> { def, rect }

  function boxOf(p, x = p.x, y = p.y, k = 0.86) {
    const hw = (p.w * k) / 2, hh = (p.h * k) / 2;
    return { x0: x - hw, y0: y - hh, x1: x + hw, y1: y + hh };
  }
  const inter = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

  /** Find a spot in the zone that overlaps the others as little as possible (a little overlap is the point). */
  function packOne(p, zone, others, r) {
    const Z = zone.rect, pad = 0.05;
    const ix0 = Z.x + Z.w * pad + p.w * 0.35, ix1 = Z.x + Z.w * (1 - pad) - p.w * 0.35;
    const iy0 = Z.y + Z.h * pad + p.h * 0.35, iy1 = Z.y + Z.h * (1 - pad * 0.6) - p.h * 0.35;
    const cx = Z.x + Z.w / 2, cy = Z.y + Z.h / 2;
    let best = null, bestScore = Infinity;
    for (let i = 0; i < 420; i++) {
      const x = ix0 < ix1 ? ix0 + r() * (ix1 - ix0) : cx, y = iy0 < iy1 ? iy0 + r() * (iy1 - iy0) : cy;
      const b = boxOf(p, x, y), area = (b.x1 - b.x0) * (b.y1 - b.y0);
      let s = 0;
      for (const o of others) s += inter(b, boxOf(o)) / area;
      const dx = (x - cx) / Z.w, dy = (y - cy) / Z.h;
      s += p.art.hero ? 0.5 * (dx * dx + dy * dy) : 0.04 * (dx * dx + dy * dy);
      if (s < bestScore) { bestScore = s; best = [x, y]; }
    }
    return best;
  }

  function layoutZone(zoneId) {
    const zone = zones.get(zoneId);
    if (!zone) return;
    const r = rng(hash(zoneId) + 17);
    const mine = pieces.filter((p) => p.kind === 'item' && p.zone === zoneId);
    const fixedOnes = mine.filter((p) => p.placed);
    const todo = mine.filter((p) => !p.placed).sort((a, b) => (b.art.hero - a.art.hero) || (b.w * b.h - a.w * a.h));
    const done = [...fixedOnes];
    for (const p of todo) {
      const [x, y] = packOne(p, zone, done, r);
      p.x = x; p.y = y; done.push(p);
    }
    // heroes sit at the back of their spread, small things on top, like you'd glue them
    const order = mine.slice().sort((a, b) => (b.art.hero - a.art.hero) || (b.w * b.h - a.w * a.h));
    for (const p of order) if (!layout[p.id]) p.z = zTop++;
    sortPieces();
  }

  // ------------------------------------------------------------------ the spreads: sheets and scraps
  /** Crop a source canvas to an aspect ratio, keeping the middle ("cover"). */
  function cover(src, aspect) {
    let w = src.width, h = src.height;
    if (w / h > aspect) w = h * aspect; else h = w / aspect;
    const c = E.makeCanvas(w, h);
    c.getContext('2d').drawImage(src, (src.width - w) / 2, (src.height - h) / 2, w, h, 0, 0, w, h);
    return c;
  }

  /** Fade a backdrop towards plain paper (0 = as printed, 1 = blank), so the clippings on it stand out. */
  function washed(src, amount) {
    if (!(amount > 0)) return src;
    const ctx = src.getContext('2d');
    ctx.save();
    ctx.globalCompositeOperation = 'saturation'; ctx.globalAlpha = Math.min(1, amount * 1.2);
    ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, src.width, src.height);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = amount;
    ctx.fillStyle = ART.palette.cream; ctx.fillRect(0, 0, src.width, src.height);
    ctx.restore();
    return src;
  }

  function paperScrap(color, w, h) {
    // a sheet of coloured stock (the engine adds the paper tooth and fibres)
    const c = E.makeCanvas(w * 2, h * 2), ctx = c.getContext('2d');
    ctx.fillStyle = color; ctx.fillRect(0, 0, c.width, c.height);
    return c;
  }

  // A spread's sheet: its art direction (look, edge, paper, tape, how faded) is art.js's, with your changes from the
  // sheet editor (right-click a sheet) on top, kept as custom['sheet:<zone id>'] like a clipping's.
  const sheetKey = (def) => 'sheet:' + def.id;
  function sheetDefaults(def) {
    const r = rng(hash(def.id));
    const paper = pick(r, ['glued', 'handled']);
    return { look: def.sheetLook, edge: 'torn', paper, tape: r() < 0.5 ? 'corners' : 'top', wash: def.wash ?? ART.sheetWash ?? 0 };
  }
  const sheetA = (def) => ({ ...sheetDefaults(def), ...custom[sheetKey(def)]?.art });
  function sheetPrintOpts(def, A) {
    const base = E.LOOK_PRESETS[A.look] ? E.lookFor(A.look) : null;
    return {
      // a sheet is old paper: at least a little yellowed, and offset stock rather than gloss for the plain look
      look: base ? { base: A.look, age: Math.max(base.age, 0.3), stock: A.look === 'original' ? 'offset' : base.stock } : A.look,
      lookExtra: A.lookTweak,
      edge: A.edge, paper: A.paper, seed: (hash(def.id) % 997) + 1,
      edgeExtra: {
        ...(A.edge === 'torn' ? { rough: 0.55, wobble: 0.3, fibre: 0.7 } : {}), shadow: 0.7,
        tape: A.tape || 'none', tapeKind: 'paper', tapeColor: '#ece2c4', ...A.edgeTweak,
      },
      paperExtra: { wrinkle: 0.35, ...A.paperTweak },
    };
  }
  /** scale < 1 prints it smaller, for the editor's preview */
  async function sheetArt(def, A, pic = null, scale = 1) {
    const rect = zoneRect(def.rect, def.screen), key = sheetKey(def);
    const src = pic ? pic.src : await clipCanvas(custom[key]?.pic ? key : def.sheet);
    if (!src) return null;
    const p = printPiece(washed(cover(src, rect.w / rect.h), A.wash ?? 0), Math.max(rect.w, rect.h) * 1.02 * scale, sheetPrintOpts(def, A));
    return compose([{ p, x: 0, y: 0 }]);
  }
  async function addSheet(def, delay = 0) {
    const art = await sheetArt(def, sheetA(def));
    pieces.filter((p) => p.id === sheetKey(def)).forEach(removePiece);
    if (!art) return;
    const rect = zoneRect(def.rect, def.screen);
    addPiece(sheetKey(def), art, {
      kind: 'sheet', fixed: true, def, x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, angle: def.angle, z: 10 + ART.zones.indexOf(def), delay,
    });
  }

  async function buildZone(def, delay) {
    const rect = zoneRect(def.rect, def.screen);
    const r = rng(hash(def.id));
    const zone = { def, rect };
    zones.set(def.id, zone);
    await addSheet(def, delay);
    // a scrap of coloured paper behind where the hero will go
    if (def.scrap) {
      const sw = rect.w * (0.32 + r() * 0.1), sh = rect.h * (0.34 + r() * 0.1);
      const scrap = printPiece(paperScrap(def.scrap, sw, sh), Math.max(sw, sh), {
        look: { base: 'original', stock: 'offset', grain: 0.25 }, edge: 'torn', paper: 'handled', seed: hash(def.id) % 991 + 3,
        edgeExtra: { rough: 0.7, wobble: 0.5, fibre: 0.8, shadow: 0.4 },
      });
      addPiece('scrap:' + def.id, compose([{ p: scrap, x: 0, y: 0 }]), {
        kind: 'scrap', fixed: true, x: rect.x + rect.w * (0.4 + r() * 0.2), y: rect.y + rect.h * (0.5 + r() * 0.12),
        angle: jit(r, 9), z: 30 + zones.size, delay: delay + 80,
      });
    }
  }

  async function buildAccent(a) {
    const zone = zones.get(a.zone);
    const src = await clipCanvas(a.src);
    if (!zone || !src) return;
    const p = printPiece(src, a.size * S, { look: a.look, edge: 'scissors', paper: 'handled', seed: hash(a.id) % 97 + 1, edgeExtra: { rough: 0.3, wobble: 0.1 } });
    const Z = zone.rect;
    addPiece('accent:' + a.id, compose([{ p, x: 0, y: 0 }]), { kind: 'accent', fixed: true, x: Z.x + Z.w * a.at[0], y: Z.y + Z.h * a.at[1], angle: a.angle, z: 80 });
  }

  // ------------------------------------------------------------------ desktop items
  const isLink = (s) => /^[a-z][\w+.-]*:\/\//i.test(s) || /^mailto:/i.test(s);
  /** an added clipping can only be shown in Explorer if it opens a file or folder */
  const canReveal = (item) => !item.special && (!item.extra || (!!item.fullPath && !isLink(item.fullPath)));
  function launch(item) {
    if (item.extra && !item.fullPath) { toast('it doesn’t open anything yet: right-click it, Edit clipping…'); return Promise.resolve(); }
    if (!bridge) { toast(`(preview) would open ${displayName(item.name)}`); return Promise.resolve(); }
    if (item.extra) return isLink(item.fullPath) ? bridge.openUrl(item.fullPath) : bridge.openPath(item.fullPath);
    if (item.special) return bridge.openPath(item.fullPath);
    const lower = item.name.toLowerCase();
    if (item.isDirectory) return bridge.openFolder(item.fullPath);
    if (lower.endsWith('.lnk')) return bridge.openShortcut(item.fullPath);
    if (lower.endsWith('.url')) return bridge.openPath(item.fullPath);
    return bridge.openFile(item.fullPath);
  }
  function creditLine(c) {
    if (!c) return '';
    if (c.own) return '';
    return `photo: ${c.title}${c.artist ? ' · ' + c.artist : ''}${c.license ? ' · ' + c.license : ''} (Wikimedia Commons)`;
  }

  async function addItemPiece(item, delay) {
    const id = itemId(item), screen = hostOf(id), sc = SCREENS[screen];
    const art = await artForItem(item, salts[id] || 0);
    // on the apps screen it belongs to a spread; moved to the other screen it just sits where you put it
    const zone = screen === 'apps' ? zones.get(art.zone) || zones.values().next().value : null;
    return addPiece(id, art, {
      kind: 'item', item, screen, zone: zone?.def.id, title: displayName(item.name), sub: art.sub,
      x: zone ? zone.rect.x + zone.rect.w / 2 : sc.x + sc.w / 2, y: zone ? zone.rect.y + zone.rect.h / 2 : sc.y + sc.h / 2, delay,
      onOpen: (p) => launch(p.item).catch((err) => { toast(`couldn't open ${p.title}`); log('error', 'launch failed', { path: p.item.fullPath, message: String(err) }); }),
      onReveal: (p) => !canReveal(p.item) ? null
        : bridge ? bridge.revealInExplorer(p.item.fullPath).catch(() => toast('couldn’t show it in Explorer')) : toast('(preview) reveal in Explorer'),
    });
  }

  async function recut(p) {
    salts[p.id] = (salts[p.id] || 0) + 1;
    store.set('salts', salts);
    await refreshItem(p);
  }
  /** print an item again from what's saved; if it moved to another spread, it's packed in there */
  async function refreshItem(p) {
    const art = await artForItem(p.item, salts[p.id] || 0);
    setArt(p, art);
    p.angle = art.tilt; p.sub = art.sub; p.title = displayName(p.item.name);
    p.intro = calm ? 1 : 0.5; p.introDelay = 0; p.t0 = undefined;
    if ((p.screen || 'apps') === 'apps' && art.zone !== p.zone && zones.has(art.zone)) {
      p.zone = art.zone; p.placed = false; delete layout[p.id];
      layoutZone(art.zone);
    }
    saveLayout();
  }

  // ------------------------------------------------------------------ editing a clipping (editor.js)
  const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
  const EDIT_CHOICES = () => ({
    zones: ART.zones.map((z) => [z.id, z.title]),
    looks: [...Object.keys(E.LOOK_PRESETS), 'riso-make', 'riso-out'],
    edges: Object.keys(E.EDGE_PRESETS),
    papers: ['auto', ...Object.keys(E.PAPER_PRESETS)],
    tapes: ['none', 'top', 'corners'],
    labels: ['type', 'colour', 'ransom', 'letters'],
    palette: ART.palette,
    fonts: ART.labelFonts,
    stocks: Object.keys(E.STOCKS),
  });
  /** isNew: a clipping just added from the board menu, which goes away again if you cancel */
  async function editClipping(p, { isNew = false } = {}) {
    if (!window.ClippingEditor || !window.CollageCutter) { toast('the editor didn’t load'); return; }
    const key = keyOf(p.item), extra = p.item.extra ? extras.find((x) => x.id === p.item.extra) : null;
    // the preview of an added clipping follows the name you're typing
    const itemFor = (meta) => (extra && meta ? { ...p.item, name: meta.name?.trim() || 'New clipping' } : p.item);
    setHover(null);
    const from = await sourceOf(p.item, key), kind = kindOf(p.item), kindName = ART.kinds[kind]?.name;
    window.ClippingEditor.open({
      name: displayName(p.item.name),
      extra: extra ? { name: extra.name, target: extra.target } : null,
      A: { paper: 'auto', tape: 'none', label: 'type', ...defaultArt(p.item), ...artFor(key) },
      // what it's printed from now (its icon, its kind's picture, the picture file…): cut it, or replace it
      src: from.src,
      srcRect: from.rect,
      defaultSub: creditLine(from.credit),
      note: {
        icon: 'Printed from its Windows icon. Choose, drop or paste a picture to give it one of its own.',
        kind: `This is the picture all ${kindName} get. Give this one its own here, or right-click → Edit all ${kindName}… to change it for every one.`,
        image: 'This is the picture file itself. Cut it out, or give the clipping another picture (the file isn’t touched).',
      }[from.from],
      choices: EDIT_CHOICES(),
      cutter: window.CollageCutter,
      // BiRefNet (segment.js), made when you cut and released when the editor closes
      segment: window.Segmenter.cut, removeBackground: window.Segmenter.removeBackground, release: window.Segmenter.release,
      toast,
      fetchImage: (url, ua) => N.get(url, { binary: true, headers: { 'User-Agent': ua || BROWSER_UA } }),
      preview: async (A, pic, meta) => (await artForItem(itemFor(meta), salts[p.id] || 0, { A, pic })).canvas,
      // what the engine will actually print with, for the fine-tuning sliders ("auto" paper shows as glued)
      resolve: async (A) => printSettings(itemPrintOpts(A, { paper: 'glued' })),
      save: async (A, pic, meta) => {
        if (extra && meta) {
          extra.name = meta.name?.trim() || 'New clipping'; extra.target = meta.target?.trim() || '';
          Object.assign(p.item, { name: extra.name, fullPath: extra.target });
          await store.set('extras', extras);
        }
        const entry = { ...custom[key], art: A };
        if (pic) {
          await store.set('pic:' + key, pic.src.toDataURL('image/webp', 0.9));
          Object.assign(entry, { pic: true, rect: !!pic.rect });
        }
        custom[key] = entry;
        await store.set('custom', custom);
        srcCache.delete(key);
        await refreshItem(p);
      },
      reset: async () => {
        delete custom[key];
        await store.set('custom', custom);
        await store.set('pic:' + key, null);
        srcCache.delete(key);
        await refreshItem(p);
      },
      onCancel: isNew ? () => removeClipping(p, { quiet: true }) : null,
    });
  }

  /** The same editor for a whole kind (all folders, all pictures…), previewed on the clipping you right-clicked:
   *  how they're printed, and for folders, documents and the like the picture they share. Kept as
   *  custom['kind:<kind>'] (its picture in 'pic:kind:<kind>'); an item you've edited yourself keeps its own. */
  async function editKind(kind, p) {
    if (!window.ClippingEditor || !window.CollageCutter) { toast('the editor didn’t load'); return; }
    const key = kindKey(kind), K = ART.kinds[kind];
    // pictures and programs bring their own picture (the file, the icon), so there's no shared one to change
    const ownPicture = kind === 'image' || kind === 'program';
    const from = await sourceOf(p.item, keyOf(p.item), true);
    const refreshKind = async () => {
      srcCache.delete(key);
      for (const q of pieces.filter((q) => q.kind === 'item' && kindOf(q.item) === kind)) await refreshItem(q);
    };
    setHover(null);
    window.ClippingEditor.open({
      title: 'Edit all ' + K.name, name: `previewed on ${displayName(p.item.name)}`,
      A: { paper: 'auto', tape: 'none', label: 'type', ...defaultArt(p.item) },
      src: ownPicture ? null : from.src, srcRect: from.rect, defaultSub: creditLine(from.credit),
      noPicture: ownPicture,
      note: ownPicture ? `How all ${K.name} are printed; each keeps its own ${kind === 'image' ? 'picture' : 'icon'}.`
        : `The picture and print all ${K.name} share. One you’ve edited yourself keeps its own picture.`,
      choices: EDIT_CHOICES(),
      cutter: window.CollageCutter,
      segment: window.Segmenter.cut, removeBackground: window.Segmenter.removeBackground, release: window.Segmenter.release,
      toast,
      fetchImage: (url, ua) => N.get(url, { binary: true, headers: { 'User-Agent': ua || BROWSER_UA } }),
      preview: async (A, pic) => (await artForItem(p.item, salts[p.id] || 0, { A, pic, skipOwn: true })).canvas,
      resolve: async (A) => printSettings(itemPrintOpts(A, { paper: 'glued' })),
      save: async (A, pic) => {
        const entry = { ...custom[key], art: A };
        if (pic) {
          await store.set('pic:' + key, pic.src.toDataURL('image/webp', 0.9));
          Object.assign(entry, { pic: true, rect: !!pic.rect });
        }
        custom[key] = entry;
        await store.set('custom', custom);
        await refreshKind();
      },
      reset: async () => {
        delete custom[key];
        await store.set('custom', custom);
        await store.set('pic:' + key, null);
        await refreshKind();
      },
    });
  }

  /** the same editor for a spread's backdrop sheet: its picture, print, edge, paper, tape and how faded it is */
  async function editSheet(def) {
    if (!window.ClippingEditor || !window.CollageCutter) { toast('the editor didn’t load'); return; }
    const key = sheetKey(def);
    setHover(null);
    window.ClippingEditor.open({
      kind: 'sheet', name: def.title,
      A: sheetA(def),
      src: await clipCanvas(custom[key]?.pic ? key : def.sheet),
      srcRect: custom[key]?.pic ? !!custom[key].rect : true,
      choices: EDIT_CHOICES(),
      cutter: window.CollageCutter,
      segment: window.Segmenter.cut, removeBackground: window.Segmenter.removeBackground, release: window.Segmenter.release,
      toast,
      fetchImage: (url, ua) => N.get(url, { binary: true, headers: { 'User-Agent': ua || BROWSER_UA } }),
      preview: async (A, pic) => (await sheetArt(def, A, pic, 0.5))?.canvas || E.makeCanvas(1, 1),
      resolve: async (A) => printSettings(sheetPrintOpts(def, A)),
      save: async (A, pic) => {
        const entry = { ...custom[key], art: A };
        if (pic) {
          await store.set('pic:' + key, pic.src.toDataURL('image/webp', 0.9));
          Object.assign(entry, { pic: true, rect: !!pic.rect });
        }
        custom[key] = entry;
        await store.set('custom', custom);
        srcCache.delete(key);
        await addSheet(def);
      },
      reset: async () => {
        delete custom[key];
        await store.set('custom', custom);
        await store.set('pic:' + key, null);
        srcCache.delete(key);
        await addSheet(def);
      },
    });
  }
  async function setSheetTape(def, tape) {
    const key = sheetKey(def);
    custom[key] = { ...custom[key], art: { ...custom[key]?.art, tape } };
    await store.set('custom', custom);
    await addSheet(def);
  }
  /** the spread sheet under the pointer (sheets don't take clicks, so they're found by their box) */
  function sheetAt(x, y) {
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      if (p.kind !== 'sheet') continue;
      const [u, v] = local(p, x, y);
      if (u >= 0.02 && v >= 0.02 && u <= 0.98 && v <= 0.98) return p;
    }
    return null;
  }

  // ------------------------------------------------------------------ adding and removing clippings
  /** Take a clipping off the board: a Desktop item is only hidden (the board menu brings it back; the file is
   *  never touched), one you added is deleted with its picture. */
  async function removeClipping(p, { quiet = false } = {}) {
    if (p.item.extra) {
      const key = keyOf(p.item);
      extras = extras.filter((x) => x.id !== p.item.extra);
      delete custom[key];
      await Promise.all([store.set('extras', extras), store.set('custom', custom), store.set('pic:' + key, null)]);
      srcCache.delete(key);
    } else {
      hidden.push({ id: p.id, name: displayName(p.item.name) });
      await store.set('hidden', hidden);
    }
    delete layout[p.id]; saveLayout();
    removePiece(p);
    if (!quiet) toast(p.item.extra ? `removed ${p.title}` : `took ${p.title} off the board · right-click the board to bring it back`);
  }
  async function unhide(h) {
    hidden = hidden.filter((x) => x.id !== h.id);
    await store.set('hidden', hidden);
    await syncDesktop();
    toast(`${h.name} is back`);
  }
  /** A clipping of your own, glued where you right-clicked; the editor opens on it straight away. */
  async function addClipping(x, y) {
    const A = SCREENS.apps;
    const zone = [...zones.values()].find((z) => x >= z.rect.x && x <= z.rect.x + z.rect.w && y >= z.rect.y && y <= z.rect.y + z.rect.h);
    const entry = { id: Date.now().toString(36), name: 'New clipping', target: '' };
    extras.push(entry);
    custom['extra:' + entry.id] = { art: { zone: zone?.def.id || 'out', look: 'magazine', edge: 'sticker', size: 120 } };
    layout['item:extra:' + entry.id] = { ...toFrac(A, x, y), angle: 0, z: zTop++ };
    await Promise.all([store.set('extras', extras), store.set('custom', custom)]);
    await syncDesktop();
    const p = pieces.find((q) => q.id === 'item:extra:' + entry.id);
    if (p) editClipping(p, { isNew: true });
  }

  // right-click: a strip of paper with what you can do, to a clipping or to the board
  const menu = document.createElement('div');
  menu.id = 'menu'; menu.className = 'ui';
  document.body.appendChild(menu);
  function showMenu(entries, x, y) {
    menu.replaceChildren(...entries.filter(Boolean).map(([text, fn, cls]) => {
      if (!fn) return Object.assign(document.createElement('div'), { className: 'menu-head', textContent: text });
      const b = document.createElement('button');
      b.textContent = text;
      if (cls) b.className = cls;
      b.onclick = () => { hideMenu(); fn(); };
      return b;
    }));
    menu.classList.add('show');
    menu.style.left = Math.min(x, window.innerWidth - menu.offsetWidth - 8) + 'px';
    menu.style.top = Math.min(y, window.innerHeight - menu.offsetHeight - 8) + 'px';
    setHover(null);
  }
  const clippingMenu = (p) => [
    ['Edit clipping…', () => editClipping(p)],
    // items art.js doesn't name are printed by kind; this changes the whole kind
    kindOf(p.item) && !ART.items[keyOf(p.item)] && [`Edit all ${ART.kinds[kindOf(p.item)].name}…`, () => editKind(kindOf(p.item), p)],
    ['✂ Re-cut', () => recut(p)],
    canReveal(p.item) && ['Show in Explorer', () => p.onReveal?.(p)],
    [p.item.extra ? 'Remove clipping' : 'Take off the board', () => removeClipping(p), 'danger'],
  ];
  const boardMenu = (x, y) => {
    const onApps = SCREENS.apps && x >= SCREENS.apps.x && x < SCREENS.apps.x + SCREENS.apps.w;
    const onNews = SCREENS.news && x >= SCREENS.news.x && x < SCREENS.news.x + SCREENS.news.w && y >= SCREENS.news.y && y < SCREENS.news.y + SCREENS.news.h;
    const hiddenW = onNews ? Object.keys(WIDGET_INFO).filter((id) => nrDef(id).off) : [];
    const next = BOARDS[(boardIdx + 1) % BOARDS.length].kind;
    return [
      onApps && ['Add a clipping here…', () => addClipping(x, y)],
      onApps && hidden.length && ['Taken off the board:'],
      ...(onApps ? hidden.map((h) => [`↩ ${h.name}`, () => unhide(h)]) : []),
      hiddenW.length && ['Taken off the board:'],
      ...hiddenW.map((id) => [`↩ ${WIDGET_INFO[id].name}`, () => setWidgetOff(id, false)]),
      [`Change the board (${next})`, () => {
        boardIdx++; store.set('board', boardIdx % BOARDS.length); renderBoardNow(); toast(`board: ${BOARDS[boardIdx % BOARDS.length].kind}`);
      }],
      ['Tidy up', tidyUp],
    ];
  };
  const hideMenu = () => menu.classList.remove('show');
  /** pointer and keys over the menu or an editor belong to them, not to the board */
  const onUi = (e) => e.target instanceof Element && !!e.target.closest('.ui, .modal');
  const modalOpen = () => !!document.querySelector('.modal');

  // ------------------------------------------------------------------ moving clippings between screens
  // In per-monitor mode each screen is its own window, so a clipping dragged off one window's edge onto the other
  // monitor is handed over through the shared storage: away[itemId] = { screen, fx, fy, angle, t } (fractions of
  // that screen; older hand-overs have x/y in 1080p px, read through fracOf). Each window shows the clippings that live on its screens and looks for hand-overs every few
  // seconds. Clippings live on the apps screen unless they've been moved.
  let away = {}, awaySeen = '';
  const hostOf = (id) => (away[id]?.screen && SCREENS[away[id].screen] ? away[id].screen : SCREENS.apps ? 'apps' : 'news');
  const hostedHere = (id) => !!SCREENS[away[id]?.screen || 'apps'];
  /** put a hand-over's position into this window's layout, so the clipping lands where it was dropped */
  function applyAway() {
    for (const [id, a] of Object.entries(away)) {
      if (!SCREENS[a.screen] || layout[id]?.t === a.t) continue;
      const f = fracOf(a, LEGACY_SCREEN[a.screen] || LEGACY_SCREEN.apps);
      layout[id] = { fx: f.fx, fy: f.fy, angle: a.angle || 0, z: zTop++, t: a.t };
    }
  }
  async function checkAway() {
    const now = (await store.get('away')) || {}, s = JSON.stringify(now);
    if (s === awaySeen) return;
    away = now; awaySeen = s;
    applyAway();
    await syncDesktop(); // adds what was handed to this window, drops what was handed away
  }
  /** dropped inside this window but on its other screen (spanning mode): it now lives there */
  function moveToScreen(p) {
    const screen = ['apps', 'news'].find((s) => { const r = SCREENS[s]; return r && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h; });
    if (!screen || screen === (p.screen || 'apps')) return;
    p.screen = screen; p.zone = screen === 'apps' ? p.zone : null;
    const r = SCREENS[screen];
    away[p.id] = { screen, ...toFrac(r, p.x, p.y), angle: +p.angle.toFixed(2), t: Date.now() };
    layout[p.id] = { ...layout[p.id], t: away[p.id].t };
    awaySeen = JSON.stringify(away);
    store.set('away', away);
  }
  /** dropped outside this window: hand it to the window on the monitor under the pointer */
  async function handOver(p, e, d) {
    const sx = e.screenX, sy = e.screenY;
    const m = MONS.find((m) => { const b = m.workArea || m.bounds; return sx >= b.left && sx < b.left + b.width && sy >= b.top && sy < b.top + b.height; });
    if (!m) return false;
    const screen = m.isPrimary ? 'apps' : 'news', b = m.workArea || m.bounds;
    if (SCREENS[screen]) return false; // that screen is in this window after all
    away[p.id] = { screen, ...toFrac({ x: b.left, y: b.top, w: b.width, h: b.height }, sx - d.dx, sy - d.dy), angle: +p.angle.toFixed(2), t: Date.now() };
    awaySeen = JSON.stringify(away);
    await store.set('away', away);
    delete layout[p.id];
    removePiece(p); saveLayout();
    return true;
  }

  /** the Desktop's items that aren't taken off the board, and the clippings you've added */
  async function listItems() {
    let items, paths = [];
    if (bridge) {
      const res = await bridge.listDesktopItems();
      items = res.items; paths = [res.desktopPath, res.publicDesktopPath].filter(Boolean);
      desktopDir = res.desktopPath || desktopDir;
    } else {
      // browser preview: pretend the clippings are the desktop
      items = Object.keys(CLIPS).filter((n) => !/^[~@]/.test(n) && n !== RECYCLE_BIN.name).map((n) => ({ name: n + '.lnk', fullPath: 'C:\\Desktop\\' + n + '.lnk', isDirectory: false }));
    }
    items.push({ ...RECYCLE_BIN });
    const gone = new Set(hidden.map((h) => h.id));
    items = items.filter((it) => !gone.has(itemId(it)));
    for (const x of extras) items.push({ name: x.name, fullPath: x.target, isDirectory: false, extra: x.id });
    return { items: items.filter((it) => hostedHere(itemId(it))), paths };
  }

  let syncing = false, syncAgain = false;
  async function syncDesktop() {
    if (syncing) { syncAgain = true; return; }
    syncing = true;
    try {
      const { items } = await listItems();
      const want = new Map(items.map((it) => [itemId(it), it]));
      for (const p of pieces.filter((p) => p.kind === 'item' && !want.has(p.id))) removePiece(p);
      // a picture file that changed is printed again from its new self
      for (const p of pieces.filter((p) => p.kind === 'item' && want.has(p.id))) {
        const it = want.get(p.id);
        if (kindOf(it) !== 'image' || (it.lastWriteTime === p.item.lastWriteTime && it.size === p.item.size)) continue;
        p.item = it;
        await refreshItem(p);
      }
      // build spread by spread, so the board fills up one page at a time
      const byZone = new Map();
      for (const [id, item] of want) {
        if (pieces.some((p) => p.id === id)) continue;
        const z = (artFor(keyOf(item)) || defaultArt(item)).zone;
        if (!byZone.has(z)) byZone.set(z, []);
        byZone.get(z).push(item);
      }
      const order = [...new Set([...ART.zones.map((z) => z.id).filter((z) => byZone.has(z)), ...byZone.keys()])];
      let d = 0;
      for (const z of order) {
        for (const item of byZone.get(z)) { await addItemPiece(item, d); d += 45; await nextFrame(); }
        layoutZone(z);
      }
    } catch (err) {
      log('error', 'desktop sync failed', { message: String(err) });
      toast('couldn’t read the Desktop');
    } finally {
      syncing = false;
      if (syncAgain) { syncAgain = false; syncDesktop(); }
    }
  }

  // ------------------------------------------------------------------ the newsroom (second screen)
  const NR = ART.newsroom, N = window.Newsroom;
  // art.js's newsroom layout with your widget-editor changes on top (kept in the skin's storage as 'widgets')
  const nrDef = (id) => ({ ...(NR[id] || {}), ...(widgets[id] || {}) });
  const nrRect = (def) => zoneRect(def.rect, 'news');
  /** A widget's print options: its own defaults, with the editor's look/edge/paper/tape and fine-tuning on top
   *  ('auto' keeps what the widget does by itself). */
  const nrOpts = (def, base) => ({
    ...base,
    look: def.look ?? base.look,
    edge: def.edge ?? base.edge,
    paper: def.paper && def.paper !== 'auto' ? def.paper : base.paper,
    lookExtra: { ...base.lookExtra, ...def.lookTweak },
    paperExtra: { ...base.paperExtra, ...def.paperTweak },
    edgeExtra: { tapeKind: 'paper', tapeColor: '#ece2c4', ...base.edgeExtra, ...(def.tape && def.tape !== 'auto' ? { tape: def.tape } : {}), ...def.edgeTweak },
  });
  // every widget is one piece except the news cuttings (news:0, news:1, … all the 'news' widget)
  const widgetIdOf = (p) => (p.id === 'clock' ? 'clock' : p.id.startsWith('news:') ? 'news' : p.id);
  const widgetPieces = (id) => pieces.filter((p) => widgetIdOf(p) === id);
  const removeWidgetPieces = (id) => widgetPieces(id).forEach(removePiece);
  const openUrl = (url) => (bridge ? bridge.openUrl(url).catch(() => toast('couldn’t open the link')) : window.open(url));
  /** print a Newsroom source canvas (drawn at k px per board px at 1080p) at its natural size on this screen */
  const printDrawn = (c, k, opts) => printPiece(c, (Math.max(c.width, c.height) / k) * S, opts);

  /** Put a newsroom piece up, or swap the art of the one already there (it stays where you dragged it). */
  function putUp(id, art, opts) {
    const home = { x: opts.x, y: opts.y, angle: opts.angle };
    const old = pieces.find((p) => p.id === id);
    if (!old) return addPiece(id, art, { kind: 'news', ...opts });
    setArt(old, art);
    Object.assign(old, { title: opts.title, sub: opts.sub || '', onOpen: opts.onOpen || null, home });
    if (!old.placed) Object.assign(old, home);
    return old;
  }

  async function buildCalendar(now = new Date()) {
    const def = nrDef('calendar'), rect = nrRect(def);
    if (def.off) { removeWidgetPieces('calendar'); return; }
    const { art, title, sub } = await calendarArt(def, now);
    putUp('calendar', art, { title, sub, x: rect.x + rect.w / 2, y: rect.y + art.h / 2, angle: def.angle, z: 400 });
  }
  async function calendarArt(def, now = new Date()) {
    const rect = nrRect(def), k = 2;
    const c = N.drawCalendar(now, { w: Math.min((rect.w / S) * 0.94, 470), k });
    const p = printDrawn(c, k, nrOpts(def, {
      look: 'calendar', edge: 'clean', paper: 'fresh', seed: now.getDate(),
      paperExtra: { gloss: 0.1, tooth: 0.6, curl: 0.12, wear: 0.08, wrinkle: 0, crumple: 0 }, edgeExtra: { shadow: 0.55 },
    }));
    return {
      art: compose([{ p, x: 0, y: 0 }]),
      title: now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      sub: `week ${N.isoWeek(now)}`,
    };
  }

  let potd = null, news = [], stock = null;
  async function buildPotd() {
    if (!potd?.src) return;
    const def = nrDef('potd'), rect = nrRect(def);
    if (def.off) { removeWidgetPieces('potd'); return; }
    const { art, title, sub } = await potdArt(def, rect);
    putUp('potd', art, {
      title, sub, x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, angle: def.angle, z: 410, onOpen: () => openUrl(potd.page),
    });
  }
  async function potdArt(def, rect = nrRect(def)) {
    const img = toCanvas(await loadImage(potd.src));
    const aspect = img.width / img.height;
    // the long side of the photo, so the print (border and caption included) sits inside the rect
    const fitW = Math.min(rect.w * 0.9, rect.h * 0.84 * aspect);
    const photo = printPiece(img, aspect >= 1 ? fitW : fitW / aspect, nrOpts(def, {
      look: 'print', edge: 'clean', paper: 'handled', seed: (hash(potd.date) % 997) + 1,
      paperExtra: { gloss: 0.55, tooth: 0.3, crumple: 0.14, wrinkle: 0.35, wear: 0.3 },
      edgeExtra: { border: 12, borderColor: '#f8f5ec', shadow: 0.6, tape: 'corners' },
    }));
    const tag = await makeLabel('PICTURE OF THE DAY', 'red', rng(8), 78);
    const parts = [
      { p: photo, x: 0, y: 0 },
      { p: tag, x: -photo.w / 2 + tag.w / 2 + 14 * S, y: -photo.h / 2 + tag.h * 0.25, a: -0.05 },
    ];
    // the picture's title on a typewritten strip (its option in the widget editor; it's on the hover card anyway)
    if (def.caption) {
      const caption = potd.title.length > 40 ? potd.title.slice(0, 39) + '…' : potd.title;
      const label = await makeLabel(caption, 'type', rng(7), 77);
      parts.push({ p: label, x: photo.w / 2 - label.w / 2 - 18 * S, y: photo.h / 2 - label.h * 0.3, a: 0.025 });
    }
    const art = compose(parts);
    const credit = [potd.artist, potd.license].filter(Boolean).join(' · ');
    return {
      art, title: potd.title,
      sub: `${potd.desc.length > 240 ? potd.desc.slice(0, 239) + '…' : potd.desc}\n${credit ? credit + ' · ' : ''}Wikimedia Commons · click to open`,
    };
  }

  /** The news cuttings laid out in the widget's area (max caps how many are drawn, for the editor's preview). */
  async function newsArts(def, max = Infinity) {
    const area = nrRect(def), k = 2, now = Date.now(), r = rng(hash(news[0]?.link || 'news'));
    // widths of the paper itself; the printed art is wider by the room left for tape and shadow
    const AW = area.w / S, smallW = (AW - 70) / 2, gap = 6 * S;
    const col = [0, 0], out = [];
    for (const [i, st] of news.slice(0, Math.min(def.count, max)).entries()) {
      const lead = i === 0;
      const img = lead && st.img ? await loadImage(st.img).catch(() => null) : null;
      const c = N.drawCutting(st, { w: lead ? AW - 40 : smallW, lead, img, k, now });
      const p = printDrawn(c, k, nrOpts(def, {
        look: 'cutting', edge: 'scissors', paper: pick(r, ['glued', 'glued', 'handled']), seed: (hash(st.link) % 997) + 1,
        paperExtra: { tooth: 0.85, wrinkle: 0.45 },
        // taped up the way you'd stick a cutting to the wall: the lead by its corners, the rest by a strip
        edgeExtra: { rough: 0.25, wobble: 0.12, shadow: 0.45, tape: lead || r() < 0.3 ? 'corners' : 'top', tapeKind: r() < 0.25 ? 'clear' : 'paper' },
      }));
      const art = compose([{ p, x: 0, y: 0 }]);
      // the lead across the top, the rest in two columns underneath, each into the shorter column
      let x, y;
      if (lead) { x = area.x + area.w / 2; y = area.y + art.h / 2; col[0] = col[1] = art.h + gap; }
      else {
        const ci = col[0] <= col[1] ? 0 : 1;
        if (col[ci] + art.h > area.h) continue; // doesn't fit; a shorter story further down might
        x = ci ? area.x + area.w * 0.75 : area.x + area.w * 0.25; y = area.y + col[ci] + art.h / 2;
        col[ci] += art.h + gap;
      }
      out.push({
        art, title: st.title, sub: `BBC News · World${st.time ? ' · ' + new Date(st.time).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : ''} · click to read`,
        x, y, angle: jit(r, lead ? 0.8 : 1.6), z: 420 + i, onOpen: () => openUrl(st.link),
      });
      await nextFrame();
    }
    return out;
  }
  async function buildNews() {
    const def = nrDef('news');
    if (def.off) { removeWidgetPieces('news'); return; }
    const arts = await newsArts(def);
    arts.forEach((a, i) => putUp('news:' + i, a.art, a));
    for (const p of pieces.filter((p) => p.id.startsWith('news:') && +p.id.slice(5) >= arts.length)) removePiece(p);
  }

  let weather = null;
  async function buildWeather() {
    if (!weather?.days?.length || !NR.weather) return;
    const def = nrDef('weather'), rect = nrRect(def);
    if (def.off) { removeWidgetPieces('weather'); return; }
    const { art, title, sub, onOpen } = await weatherArt(def, rect);
    putUp('weather', art, { title, sub, x: rect.x + rect.w / 2, y: rect.y + art.h / 2, angle: def.angle, z: 425, onOpen });
  }
  async function weatherArt(def, rect = nrRect(def)) {
    const k = 2;
    const c = N.drawWeather(weather, { place: def.place, w: Math.min((rect.w / S) * 0.95, 270), k });
    const p = printDrawn(c, k, nrOpts(def, {
      look: 'cutting', edge: 'scissors', paper: 'glued', seed: 73,
      paperExtra: { tooth: 0.85, wrinkle: 0.45 },
      edgeExtra: { rough: 0.25, wobble: 0.12, shadow: 0.45, tape: 'corners' },
    }));
    const art = compose([{ p, x: 0, y: 0 }]), now = weather.now, today = weather.days[0];
    return {
      art,
      title: `${def.place}: ${Math.round(now.t)}°`,
      sub: `today ${Math.round(today.max)}° / ${Math.round(today.min)}° · Open-Meteo · click for the forecast`,
      onOpen: () => openUrl(`https://open-meteo.com/en/docs#latitude=${def.lat}&longitude=${def.lon}`),
    };
  }

  async function buildOtd() {
    if (!potd?.otd?.length || !NR.otd) return;
    const def = nrDef('otd'), rect = nrRect(def);
    if (def.off) { removeWidgetPieces('otd'); return; }
    const { art, title, sub, onOpen } = await otdArt(def, rect);
    putUp('otd', art, { title, sub, x: rect.x + rect.w / 2, y: rect.y + art.h / 2, angle: def.angle, z: 405, onOpen });
  }
  async function otdArt(def, rect = nrRect(def)) {
    const k = 2;
    const c = N.drawOnThisDay(potd.otd.slice(0, def.count || 2), { w: Math.min((rect.w / S) * 0.94, 460), k });
    const p = printDrawn(c, k, nrOpts(def, {
      look: 'cutting', edge: 'scissors', paper: 'handled', seed: 89,
      paperExtra: { tooth: 0.85, wrinkle: 0.45 },
      edgeExtra: { rough: 0.25, wobble: 0.12, shadow: 0.45, tape: 'top' },
    }));
    const art = compose([{ p, x: 0, y: 0 }]);
    return {
      art, title: 'On this day', sub: 'from Wikipedia · click for more',
      onOpen: () => openUrl('https://en.wikipedia.org/wiki/' + new Date().toLocaleDateString('en-GB', { month: 'long', day: 'numeric' }).replace(' ', '_').split('_').reverse().join('_')),
    };
  }

  async function buildStock() {
    if (!stock?.days?.length) return;
    const def = nrDef('stock'), rect = nrRect(def);
    if (def.off) { removeWidgetPieces('stock'); return; }
    const { art, title, sub } = await stockArt(def, rect);
    putUp('stock', art, { title, sub, x: rect.x + rect.w / 2, y: rect.y + art.h / 2, angle: def.angle, z: 430, onOpen: () => openUrl(def.link) });
  }
  async function stockArt(def, rect = nrRect(def)) {
    const k = 2;
    const c = N.drawStock(stock, { name: def.name, w: Math.min((rect.w / S) * 0.95, 290), k });
    const p = printDrawn(c, k, nrOpts(def, {
      look: 'cutting', edge: 'scissors', paper: 'handled', seed: 61,
      edgeExtra: { rough: 0.25, wobble: 0.12, shadow: 0.45, tape: 'top' },
    }));
    const art = compose([{ p, x: 0, y: 0 }]);
    const sign = stock.change >= 0 ? '+' : '−';
    return {
      art,
      title: `${def.name} ${stock.last.toLocaleString('en-US', { maximumFractionDigits: 2 })} (${sign}${Math.abs(stock.pct).toFixed(2)}%)`,
      sub: 'last five trading days · Yahoo Finance · click for more',
    };
  }

  // each feed is cached, so the newsroom is up straight away (and offline) and only refetched when stale
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const FEEDS = {
    // the same Wikipedia feed carries "on this day" (an older cache without it is fetched again)
    potd: { every: 6 * 3600e3, current: (d) => d?.date === dayKey() && !!d.otd, fetch: () => N.fetchPotd(new Date()), build: async (d) => { potd = d; await buildPotd(); await buildOtd(); } },
    weather: { every: 30 * 60e3, fetch: async () => {
      if (nrDef('weather').lat == null) Object.assign(NR.weather, await N.findPlace());
      const { place, lat, lon } = nrDef('weather');
      return { ...await N.fetchWeather(lat, lon), where: { place, lat, lon } };
    }, build: (d) => { if (nrDef('weather').lat == null) Object.assign(NR.weather, d.where); weather = d; return buildWeather(); } },
    news: { every: 20 * 60e3, fetch: () => N.fetchNews(nrDef('news').count), build: (d) => { news = d; return buildNews(); } },
    stock: { every: 15 * 60e3, fetch: () => N.fetchStock(nrDef('stock').symbol), build: (d) => { stock = d; return buildStock(); } },
  };
  const feedShown = new Set();
  async function refreshFeed(name, force = false) {
    const f = FEEDS[name];
    const cached = await store.get('feed:' + name);
    if (cached?.data && !feedShown.has(name) && (!f.current || f.current(cached.data))) {
      await f.build(cached.data).catch((err) => log('warn', `feed ${name}: cached build failed`, { message: String(err) }));
      feedShown.add(name);
    }
    if (!force && cached && Date.now() - cached.at < f.every && (!f.current || f.current(cached.data))) return;
    try {
      const data = await f.fetch();
      if (!data) return;
      store.set('feed:' + name, { at: Date.now(), data });
      await f.build(data);
      feedShown.add(name);
    } catch (err) { log('warn', `feed ${name} failed`, { message: String(err) }); }
  }
  async function buildNewsroom() {
    await N.fontsReady();
    await buildCalendar();
    for (const name of Object.keys(FEEDS)) await refreshFeed(name);
    setInterval(() => { for (const name of Object.keys(FEEDS)) refreshFeed(name); }, 5 * 60e3);
  }
  function newDay(now) {
    buildCalendar(now).catch((err) => log('warn', 'calendar', { message: String(err) }));
    refreshFeed('potd', true);
  }

  // ------------------------------------------------------------------ the postcard clock
  let clockPiece = null, lastMinute = -1, postcard = null, clockDay = '';
  /** the clock's art; `keep` caches the postcard so the per-minute tick doesn't re-print it (the editor's
   *  preview passes keep:false). The print overrides apply to the ransom letters; the postcard keeps its own. */
  async function clockArt(now, def = nrDef('clock'), keep = true) {
    const rect = nrRect(def);
    let post = keep ? postcard : null;
    if (!post && def.sheet) {
      const src = await clipCanvas(def.sheet);
      post = src ? printPiece(cover(src, rect.w / rect.h), Math.max(rect.w, rect.h), {
        look: 'sun-bleached', edge: 'scissors', paper: 'handled', seed: 31, edgeExtra: { rough: 0.25, wobble: 0.1, shadow: 0.6, tape: 'top', tapeKind: 'clear' },
      }) : null;
      if (keep) postcard = post;
    }
    const hh = String(now.getHours()).padStart(2, '0'), mm = String(now.getMinutes()).padStart(2, '0');
    const seed = Math.floor(now.getTime() / 60000) % 100000 + 1;
    const tsrc = await textSource({ text: `${hh}:${mm}`, mode: 'ransom', seed });
    const time = printPiece(tsrc, Math.max(tsrc.width, tsrc.height) * ((rect.h * 0.56) / tsrc.height), nrOpts(def, { look: 'magazine', edge: 'clean', paper: 'glued', seed, edgeExtra: { shadow: 0.45 } }));
    const parts = [];
    if (post) parts.push({ p: post, x: 0, y: 0 });
    const r = rng(seed);
    parts.push({ p: time, x: -rect.w * 0.08, y: -rect.h * 0.05, a: jit(r, 0.05) });
    // the typewritten date strip under it (its option in the widget editor; the calendar shows the date anyway)
    if (def.date) {
      const dtext = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
      const dsrc = await textSource({ text: dtext, mode: 'label', font: 'Courier Prime', color: ART.palette.ink, bg: ART.palette.cream, seed: now.getDate() });
      const date = printPiece(dsrc, Math.max(dsrc.width, dsrc.height) * ((22 * S) / dsrc.height), { look: 'photo', edge: 'scissors', paper: 'glued', seed: now.getDate(), edgeExtra: { rough: 0.3, wobble: 0.06, shadow: 0.35 } });
      parts.push({ p: date, x: -rect.w * 0.08 + jit(r, 10), y: rect.h * 0.27, a: -0.03 });
    }
    const art = compose(parts);
    art.tilt = def.angle;
    return art;
  }
  async function tickClock() {
    const now = new Date();
    const def = nrDef('clock');
    if (def.off) {
      if (clockPiece) { removePiece(clockPiece); clockPiece = null; }
      return;
    }
    if (now.getMinutes() === lastMinute && clockPiece) return;
    lastMinute = now.getMinutes();
    const art = await clockArt(now, def);
    const rect = nrRect(def), title = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (!clockPiece) {
      clockPiece = addPiece('clock', art, { kind: 'clock', title, sub: 're-cut from a new magazine every minute', x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, z: 900 });
    } else {
      clockPiece.home = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, angle: def.angle ?? art.tilt };
      if (!clockPiece.placed) Object.assign(clockPiece, clockPiece.home);
      setArt(clockPiece, art);
      clockPiece.title = title;
      clockPiece.liftGoal = 0.8; setTimeout(() => { clockPiece.liftGoal = hover === clockPiece ? 0.35 : 0; }, 260);
    }
    if (clockDay && clockDay !== now.toDateString()) newDay(now);
    clockDay = now.toDateString();
  }

  // ------------------------------------------------------------------ editing the newsroom widgets
  // right-click a widget → "Edit widget…": the same editor as the clippings, with the widget's own options (the
  // weather's place, the chart's symbol…), where it sits on the board, and how it's printed. Saved as 'widgets'
  // in the skin's storage, on top of ART.newsroom.
  // each widget's own print treatment, which the editor's chips start from
  const WIDGET_PRINT = {
    clock:    { look: 'magazine', edge: 'clean',    paper: 'glued',   tape: 'none' },
    calendar: { look: 'calendar', edge: 'clean',    paper: 'fresh',   tape: 'none' },
    potd:     { look: 'print',    edge: 'clean',    paper: 'handled', tape: 'corners' },
    weather:  { look: 'cutting',  edge: 'scissors', paper: 'glued',   tape: 'corners' },
    otd:      { look: 'cutting',  edge: 'scissors', paper: 'handled', tape: 'top' },
    stock:    { look: 'cutting',  edge: 'scissors', paper: 'handled', tape: 'top' },
    news:     { look: 'cutting',  edge: 'scissors', paper: 'auto',    tape: 'auto' },
  };
  const WIDGET_INFO = {
    clock:    { name: 'the clock', fields: [
      { k: 'sheet', kind: 'check', label: 'on an old postcard', on: '~postcard', off: null },
      { k: 'date', kind: 'check', label: 'date strip under the time' },
    ] },
    calendar: { name: 'the wall calendar', fields: [] },
    potd:     { name: 'picture of the day', fields: [
      { k: 'caption', kind: 'check', label: 'title on a typewritten strip' },
    ] },
    weather:  { name: 'the weather box', fields: [
      { k: 'place', kind: 'text', label: 'Place', hint: 'the name in the masthead' },
      { k: 'lat', kind: 'num', label: 'Latitude', hint: 'the forecast is fetched for these coordinates when you save' },
      { k: 'lon', kind: 'num', label: 'Longitude', hint: 'the forecast is fetched for these coordinates when you save' },
    ] },
    otd:      { name: '"on this day"', fields: [
      { k: 'count', kind: 'slider', label: 'Events', min: 1, max: 3, step: 1 },
    ] },
    stock:    { name: 'the market chart', fields: [
      { k: 'symbol', kind: 'text', label: 'Symbol', hint: 'a Yahoo Finance symbol, like ^GSPC or BTC-USD · fetched when you save' },
      { k: 'name', kind: 'text', label: 'Name', hint: 'what the masthead calls it' },
      { k: 'link', kind: 'text', label: 'Link', hint: 'where a click takes you' },
    ] },
    news:     { name: 'the news cuttings', tilt: false, fields: [
      { k: 'count', kind: 'slider', label: 'Cuttings', min: 1, max: 8, step: 1 },
    ] },
  };
  const WIDGET_FEED = { potd: 'potd', otd: 'potd', weather: 'weather', stock: 'stock', news: 'news' };

  /** The editor's A (posX/posY/scale/angle, print choices, the widget's own fields) as a newsroom def. */
  function widgetDef(id, A) {
    const base = NR[id], w = base.rect[2] * A.scale, h = base.rect[3] * A.scale;
    const def = { rect: [A.posX - w / 2, A.posY - h / 2, w, h], look: A.look, edge: A.edge, paper: A.paper, tape: A.tape };
    if (WIDGET_INFO[id].tilt !== false) def.angle = A.angle;
    for (const k of ['lookTweak', 'paperTweak', 'edgeTweak']) if (A[k]) def[k] = A[k];
    for (const f of WIDGET_INFO[id].fields) {
      const v = A[f.k];
      def[f.k] = f.kind === 'num' ? (Number.isFinite(v) ? v : base[f.k]) : v;
    }
    if (widgets[id]?.off) def.off = true; // a hidden widget stays hidden while it's edited
    return def;
  }
  /** a widget's art as it would look with this def, for the editor's preview (the board isn't touched) */
  async function widgetArt(id, def) {
    if (id === 'clock') return clockArt(new Date(), def, false);
    if (id === 'calendar') return (await calendarArt(def)).art;
    if (id === 'potd') return potd?.src ? (await potdArt(def)).art : null;
    if (id === 'weather') return weather?.days?.length ? (await weatherArt(def)).art : null;
    if (id === 'otd') return potd?.otd?.length ? (await otdArt(def)).art : null;
    if (id === 'stock') return stock?.days?.length ? (await stockArt(def)).art : null;
    if (id === 'news') return news.length ? (await newsArts(def, 1))[0]?.art || null : null;
    return null;
  }
  /** draw a widget again with its saved settings (fetching again where the data might have changed) */
  async function rebuildWidget(id) {
    if (id === 'clock') { postcard = null; lastMinute = -1; await tickClock(); }
    else if (id === 'calendar') await buildCalendar();
    else if (id === 'potd') await buildPotd();
    else if (id === 'otd') await buildOtd();
    else if (id === 'weather') await refreshFeed('weather', true);
    else if (id === 'stock') await refreshFeed('stock', true);
    else if (id === 'news') await refreshFeed('news', true);
  }
  /** a canvas rotated around its middle, so the editor's preview shows the tilt */
  function tilted(c, deg) {
    if (!deg) return c;
    const a = (deg * Math.PI) / 180, co = Math.abs(Math.cos(a)), si = Math.abs(Math.sin(a));
    const out = E.makeCanvas(c.width * co + c.height * si, c.width * si + c.height * co), ctx = out.getContext('2d');
    ctx.translate(out.width / 2, out.height / 2); ctx.rotate(a); ctx.drawImage(c, -c.width / 2, -c.height / 2);
    return out;
  }
  async function setWidgetOff(id, off) {
    const entry = { ...(widgets[id] || {}), off };
    if (!off) delete entry.off;
    if (Object.keys(entry).length) widgets[id] = entry; else delete widgets[id];
    await store.set('widgets', widgets);
    await rebuildWidget(id);
    toast(off ? `took ${WIDGET_INFO[id].name} off the board · right-click the board to bring it back` : `${WIDGET_INFO[id].name} is back`);
  }
  async function editWidget(id) {
    if (!window.ClippingEditor) { toast('the editor didn’t load'); return; }
    const info = WIDGET_INFO[id], base = NR[id], cur = nrDef(id);
    const A = {
      posX: cur.rect[0] + cur.rect[2] / 2, posY: cur.rect[1] + cur.rect[3] / 2,
      scale: cur.rect[2] / base.rect[2], angle: cur.angle ?? 0,
      look: cur.look ?? WIDGET_PRINT[id].look, edge: cur.edge ?? WIDGET_PRINT[id].edge,
      paper: cur.paper ?? WIDGET_PRINT[id].paper, tape: cur.tape ?? WIDGET_PRINT[id].tape,
      lookTweak: cur.lookTweak, paperTweak: cur.paperTweak, edgeTweak: cur.edgeTweak,
    };
    for (const f of info.fields) A[f.k] = cur[f.k];
    setHover(null);
    window.ClippingEditor.open({
      kind: 'widget', name: info.name,
      A, fields: info.fields, place: { tilt: info.tilt !== false },
      choices: {
        ...EDIT_CHOICES(),
        looks: [...Object.keys(ART.looks), ...Object.keys(E.LOOK_PRESETS)],
        tapes: ['auto', 'none', 'top', 'corners'],
      },
      toast,
      preview: async (over) => {
        const art = await widgetArt(id, widgetDef(id, over));
        if (!art) throw new Error('its feed hasn’t arrived yet — it draws itself as soon as the data’s in');
        return tilted(art.canvas, over.angle);
      },
      // what the engine will print with, for the fine-tuning sliders ("auto" paper/tape shows the widget's own)
      resolve: async (over) => printSettings(nrOpts(widgetDef(id, over), WIDGET_PRINT[id])),
      save: async (over) => {
        const def = widgetDef(id, over), moved = String(nrDef(id).rect) !== String(def.rect);
        widgets[id] = def;
        // a new spot means home; a piece that had only been dragged there goes back to it
        if (moved) for (const p of widgetPieces(id)) { p.placed = false; delete layout[p.id]; }
        await store.set('widgets', widgets);
        await rebuildWidget(id);
        saveLayout();
      },
      reset: async () => {
        delete widgets[id];
        await store.set('widgets', widgets);
        await rebuildWidget(id);
      },
    });
  }

  const widgetMenu = (p) => {
    const id = widgetIdOf(p), info = WIDGET_INFO[id];
    if (!info) return [];
    return [
      [`${info.name}:`],
      ['Edit widget…', () => editWidget(id)],
      WIDGET_FEED[id] && ['Fetch fresh', () => refreshFeed(WIDGET_FEED[id], true)],
      p.placed && ['Put it back', () => { p.placed = false; delete layout[p.id]; Object.assign(p, p.home); saveLayout(); dirty = true; }],
      ['Take off the board', () => setWidgetOff(id, true), 'danger'],
    ];
  };

  // ------------------------------------------------------------------ the "re-cut everything" scrap
  async function recutButtonArt() {
    const src = await textSource({ text: '✂ re-cut', mode: 'label', font: 'Courier Prime', color: ART.palette.ink, bg: ART.palette.mustard, seed: 9 });
    const p = printPiece(src, Math.max(src.width, src.height) * ((26 * S) / src.height), { look: 'xerox', edge: 'scissors', paper: 'handled', seed: 9, edgeExtra: { rough: 0.3, wobble: 0.06 } });
    const art = compose([{ p, x: 0, y: 0 }]);
    art.tilt = -4;
    return art;
  }
  async function recutAll() {
    toast('✂ snip snip…');
    for (const p of pieces.filter((p) => p.kind === 'item')) { await recut(p); await nextFrame(); }
  }
  async function tidyUp() {
    layout = {};
    store.set(layoutKey(), layout);
    for (const p of pieces) {
      if (p.kind === 'item') { p.placed = false; p.angle = p.art.tilt; } else if (!p.fixed) { p.placed = false; Object.assign(p, p.home); }
    }
    for (const id of zones.keys()) layoutZone(id);
    dirty = true;
    toast('tidied up');
  }

  // ------------------------------------------------------------------ hit testing + interaction
  function local(p, x, y) {
    const a = (-p.angle * Math.PI) / 180, s = 1 + p.lift * 0.05;
    const dx = x - p.x, dy = y - p.y;
    return [(dx * Math.cos(a) - dy * Math.sin(a)) / (p.w * s) + 0.5, (dx * Math.sin(a) + dy * Math.cos(a)) / (p.h * s) + 0.5];
  }
  function hit(x, y) {
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      if (p.fixed || p.intro < 0.5) continue;
      const [u, v] = local(p, x, y);
      if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
      const m = p.alpha;
      if (m.a[Math.floor(v * m.h) * m.w + Math.floor(u * m.w)] > 110) return p;
    }
    return null;
  }

  let hover = null, drag = null, pointer = null;
  function setHover(p) {
    if (p === hover) return;
    if (hover && hover !== drag?.p) hover.liftGoal = 0;
    hover = p;
    if (hover && !drag) hover.liftGoal = 0.35;
    document.body.classList.toggle('hand', !!hover);
    if (!hover) { tip.classList.remove('show'); return; }
    tip.innerHTML = '';
    const b = document.createElement('b'); b.textContent = hover.title; tip.appendChild(b);
    if (hover.sub) { const s = document.createElement('small'); s.textContent = hover.sub; tip.appendChild(s); }
    tip.classList.add('show');
  }
  function placeTip(x, y) {
    tip.style.left = clamp(x, 170, window.innerWidth - 170) + 'px';
    tip.style.top = Math.max(70, y) + 'px';
  }

  window.addEventListener('pointermove', (e) => {
    pointer = [e.clientX, e.clientY];
    if (drag) {
      const p = drag.p, nx = e.clientX - drag.dx, ny = e.clientY - drag.dy;
      const vx = nx - p.x;
      p.x = nx; p.y = ny;
      // paper held by one corner swings a little as you move it
      p.swing = clamp(p.swing * 0.8 + vx * 0.35, -14, 14);
      if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 4) drag.moved = true;
      tip.classList.remove('show');
      dirty = true;
      return;
    }
    setHover(onUi(e) || modalOpen() || menu.classList.contains('show') ? null : hit(e.clientX, e.clientY));
    placeTip(e.clientX, e.clientY);
  });
  window.addEventListener('pointerdown', (e) => {
    if (onUi(e)) return;
    hideMenu();
    if (e.button !== 0 || modalOpen()) return;
    const p = hit(e.clientX, e.clientY);
    if (!p) return;
    drag = { p, dx: e.clientX - p.x, dy: e.clientY - p.y, sx: e.clientX, sy: e.clientY, moved: false };
    p.z = zTop++; sortPieces();
    p.liftGoal = 1;
    document.body.classList.add('grab');
    try { e.target.setPointerCapture?.(e.pointerId); } catch {}
  });
  window.addEventListener('pointerup', async (e) => {
    if (!drag) return;
    const d = drag, { p, moved } = d;
    drag = null;
    document.body.classList.remove('grab');
    p.angle += p.swing * 0.35; // it settles a little turned, like real paper does
    p.swing = 0;
    p.liftGoal = hit(e.clientX, e.clientY) === p ? 0.35 : 0;
    if (!moved) { open(p); return; }
    p.placed = true;
    if (p.kind === 'item') {
      const outside = e.clientX < 0 || e.clientY < 0 || e.clientX >= W || e.clientY >= H;
      if (outside && (await handOver(p, e, d))) return;
      moveToScreen(p);
      // dropped off every monitor: it settles back on the edge of its own screen
      const r = screenOfPiece(p);
      p.x = clamp(p.x, r.x + 20, r.x + r.w - 20); p.y = clamp(p.y, r.y + 20, r.y + r.h - 20);
      dirty = true;
    }
    saveLayout();
  });
  // a click (a press that didn't drag) opens it; a second click soon after is ignored, so a habitual
  // double-click doesn't launch the app twice
  function open(p) {
    const fn = p.onClick || p.onOpen, now = performance.now();
    if (!fn || now - (p.openedAt || 0) < 900) return;
    p.openedAt = now;
    if (p.onOpen) { p.liftGoal = 1.4; setTimeout(() => { p.liftGoal = hover === p ? 0.35 : 0; }, 180); }
    fn(p);
  }
  window.addEventListener('contextmenu', (e) => {
    if (onUi(e)) return; // text fields keep their own menu
    e.preventDefault();
    hideMenu();
    if (modalOpen()) return;
    const p = hit(e.clientX, e.clientY);
    if (p?.kind === 'item') { showMenu(clippingMenu(p), e.clientX, e.clientY); return; }
    if (p?.kind === 'news' || p?.kind === 'clock') { showMenu(widgetMenu(p), e.clientX, e.clientY); return; }
    if (p) { p.onReveal?.(p); return; }
    if (e.shiftKey) { tidyUp(); return; }
    const sheet = sheetAt(e.clientX, e.clientY);
    const forSheet = sheet ? [
      [`The ${sheet.def.title.toLowerCase()} sheet:`],
      ['Edit this sheet…', () => editSheet(sheet.def)],
      sheetA(sheet.def).tape !== 'none' ? ['Take the tape off', () => setSheetTape(sheet.def, 'none')] : ['Tape it down', () => setSheetTape(sheet.def, 'corners')],
      ['The board:'],
    ] : [];
    showMenu([...forSheet, ...boardMenu(e.clientX, e.clientY)], e.clientX, e.clientY);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideMenu();
    if (modalOpen() || onUi(e)) return;
    if ((e.key === 'r' || e.key === 'R') && hover?.kind === 'item') recut(hover);
  });
  window.addEventListener('pointerleave', () => { pointer = null; });

  // ------------------------------------------------------------------ dropping files onto the board
  // Files dragged in from Explorer (or a picture or a link out of a browser) are copied onto the Desktop and show
  // up as clippings where they were dropped; dropped onto a folder's clipping, they're copied into that folder.
  const DROP_BYTES = 512e6; // bigger than this goes through Explorer (the bytes cross the bridge as base64)
  const IMAGE_EXT = /\.(jpe?g|jfif|png|gif|webp|bmp|avif|svg)(\?|#|$)/i;
  let dropTarget = null;
  const folderAt = (x, y) => { const p = hit(x, y); return p?.kind === 'item' && p.item.isDirectory ? p : null; };
  function markDrop(p) {
    if (p === dropTarget) return;
    if (dropTarget) dropTarget.liftGoal = 0;
    dropTarget = p;
    if (p) p.liftGoal = 1;
  }
  window.addEventListener('dragover', (e) => {
    e.preventDefault(); // or the page would navigate to whatever is dropped
    if (modalOpen()) return;
    e.dataTransfer.dropEffect = 'copy';
    markDrop(folderAt(e.clientX, e.clientY));
  });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) markDrop(null); });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    markDrop(null);
    if (modalOpen() || onUi(e)) return; // the editor takes its own drops
    // what was dropped has to be read now: the DataTransfer is emptied once this handler returns
    const dt = e.dataTransfer, entries = [...dt.items].map((i) => i.kind === 'file' && i.webkitGetAsEntry?.());
    const files = [...dt.files].filter((f, i) => !entries[i]?.isDirectory), folders = entries.filter((x) => x?.isDirectory).length;
    const html = dt.getData('text/html'), img = html && new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.src;
    const url = img || dt.getData('text/uri-list').split('\n').map((l) => l.trim()).find((l) => /^https?:/.test(l)) || '';
    dropOnBoard({ files, folders, url, image: !!img || IMAGE_EXT.test(url) }, e.clientX, e.clientY)
      .catch((err) => { toast('couldn’t copy that in'); log('error', 'drop failed', { message: String(err) }); });
  });
  const base64Of = (blob) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
  const safeName = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  /** a picture or a link out of a browser: the picture is downloaded, a link becomes a .url shortcut */
  async function saveDropped(url, image, dir) {
    const u = new URL(url);
    if (image) {
      const res = await bridge.httpFetch(url, { asBase64: true, maxResponseBytes: 64e6, headers: { 'User-Agent': BROWSER_UA } });
      if (res.status >= 400 || !/^image\//.test(res.contentType || '')) throw new Error(`not a picture (${res.status} ${res.contentType})`);
      const ext = (res.contentType.match(/image\/([\w+]+)/)?.[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      let name = safeName(decodeURIComponent(u.pathname.split('/').pop() || '')).replace(/\.[^.]*$/, '') || 'picture';
      return (await bridge.writeFileBase64(`${dir}\\${name}.${ext}`, res.bodyBase64, { unique: true })).path;
    }
    const text = `[InternetShortcut]\r\nURL=${url}\r\n`;
    return (await bridge.writeFileBase64(`${dir}\\${safeName(u.hostname.replace(/^www\./, '')) || 'link'}.url`, btoa(unescape(encodeURIComponent(text))), { unique: true })).path;
  }
  /** a new Desktop item lands where it was dropped (on whichever screen of this window that is) */
  function placeNew(path, x, y) {
    const id = 'item:' + path, screen = ['apps', 'news'].find((s) => { const r = SCREENS[s]; return r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h; }) || 'apps';
    const sc = SCREENS[screen] || SCREENS.apps || SCREENS.news, spot = { ...toFrac(sc, x, y), angle: +jit(Math.random, 5).toFixed(2) };
    if (screen === 'news' || !SCREENS.apps) {
      away[id] = { screen: SCREENS.news ? 'news' : 'apps', ...spot, t: Date.now() };
      awaySeen = JSON.stringify(away);
      store.set('away', away);
      applyAway();
    } else {
      layout[id] = { ...spot, z: zTop++ };
      store.set(layoutKey(), layout);
    }
  }
  async function dropOnBoard({ files, folders, url, image }, x, y) {
    if (!files.length && !url) { if (folders) toast('folders can’t be dropped in yet, only files: move them in Explorer'); return; }
    const folder = folderAt(x, y);
    if (!bridge) { toast(`(preview) would copy it ${folder ? 'into ' + folder.title : 'onto the Desktop'}`); return; }
    const dir = folder ? folder.item.fullPath : desktopDir;
    if (!dir) { toast('couldn’t find the Desktop'); return; }
    const saved = [];
    for (const f of files) {
      if (f.size > DROP_BYTES) { toast(`${f.name} is too big to drop in: copy it in Explorer`); continue; }
      saved.push(await bridge.writeFileBase64(`${dir}\\${f.name}`, await base64Of(f), { unique: true }).then((r) => r.path));
    }
    if (!files.length) saved.push(await saveDropped(url, image, dir));
    if (!saved.length) return;
    const what = saved.length === 1 ? displayName(saved[0].split('\\').pop()) : `${saved.length} files`;
    if (folder) { toast(`copied ${what} into ${folder.title}`); return; }
    // fanned out a little from the drop point, so several don't land exactly on top of each other
    saved.forEach((path, i) => placeNew(path, x + i * 28 * S, y + i * 22 * S));
    await syncDesktop();
    toast(`${what} on the Desktop${folders ? ' (folders can’t be dropped in yet)' : ''}`);
  }

  // ------------------------------------------------------------------ animation
  const cam = { x: 0, y: 0 };
  // A resting board doesn't change, so after half a second without movement the loop drops to four looks a second
  // (enough to notice a new clock or cutting). Any input brings it straight back to full speed.
  let still = 0, napping = 0;
  function nextLoop(moving) {
    still = moving ? 0 : still + 1;
    if (still < 30) requestAnimationFrame(frame);
    else napping = setTimeout(() => { napping = 0; requestAnimationFrame(frame); }, 250);
  }
  function wake() {
    still = 0;
    if (napping) { clearTimeout(napping); napping = 0; requestAnimationFrame(frame); }
  }
  for (const type of ['pointermove', 'pointerdown', 'pointerup', 'pointerout', 'wheel', 'keydown', 'dragover', 'dragleave', 'drop']) {
    window.addEventListener(type, wake, { capture: true, passive: true });
  }
  function frame(t, once) {
    let moving = dirty;
    dirty = false;
    for (const p of pieces) {
      if (p.intro < 1) {
        p.t0 ??= t + p.introDelay;
        p.intro = clamp(Math.max(p.intro, (t - p.t0) / 420), 0, 1);
        moving = true;
      }
      const dl = p.liftGoal - p.lift;
      if (Math.abs(dl) > 0.002) { p.lift += dl * 0.25; moving = true; } else p.lift = p.liftGoal;
      if (!drag || drag.p !== p) { if (Math.abs(p.swing) > 0.01) { p.swing *= 0.82; moving = true; } else p.swing = 0; }
      const e = 1 - Math.pow(1 - p.intro, 3); // ease out: dropped onto the board
      const s = (1 + p.lift * 0.05) * (1 + (1 - e) * (p.fixed ? 0.06 : 0.25));
      const a = p.angle + p.swing + (1 - e) * (p.fixed ? 2 : 8);
      const ar = (-a * Math.PI) / 180, lift = p.lift;
      const base = p.kind === 'sheet' ? 1.6 : 1;
      const sxo = (2 + 9 * lift) * base, syo = (3.5 + 13 * lift) * base;
      p.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) rotate(${a.toFixed(2)}deg) scale(${s.toFixed(4)}) translate(-50%,-50%)`;
      p.el.style.opacity = e.toFixed(3);
      p.el.style.setProperty('--sx', (sxo * Math.cos(ar) - syo * Math.sin(ar)).toFixed(1) + 'px');
      p.el.style.setProperty('--sy', (sxo * Math.sin(ar) + syo * Math.cos(ar)).toFixed(1) + 'px');
      p.el.style.setProperty('--sb', ((3 + 16 * lift) * base).toFixed(1) + 'px');
      p.el.style.setProperty('--sa', ((0.3 - 0.08 * lift) * (p.kind === 'sheet' ? 1.25 : p.kind === 'item' ? 1.5 : 1)).toFixed(3));
      p.cur = { s, a, o: e };
    }
    if (lit && B.relief) {
      const D = Math.max(B.w, B.h), cx = B.w / 2, cy = B.h / 2;
      const [gx, gy] = pointer ? [cx + (pointer[0] - cx) * 0.9, cy + (pointer[1] - cy) * 0.9]
        : calm ? [cx, cy] : [cx + Math.sin(t / 5200) * D * 0.14, cy + Math.cos(t / 6700) * D * 0.1];
      const dx = gx - cam.x, dy = gy - cam.y;
      if (Math.abs(dx) + Math.abs(dy) > 0.4) { cam.x += dx * 0.1; cam.y += dy * 0.1; moving = true; }
      if (moving) {
        const items = [{ id: 'board', w: B.w, h: B.h, m: [1, 0, 0, 1, cx, cy], opacity: 1 }];
        for (const p of pieces) {
          if (!p.cur) continue;
          const ang = (p.cur.a * Math.PI) / 180, c = Math.cos(ang) * p.cur.s, s = Math.sin(ang) * p.cur.s;
          items.push({ id: p.id, w: p.w, h: p.h, m: [c, s, -s, c, p.x, p.y], opacity: p.cur.o });
        }
        lit.draw({ view: [R, 0, 0, R, 0, 0], board: B, cam, gain: 1.1, items });
      }
    }
    if (!once) nextLoop(moving);
  }

  /** No layout-v5 yet: take layout-v4 (px relative to the screen, saved on the 1080p monitors) as fractions, or
   *  failing that layout-v3 (window coordinates), brought onto this screen. */
  async function migrateLayout() {
    const suffix = SCREENS.apps ? '' : ':news';
    const v4 = await store.get('layout-v4' + suffix);
    if (v4) {
      const ref = LEGACY_SCREEN[SCREENS.apps ? 'apps' : 'news'], out = {};
      for (const [id, v] of Object.entries(v4)) out[id] = fracOf(v, ref);
      log('info', `layout-v4 → v5: ${Object.keys(out).length} spots`);
      return out;
    }
    const px = await migrateLayoutV3(), out = {};
    for (const [id, v] of Object.entries(px)) {
      const isNews = id === 'clock' || id === 'calendar' || id === 'potd' || id === 'stock' || id.startsWith('news:');
      out[id] = fracOf(v, (isNews ? SCREENS.news || SCREENS.apps : SCREENS.apps || SCREENS.news));
    }
    return out;
  }
  /** layout-v3 saved window coordinates; bring each position back onto its own screen (whole screens off) */
  async function migrateLayoutV3() {
    const old = (await store.get('layout-v3' + (SCREENS.apps ? '' : ':news'))) || {}, out = {};
    const isNews = (id) => id === 'clock' || id === 'calendar' || id === 'potd' || id === 'stock' || id.startsWith('news:');
    for (const [id, v] of Object.entries(old)) {
      const sc = isNews(id) ? SCREENS.news || SCREENS.apps : SCREENS.apps || SCREENS.news;
      out[id] = { ...v, x: ((v.x % sc.w) + sc.w) % sc.w, y: clamp(v.y, 0, sc.h) };
    }
    return out;
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    await setupScreens();
    layout = (await store.get(layoutKey())) || (await migrateLayout());
    salts = (await store.get('salts')) || {};
    custom = (await store.get('custom')) || {};
    widgets = (await store.get('widgets')) || {};
    hidden = (await store.get('hidden')) || [];
    extras = (await store.get('extras')) || [];
    boardIdx = +((await store.get('board')) || 0);
    renderBoardNow();
    cam.x = B.w / 2; cam.y = B.h / 2;
    requestAnimationFrame(frame);
    if (lit) setTimeout(() => litCanvas.classList.add('on'), 600);
    await E.ensureFonts({ mode: 'ransom' });
    const A = SCREENS.apps;
    if (A) {
      let d = 0;
      for (const z of ART.zones) { await buildZone(z, d); d += 120; await nextFrame(); }
      for (const a of ART.accents) await buildAccent(a);
    }

    if (SCREENS.news) {
      await tickClock();
      setInterval(() => tickClock().catch((err) => log('warn', 'clock', { message: String(err) })), 5000);
      buildNewsroom().catch((err) => log('error', 'newsroom failed', { message: String(err && err.stack || err) }));
    }
    // clippings: every window shows the ones living on its screens (the newsroom window only those moved there)
    away = (await store.get('away')) || {}; awaySeen = JSON.stringify(away);
    applyAway();
    await syncDesktop();
    setInterval(() => checkAway().catch((err) => log('warn', 'hand-over check failed', { message: String(err) })), 3000);
    if (A) {
      addPiece('recut', await recutButtonArt(), {
        kind: 'button', title: 'Re-cut everything', sub: 'click: every clipping gets cut again · R over one re-cuts just that one · Shift+right-click the board: tidy up',
        x: A.x + A.w - 70 * S, y: A.y + A.h - 26 * S, z: 990, onClick: recutAll,
      });
    }

    if (bridge) {
      const { paths } = await listItems();
      let t;
      bridge.onEvent((ev) => {
        if (ev.type === 'fileSystemChanged') { clearTimeout(t); t = setTimeout(syncDesktop, 600); }
      });
      for (const p of paths) bridge.watch(p).catch((err) => log('warn', 'watch failed', { path: p, message: String(err) }));
    }
  }

  // devtools handle, like Collage Studio's window.collage
  window.cutAndPaste = {
    pieces, zones, recutAll, recut, tidyUp, toast, SCREENS, refreshFeed, editClipping, showMenu, clippingMenu, boardMenu,
    addClipping, removeClipping, editSheet, setSheetTape, sheetAt, editWidget, rebuildWidget, setWidgetOff, nrDef, editKind, kindOf,
    /** draw one frame now with every intro finished (for screenshots while the window isn't painting) */
    settle() { for (const p of pieces) p.intro = 1; dirty = true; frame(performance.now(), true); },
    /** flatten a region of the board and show it full-window (zoomed), for checking print detail; inspect() to close */
    inspect(x, y, w, h) {
      document.getElementById('inspect')?.remove();
      if (w == null) return 'closed';
      const c = E.makeCanvas(w * R, h * R), ctx = c.getContext('2d');
      ctx.scale(R, R); ctx.translate(-x, -y);
      ctx.drawImage(boardCanvas, 0, 0, W, H);
      for (const p of pieces) {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate((p.angle * Math.PI) / 180);
        ctx.shadowColor = 'rgba(28,16,6,.3)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 4;
        ctx.drawImage(p.art.canvas, -p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      }
      c.id = 'inspect';
      c.style.cssText = `position:fixed;left:0;top:0;z-index:99;width:${W}px;height:${(W * h) / w}px`;
      document.body.appendChild(c);
      return 'ok';
    },
  };

  boot().catch((err) => {
    console.error(err);
    log('error', 'boot failed', { message: String(err && err.stack || err) });
    toast('Cut & Paste failed to start: ' + (err.message || err));
  });
})();

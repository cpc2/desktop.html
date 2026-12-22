// Vitrail: lays the roundels out round the sun, has the window drawn (cartoon.js) and moves the light (light.js).
(function () {
  'use strict';
  const canvas = document.getElementById('window'), spots = document.getElementById('spots');
  const light = window.Light(canvas), enamels = new WeakMap();
  const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  let role = 'main', items = [], places = [], sun = null, art = null, drawnAt = '', dpr = 1, running = false, last = 0;
  const now = { lamp: [0, 0, 0], lit: [0, 0, 1, 0], flash: [0, 0, 0], open: 0, day: 1 }, goal = { lamp: [0, 0, 0], place: null, flash: null };

  const measure = Desk.canvas(1).getContext('2d');
  /** A name on one or two lines no wider than `width`. */
  function fold(name, font, width) {
    measure.font = `600 ${font}px "Palatino Linotype", Palatino, Georgia, serif`;
    const fits = (t) => measure.measureText(t).width <= width, lines = [];
    for (const word of name.split(/\s+/)) { const both = lines.length ? `${lines[lines.length - 1]} ${word}` : word; if (lines.length && fits(both)) lines[lines.length - 1] = both; else lines.push(word); }
    const cut = lines.length > 2; if (cut) { lines[1] = `${lines[1]} ${lines[2]}`; lines.length = 2; }
    return lines.map((l) => { if (fits(l)) return l; let t = [...l]; while (t.length > 1 && !fits(`${t.join('')}…`)) t.pop(); return `${t.join('').trimEnd()}…`; });
  }

  /** The largest roundels that all fit on arcs round the sun, above the hills and inside the border. */
  function arrange(list, w, h, scale) {
    const edge = 36 * scale, from = sun.r * 1.36 + 8 * scale;
    for (let r = 78 * scale; r > 12; r -= scale) {
      const font = Math.max(10.5, Math.min(15 * scale, r * 0.31)), label = font * 2.9, gapX = r * 2 + 16 * scale, gapY = r * 2 + label + 5 * scale, placed = [];
      const inside = (x, y) => x - r > edge && x + r < w - edge && y - r > edge && y + r + label * 0.8 < sun.shore - 6 * scale - Math.max(0, Math.abs(x - sun.x) / (w / 2) - 0.4) * 105 * scale;
      const clear = (x, y) => placed.every((p) => Math.abs(p.x - x) >= gapX || Math.abs(p.y - y) >= gapY);
      for (let k = 0; ; k++) {
        const R = from + r + k * gapY;
        if (R > Math.hypot(w / 2, sun.y)) break;
        // walk out from the top of the arc on both sides at once; every other arc starts between two of the last
        for (let a = k % 2 ? Math.asin(Math.min(1, gapX / 2 / R)) : 0; a < 1.95; a += 0.006) {
          const x = sun.x + Math.sin(a) * R, y = sun.y - Math.cos(a) * R, mirror = 2 * sun.x - x;
          if (!inside(x, y) || !clear(x, y) || (a && Math.abs(x - mirror) < gapX - 0.5)) continue;
          placed.push({ a, R, k, x, y }); if (a) placed.push({ a: -a, R, k, x: mirror, y });
        }
      }
      if (placed.length < list.length) continue;
      // too many places: give up the outermost and lowest ones, in pairs so both sides stay alike
      while (placed.length > list.length) {
        const last = Math.max(...placed.map((p) => p.k)), arc = placed.filter((p) => p.k === last), odd = (placed.length - list.length) % 2;
        const middle = placed.filter((p) => !p.a), out = odd && middle.length ? middle[middle.length - 1] : arc.reduce((m, p) => (Math.abs(p.a) > Math.abs(m.a) ? p : m));
        placed.splice(placed.indexOf(out), 1);
        const twin = out.a && !odd ? placed.findIndex((p) => p.k === out.k && Math.abs(p.a + out.a) < 1e-6) : -1; if (twin >= 0 && placed.length > list.length) placed.splice(twin, 1);
      }
      placed.sort((p, q) => p.k - q.k || p.a - q.a);
      return list.map((item, i) => ({ item, ...placed[i], r, font, lines: fold(item.name, font, r * 2.1) }));
    }
    return [];
  }

  function numeral(text) {
    const c = Desk.canvas(256), g = c.getContext('2d'); g.fillStyle = '#2b1608'; g.font = `600 ${text.length > 1 ? 150 : 175}px "Palatino Linotype", Palatino, Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 138);
    return c;
  }

  function build() {
    const w = innerWidth, h = innerHeight, scale = Math.min(w / 1920, h / 1040) || 1, d = Desk.now();
    dpr = Math.min(2, devicePixelRatio || 1);
    sun = role === 'main' ? { x: w / 2, y: h - 318 * scale, r: 128 * scale, shore: h - 142 * scale } : { x: w / 2, y: h * 0.62, r: 218 * scale, shore: h - 128 * scale };
    let list = items;
    if (role !== 'main') { // the second monitor: this week, over a larger sun
      const monday = new Date(d); monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      list = Array.from({ length: 7 }, (_, i) => { const q = new Date(monday); q.setDate(monday.getDate() + i); return { name: DAY[q.getDay()], icon: numeral(String(q.getDate())), number: true, today: q.toDateString() === d.toDateString() }; });
      const r = 72 * scale, R = sun.r * 1.36 + r + 58 * scale;
      places = list.map((item, i) => { const a = ((i - 3) / 3) * 1.38, k = Math.abs(i - 3); return { item, a, R, x: sun.x + Math.sin(a) * (R + k * 62 * scale), y: sun.y - Math.cos(a) * R * 0.98, r, font: 18 * scale, lines: [item.name] }; });
    } else places = arrange(list, w, h, scale);
    for (const p of places) {
      if (p.item.number) p.enamel = { image: p.item.icon, hue: p.item.today ? [196, 30, 40] : [40, 84, 160] };
      else { if (!enamels.has(p.item.icon)) enamels.set(p.item.icon, Cartoon.enamel(p.item.icon)); p.enamel = enamels.get(p.item.icon); }
      p.number = p.item.number; p.today = p.item.today;
    }
    art = Cartoon.draw({ w, h, dpr, scale, hour: d.getHours() + d.getMinutes() / 60, places, sun, day: { week: DAY[d.getDay()], date: `${d.getDate()} ${MONTH[d.getMonth()]}` } });
    drawnAt = stamp(d); now.day = art.light;
    light.size(w, h, dpr); light.upload('glass', art.glass); light.upload('grain', art.grain); light.upload('lead', Cartoon.hands(art.lead, dpr, sun, d));
    art.glass = art.grain = null; // the graphics card has them now

    spots.textContent = '';
    if (role === 'main') for (const p of places) {
      const b = Desk.hotspot(p.item, { enter: () => { goal.place = p; wake(); }, leave: () => { if (goal.place === p) goal.place = null; wake(); }, open: () => { goal.flash = { place: p, t: 0 }; wake(); } });
      Object.assign(b.style, { left: `${p.x - p.width / 2}px`, top: `${p.y - p.r}px`, width: `${p.width}px`, height: `${p.bottom - p.y + p.r}px` });
      spots.append(b);
    }
    goal.place = null;
    wake();
  }

  // the colours move with the sun, so the window is laid out afresh every ten minutes; the hands move every minute
  const stamp = (d) => `${d.getDate()} ${d.getHours()} ${Math.floor(d.getMinutes() / 10)}`;
  function minute() {
    const d = Desk.now();
    if (stamp(d) !== drawnAt) return build();
    light.upload('lead', Cartoon.hands(art.lead, dpr, sun, d)); wake();
  }

  // ---------------------------------------------------------------- movement, only while there is some
  function wake() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    let moving = false;
    const ease = (value, to, rate, close) => { const v = value + (to - value) * (1 - Math.exp(-dt * rate)); if (Math.abs(to - v) < close) return to; moving = true; return v; };
    for (let i = 0; i < 2; i++) now.lamp[i] = ease(now.lamp[i], goal.lamp[i], 9, 0.5);
    now.lamp[2] = ease(now.lamp[2], goal.lamp[2], 5, 0.01);
    if (goal.place) { const p = goal.place; if (now.lit[0] !== p.x || now.lit[1] !== p.y) { now.lit = [p.x, p.y, p.r, 0.12]; } }
    now.lit[3] = ease(now.lit[3], goal.place ? 1 : 0, goal.place ? 11 : 6, 0.01);
    if (now.open < 1) { now.open = Desk.still ? 1 : Math.min(1, now.open + dt / 1.9); moving = true; }
    if (goal.flash) { // a beam runs out from the sun to what was opened
      const f = goal.flash, p = f.place; f.t += dt; const k = f.t / 0.62;
      now.flash = k < 1 ? [Math.atan2(p.y - sun.y, p.x - sun.x), p.R * (0.15 + 0.95 * (1 - (1 - k) ** 2)), Math.sin(Math.PI * Math.min(1, k * 1.05)) ** 0.7] : [0, 0, 0];
      if (k >= 1) goal.flash = null; moving = true;
    }
    light.draw({ ...now, open: 1 - (1 - now.open) ** 2, sun: [sun.x, sun.y, sun.r] });
    if (moving) requestAnimationFrame(frame); else running = false;
  }

  addEventListener('pointermove', (e) => { if (!goal.lamp[2] && now.lamp[2] < 0.02) { now.lamp[0] = e.clientX; now.lamp[1] = e.clientY; } goal.lamp = [e.clientX, e.clientY, 1]; wake(); });
  document.documentElement.addEventListener('pointerleave', () => { goal.lamp[2] = 0; wake(); });
  canvas.addEventListener('contextmenu', (e) => Desk.openMenu(e.clientX, e.clientY, [['Settings', Desk.settings]]));
  window.Vitrail = { build, minute, state: () => ({ running, items: places.length, r: places[0]?.r }) };

  (async () => {
    if (!light) { document.body.textContent = 'Vitrail needs WebGL 2, which this PC\'s graphics driver does not offer.'; document.body.style.cssText = 'color:#d8d2c0;font:20px Georgia,serif;display:grid;place-items:center'; return; }
    role = await Desk.role();
    items = role === 'main' ? await Desk.readItems() : [];
    build();
    light.restored(build);
    Desk.everyMinute(minute);
    Desk.resized(build);
    if (role === 'main') Desk.watch((list) => { items = list; build(); });
  })();
})();

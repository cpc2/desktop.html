// Sampler: the Desktop as cross-stitch on linen.
//
// Everything is counted in stitches. `plan()` lays the cloth out and returns pieces, each a list of stitches
// { x, y, colour }; `sew()` works them onto one canvas. After that nothing runs until the minute changes, the
// Desktop changes or the pointer moves onto something.
(function () {
  'use strict';
  const { KEY, THREADS } = Pattern;
  const cloth = document.getElementById('cloth'), hoop = document.getElementById('hoop'), spots = document.getElementById('spots');
  const g = cloth.getContext('2d');
  const CLOTHS = {
    linen: { name: 'Natural linen', weave: [214, 201, 173], ink: '#4a3324', light: false },
    white: { name: 'Bleached cotton', weave: [236, 231, 218], ink: '#4a3324', light: false },
    indigo: { name: 'Indigo cloth', weave: [38, 50, 78], ink: '#eadfc6', light: true },
    moss: { name: 'Moss wool', weave: [72, 82, 58], ink: '#efe6cb', light: true },
  };
  let dye = 'linen', role = 'main', items = [], linen, dpr = 1, unit = 5, small = 2, W = 0, H = 0, ox = 0, oy = 0, digits = null, run = 0, lit = null;

  // ---------------------------------------------------------------- cloth and thread
  function weave() {
    const [r, gr, b] = CLOTHS[dye].weave, w = cloth.width, h = cloth.height, step = (unit * dpr) / 2, rnd = Desk.random(7);
    const out = Desk.canvas(w, h), o = out.getContext('2d'), im = o.createImageData(w, h), d = im.data;
    // every thread has its own thickness and shade, and wanders in both along its length
    const line = (n) => Array.from({ length: n + 2 }, () => ({ shade: (rnd() - 0.5) * 15 + (rnd() < 0.035 ? -15 : 0), phase: rnd() * 9, len: 40 + rnd() * 160 }));
    const cols = line(Math.ceil(w / step)), rows = line(Math.ceil(h / step));
    const profile = new Float32Array(64); for (let i = 0; i < 64; i++) profile[i] = Math.sin(((i + 0.5) / 64) * Math.PI);
    for (let y = 0; y < h; y++) {
      const v = y / step, j = v | 0, fv = profile[((v - j) * 64) | 0], row = rows[j];
      for (let x = 0; x < w; x++) {
        const u = x / step, i = u | 0, fu = profile[((u - i) * 64) | 0], col = cols[i], over = (i + j) & 1;
        const across = over ? fv : fu, along = over ? fu : fv, t = over ? row : col;
        const slub = Math.sin((over ? x : y) / t.len + t.phase) * 5;
        const hole = fu < 0.42 && fv < 0.42 ? -34 : 0;
        const s = -30 + across * 27 + along * 13 + t.shade + slub + hole + ((x * 7919 + y * 104729) % 7) - 3;
        const k = (y * w + x) * 4;
        d[k] = r + s; d[k + 1] = gr + s; d[k + 2] = b + s * 0.92; d[k + 3] = 255;
      }
    }
    o.putImageData(im, 0, 0);
    // window light from the upper left, and the folds it was stored in
    const wash = o.createLinearGradient(0, 0, w, h);
    wash.addColorStop(0, 'rgba(255,246,222,.20)'); wash.addColorStop(0.45, 'rgba(255,246,222,0)'); wash.addColorStop(1, 'rgba(38,22,8,.24)');
    o.fillStyle = wash; o.fillRect(0, 0, w, h);
    const fold = (at, vertical) => {
      const size = 26 * dpr, f = vertical ? o.createLinearGradient(at - size, 0, at + size, 0) : o.createLinearGradient(0, at - size, 0, at + size);
      f.addColorStop(0, 'rgba(40,24,8,0)'); f.addColorStop(0.42, 'rgba(40,24,8,.075)'); f.addColorStop(0.5, 'rgba(40,24,8,.02)');
      f.addColorStop(0.56, 'rgba(255,250,235,.12)'); f.addColorStop(1, 'rgba(255,250,235,0)');
      o.fillStyle = f; vertical ? o.fillRect(at - size, 0, size * 2, h) : o.fillRect(0, at - size, w, size * 2);
    };
    fold(w / 3, true); fold((w * 2) / 3, true); fold(h / 2, false);
    return out;
  }

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (c, k) => `rgb(${c.map((v) => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k))).join()})`;
  const sprites = new Map();

  /** One cross: two strands of floss, the upper one catching the light. Four slightly different hands. */
  function cross(colour) {
    let set = sprites.get(colour);
    if (set) return set;
    const c = rgb(colour), size = unit * dpr, pad = Math.ceil(size * 0.3), n = Math.ceil(size + pad * 2), rnd = Desk.random(Desk.hash(colour));
    set = [0, 1, 2, 3].map(() => {
      const s = Desk.canvas(n), o = s.getContext('2d'), a = pad + size * 0.1, z = pad + size * 0.9, j = () => (rnd() - 0.5) * size * 0.1;
      const strand = (x0, y0, x1, y1, tone) => {
        const l = (width, style, dx = 0, dy = 0) => { o.lineWidth = width; o.strokeStyle = style; o.beginPath(); o.moveTo(x0 + dx, y0 + dy); o.lineTo(x1 + dx, y1 + dy); o.stroke(); };
        l(size * 0.5, 'rgba(30,16,4,.34)', size * 0.07, size * 0.13);
        l(size * 0.45, mix(c, tone - 0.16));
        l(size * 0.27, mix(c, tone + 0.05), -size * 0.02, -size * 0.04);
        l(size * 0.09, mix(c, tone + 0.3), -size * 0.05, -size * 0.09);
      };
      o.lineCap = 'round';
      strand(a + j(), a + j(), z + j(), z + j(), -0.13);
      strand(a + j(), z + j(), z + j(), a + j(), 0.02);
      return s;
    });
    set.pad = pad;
    sprites.set(colour, set);
    return set;
  }

  function stitch(s) {
    if (s.small) { // petit point: one thread of the cloth instead of two
      const p = small * dpr, x = Math.round((ox + s.x) * dpr), y = Math.round((oy + s.y) * dpr);
      g.fillStyle = 'rgba(30,16,4,.25)'; g.fillRect(x + dpr * 0.5, y + dpr * 0.6, p, p);
      g.fillStyle = s.colour; g.fillRect(x, y, p, p);
      g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(x, y, p, Math.max(1, p * 0.35));
      return;
    }
    const set = cross(s.colour);
    g.drawImage(set[(s.x * 7 + s.y * 13) & 3], (ox + s.x * unit) * dpr - set.pad, (oy + s.y * unit) * dpr - set.pad);
  }

  /** Takes a stitch out again: the bare linen, and a faint trace of the needle. */
  function unpick(s) {
    const x = Math.floor((ox + s.x * unit) * dpr) - dpr, y = Math.floor((oy + s.y * unit) * dpr) - dpr, n = Math.ceil((unit + 2) * dpr);
    g.drawImage(linen, x, y, n, n, x, y, n, n);
  }

  // ---------------------------------------------------------------- charts: turning things into stitches
  const lab = (c) => { // OKLab, where distance means difference
    const [r, gr, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const l = Math.cbrt(0.4122 * r + 0.5363 * gr + 0.0815 * b), m = Math.cbrt(0.2119 * r + 0.6807 * gr + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * gr + 0.63 * b);
    return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
  };
  const threadLab = THREADS.map((t) => lab(rgb(t)));
  const nearest = (c) => {
    const [l, a, b] = lab(c); let best = 0, d = 9;
    threadLab.forEach((t, i) => { const e = (t[0] - l) ** 2 + 1.6 * ((t[1] - a) ** 2 + (t[2] - b) ** 2); if (e < d) { d = e; best = i; } });
    return THREADS[best];
  };

  function chart(icon, n) {
    const c = Desk.canvas(n), o = c.getContext('2d', { willReadFrequently: true });
    // halving first keeps thin parts from falling between the stitches
    let src = icon; while (src.width / 2 >= n * 1.5) { const half = Desk.canvas(src.width / 2), q = half.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(src, 0, 0, half.width, half.width); src = half; }
    o.imageSmoothingQuality = 'high'; o.drawImage(src, 0, 0, n, n);
    const d = o.getImageData(0, 0, n, n).data, out = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const k = (y * n + x) * 4;
      if (d[k + 3] > 110) out.push({ x, y, colour: nearest([d[k], d[k + 1], d[k + 2]]) });
    }
    return out;
  }

  /** Large letters, counted out from a serif face. */
  function letters(text, size, colour, font = 'bold {}px Georgia, serif', cut = 118) {
    const c = Desk.canvas(size * text.length * 1.2 + 8, size * 1.6), o = c.getContext('2d', { willReadFrequently: true });
    o.font = font.replace('{}', size); o.textBaseline = 'alphabetic'; o.fillText(text, 2, Math.round(size * 1.2));
    const d = o.getImageData(0, 0, c.width, c.height).data, raw = [];
    let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > cut) { raw.push([x, y]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { w: Math.max(0, x1 - x0 + 1), h: Math.max(0, y1 - y0 + 1), list: raw.map(([x, y]) => ({ x: x - x0, y: y - y0, colour })) };
  }

  const at = (list, x, y) => list.map((s) => ({ ...s, x: s.x + Math.round(x), y: s.y + Math.round(y) }));

  function spot(name, cx, cy, swap = {}) {
    const rows = Pattern.rows(name), w = rows[0].length, out = [];
    rows.forEach((r, y) => [...r].forEach((c, x) => c !== '.' && out.push({ x, y, colour: KEY[swap[c] || c] })));
    return at(out, cx - w / 2, cy - rows.length / 2);
  }

  /** A sheet of counted paper: later marks cover earlier ones. */
  function paper() {
    const m = new Map();
    const put = (x, y, c) => m.set(`${Math.round(x)},${Math.round(y)}`, { x: Math.round(x), y: Math.round(y), colour: KEY[c] || c });
    return {
      put, box(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, typeof c === 'function' ? c(i, j) : c); },
      disc(x, y, r, c) { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r + r * 0.6) put(x + i, y + j, typeof c === 'function' ? c(i, j) : c); },
      add(list) { for (const s of list) m.set(`${s.x},${s.y}`, s); }, list: () => [...m.values()],
    };
  }

  // ---------------------------------------------------------------- the design
  const light = () => CLOTHS[dye].light;
  const swap = () => (light() ? { b: 's', B: 'b', g: 'G', G: 'l', k: 'w', n: 't', v: 'V' } : {});

  /** Vine and flowers along the hem, the same on all four sides, turning at a rose in each corner. */
  function border() {
    const p = paper(), sw = swap(), c = (k) => sw[k] || k, depth = 4;
    const side = (length, map) => {
      const n = Math.max(2, Math.round(length / 24)) * 2, period = length / n;
      for (let i = 0; i <= length; i++) {
        const phase = (i / period) % 2, y = Math.round((phase < 1 ? phase : 2 - phase) * 4) - 2;
        map(i, y, c('g')); if (i % 3 === 0) map(i, y + (phase < 1 ? -1 : 1), c('G'));
      }
      for (let k = 0; k < n; k++) {
        const x = Math.round((k + 0.5) * period), up = k % 2 ? 1 : -1, kind = k % 4;
        const cy = up * 2;
        if (kind < 2) for (const [dx, dy, q] of [[0, 0, 'Y'], [1, 0, 'r'], [-1, 0, 'r'], [0, 1, 'r'], [0, -1, 'r'], [1, 1, 'R'], [-1, -1, 'R'], [1, -1, 'R'], [-1, 1, 'R'], [2, 0, 'p'], [-2, 0, 'p'], [0, 2, 'p'], [0, -2, 'p']]) map(x + dx, cy + dy, c(q));
        else for (const [dx, dy, q] of [[0, 0, 'B'], [0, -up, 'b'], [1, 0, 'b'], [-1, 0, 'b'], [0, up, 'b'], [0, -2 * up, 'g'], [1, -2 * up, 'G'], [-1, -2 * up, 'G']]) map(x + dx, cy + dy, c(q));
      }
    };
    const m = depth + 5; // the corner roses sit between the runs
    side(W - 2 * m - 1, (i, y, q) => { p.put(m + i, depth + y, q); p.put(m + i, H - 1 - depth - y, q); });
    side(H - 2 * m - 1, (i, y, q) => { p.put(depth + y, m + i, q); p.put(W - 1 - depth - y, m + i, q); });
    for (const [x, y] of [[depth, depth], [W - 1 - depth, depth], [depth, H - 1 - depth], [W - 1 - depth, H - 1 - depth]]) {
      p.disc(x, y, 4, (i, j) => { const r = Math.hypot(i, j); return r < 1.2 ? 'Y' : r < 2.4 ? c('r') : r < 3.4 ? 'R' : (i * j) ? 'p' : c('g'); });
    }
    // two rules inside the vine
    for (let x = 9; x < W - 9; x++) if ((x - 9) % 4 < 3) { p.put(x, 9, c('b')); p.put(x, H - 10, c('b')); }
    for (let y = 9; y < H - 9; y++) if ((y - 9) % 4 < 3) { p.put(9, y, c('b')); p.put(W - 10, y, c('b')); }
    return p.list();
  }

  /** The house, its orchard and its sky, on `w` stitches with the ground at `base`. */
  function homestead(cx, base, w, tall, hour, month) {
    const p = paper(), evening = month > 9 || month < 2 ? 18 : month > 3 && month < 9 ? 21 : 20, night = hour < 7 || hour >= evening, dusk = night || hour >= evening - 1, sw = swap(), c = (k) => sw[k] || k, half = Math.floor(w / 2), rnd = Desk.random(11);
    const winter = month === 11 || month < 2, autumn = month >= 8 && month < 11, spring = month >= 2 && month < 5;
    // ground: rows of grass, or snow
    for (let y = 0; y < 5; y++) for (let x = -half; x <= half; x++) p.put(cx + x, base + y, winter ? ((x + y * 2) % 7 ? 'w' : 's') : (x * 3 + y * 5) % 7 < 2 ? 'l' : y < 2 ? 'G' : 'g');
    for (let i = 0; i < 5; i++) for (let x = -2 - i; x <= 2 + i; x++) p.put(cx + x, base + i, (x + i) % 3 ? 't' : 'N'); // path
    // house
    const hw = 15, wall = 17, top = base - wall;
    p.box(cx - hw, top, hw * 2 + 1, wall, (i, j) => (j % 4 === 3 ? 'r' : (i + (Math.floor(j / 4) % 2) * 3) % 6 === 5 ? 'r' : 'R'));
    for (let j = 0; j <= 12; j++) for (let x = -hw - 3 + j; x <= hw + 3 - j; x++) p.put(cx + x, top - 1 - j, winter && j > 3 + ((x * x) % 3) ? 'w' : (x + (j % 2) * 2) % 4 === 0 ? 'k' : 'q');
    p.box(cx + 7, top - 15, 4, 9, (i, j) => (j === 0 ? 'n' : (i + j) % 3 ? 'r' : 'R'));
    if (winter || dusk) for (let i = 0; i < 16; i++) p.put(cx + 9 + Math.round(Math.sin(i / 2.4) * 2 + i * 0.35), top - 17 - i, i % 2 ? 'e' : light() ? 's' : 'q');
    for (const [x, y] of [[-12, 4], [6, 4], [-12, 11], [6, 11]]) {
      p.box(cx + x, top + y - 1, 7, 6, 'w');
      p.box(cx + x + 1, top + y, 5, 4, (i, j) => (i === 2 ? 'w' : dusk ? (j ? 'Y' : 'y') : j ? 'B' : 'b'));
    }
    p.box(cx - 3, base - 10, 7, 10, 'w'); p.box(cx - 2, base - 9, 5, 9, (i) => (i % 2 ? 'g' : 'G')); p.put(cx + 1, base - 5, 'y');
    p.disc(cx, top - 6, 2, dusk ? 'Y' : 'b'); p.put(cx, top - 6, 'w');
    // trees, in whatever they wear this month
    const crown = autumn ? ['o', 'R', 'y'] : spring ? ['P', 'p', 'w'] : ['G', 'g', 'l'];
    for (const s of [-1, 1]) {
      const tx = cx + s * (half - (winter ? 14 : 12));
      p.box(tx - 1, base - 13, 3, 13, (i) => (i ? 'n' : 'N'));
      if (winter) { // bare, with snow along the boughs
        const bough = (x, y, a, l, w) => {
          for (let i = 0; i <= l; i++) { const px = x + Math.cos(a) * i, py = y + Math.sin(a) * i; for (let k = 0; k < w; k++) p.put(px + k, py, 'n'); if (Math.abs(Math.cos(a)) > 0.35) p.put(px, py - 1, 'w'); }
          if (l > 2) for (const t of [-0.55, 0.5]) bough(x + Math.cos(a) * l, y + Math.sin(a) * l, a + t + (rnd() - 0.5) * 0.3, l * 0.66, 1);
        };
        bough(tx, base - 13, -Math.PI / 2, 5, 2); bough(tx, base - 13, -2.5, 5, 1); bough(tx, base - 13, -0.65, 5, 1);
      } else p.disc(tx, base - 20, 9, (i, j) => { const n = rnd(); return !winter && !spring && n > 0.93 ? 'r' : n > 0.72 ? crown[2] : i + j > 4 ? c(crown[1]) : crown[0]; });
      const fx = cx + s * (hw + 7); // a small fir by the wall
      for (let j = 0; j < 14; j++) { const r = Math.floor((j % 5) * 0.8 + j / 4); for (let x = -r; x <= r; x++) p.put(fx + x, base - 16 + j, winter && x + r < 2 ? 'w' : (x + j) % 3 ? c('g') : 'G'); }
      p.box(fx, base - 2, 1, 2, 'n');
    }
    // sky
    const sky = Math.max(34, tall - 9);
    if (night) {
      p.disc(cx - half + 14, base - sky, 5, 'Y'); const cut = paper(); cut.disc(cx - half + 17, base - sky - 2, 5, 'k');
      const gone = new Set(cut.list().map((s) => `${s.x},${s.y}`));
      const moon = p.list().filter((s) => !(gone.has(`${s.x},${s.y}`) && s.y < base - sky + 8));
      const q = paper(); q.add(moon);
      for (let i = 0; i < 11; i++) { const x = cx - half + 6 + Math.floor(rnd() * (w - 12)), y = base - sky - 6 + Math.floor(rnd() * 13); if (!q.list().some((s) => Math.abs(s.x - x) < 3 && Math.abs(s.y - y) < 3)) { q.put(x, y, 'Y'); if (i % 3 === 0) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) q.put(x + a, y + b, 'y'); } }
      p.add(q.list());
      return q.list();
    }
    p.disc(cx - half + 14, base - sky, 4, 'y');
    for (let a = 0; a < 12; a++) for (const r of a % 2 ? [6, 7] : [6, 7, 8]) p.put(cx - half + 14 + Math.cos((a * Math.PI) / 6) * r, base - sky + Math.sin((a * Math.PI) / 6) * r, a % 2 ? 'o' : 'y');
    for (const [x, y] of [[half - 26, sky + 3], [half - 18, sky - 1], [half - 9, sky + 4]]) for (const [a, b] of [[-2, -1], [-1, 0], [0, 1], [1, 0], [2, -1]]) p.put(cx + x + a, base - y + b, c('b'));
    return p.list();
  }

  /** The alphabet every sampler has, or as much of it as there is cloth for. */
  function alphabet(cx, y, wide, room, size) {
    const pitch = Math.round(size * 0.93), n = Math.min(4, Math.floor((room + 2) / pitch));
    if (n < 1) return [];
    const lines = [['ABC'], ['ABCDEF', 'UVWXYZ'], ['ABCDEFGHI', 'JKLMNOPQR', 'STUVWXYZ&'], ['ABCDEFG', 'HIJKLMN', 'OPQRSTU', 'VWXYZ&']][n - 1];
    const colours = light() ? ['Y', 'P', 's', 'l'] : ['b', 'r', 'g', 'v'], pad = Math.max(0, Math.floor((room - n * pitch) / (n + 1)));
    const rows = lines.map((line, i) => [...line].map((ch) => letters(ch, size, KEY[colours[i]]))), width = (l) => l.reduce((w, q) => w + q.w, 0);
    if (rows.some((l) => width(l) + l.length - 1 > wide)) return n > 1 ? alphabet(cx, y, wide, (n - 1) * pitch, size) : [];
    return rows.map((l, i) => {
      const gap = Math.min(6, Math.floor((wide - width(l)) / Math.max(1, l.length - 1))), yy = y + pad + i * (pitch + pad);
      let x = Math.round(cx - (width(l) + gap * (l.length - 1)) / 2);
      return l.flatMap((q) => { const out = at(q.list, x, yy); x += q.w + gap; return out; });
    });
  }

  function rule(cx, y, w, kind = 0) {
    const p = paper(), half = Math.floor(w / 2), sw = swap(), c = (k) => sw[k] || k;
    for (let x = -half; x <= half; x++) {
      const m = Math.abs(x) % 8;
      if (kind) { if (m < 4) p.put(cx + x, y + 1, c('r')); else p.put(cx + x, y + (m === 6 ? 0 : 1), m === 6 ? c('b') : 'y'); if (m === 6) p.put(cx + x, y + 2, c('b')); } else {
        p.put(cx + x, y + (m < 4 ? m : 8 - m) - 0, c('g')); if (m === 0) p.put(cx + x, y + 2, 'r'); if (m === 4) p.put(cx + x, y + 1, 'y');
      }
    }
    return p.list();
  }

  const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const centred = (l, cx, y) => at(l.list, cx - l.w / 2, y);

  function time(cx, y, size) {
    const d = Desk.now(), text = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, colour = KEY[light() ? 'Y' : 'r'];
    const parts = [...text].map((ch) => letters(ch, size, colour, 'bold {}px "Palatino Linotype", Georgia, serif', 105));
    const height = Math.max(...parts.filter((_, i) => text[i] !== ':').map((p) => p.h));
    let x = Math.round(cx - parts.reduce((w, p) => w + p.w + 2, -2) / 2);
    return parts.flatMap((p, i) => { const out = at(p.list, x, y + height - p.h - (text[i] === ':' ? 2 : 0)); x += p.w + 2; return out; });
  }

  /** The names, in petit point under each picture: two lines at most, on a thread of the cloth each. */
  function caption(name, cx, y, width) {
    const words = name.split(/\s+/), lines = [], fits = (t) => (Pattern.word(t)?.w ?? 1e9) * small <= width;
    if (!Pattern.word(name)) return { text: name, cx, y };
    for (const w of words) {
      const joined = lines.length ? `${lines[lines.length - 1]} ${w}` : w;
      if (lines.length && fits(joined)) lines[lines.length - 1] = joined; else lines.push(w);
    }
    if (lines.length > 2) { lines.length = 2; lines[1] += '…'; }
    return lines.flatMap((line, i) => {
      while (!fits(line) && line.length > 2) line = line.replace(/.…?$/u, '…').replace(/(.)…$/u, line.length > 3 ? '…' : '$1…');
      const l = Pattern.word(line), x0 = Math.round((cx - (l.w * small) / 2) / 1);
      return l.on.map(([x, yy]) => ({ x: x0 + x * small, y: y + (yy + i * 7) * small, small: true, colour: CLOTHS[dye].ink }));
    });
  }

  function plan() {
    const d = Desk.now(), hour = d.getHours(), month = d.getMonth(), mid = Math.floor(W / 2), pieces = [], places = [], ink = KEY[light() ? 'e' : 'b'];
    pieces.push({ list: border(), delay: 0, time: 1500 });
    const panel = role === 'main' ? Math.min(100, Math.max(74, Math.floor(W * 0.235))) | 1 : W - 40;
    let y = 14;

    if (role === 'main') {
      const add = (list, delay) => pieces.push({ list, delay, time: 1100 });
      add(spot('crown', mid, y + 4), 200); y += 11;
      digits = { cx: mid, y, size: 26 }; digits.list = time(mid, y, 26); add(digits.list, 300); y += 23;
      add(centred(letters(DAY[d.getDay()], 13, ink), mid, y), 450); y += 14;
      add(centred(letters(`${d.getDate()} ${MONTH[month]}`, 12, KEY[light() ? 'P' : 'r'], '{}px Georgia, serif', 100), mid, y), 500); y += 14;
      add(rule(mid, y, panel - 8), 600); y += 9;
      const base = H - 28, room = base - 46 - y;
      alphabet(mid, y, panel - 9, room, 13).forEach((l, i) => add(l, 650 + i * 120));
      add(homestead(mid, base, panel - 8, 46, hour, month), 500);
      add(rule(mid, base + 8, panel - 8, 1), 800);

      // the pictures, half of them on each side of the house
      const inner = Math.floor((W - panel) / 2) - 13, tall = H - 26, sides = [items.slice(0, Math.ceil(items.length / 2)), items.slice(Math.ceil(items.length / 2))];
      let best = null; const most = Math.max(1, sides[0].length);
      for (let cols = 1; cols <= 12; cols++) {
        const rows = Math.ceil(most / cols), cw = inner / cols, ch = tall / rows, n = Math.floor(Math.min(cw - 5, ch - 5 - (12 * small) / unit - 2, 32));
        if (n >= 8 && (!best || n > best.n || (n === best.n && cols * rows < best.cols * best.rows))) best = { cols, rows, cw, ch, n };
      }
      best ||= { cols: 12, rows: Math.ceil(most / 12), cw: inner / 12, ch: tall / Math.ceil(most / 12), n: 8 };
      const names = Pattern.SPOTS.filter((n) => n !== 'crown'), seen = Desk.random(items.length * 31 + 5);
      sides.forEach((group, s) => {
        const left = s ? W - 12 - inner : 12, { cols, rows, cw, ch, n } = best;
        for (let i = 0; i < cols * rows; i++) {
          // fill from the middle outwards on the left so both sides mirror each other
          const row = Math.floor(i / cols), col = s ? i % cols : i % cols, cx = left + (col + 0.5) * cw, block = n + 2 + (12 * small) / unit, cy = 13 + (row + 0.5) * ch - block / 2;
          const item = group[i];
          if (!item) { pieces.push({ list: spot(names[Math.floor(seen() * names.length)], Math.round(cx), Math.round(cy + n / 2), swap()), delay: 900 + seen() * 500, time: 700 }); continue; }
          const x = Math.round(cx - n / 2), yy = Math.round(cy), delay = 250 + (Math.abs(cx - mid) / mid) * 700 + row * 60;
          const cap = caption(item.name, (x + n / 2) * unit, (yy + n + 1.6) * unit, cw * unit - small * 5);
          pieces.push({ list: at(chart(item.icon, n), x, yy), delay, time: 1300 });
          if (cap.text) pieces.push({ list: [], text: cap, delay }); else pieces.push({ list: cap, delay: delay + 500, time: 600 });
          places.push({ item, x: x * unit, y: yy * unit, size: n * unit, w: cw * unit, h: (block + 3) * unit, cx: (x + n / 2) * unit });
        }
      });
    } else { // the second monitor: this month, over a wider view of the house
      const add = (list, delay) => pieces.push({ list, delay, time: 1300 });
      digits = { cx: Math.floor(W * 0.25), y: 24, size: 54 }; digits.list = time(digits.cx, digits.y, 54); add(digits.list, 200);
      add(centred(letters(DAY[d.getDay()], 26, ink), digits.cx, 72), 400);
      const base = H - 24;
      alphabet(digits.cx, 100, Math.floor(W * 0.4), base - 148, 17).forEach((l, i) => add(l, 500 + i * 120));
      add(homestead(digits.cx, base, Math.floor(W * 0.4), 46, hour, month), 500);
      const cx = Math.floor(W * 0.72), cw = Math.floor((W * 0.44) / 7), first = (new Date(d.getFullYear(), month, 1).getDay() + 6) % 7, days = new Date(d.getFullYear(), month + 1, 0).getDate(), weeks = Math.ceil((first + days) / 7);
      add(centred(letters(MONTH[month], 28, KEY[light() ? 'P' : 'r']), cx, 20), 300);
      add(rule(cx, 48, cw * 7), 400);
      const x0 = cx - (cw * 7) / 2, y0 = 72, ch = (H - y0 - 16) / weeks;
      'MTWTFSS'.split('').forEach((ch0, i) => add(centred(letters(ch0, 11, KEY[i > 4 ? (light() ? 'P' : 'r') : (light() ? 'l' : 'g')]), Math.round(x0 + (i + 0.5) * cw), 58), 450));
      for (let n = 1; n <= days; n++) {
        const k = first + n - 1, x = Math.round(x0 + ((k % 7) + 0.5) * cw), yy = Math.round(y0 + (Math.floor(k / 7) + 0.5) * ch), today = n === d.getDate(), past = n < d.getDate();
        const l = letters(String(n), 14, past ? KEY[light() ? 'B' : 't'] : today ? KEY[light() ? 'Y' : 'r'] : ink);
        add(at(l.list, x - l.w / 2, yy - l.h / 2), 500 + n * 25);
        if (today) { // a wreath
          const p = paper(); for (let a = 0; a < 40; a++) { const t = (a / 40) * Math.PI * 2, r = 11.4; p.put(x + Math.cos(t) * r, yy + Math.sin(t) * r, a % 2 ? 'G' : 'g'); p.put(x + Math.cos(t) * (r - 1 + (a % 3)), yy + Math.sin(t) * (r - 1 + (a % 3)), a % 5 ? (a % 2 ? 'l' : 'G') : 'R'); }
          add(p.list(), 1300);
        }
      }
    }
    return { pieces, places };
  }

  // ---------------------------------------------------------------- sewing
  /** Works all pieces at once, each from the bottom up, and stops when the last thread is tied off. */
  function sew(pieces, done) {
    const mine = ++run, start = performance.now();
    for (const p of pieces) { p.list.sort((a, b) => b.y - a.y || a.x - b.x); p.n = 0; }
    const text = (p) => { g.font = `${small * 6.5 * dpr}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = CLOTHS[dye].ink; g.fillText(p.text.text, (ox + p.text.cx) * dpr, (oy + p.text.y) * dpr, 170 * dpr); };
    const step = (now) => {
      if (mine !== run) return;
      let left = false;
      for (const p of pieces) {
        const k = Desk.still ? 1 : Math.min(1, Math.max(0, (now - start - p.delay) / (p.time || 1))), to = Math.round(p.list.length * k);
        for (; p.n < to; p.n++) stitch(p.list[p.n]);
        if (p.text && k === 1 && !p.done) { text(p); p.done = true; }
        if (k < 1) left = true;
      }
      if (left) requestAnimationFrame(step); else done?.();
    };
    step(performance.now() + (Desk.still ? 1e6 : 0));
  }

  function minute() {
    const old = digits.list, next = time(digits.cx, digits.y, digits.size), key = (s) => `${s.x},${s.y}`;
    const has = new Set(old.map(key)), want = new Set(next.map(key)), out = old.filter((s) => !want.has(key(s))), fresh = next.filter((s) => !has.has(key(s)));
    digits.list = next;
    const hour = Desk.now().getHours();
    if (hour !== minute.hour) { minute.hour = hour; return draw(false); } // a new hour changes the light on the house
    const total = out.length + fresh.length; let n = 0;
    const near = (s) => next.filter((q) => has.has(key(q)) && Math.abs(q.x - s.x) < 2 && Math.abs(q.y - s.y) < 2).forEach(stitch);
    const mine = run, go = () => {
      if (mine !== run) return;
      for (let i = 0; i < Math.max(2, total / 90) && n < total; i++, n++) { if (n < out.length) { unpick(out[n]); near(out[n]); } else stitch(fresh[n - out.length]); }
      if (n < total) requestAnimationFrame(go);
    };
    document.hidden ? (out.forEach((s) => { unpick(s); near(s); }), fresh.forEach(stitch)) : go();
  }

  // ---------------------------------------------------------------- the hoop
  function makeHoop(size) {
    const pad = 26, n = size + pad * 2, c = n / 2, r = size / 2; hoop.width = hoop.height = n * dpr; hoop.style.width = hoop.style.height = `${n}px`;
    const o = hoop.getContext('2d'); o.scale(dpr, dpr);
    o.save(); o.shadowColor = 'rgba(40,22,6,.55)'; o.shadowBlur = 12 * dpr; o.shadowOffsetY = 6 * dpr; o.lineWidth = 11; o.strokeStyle = '#a8743c'; o.beginPath(); o.arc(c, c, r, 0, 7); o.stroke(); o.restore();
    const ring = (rad, width, from, to) => { const q = o.createLinearGradient(c - rad, c - rad, c + rad, c + rad); q.addColorStop(0, from); q.addColorStop(1, to); o.strokeStyle = q; o.lineWidth = width; o.beginPath(); o.arc(c, c, rad, 0, 7); o.stroke(); };
    ring(r + 2.6, 6, '#e2b578', '#9a6630'); ring(r - 3, 4.6, '#c89350', '#855426'); ring(r + 5, 1, '#f2d3a0', '#7b4d22'); ring(r - 0.6, 1, '#5e3a18', '#4c2d12'); ring(r - 5.4, 1, '#7b4d22', '#d9a765');
    const rnd = Desk.random(3); o.lineWidth = 0.6; // grain
    for (let i = 0; i < 70; i++) { const a = rnd() * 7, l = 0.1 + rnd() * 0.5; o.strokeStyle = `rgba(80,44,14,${0.12 + rnd() * 0.2})`; o.beginPath(); o.arc(c, c, r - 4.6 + rnd() * 10, a, a + l); o.stroke(); }
    const brass = o.createLinearGradient(0, c - r - 20, 0, c - r); brass.addColorStop(0, '#f6dd8e'); brass.addColorStop(0.5, '#b98a2f'); brass.addColorStop(1, '#6f4d14'); // the screw
    o.fillStyle = brass; o.fillRect(c - 9, c - r - 12, 4, 13); o.fillRect(c + 5, c - r - 12, 4, 13); o.fillRect(c - 14, c - r - 9, 28, 3.4); o.beginPath(); o.roundRect(c + 11, c - r - 13, 8, 11, 2); o.fill();
    o.strokeStyle = 'rgba(70,45,8,.6)'; for (let i = 0; i < 4; i++) { o.beginPath(); o.moveTo(c + 12, c - r - 11 + i * 2.4); o.lineTo(c + 18, c - r - 11 + i * 2.4); o.stroke(); }
    hoop.n = n;
  }

  function point(place) {
    lit = place;
    if (!place) return hoop.classList.remove('on', 'tight');
    const was = hoop.classList.contains('on');
    if (!was) { hoop.style.transition = 'none'; }
    hoop.style.setProperty('--x', `${ox + place.cx - hoop.n / 2}px`); hoop.style.setProperty('--y', `${oy + place.y + place.size / 2 - hoop.n / 2}px`);
    if (!was) { hoop.getBoundingClientRect(); hoop.style.transition = ''; }
    hoop.classList.remove('tight'); hoop.classList.add('on');
  }

  // ---------------------------------------------------------------- putting it together
  function draw(entrance = true) {
    dpr = devicePixelRatio || 1;
    unit = Math.max(3, Math.round(Math.min(innerWidth / 1920, innerHeight / 1040) * (items.length > 64 && role === 'main' ? 4 : 5)));
    small = Math.max(1, Math.round(unit * 0.4));
    cloth.width = Math.round(innerWidth * dpr); cloth.height = Math.round(innerHeight * dpr);
    const margin = unit * 3; W = Math.floor((innerWidth - margin) / unit); H = Math.floor((innerHeight - margin) / unit);
    if (!(W & 1)) W--;
    ox = Math.round((innerWidth - W * unit) / 2); oy = Math.round((innerHeight - H * unit) / 2);
    sprites.clear(); linen = weave(); g.drawImage(linen, 0, 0);
    const { pieces, places } = plan();
    if (!entrance) for (const p of pieces) { p.delay = 0; p.time = 1; }
    sew(pieces);
    spots.textContent = ''; point(null);
    if (places.length) makeHoop(Math.round(places[0].size * 1.34));
    for (const place of places) {
      const b = Desk.hotspot(place.item, { enter: () => point(place), leave: () => lit === place && point(null), open: () => { hoop.classList.add('tight'); setTimeout(() => hoop.classList.remove('tight'), 260); } });
      Object.assign(b.style, { left: `${ox + place.cx - place.w / 2}px`, top: `${oy + place.y - unit}px`, width: `${place.w}px`, height: `${place.h}px` });
      spots.append(b);
    }
  }

  cloth.addEventListener('contextmenu', (e) => Desk.openMenu(e.clientX, e.clientY, [
    ...Object.entries(CLOTHS).filter(([k]) => k !== dye).map(([k, c]) => [`Sew it on ${c.name.toLowerCase()}`, () => { dye = k; Desk.store.set('cloth', k); draw(); }]),
    ['Settings', Desk.settings]]));

  window.Sampler = { minute, redraw: draw };

  (async () => {
    dye = Desk.query.get('cloth') || await Desk.store.get('cloth', 'linen'); if (!CLOTHS[dye]) dye = 'linen';
    role = await Desk.role();
    items = role === 'main' ? await Desk.readItems() : [];
    minute.hour = Desk.now().getHours();
    draw();
    Desk.everyMinute(minute);
    Desk.resized(() => draw(false));
    if (role === 'main') Desk.watch((list) => { items = list; draw(false); });
  })();
})();

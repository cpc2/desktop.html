// The dog: where its body runs, how thick it is, and how all of it is drawn. `s` is a place along the path on the
// screen, `u` a place on the dog, counted from its tail. They are the same once it has walked all the way in.
(function () {
  'use strict';
  const { INK, PAPER, DOG, EAR, BLUSH, TEAL, RED, BLUE, mix, clamp, noise, curve, dense, oval, trace, brush, dots, shape, write } = Ink;
  const HEAD = 13.4; // length of the head and neck in its own units

  /** Folds one dog so that `count` things fit on its back as large as possible. `way`: the side its front end is on. */
  function layout(count, W, H, way, whole) {
    let best = null;
    for (let rows = 3; rows <= 11; rows++) {
      const rowH = (H - 6) / rows, T = rowH * .31, turn = rowH / 2 + T / 2 + 8, head = whole ? T / 4.9 * HEAD : 0;
      const spans = Array.from({ length: rows }, (_, r) => ({ from: r ? turn : T * 1.5, to: W - (r < rows - 1 ? turn : whole ? head + T / 4.9 * 6.4 : 14) }));
      const room = spans.map((p) => Math.max(0, p.to - p.from)), total = room.reduce((a, b) => a + b, 0);
      let gap = total / Math.max(1, count); while (room.reduce((n, l) => n + Math.floor(l / gap), 0) < count && gap > 4) gap *= .985;
      const icon = Math.min(rowH * .46, gap * .74, 150); if (!best || icon > best.icon + .5) best = { rows, rowH, T, turn, head, spans, gap, icon };
    }
    const d = { ...best, W, H, way, whole, count, leg: best.rowH * .115 }, pts = [], tag = [];
    const yOf = (r) => 6 + r * d.rowH + d.rowH * .485 + d.T / 2, dir = (r) => way * ((d.rows - 1 - r) % 2 ? -1 : 1);
    const add = (x, y, row) => { const l = pts.at(-1); if (l && Math.hypot(x - l[0], y - l[1]) < 3) return; pts.push([x, y]); tag.push(row); }, sag = (x, r) => d.T * .09 * noise(x / 190, r + 5) * clamp((Math.min(x, W - x) - d.turn) / 60, 0, 1);
    for (let r = 0; r < d.rows; r++) {
      const right = dir(r) > 0, span = d.spans[r], a = r ? d.turn : -d.T * 4, b = r < d.rows - 1 ? W - d.turn : whole ? W - d.head + d.T : W + d.T * 4;
      for (let x = a; x < b + 6; x += 6) { const v = Math.min(x, b); add(right ? v : W - v, yOf(r) + sag(v, r), r); }
      if (r < d.rows - 1) { const ex = right ? W - d.turn : d.turn, cy = (yOf(r) + yOf(r + 1)) / 2, R = d.rowH / 2; for (let a = 6 / R; a < Math.PI; a += 6 / R) add(ex + (right ? 1 : -1) * Math.sin(a) * R, cy - Math.cos(a) * R, -1 - r); }
    }
    let run = 0; const at = pts.map((p, i) => (run += i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0));
    /** Where the path is at `s`, and which way is left of it. */
    d.at = (s) => {
      let lo = 0, hi = at.length - 1; s = clamp(s, 0, run); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= s) lo = m; else hi = m; }
      const a = pts[lo], b = pts[hi], t = (s - at[lo]) / (at[hi] - at[lo] || 1), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return { x: mix(a[0], b[0], t), y: mix(a[1], b[1], t), nx: (b[1] - a[1]) / l, ny: -(b[0] - a[0]) / l, row: tag[lo] };
    };
    d.end = run; d.dir = dir;
    const sOf = (r, x) => { let best = 0, far = 1e9; for (let i = 0; i < pts.length; i++) if (tag[i] === r && Math.abs(pts[i][0] - x) < far) { far = Math.abs(pts[i][0] - x); best = at[i]; } return best; };
    d.sOf = sOf; d.tail = sOf(0, dir(0) > 0 ? d.T * .95 : W - d.T * .95); d.neck = whole ? sOf(d.rows - 1, way > 0 ? W - d.head : d.head) : run;
    d.length = d.neck - d.tail;
    // places for things, from the tail to the head
    d.slots = []; const each = d.spans.map((p) => Math.max(0, Math.floor((p.to - p.from) / d.gap + 1e-6))); let extra = each.reduce((a, b) => a + b, 0) - count;
    for (let r = d.rows - 1; extra > 0; r = (r + d.rows - 1) % d.rows) if (each[r] > 0) { each[r]--; extra--; }
    d.spans.forEach((p, r) => { const wide = (p.to - p.from) / Math.max(1, each[r]); for (let i = 0; i < each[r]; i++) { const x = p.from + wide * (i + .5); d.slots.push({ s: sOf(r, dir(r) > 0 ? x : W - x), row: r, wide }); } });
    d.legs = []; for (let r = 0; r < d.rows; r++) { const a = r ? d.turn : d.T * 1.45, b = W - (r < d.rows - 1 ? d.turn : whole ? d.head * .8 : 10), n = Math.max(2, Math.round((b - a) / (d.T * 3.1))); for (let i = 0; i < n; i++) { const x = mix(a, b, (i + .5) / n) + d.T * .5 * noise(i * 3.3, r + 40); d.legs.push({ u: sOf(r, dir(r) > 0 ? x : W - x) - d.tail, row: r, i: d.legs.length }); } }
    d.turns = []; for (let r = 0; r < d.rows - 1; r++) d.turns.push(at[tag.indexOf(-1 - r)] + Math.PI * d.rowH / 4 - d.tail);
    return d;
  }

  /** What the dog looks like at one moment. */
  const pose = () => ({ off: 0, lumps: [], stand: 1, wag: 0, boil: 0, step: 0, kick: null, head: { lid: .45, look: [0, 0], brow: 0, ear: 0, squint: 0, open: 0, nod: 0 } });

  /** Half its thickness at `u`. The small unevenness belongs to the path, so a walking dog keeps its outline. */
  const half = (d, p, u, s = d.tail + u + p.off) => {
    let h = d.T / 2 * (1 + .05 * noise(s / 120, 9)); if (u < d.T * .75) h *= Math.sqrt(clamp(1 - (1 - u / (d.T * .75)) ** 2, 0, 1));
    for (const l of p.lumps) { const q = (u - l.u) / (l.wide * d.T); if (q > -3 && q < 3) h *= 1 + l.size * Math.exp(-q * q); } return h;
  };
  /** The top of the back at `u`: where things stand. */
  function back(d, p, u) { const c = d.at(d.tail + u + p.off), up = c.ny < 0 ? 1 : -1, h = half(d, p, u); return { x: c.x + c.nx * up * h, y: c.y + c.ny * up * h + low(d, p), lean: Math.atan2(c.nx * up, -c.ny * up) }; }
  const low = (d, p) => (1 - p.stand) * d.leg * .85;

  /** Points down both sides of the body from u0 to u1. */
  function sides(d, p, u0, u1, step = 8, grow = 1) {
    if (!(u1 >= u0)) return { a: [], b: [], c: [] };
    const a = [], b = [], c = [], y = low(d, p); u0 = Math.max(u0, -p.off - d.tail);
    for (let u = u0; ; u += step) { const v = Math.min(u, u1), q = d.at(d.tail + v + p.off), h = half(d, p, v) * grow; a.push([q.x + q.nx * h, q.y + q.ny * h + y]); b.push([q.x - q.nx * h, q.y - q.ny * h + y]); c.push([q.x, q.y + y, q.nx, q.ny, h, v]); if (v >= u1) break; }
    return { a, b, c };
  }

  // ---------------------------------------------------------------- legs: few different ones, many times over
  const FEET = 8;
  /** Draws one leg with its hip at (0,0), facing right. `dx`, `dy`: where its foot has got to. */
  function leg(g, T, L, near, seed, dx, dy) {
    const w = T * .17, y = L - dy, line = curve([[-w, 0], [-w * 1.02 + dx * .5, y * .55], [-w * .95 + dx, y - w * .5], [-w * .5 + dx, y], [w * 1.5 + dx, y], [w * 2.1 + dx, y - w * .55], [w * 1.5 + dx, y - w * 1.15], [w * 1.0 + dx * .6, y - w * 1.5], [w * .95, 0]], false, 5), ink = Math.max(1.8, T * .055);
    g.fillStyle = PAPER; g.beginPath(); trace(g, line); g.fill(); g.fillStyle = near ? DOG : EAR; g.fillRect(-w, -1, w * 2, L * .4); g.save(); g.translate(1.4, 1); g.beginPath(); trace(g, line); g.fill(); g.restore();
    brush(g, line, { width: ink, seed }); for (const t of [.7, 1.3]) brush(g, [[w * t + dx, y - w * .7], [w * (t + .1) + dx, y - 1]], { width: ink * .7, seed: 3 });
  }
  function boots(d, dpr) {
    const T = d.T, L = d.leg + T * .2, side = Math.ceil(T * 1.3), high = Math.ceil(L + 8), made = new Map();
    return (g, p, near) => {
      for (const l of d.legs) {
        const s = d.tail + l.u + p.off; if (s < 2 || s > d.end) continue; const q = d.at(s); if (q.row < 0) continue;
        const f = d.dir(q.row), x = q.x + (near ? 0 : f * T * .42), y = q.y + low(d, p) + T * .32, squat = mix(.3, 1, p.stand); g.save(); g.translate(x, y); g.scale(f, squat);
        if (near && p.kick?.leg === l.i) leg(g, T, L, true, l.i, Math.sin(p.kick.t * 44) * T * .28, T * .1 + Math.cos(p.kick.t * 44) * T * .08);
        else {
          const beat = p.step ? 1 + (((Math.floor(-(p.step + l.i * 1.7 + (near ? 0 : Math.PI)) / (Math.PI * 2) * FEET) % FEET) + FEET) % FEET) : 0, key = `${near}|${beat}|${beat ? 0 : l.i % 4}`; let c = made.get(key);
          if (!c) { c = Desk.canvas(side * dpr, high * dpr); const b = c.getContext('2d'); b.scale(dpr, dpr); b.translate(side / 2, 3); const a = -(beat - 1) / FEET * Math.PI * 2; leg(b, T, L, near, l.i % 4 + 1, beat ? Math.cos(a) * T * .22 : 0, beat ? Math.max(0, Math.sin(a)) * T * .16 : 0); made.set(key, c); }
          g.drawImage(c, -side / 2, -3, side, high);
        }
        g.restore();
      }
    };
  }

  function tail(g, d, p) {
    const u = d.T * .1, q = d.at(d.tail + u + p.off), f = d.dir(0), T = d.T, y = q.y + low(d, p) - T * .16, a = p.wag; if (d.tail + p.off < -T * 2) return;
    const line = curve([[q.x + f * T * .3, y], [q.x - f * T * .25, y - T * .12], [q.x - f * T * (.55 - a * .1), y - T * (.55)], [q.x - f * T * (.45 - a * .5), y - T * 1.05], [q.x - f * T * (.2 - a * .95), y - T * 1.45]], false, 5);
    const thick = (w, color, o = 0) => { g.fillStyle = color; g.beginPath(); const l = [], r = []; line.forEach((c, i) => { const n = line[Math.min(line.length - 1, i + 1)], m = line[Math.max(0, i - 1)], dl = Math.hypot(n[0] - m[0], n[1] - m[1]) || 1, h = w * mix(1, .32, i / (line.length - 1)), nx = -(n[1] - m[1]) / dl * h, ny = (n[0] - m[0]) / dl * h; l.push([c[0] + nx + o, c[1] + ny + o]); r.push([c[0] - nx + o, c[1] - ny + o]); }); trace(g, l.concat(r.reverse())); g.fill(); };
    thick(T * .19, INK); g.beginPath(); g.arc(...line.at(-1), T * .062, 0, 7); g.fill(); thick(T * .13, DOG);
  }

  /** The skin between two places on the path, inked so that any two stretches meet without a seam. */
  function pelt(g, d, p, s0, s1) {
    const T = d.T, ink = Math.max(2.4, T * .085), rear = d.tail + p.off, front = Math.min(d.end, d.neck + p.off + (d.whole || p.walk ? T * .6 : T * 4)), a = [], b = [], c = [];
    s0 = Math.max(rear, Math.floor(s0 / 8) * 8, 0); s1 = Math.min(front, s1); if (s1 - s0 < 2) return;
    for (let s = s0; ; s = Math.floor(s / 8) * 8 + 8) { const v = Math.min(s, s1), q = d.at(v), h = half(d, p, v - rear, v); a.push([q.x + q.nx * h, q.y + q.ny * h]); b.push([q.x - q.nx * h, q.y - q.ny * h]); c.push([q.x, q.y, q.nx, q.ny, h, v]); if (v >= s1) break; }
    const skin = a.concat(b.slice().reverse()), along = (i) => c[i][5];
    g.fillStyle = PAPER; g.beginPath(); trace(g, skin); g.fill();
    g.save(); g.globalCompositeOperation = 'multiply'; g.translate(T * .05, T * .04); g.fillStyle = DOG; g.beginPath(); trace(g, skin); g.fill(); g.restore();
    // the shaded underside, in dots
    g.lineCap = 'butt'; g.lineJoin = 'round'; const cell = clamp(T * .105, 4.5, 9);
    for (const [at, wide, size] of [[.5, .3, .42], [.78, .3, .72]]) { g.strokeStyle = dots(g, BLUSH, size, Math.round(cell)); g.lineWidth = T * wide / 2; g.beginPath(); c.forEach(([x, y, nx, ny, h], i) => { const o = h * at * ny; g[i ? 'lineTo' : 'moveTo'](x + nx * o, y + ny * o); }); g.stroke(); }
    brush(g, a, { width: ink, seed: 2, along }); brush(g, b, { width: ink * 1.15, seed: 7, along });
    if (s0 === rear) brush(g, curve([a[0], c[0], b[0]]), { width: ink, seed: 3 });
    // a little fur where the back is
    for (let i = Math.max(1, Math.floor(s0 / (T * 1.15))); i * T * 1.15 < s1; i++) {
      const v = i * T * 1.15 + T * .5 * noise(i * 1.7, 3), q = d.at(v); if (v < s0 || v > s1 - 4 || v < rear + T || Math.abs(q.ny) < .97) continue;
      const h = half(d, p, v - rear, v), f = d.dir(Math.max(0, q.row)); for (let j = 0; j < 2 + (i % 2); j++) { const x = q.x + j * T * .085; brush(g, [[x, q.y - h * .8], [x - f * T * .05, q.y - h * .66]], { width: ink * .42, seed: i + j }); }
    }
  }
  /** The coat is a picture that is kept, and only repaired where the dog has changed shape. */
  function coat(d, dpr) {
    const c = Desk.canvas(Math.round(d.W * dpr), Math.round(d.H * dpr)), q = c.getContext('2d'), T = d.T, R = (v) => Math.round(v * dpr) / dpr, patches = []; q.scale(dpr, dpr);
    for (let r = 0; r < d.rows; r++) {
      const right = d.dir(r) > 0, X = (x) => right ? x : d.W - x, a = r ? d.turn : 0, b = r < d.rows - 1 ? d.W - d.turn : d.W, y = d.at(d.sOf(r, d.W / 2)).y, n = Math.max(1, Math.round((b - a) / 170));
      for (let i = 0; i < n; i++) { const x0 = X(mix(a, b, i / n)), x1 = X(mix(a, b, (i + 1) / n)); patches.push({ x: R(Math.min(x0, x1)), X: R(Math.max(x0, x1)), y: R(y - T * 1.15), Y: R(y + T * .98), a: d.sOf(r, x0), b: d.sOf(r, x1) }); }
      if (r < d.rows - 1) { const x0 = right ? d.W - d.turn : 0, y1 = d.at(d.sOf(r + 1, d.W / 2)).y; patches.push({ x: R(x0), X: R(x0 + d.turn), y: R(y - T * 1.15), Y: R(y1 + T * .98), a: d.sOf(r, X(d.W - d.turn)), b: d.sOf(r + 1, X(d.W - d.turn)) }); }
    }
    return (g, p) => {
      const rear = d.tail + p.off, front = d.neck + p.off + (d.whole || p.walk ? T * .6 : T * 4);
      for (const t of patches) {
        const lo = t.a - 40, hi = t.b + 40; let key = front <= lo || rear >= hi ? '-' : `${front < hi ? front | 0 : ''}|${rear > lo ? rear | 0 : ''}`;
        if (key !== '-') for (const l of p.lumps) { const s = rear + l.u, w = l.wide * T * 2.6; if (Math.abs(l.size) > .004 && s + w > lo && s - w < hi) key += `|${s.toFixed(1)},${l.size.toFixed(3)},${l.wide}`; }
        if (key === t.key) continue; t.key = key; q.save(); q.beginPath(); q.rect(t.x, t.y, t.X - t.x, t.Y - t.y); q.clip(); q.clearRect(t.x, t.y, t.X - t.x, t.Y - t.y); if (key !== '-') pelt(q, d, p, lo, hi); q.restore();
      }
      g.drawImage(c, 0, low(d, p), d.W, d.H);
    };
  }

  // ---------------------------------------------------------------- what it wears round the bends
  const inside = (d, x, r) => x > -d.T && x < d.W + d.T ? clamp(x, r, d.W - r) : x;
  function jumper(g, d, p, u, long) {
    const n = Math.max(5, Math.round(long / (d.T * .2)) | 1), colors = [RED, PAPER, BLUE, PAPER];
    for (let i = 0; i < n; i++) { const { a, b } = sides(d, p, u - long / 2 + i * long / n, u - long / 2 + (i + 1) * long / n + .5, 5, i === 0 || i === n - 1 ? 1.16 : 1.1); if (a.length < 2) return; g.fillStyle = i === 0 || i === n - 1 ? BLUE : colors[i % 4]; g.beginPath(); trace(g, a.concat(b.reverse())); g.fill(); }
    for (let i = 0; i < n; i++) { const { c } = sides(d, p, u - long / 2 + (i + .5) * long / n, u - long / 2 + (i + .5) * long / n + 1, 1); const [x, y, nx, ny, h] = c[0]; g.fillStyle = INK; for (let j = -3; j <= 3; j++) { g.beginPath(); g.arc(x + nx * h * j * .29, y + ny * h * j * .29, d.T * .016, 0, 7); g.fill(); } }
    for (const [from, to] of [[0, 1 / n], [1 / n, 1 - 1 / n], [1 - 1 / n, 1]]) { const { a, b } = sides(d, p, u - long / 2 + from * long, u - long / 2 + to * long, 6, from === 1 / n ? 1.1 : 1.18); if (a.length > 1) brush(g, dense(a.concat(b.reverse()), true), { width: Math.max(2, d.T * .06), seed: 5 + p.boil, closed: true }); }
  }
  /** It wears a wristwatch round its middle, and the watch is right. */
  function watch(g, d, p, u, now) {
    const T = d.T, { c } = sides(d, p, u, u + 1, 1), R = T * .74, x = inside(d, c[0][0], R + 6), y = c[0][1], ink = Math.max(2, T * .07);
    for (const w of [1.15, .95]) { const { a, b } = sides(d, p, u - T * w, u + T * w, 6, 1.08); g.fillStyle = TEAL; g.beginPath(); trace(g, a.concat(b.slice().reverse())); g.fill(); brush(g, dense(a.concat(b.reverse()), true), { width: ink, seed: 4 + p.boil, closed: true }); }
    g.save(); g.translate(x, y); g.fillStyle = INK; g.beginPath(); g.arc(R * 1.13, 0, T * .11, 0, 7); g.fill();
    shape(g, oval(0, 0, R, R, 0, 40), { fill: PAPER, line: ink * 1.6, seed: 8 + p.boil, bare: false });
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, r0 = R * (i % 3 ? .76 : .66); brush(g, [[Math.sin(a) * r0, -Math.cos(a) * r0], [Math.sin(a) * R * .84, -Math.cos(a) * R * .84]], { width: i % 3 ? ink * .5 : ink, seed: i }); }
    const m = now.getMinutes() / 60, h = (now.getHours() % 12 + m) / 12, hand = (t, l, w, color) => { const a = t * Math.PI * 2; brush(g, dense([[-Math.sin(a) * R * .12, Math.cos(a) * R * .12], [Math.sin(a) * R * l, -Math.cos(a) * R * l]]), { width: w, seed: 6, color }); };
    hand(h, .42, ink * 1.9, INK); hand(m, .7, ink * 1.25, RED); g.fillStyle = INK; g.beginPath(); g.arc(0, 0, ink, 0, 7); g.fill(); g.restore();
  }
  function plaster(g, d, p, u) {
    const T = d.T, { c } = sides(d, p, u, u + 1, 1), [x, y] = c[0];
    for (const a of [.6, -.8]) { g.save(); g.translate(x, y); g.rotate(a); const w = T * .52, h = T * .17, line = curve([[-w, -h * .6], [-w * .9, -h], [w * .9, -h], [w, -h * .5], [w, h * .5], [w * .9, h], [-w * .9, h], [-w, h * .6]], true, 5); shape(g, line, { fill: '#ffd9b0', line: Math.max(1.6, T * .05), seed: 3 + p.boil }); g.fillStyle = PAPER; g.fillRect(-w * .3, -h * .8, w * .6, h * 1.6); g.fillStyle = INK; for (const i of [-1, 0, 1]) for (const j of [-.4, .4]) { g.beginPath(); g.arc(i * w * .16, j * h, T * .017, 0, 7); g.fill(); } g.restore(); }
  }
  function plate(g, d, p, u) {
    const T = d.T, { c } = sides(d, p, u, u + 1, 1), w = T * .8, h = T * .5, x = inside(d, c[0][0], w + 8), y = c[0][1]; g.save(); g.translate(x, y); g.rotate(-.05);
    shape(g, dense([[-w, -h], [w, -h * .96], [w * .98, h], [-w * .98, h * 1.02]], true), { fill: PAPER, line: Math.max(2, T * .07), seed: 5 + p.boil });
    write(g, 'LONG', 0, -h * .1, T * .3, { seed: 4 }); write(g, 'LOAD', 0, h * .72, T * .3, { seed: 7 }); g.restore();
  }

  // ---------------------------------------------------------------- the head, facing right, in units of k; (0,0) is the skull
  const SKULL = [[-5.1, -2.2], [-3.4, -2.6], [-1.2, -3.35], [.9, -3.3], [2.7, -2.45], [4.2, -1.5], [6.4, -1.12], [9, -.82], [10.8, -.72], [11.9, -.1], [12, .95], [11.2, 1.7], [9.4, 2.0], [7.2, 2.2], [5.4, 2.6], [3.6, 3.4], [1.2, 3.5], [-1.6, 3.15], [-5.1, 2.95]];
  /** `h`: lid 0 (wide awake) to 1 (asleep), look [x,y] -1..1, brow, ear 0..1 (lifted), squint, open (mouth), nod. */
  function head(g, x, y, k, way, h, { boil = 0, collar = true, hat = null } = {}) {
    const big = k > 26, ink = Math.max(2.2, k * (big ? .31 : .42)), P = (pts, closed = true) => curve(pts.map(([a, b]) => [a * k, b * k]), closed, big ? 12 : 5), slip = [k * .16, k * .1];
    g.save(); g.translate(x, y); g.scale(way, 1); g.rotate(h.nod * .12);
    const ear = (dx, dy, color, seed) => { g.save(); g.translate(dx * k, dy * k); g.rotate(h.ear * .8); const e = P([[-1.5, -.3], [-.2, -.75], [1.1, -.1], [1.75, 2.4], [1.95, 5.2], [1.1, 7.3], [-.5, 7.7], [-1.9, 6.4], [-2.2, 3.6], [-2.1, 1.3]]); shape(g, e, { fill: color, line: ink, seed, slip }); if (big) { g.save(); g.beginPath(); trace(g, e); g.clip(); g.fillStyle = dots(g, INK, .34, 13); g.fillRect(-2.4 * k, 4.6 * k, 5 * k, 4 * k); g.fillStyle = dots(g, INK, .55, 13); g.fillRect(-2.4 * k, 6.3 * k, 5 * k, 2 * k); g.restore(); for (const [a, b] of [[-.9, 2.2], [.2, 3.6], [-.4, 5.1]]) brush(g, P([[a, b], [a + .12, b + .6], [a, b + 1.1]], false), { width: ink * .4, seed, taper: 1 }); } g.restore(); };
    ear(1.15, -2.35, '#c94f22', 21 + boil);
    // the far eye peers over the bridge of its nose
    const eye = (ex, ey, r, far) => {
      const shut = clamp(h.lid + h.squint * .9, 0, 1); shape(g, P(oval(ex, ey, r, r * 1.02, 0, 12)), { fill: PAPER, line: ink * .8, seed: 30 + far + boil, bare: false });
      g.save(); g.beginPath(); trace(g, P(oval(ex, ey, r * .98, r, 0, 12))); g.clip(); g.fillStyle = INK; const px = ex + h.look[0] * r * .52, py = ey + r * .1 + h.look[1] * r * .42; g.beginPath(); g.arc(px * k, py * k, r * .46 * k, 0, 7); g.fill(); g.fillStyle = PAPER; g.beginPath(); g.arc((px + r * .14) * k, (py - r * .17) * k, r * .13 * k, 0, 7); g.fill();
      const lid = ey - r * 1.1 + shut * r * 2.1; g.fillStyle = far ? '#f5a31a' : DOG; g.fillRect((ex - r * 1.3) * k, (ey - r * 1.4) * k, r * 2.6 * k, (lid - ey + r * 1.4) * k); if (h.squint) g.fillRect((ex - r * 1.3) * k, (ey + r * (1 - h.squint * .8)) * k, r * 2.6 * k, r * 2 * k); g.restore();
      if (shut > .93) { // fast asleep: no eye left, only the seam of it
        if (!far) { g.fillStyle = DOG; g.beginPath(); trace(g, P(oval(ex, ey, r * 1.2, r * 1.22, 0, 12))); g.fill(); brush(g, P([[ex - r * .72, ey - r * .5], [ex, ey - r * .78], [ex + r * .72, ey - r * .46]], false), { width: ink * .4, seed: 36 }); }
        brush(g, P([[ex - r * 1.02, ey + r * .12], [ex - r * .5, ey + r * .56], [ex + r * .1, ey + r * .68], [ex + r * .66, ey + r * .5], [ex + r * 1.06, ey + r * .04]], false), { width: ink * .95, seed: 33 + far });
      } else brush(g, P([[ex - r * 1.08, lid + r * .1], [ex, lid - r * .04], [ex + r * 1.08, lid + r * .16]], false), { width: ink * .95, seed: 33 + far });
      if (!far) for (const o of [.3, .62]) brush(g, P([[ex - r * .8, ey + r * (1.05 + o * .6)], [ex, ey + r * (1.25 + o * .7)], [ex + r * .8, ey + r * (1.0 + o * .6)]], false), { width: ink * .42, seed: 35, taper: 1 });
    };
    eye(4.05, -2.05, .98, 1);
    // lower jaw
    const jaw = h.open * 1.5; shape(g, P([[3, 2.4], [6.4, 2.1 + jaw * .5], [9.6, 1.7 + jaw], [10.3, 2.05 + jaw], [9.6, 2.75 + jaw], [6.6, 3.2 + jaw * .7], [3.4, 3.7]]), { fill: DOG, line: ink * .9, seed: 41 + boil, slip });
    if (h.open > .1) { g.fillStyle = RED; g.beginPath(); trace(g, P([[4.6, 2.5], [7, 1.95 + jaw * .45], [9.2, 1.85 + jaw * .75], [8.6, 2.2 + jaw], [6, 2.7 + jaw * .6]])); g.fill(); }
    const line = P(SKULL, false); g.fillStyle = PAPER; g.beginPath(); trace(g, line); g.fill(); g.save(); g.beginPath(); trace(g, line); g.clip(); g.fillStyle = DOG; g.fillRect(-7 * k + slip[0], -5 * k, 20 * k, 10 * k);
    const cell = big ? 13 : Math.max(4, Math.round(k * .5)); for (const [oy, size] of [[1.3, .4], [2.3, .66]]) { g.fillStyle = dots(g, BLUSH, size, cell); g.beginPath(); trace(g, P([[-7, oy], [-2, oy + .3], [2, oy + .5], [5, oy - .3], [8.6, oy - .75], [12.5, oy - 1], [12.5, 5], [-7, 5]])); g.fill(); } g.restore();
    brush(g, line, { width: ink, seed: 44 + boil });
    // brow spot, eye, nose, whiskers
    g.fillStyle = EAR; g.beginPath(); trace(g, P(oval(2.1, -2.35 - h.brow * .35, .72, .38, -.25, 10))); g.fill();
    eye(2.35, -.95, 1.12, 0);
    brush(g, P([[1.35, -2.3 - h.brow * .55], [2.2, -2.65 - h.brow * .6], [3.2, -2.25 - h.brow * .2]], false), { width: ink * .8, seed: 47, taper: .7 });
    shape(g, P([[10.75, -1.15], [11.9, -1.2], [12.75, -.45], [12.55, .5], [11.6, .75], [10.75, .15]]), { fill: INK, line: ink * .5, seed: 50, bare: false }); g.fillStyle = PAPER; g.beginPath(); trace(g, P(oval(11.65, -.62, .36, .17, .2, 10))); g.fill();
    brush(g, P([[11.55, .75], [11.3, 1.35], [10.4, 1.55]], false), { width: ink * .6, seed: 51 });
    g.fillStyle = INK; for (const [a, b] of [[8.6, .7], [9.2, 1.15], [8.1, 1.3]]) { g.beginPath(); g.arc(a * k, b * k, k * .12, 0, 7); g.fill(); }
    if (big) { for (const [a, b, c2, d2, e2, f2] of [[8.6, .7, 7.2, .2, 5.9, .35], [9.2, 1.15, 8.2, 2.1, 7.3, 2.5], [8.1, 1.3, 6.7, 1.3, 5.4, 1.9]]) brush(g, P([[a, b], [c2, d2], [e2, f2]], false), { width: ink * .3, seed: a, taper: 1 }); for (const [a, b] of [[5.4, -.75], [6.6, -.6], [7.7, -.45], [-2.6, -1.9], [-3.7, -1.3], [-2.9, -.6], [-4.3, .3], [.2, -2.6], [-.7, -2.0]]) brush(g, P([[a, b], [a - .45, b + .22]], false), { width: ink * .36, seed: a, taper: .6 }); }
    if (collar) {
      const c = P([[-5.75, -2.5], [-4.3, -2.75], [-4.0, .2], [-4.3, 3.45], [-5.75, 3.3], [-5.45, .2]]); shape(g, c, { fill: RED, line: ink, seed: 60, slip, bare: false });
      for (const v of [-1.6, 0, 1.6]) { g.fillStyle = PAPER; g.beginPath(); g.arc(-4.8 * k, v * k, k * .2, 0, 7); g.fill(); }
      if (!big) shape(g, P(oval(-4.9, 4.1, 1, .85, 0, 10)), { fill: '#ffd84a', line: ink * .8, seed: 61, slip: [slip[0] * .5, slip[1] * .5] });
    }
    if (hat) {
      const o = { line: ink * .9, slip, bare: false };
      if (hat === 'rain') { shape(g, P([[-3.5, -2.5], [-3.1, -4.6], [-1.4, -5.7], [.6, -5], [1.4, -3.3]]), { ...o, fill: '#ffd84a', seed: 71 }); shape(g, P([[-5.4, -1.5], [-3.6, -2.9], [-1, -3.6], [1.4, -3.6], [2.9, -2.9], [1.6, -2.7], [-1, -2.6], [-3.4, -1.8]]), { ...o, fill: '#ffd84a', seed: 72 }); g.fillStyle = dots(g, '#ff8a1f', .5, 11); g.beginPath(); trace(g, P([[-3.2, -3], [-3, -4.2], [-2.2, -5], [-2, -3.6]])); g.fill(); }
      if (hat === 'wool') { shape(g, P([[-3.5, -2.3], [-3.3, -4.5], [-1.4, -5.8], [.7, -5], [1.6, -3.2], [-1, -3.1]]), { ...o, fill: BLUE, seed: 73 }); for (const [a, b] of [[-2.3, -3.4], [-1.1, -3.8], [.1, -3.8]]) brush(g, P([[a, b], [a + .15, b - 1.5]], false), { width: ink * .45, seed: 5 }); shape(g, P([[-3.9, -1.9], [-3.8, -2.9], [-1, -3.8], [1.7, -3.7], [2, -2.9], [-1, -2.9]]), { ...o, fill: PAPER, seed: 74 }); shape(g, P(oval(-1.6, -6.1, .95, .85, 0, 10)), { ...o, fill: PAPER, seed: 75 }); }
      if (hat === 'hankie') { shape(g, P([[-3, -2.4], [-2.6, -3.9], [-1, -4.4], [.7, -4.1], [1.5, -3.1], [-.8, -2.9]]), { ...o, fill: WHITE, seed: 76 }); g.fillStyle = dots(g, RED, .4, 15); g.beginPath(); trace(g, P([[-2.7, -2.7], [-2.4, -3.7], [-1, -4.2], [.6, -3.9], [1.2, -3.2], [-.8, -3]])); g.fill(); for (const [a, b] of [[-3.3, -2.5], [1.8, -3.2]]) shape(g, P(oval(a, b, .5, .36, .5, 8)), { ...o, fill: WHITE, seed: 77 }); }
    }
    ear(-1.4, -2.55, EAR, 24 + boil);
    g.restore();
  }

  /** The neck as it comes towards you: from `t0` thick far away to `t1` close by, with a lump in it at `lump` (0 to 1). */
  function neck(g, points, t0, t1, { lump = -1, size = .35, boil = 0 } = {}) {
    const line = curve(points, false, 8), n = line.length, at = line.map((p, i) => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = i / (n - 1), q = (u - lump) / .055;
      return { x: p[0], y: p[1], nx: (b[1] - a[1]) / l, ny: -(b[0] - a[0]) / l, h: mix(t0, t1, u ** 1.5) / 2 * (1 + (lump >= 0 ? size * Math.exp(-q * q) : 0) + .03 * noise(i / 12, 3)) };
    });
    // in pieces from far to near, so that where it crosses itself the nearer part is in front
    const step = Math.ceil(n / 9); for (let i = 0; i < n - 1; i += step) {
      const part = at.slice(i, i + step + 3), a = part.map((q) => [q.x + q.nx * q.h, q.y + q.ny * q.h]), b = part.map((q) => [q.x - q.nx * q.h, q.y - q.ny * q.h]), h = part[part.length >> 1].h, ink = Math.max(3, h * .12), cell = Math.round(clamp(h * .16, 6, 13));
      const skin = a.concat(b.slice().reverse()); g.fillStyle = DOG; g.beginPath(); trace(g, skin); g.fill();
      for (const [o, wide, dot] of [[.42, .32, .42], [.76, .36, .7]]) for (let j = 0; j < part.length - 1; j++) { const p = part[j], q = part[j + 1], c = (z, v) => [z.x + z.nx * z.h * v * z.ny, z.y + z.ny * z.h * v * z.ny]; g.fillStyle = dots(g, BLUSH, dot, cell); g.beginPath(); trace(g, [c(p, o - wide / 2), c(q, o - wide / 2), c(q, o + wide / 2), c(p, o + wide / 2)]); g.fill(); }
      for (const e of [a, b]) brush(g, e, { width: ink, seed: 3 + (e === b ? 5 : 0) + boil, shake: .06 });
    }
    return at;
  }

  /** The tag on its collar, with the time on it. */
  function tag(g, x, y, k, text, boil = 0) {
    g.save(); g.translate(x, y); const P = (p) => curve(p.map(([a, b]) => [a * k, b * k]), true, 9); g.strokeStyle = INK; g.lineWidth = k * .24; g.beginPath(); g.arc(0, 0, k * .42, 0, 7); g.stroke();
    shape(g, P(oval(0, 1.75, 2.25, 1.5, 0, 16)), { fill: '#ffd84a', line: k * .28, seed: 61 + boil, slip: [k * .1, k * .08] }); write(g, text, 0, 2.28 * k, k * 1.08, { seed: 4, weight: .2 }); g.restore();
  }

  /** A big front paw, flat on the floor, toes forward. */
  function paw(g, x, y, k, way, { color = DOG, boil = 0 } = {}) {
    g.save(); g.translate(x, y); g.scale(way, 1); const P = (p, c = true) => curve(p.map(([a, b]) => [a * k, b * k]), c, 10), ink = k * .3;
    shape(g, P([[-9, 0], [-9, -2.3], [-5, -2.5], [-1.5, -2.35], [1.2, -2.5], [2.9, -1.9], [3.3, -.9], [2.8, 0]]), { fill: color, line: ink, seed: 70 + boil, slip: [k * .14, k * .1] }); g.fillStyle = dots(g, BLUSH, .55, 13); g.fillRect(-8.8 * k, -.85 * k, 11.4 * k, .7 * k);
    for (const [a, b] of [[.7, -1.5], [1.85, -1.4]]) brush(g, P([[a, b], [a + .35, b + .6], [a + .3, -.12]], false), { width: ink * .7, seed: 71 }); for (const a of [1.45, 2.55, 3.25]) { g.fillStyle = INK; g.beginPath(); trace(g, P(oval(a, -.25, .2, .32, 0, 9))); g.fill(); } g.restore();
  }

  /** Everything it has on. What fits depends on how many bends there are. */
  function wear(g, d, p, now) {
    const t = d.turns, on = (u) => u !== undefined && d.tail + u + p.off > d.T * 2 && d.tail + u + p.off < d.end - d.T * 2;
    if (on(t[0])) watch(g, d, p, t[0], now); if (on(t[1])) jumper(g, d, p, t[1], d.rowH * .7);
    if (on(t[2])) plaster(g, d, p, t[2]); if (on(t[3])) plate(g, d, p, t[3]); if (on(t[5])) jumper(g, d, p, t[5], d.rowH * .4); if (on(t[6])) plaster(g, d, p, t[6]);
  }

  window.Dog = { HEAD, layout, pose, half, back, sides, low, coat, boots, tail, wear, head, neck, paw, tag };
})();

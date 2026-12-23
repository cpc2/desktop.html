// The printing: a fat brush that can't hold still, flat inks laid down a little out of register, halftone dots, and an
// alphabet drawn with the same brush. Everything works in CSS pixels; the caller has scaled its context.
(function () {
  'use strict';
  const INK = '#1b1424', PAPER = '#fff2d8';
  const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /** Smooth random numbers along a line, -1 to 1. */
  const grit = new Float32Array(1024); { const r = Desk.random(77); for (let i = 0; i < 1024; i++) grit[i] = r() * 2 - 1; }
  function noise(x, seed = 0) { x += seed * 37.7; const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return mix(grit[i & 1023], grit[(i + 1) & 1023], u); }

  /** A soft curve through points [x, y]. */
  function curve(points, closed = false, step = 7) {
    const n = points.length, out = [], at = (i) => closed ? points[(i + n) % n] : points[clamp(i, 0, n - 1)];
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), m = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
      for (let j = 0; j < m; j++) {
        const t = j / m, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map((k) => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)));
      }
    }
    if (!closed) out.push(points[n - 1].slice());
    return out;
  }
  /** Points along straight lines, close enough together for the brush to wobble. */
  function dense(points, closed = false, step = 7) {
    const out = [], n = points.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = points[i], b = points[(i + 1) % n], m = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let j = 0; j < m; j++) out.push([mix(a[0], b[0], j / m), mix(a[1], b[1], j / m)]);
    }
    if (!closed) out.push(points[n - 1].slice());
    return out;
  }
  const oval = (x, y, rx, ry = rx, turn = 0, n = 0) => { const m = n || Math.max(10, Math.ceil((rx + ry) * .55)), c = Math.cos(turn), s = Math.sin(turn); return Array.from({ length: m }, (_, i) => { const a = i / m * Math.PI * 2, u = Math.cos(a) * rx, v = Math.sin(a) * ry; return [x + u * c - v * s, y + u * s + v * c]; }); };

  function trace(g, points, closed = true) { g.moveTo(points[0][0], points[0][1]); for (let i = 1; i < points.length; i++) g.lineTo(points[i][0], points[i][1]); if (closed) g.closePath(); }

  /** One stroke of the brush: thick, thin, and never quite where it was meant to go. `taper` thins the ends. A long line
      painted in pieces says with `along` how far along each point is, so that the pieces meet. */
  function brush(g, points, { width = 3, color = INK, seed = 1, taper = 0, closed = false, shake = .16, along = null } = {}) {
    const n = points.length; if (n < 2) return;
    const left = [], right = []; let run = 0;
    for (let i = 0; i < n + (closed ? 1 : 0); i++) {
      const p = points[i % n], a = closed ? points[(i - 1 + n) % n] : points[Math.max(0, i - 1)], b = closed ? points[(i + 1) % n] : points[Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
      if (i) { const q = points[(i - 1) % n]; run += Math.hypot(p[0] - q[0], p[1] - q[1]); }
      const u = i / (n - 1), end = closed ? 1 : mix(1, clamp(Math.min(u, 1 - u) * 5, .12, 1), taper), k = (along ? along(i) : run) / (width * 6);
      const join = closed ? clamp(1 - (n - i) / Math.min(n, 14), 0, 1) : 0, back = (n * run / Math.max(1, i)) / (width * 6); // a closed line ends as thick as it began
      const w = width * .5 * end * (1 + .42 * mix(noise(k, seed), noise(k - back, seed), join)), off = width * shake * mix(noise(k * .8 + 91, seed + 3), noise((k - back) * .8 + 91, seed + 3), join);
      left.push([p[0] + nx * (w + off), p[1] + ny * (w + off)]); right.push([p[0] - nx * (w - off), p[1] - ny * (w - off)]);
    }
    g.fillStyle = color; g.beginPath();
    if (closed) { trace(g, left); trace(g, right.reverse()); g.fill(); } else {
      trace(g, left.concat(right.reverse())); g.fill();
      if (taper < 1) for (const p of [points[0], points[n - 1]]) { g.beginPath(); g.arc(p[0], p[1], width * .5 * mix(1, .12, taper), 0, 7); g.fill(); }
    }
  }

  /** The dots of a halftone screen, as something to fill with. */
  const screens = new Map();
  function dots(g, color, size = .5, cell = 6, angle = .6) {
    const key = `${color}|${size}|${cell}`; let tile = screens.get(key);
    const scale = 3; // the tile is drawn larger than it is used, so the dots stay round
    if (!tile) {
      tile = Desk.canvas(cell * scale); const t = tile.getContext('2d'), c = cell * scale; t.fillStyle = color;
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1], [.5, .5]]) { t.beginPath(); t.arc(x * c, y * c, c * .5 * size, 0, 7); t.fill(); }
      screens.set(key, tile);
    }
    const p = g.createPattern(tile, 'repeat'), c = Math.cos(angle) / scale, s = Math.sin(angle) / scale;
    p.setTransform(new DOMMatrix([c, s, -s, c, 0, 0])); return p;
  }

  /** A flat shape as it comes off the press: paper left white, ink a hair out of place, a black line on top. */
  function shape(g, points, { fill, line = 3, seed = 1, slip = [1.6, 1.2], color = INK, bare = true } = {}) {
    if (fill) {
      if (bare) { g.fillStyle = PAPER; g.beginPath(); trace(g, points); g.fill(); }
      g.fillStyle = fill; g.save(); g.translate(slip[0], slip[1]); g.beginPath(); trace(g, points); g.fill(); g.restore();
    }
    if (line) brush(g, points, { width: line, seed, color, closed: true });
  }

  // ---------------------------------------------------------------- the alphabet, as strokes on a 10 high grid ("~" bends)
  const GLYPHS = {};
  const define = (text) => text.trim().split('\n').forEach((l) => {
    const [head, ...rest] = l.trim().split(' '), [c, w] = [head[0], +head.slice(1)];
    GLYPHS[c] = { w, strokes: rest.join(' ').split(';').map((s) => { s = s.trim(); const bend = s[0] === '~'; const p = (bend ? s.slice(1) : s).trim().split(/\s+/).map((q) => q.split(',').map(Number)); return bend ? curve(p, false, .9) : p; }) };
  });
  define(`
A7 0,10 3.4,0 7,10;1.3,6.7 5.8,6.4
B6 .2,0 0,10;~0,.1 4.4,.3 5,2.4 3.8,4.4 .1,4.7;~.1,4.7 5,5 6,7.4 4.6,9.6 0,10
C6.4 ~6.2,1.7 4,0 1.3,1.3 0,5 1.2,8.7 3.9,10 6.4,8.3
D6.6 .2,0 0,10;~0,.1 4,.8 6.6,4.8 4.2,9 0,10
E5.4 5.4,0 .2,0 0,10 5.4,9.9;.1,4.9 4.5,4.8
F5.3 5.3,0 .2,.1 0,10;.1,5 4.3,4.9
G6.7 ~6.2,1.7 4,0 1.3,1.3 0,5 1.2,8.7 3.8,10 6.5,8.4;6.6,9.8 6.6,5.7 3.9,5.8
H6.4 .1,0 0,10;6.3,0 6.4,10;0,5 6.4,4.8
I1 .5,0 .5,10
J4.6 ~4.4,0 4.5,6.5 3.4,9.6 1.4,9.9 0,8
K6.2 .1,0 0,10;5.8,0 .2,5.8;2,4.3 6.2,10
L5 .2,0 0,10 5,9.9
M8 0,10 .8,0 4,6.4 7.2,0 8,10
N6.6 0,10 .2,0 6.4,10 6.6,0
O7.2 ~3.7,0 1.1,1.4 0,5 1.2,8.7 3.7,10 6.1,8.6 7.2,5 6,1.3 3.5,0
P5.8 .2,0 0,10;~0,.1 4.6,.4 5.8,2.9 4.3,5.3 .1,5.7
Q7.2 ~3.7,0 1.1,1.4 0,5 1.2,8.7 3.7,10 6.1,8.6 7.2,5 6,1.3 3.5,0;4.4,7.2 7.4,10.8
R6.1 .2,0 0,10;~0,.1 4.6,.4 5.7,2.7 4.2,4.9 .1,5.3;2.6,5.4 6.1,10
S5.8 ~5.5,1.5 3.2,0 .7,1.2 .7,3.4 3,4.7 5.4,6.2 5.4,8.7 2.9,10 0,8.6
T6.4 0,.1 6.4,0;3.2,0 3.1,10
U6.5 ~.1,0 0,6 1,9.2 3.3,10 5.6,9.1 6.5,6 6.5,0
V6.6 0,0 3.4,10 6.6,0
W9.4 0,0 2.3,10 4.7,2.6 7.2,10 9.4,0
X6.4 0,0 6.4,10;6.2,0 .1,10
Y6.4 0,0 3.2,5 6.4,0;3.2,5 3.1,10
Z6 0,.1 6,0 0,10 6.1,9.9
06.6 ~3.4,0 1,1.4 0,5 1.1,8.7 3.4,10 5.6,8.6 6.6,5 5.5,1.3 3.2,0
13 0,2 2.2,0 2.1,10
25.8 ~.2,2.2 1.6,.2 4,.2 5.4,2.2 4.4,5 0,9.9;0,9.9 5.8,9.8
35.6 ~.3,1.2 2.6,0 5,1.4 4.4,3.9 2,4.7;~2,4.7 5,5.4 5.5,8 3.2,10 0,8.8
46.2 4.6,10 4.7,0 0,7 6.2,6.9
55.6 5.2,0 .9,.1 .5,4.4;~.5,4.4 3.4,3.8 5.6,6 4.8,9 2.4,10 0,8.8
66 ~5,.4 2.2,1.8 .3,5.4 .6,8.8 3,10 5.6,8.7 5.7,6 3.4,4.6 .7,6
75.8 0,.1 5.8,0 2,10
85.8 ~3,4.6 .8,3.2 .8,1 3,0 5,1 5,3.2 3,4.6 .4,6.4 .2,8.8 3,10 5.6,8.8 5.5,6.4 2.8,4.5
96 ~5.4,4 3,5.5 .5,4.2 .4,1.4 2.8,0 5.3,1.2 5.6,4.4 4,8.2 1.4,10
.1.2 .6,9.6 .7,9.9
,1.4 .9,9.3 .2,11.6
:1.2 .6,3.4 .7,3.7;.6,8.7 .7,9
;1.4 .8,3.4 .9,3.7;.9,8.8 .2,11
!1.4 .8,0 .6,6.6;.6,9.6 .7,9.9
?5 ~.1,1.9 1.8,0 4.4,.7 4.7,3 2.5,5 2.3,6.8;2.2,9.6 2.3,9.9
'1 .6,0 .4,2.6
"3 .6,0 .4,2.6;2.6,0 2.4,2.6
-4 0,5.4 4,5.2
–6 0,5.4 6,5.2
_6 0,10.6 6,10.5
+5 2.5,2.8 2.5,8;0,5.5 5,5.3
=5 0,3.9 5,3.8;0,6.9 5,6.8
/5 0,10.6 5,-.6
\\5 0,-.6 5,10.6
(2.6 ~2.6,-.6 .5,2.4 .4,7.6 2.4,10.8
)2.6 ~0,-.6 2.1,2.4 2.2,7.6 .2,10.8
[2.4 2.4,-.6 0,-.5 0,10.7 2.4,10.7
]2.4 0,-.6 2.4,-.5 2.4,10.7 0,10.7
&7 ~7,10 2,4 1.6,1.2 3.2,0 4.8,1.4 3.6,3.8 .6,6 .3,8.6 2.6,10 5,8.8 6.6,5.6
*4 2,.4 2,4.6;.1,1.4 3.9,3.6;3.9,1.4 .1,3.6
#6.6 2.3,.6 1.4,9.6;5.2,.6 4.3,9.6;.4,3.4 6.6,3.3;0,6.8 6.2,6.7
%7 6.4,0 .6,10;~1.6,0 .3,1.6 1.6,3.4 2.9,1.6 1.5,0;~5.5,6.6 4.2,8.2 5.5,10 6.8,8.2 5.4,6.6
`);
  const MARKS = { '\u0301': '3.8,-1.4 2.6,-3.2', '\u0300': '2.6,-1.4 4,-3.2', '\u0302': '1.8,-1.4 3.2,-3 4.6,-1.4', '\u0303': '1.2,-1.6 2.4,-2.8 3.8,-1.8 5,-2.9', '\u0308': '1.8,-2 1.9,-2.2;4.4,-2 4.5,-2.2', '\u030a': '3.2,-1.2 2.3,-2.2 3.2,-3.2 4.1,-2.2 3.2,-1.2', '\u030c': '1.8,-3 3.2,-1.4 4.6,-3', '\u0327': '3.6,10.4 4.2,11.6 2.8,12.6' };
  for (const k in MARKS) MARKS[k] = MARKS[k].split(';').map((s) => s.split(' ').map((q) => q.split(',').map(Number)));

  const GAP = 2.5, SPACE = 3.6;
  const ruler = Desk.canvas(1).getContext('2d'), other = (size) => `700 ${size * 1.36}px "Comic Sans MS", "Segoe UI", sans-serif`;
  function spell(text) {
    const out = [];
    for (const c of text.normalize('NFC').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/—/g, '–').replace(/…/g, '...').toUpperCase()) {
      const parts = [...c.normalize('NFD')], known = parts.length <= 3 && GLYPHS[parts[0]] && parts.slice(1).every((m) => MARKS[m]);
      if (c === ' ' || c === '\u00a0') out.push({ w: SPACE - GAP }); else if (known) out.push({ w: GLYPHS[parts[0]].w, strokes: GLYPHS[parts[0]].strokes.concat(...parts.slice(1).map((m) => MARKS[m].map((s) => s.map((p) => [p[0] + (GLYPHS[parts[0]].w - 6.4) / 2, p[1]])))) });
      else { ruler.font = other(10); out.push({ w: ruler.measureText(c).width, char: c }); }
    }
    return out;
  }
  /** Width of `text` when its capitals are `size` pixels high. */
  const measure = (text, size) => Math.max(0, spell(text).reduce((w, c) => w + c.w + GAP, -GAP)) * size / 10;
  /** Letters `size` high with their baseline at y. Neither the line nor the letters are quite straight. */
  function write(g, text, x, y, size, { color = INK, weight = .19, align = 'center', seed = 1, tidy = 0 } = {}) {
    const letters = spell(text), k = size / 10; let at = x - (align === 'center' ? measure(text, size) / 2 : align === 'right' ? measure(text, size) : 0);
    g.save(); g.strokeStyle = g.fillStyle = color; g.lineWidth = Math.max(1.1, size * weight); g.lineCap = g.lineJoin = 'round'; g.beginPath();
    letters.forEach((l, i) => {
      const loose = 1 - tidy, dy = noise(i * .9, seed) * .7 * loose, tilt = noise(i * 1.3 + 40, seed) * .07 * loose, cx = l.w / 2;
      if (l.char) { g.font = other(size); g.fillText(l.char, at, y + dy * k); }
      for (const s of l.strokes || []) s.forEach(([px, py], j) => { const u = px - cx, v = py - 5; g[j ? 'lineTo' : 'moveTo'](at + (cx + u - v * tilt) * k, y + (v + u * tilt - 5 + dy) * k); });
      at += (l.w + GAP) * k;
    });
    g.stroke(); g.restore();
  }
  /** Breaks text into at most `lines` lines no wider than `width`; what doesn't fit ends in dots. */
  function wrap(text, size, width, lines = 9) {
    const out = [], words = text.split(/\s+/).filter(Boolean); let line = '';
    const cut = (w) => { if (measure(w, size) <= width) return w; let n = w.length; while (n > 1 && measure(w.slice(0, n) + '..', size) > width) n--; return w.slice(0, n).trimEnd() + '..'; };
    for (let i = 0; i < words.length; i++) {
      const next = line ? `${line} ${words[i]}` : words[i];
      if (!line || measure(next, size) <= width) { line = next; continue; }
      if (out.length === lines - 1) { line = [line, ...words.slice(i)].join(' '); break; }
      out.push(cut(line)); line = words[i];
    }
    if (line) out.push(cut(line)); return out;
  }

  /** The hour decides which ink the background is printed in. The dog is always mustard. */
  const GROUNDS = { morning: '#4cc3ae', day: '#ff5590', evening: '#ff6a3c', night: '#3447a8' };
  const hour = (d) => { const h = d.getHours(); return h >= 6 && h < 10 ? 'morning' : h >= 10 && h < 18 ? 'day' : h >= 18 && h < 22 ? 'evening' : 'night'; };

  window.Ink = { INK, PAPER, DOG: '#ffb81c', EAR: '#e8622a', BLUSH: '#f0442e', TEAL: '#00a39b', RED: '#ea3a32', GREEN: '#5fb548', BLUE: '#3458c9', PINK: '#ff5590', GROUNDS, hour, mix, clamp, noise, curve, dense, oval, trace, brush, dots, shape, measure, write, wrap };
})();

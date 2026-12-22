// An oiled wooden desk for the board: rows of planks with staggered butt joints and bevelled seams, each board
// with its own tone, growth rings that wander and bend round the odd knot, long fibres and pores. Returns the same
// { canvas, relief } pair as CollageEngine.renderBoard, so the light layer treats it like any other board.
(function () {
  'use strict';
  function hash(x, y, s) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function rng(seed) { let t = seed >>> 0 || 1; return () => { t ^= t << 13; t ^= t >>> 17; t ^= t << 5; return (t >>> 0) / 4294967296; }; }
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const LX = -0.5, LY = -0.62, LZ = 0.605; // the same light, over your left shoulder, as the paper engine

  /** desat: how much the colour is pulled towards grey (0-1); gloss: the finish's shine for the light layer */
  function render(w, h, { color = '#9c7a58', plank = 205, seed = 7, desat = 0.3, gloss = 0.05 } = {}) {
    const r = rng(seed);
    const base = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));

    // lay the planks: each row is its own height, its boards butt together at staggered joints
    const rowOf = new Int32Array(h), rows = [];
    for (let y0 = -Math.round(r() * plank * 0.6); y0 < h;) {
      const ph = Math.round(plank * (0.82 + r() * 0.36)), segs = [];
      for (let x0 = -Math.round(r() * 1400); x0 < w;) {
        const len = Math.round(1100 + r() * 1500), knots = [];
        if (r() < 0.45) knots.push({ x: x0 + len * (0.15 + r() * 0.7), y: y0 + ph * (0.3 + r() * 0.4), s: 5 + r() * 9 });
        segs.push({ x0, x1: x0 + len, tone: 0.86 + r() * 0.24, warm: (r() - 0.5) * 0.08, ring: 14 + r() * 10, off: r() * 900, s: (r() * 1e6) | 0, knots });
        x0 += len;
      }
      rows.push({ y0, y1: y0 + ph, segs });
      for (let y = Math.max(0, y0); y < Math.min(h, y0 + ph); y++) rowOf[y] = rows.length - 1;
      y0 += ph;
    }

    const n = w * h, H = new Float32Array(n), col = new Uint8ClampedArray(n * 4);
    for (let y = 0, i = 0; y < h; y++) {
      const R = rows[rowOf[y]], v = y - R.y0, ph = R.y1 - R.y0;
      let si = 0;
      for (let x = 0; x < w; x++, i++) {
        while (R.segs[si].x1 <= x) si++;
        const S = R.segs[si];
        // growth rings, flat-sawn: bands mirrored about a centre line that wanders across the board, so they open
        // into arches ("cathedrals") where it crosses; ring widths vary, and knots push them aside
        const centre = ph * (0.5 + 1.1 * (noise(x / 1100 + S.off, 0.5, S.s + 6) - 0.5));
        const ringW = S.ring * (0.7 + 0.6 * noise(x / 520, v / 140, S.s + 7));
        let t = (Math.abs(v - centre) * (1 + 0.25 * noise(x / 300, v / 60, S.s + 8)) + 14 * noise(x / 480 + S.off, v / 120, S.s) + 2.5 * noise(x / 190, v / 40, S.s + 1)) / ringW;
        let knot = 0;
        for (const k of S.knots) {
          const dx = (x - k.x) / 2.6, dy = y - k.y, d = Math.sqrt(dx * dx + dy * dy);
          t += (dy >= 0 ? 1 : -1) * 2.2 * Math.exp(-((d / (k.s * 3)) ** 2));
          if (d < k.s * 1.3) { knot = Math.max(knot, 1 - d / (k.s * 1.3)); t = d / 2.2 + S.off; }
        }
        const f = t - Math.floor(t);
        const late = smooth(0.55, 0.78, f) * (1 - smooth(0.86, 1, f)); // the dark latewood band of each ring
        const fibre = noise(x / 30, y / 0.85, S.s + 2) - 0.5, fine = noise(x / 5, y / 0.6, S.s + 3) - 0.5;
        // open grain: short dark pore dashes along the fibres, thickest in the latewood
        const pore = hash(x >> 2, y, S.s + 5) > 0.962 - 0.05 * late ? 1 : 0;
        // the bare, oiled surface: a fine tooth the light picks up, and faint flecks
        const tooth = (noise(x / 1.4, y / 1.4, S.s + 10) - 0.5) + 0.7 * (noise(x / 7, y / 0.8, S.s + 11) - 0.5);
        const fleck = hash(x, y, S.s + 12) - 0.5;
        const streak = noise(x / 260, v / 9, S.s + 9) - 0.5; // long colour streaks running along the board
        let dark = 0.3 * late + 0.16 * fibre + 0.06 * fine + 0.18 * streak + 0.26 * (noise(x / 700, v / 260, S.s + 4) - 0.5)
          + pore * 0.28 + 0.05 * fleck + 0.06 * tooth + knot * 0.7;
        // the seams: a bevel down into a dark gap between rows and at every joint
        const e = Math.min(v, ph - 1 - v, x - S.x0, S.x1 - 1 - x);
        let hh = -0.3 * late + 0.2 * fibre + 0.08 * fine + 0.3 * tooth - 0.35 * pore - knot * 0.4;
        if (e < 4) { hh -= (1 - e / 4) * 2.2; dark += (1 - e / 4) * (e < 1.2 ? 0.9 : 0.25); }
        H[i] = hh;
        const k = S.tone * (1.13 - 0.5 * Math.min(1.25, Math.max(-0.25, dark))), j = i * 4;
        // the darker the wood, the less saturated, as real timber goes greyer in its latewood and pores
        let cr = base[0] * k * (1 + S.warm), cg = base[1] * k, cb = base[2] * k * (1 - S.warm * 1.5);
        const lum = 0.3 * cr + 0.59 * cg + 0.11 * cb, grey = desat + 0.15 * Math.max(0, dark);
        col[j] = cr + (lum - cr) * grey; col[j + 1] = cg + (lum - cg) * grey; col[j + 2] = cb + (lum - cb) * grey;
      }
    }

    // light it from the height map, and write the surface normals + the finish's gloss for the light layer
    const c = document.createElement('canvas'), rel = document.createElement('canvas');
    c.width = rel.width = w; c.height = rel.height = h;
    const ctx = c.getContext('2d'), id = ctx.createImageData(w, h), d = id.data, rid = new ImageData(w, h), rd = rid.data;
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const sx = x > 0 && x < w - 1 ? (H[i + 1] - H[i - 1]) * 0.5 : 0, sy = y > 0 && y < h - 1 ? (H[i + w] - H[i - w]) * 0.5 : 0;
        const len = Math.sqrt(sx * sx + sy * sy + 1), sh = (LZ - sx * LX - sy * LY) / (len * LZ), j = i * 4;
        d[j] = col[j] * sh; d[j + 1] = col[j + 1] * sh; d[j + 2] = col[j + 2] * sh; d[j + 3] = 255;
        rd[j] = (-sx / len) * 127.5 + 127.5; rd[j + 1] = (-sy / len) * 127.5 + 127.5; rd[j + 2] = gloss * 255; rd[j + 3] = 255;
      }
    }
    ctx.putImageData(id, 0, 0);
    rel.getContext('2d').putImageData(rid, 0, 0);
    return { canvas: c, relief: rel };
  }

  window.WoodBoard = { render };
})();

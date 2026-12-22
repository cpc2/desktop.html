// Collage Studio's paper engine, flattened into one classic script.
(function () {
// Piece render pipeline: source + cut mask -> a printed, cut, handled piece of paper.
//
// Every piece comes out as two canvases:
//   canvas  the colour you see, with the print process, paper stock, creases and a fixed top-left light baked in
//   relief  a surface map (R,G = normal, B = gloss, A = paper coverage) that the light layer (site/lit.js)
//           uses to slide reflections over the paper as the camera moves
//
// All sizes are given in *board pixels*. `unit` is source px per board px (1 / object scale) and `q` is the
// render scale relative to the source, so u = unit * q is "render px per board px". Noise is anchored to
// board-px coordinates, which keeps a low-res preview and the full render looking like the same piece.

// ---------------------------------------------------------------- paper stocks
// tint = colour of the bare sheet, dmin = how grey the blackest ink is, core = how white the torn inside is,
// fleck = visible fibres, crack = how readily the printed surface cracks white along a crease
const STOCKS = {
  none:      { tint: [1, 1, 1],             dmin: 0,    core: 0.9,  fleck: 0,    crack: 0.5 },
  coated:    { tint: [0.985, 0.98, 0.965],  dmin: 0.02, core: 1,    fleck: 0,    crack: 1 },
  offset:    { tint: [0.965, 0.948, 0.91],  dmin: 0.06, core: 0.8,  fleck: 0.12, crack: 0.5 },
  newsprint: { tint: [0.875, 0.855, 0.8],   dmin: 0.15, core: 0.62, fleck: 0.55, crack: 0.15 },
  photo:     { tint: [0.99, 0.985, 0.975],  dmin: 0,    core: 1,    fleck: 0,    crack: 0.8 },
  cotton:    { tint: [0.955, 0.935, 0.885], dmin: 0.05, core: 0.6,  fleck: 0.22, crack: 0.1 },
  kraft:     { tint: [0.74, 0.6, 0.44],     dmin: 0.08, core: 0.25, fleck: 0.9,  crack: 0.1 },
};
const STOCK_LABELS = {
  none: 'plain', coated: 'coated magazine', offset: 'uncoated book', newsprint: 'newsprint',
  photo: 'photo paper', cotton: 'cotton rag', kraft: 'kraft',
};

// ---------------------------------------------------------------- looks
const BASE_LOOK = {
  brightness: 0, contrast: 0, saturation: 0, hue: 0, warmth: 0,
  bw: 0, sepia: 0, fade: 0, cast: 0, age: 0, posterize: 0,
  plates: 'cmyk', screen: 'none', halftone: 0, halftoneSize: 3, misreg: 0,
  inkA: '#1c1a19', inkB: '#ff4f9a', toner: 0,
  stock: 'none', through: 0, grain: 0,
};

/** Each preset is a print process + stock (`look`) and the surface finish that goes with it (`finish`). */
const LOOK_PRESETS = {
  original:       { look: {}, finish: { gloss: 0.35, tooth: 0.2 } },
  magazine:       { look: { contrast: 0.08, saturation: 0.04, screen: 'dots', halftone: 0.45, halftoneSize: 2.6, misreg: 0.25, stock: 'coated', age: 0.06, grain: 0.06 }, finish: { gloss: 0.75, tooth: 0.08 } },
  '70s':          { look: { contrast: -0.04, saturation: -0.12, warmth: 0.18, fade: 0.42, cast: -0.55, screen: 'dots', halftone: 0.7, halftoneSize: 3.4, misreg: 0.7, stock: 'offset', age: 0.5, grain: 0.14 }, finish: { gloss: 0.3, tooth: 0.3 } },
  'sun-bleached': { look: { brightness: 0.04, contrast: -0.1, fade: 0.85, cast: 0.9, screen: 'dots', halftone: 0.4, halftoneSize: 3, misreg: 0.3, stock: 'offset', age: 0.2, grain: 0.1 }, finish: { gloss: 0.15, tooth: 0.35 } },
  photo:          { look: { contrast: 0.1, saturation: 0.06, warmth: 0.05, stock: 'photo', grain: 0.1 }, finish: { gloss: 0.95, tooth: 0 } },
  'old photo':    { look: { bw: 1, sepia: 0.9, contrast: 0.14, fade: 0.14, cast: -0.3, stock: 'photo', age: 0.55, grain: 0.3 }, finish: { gloss: 0.4, tooth: 0.12 } },
  'b&w photo':    { look: { bw: 1, contrast: 0.18, stock: 'photo', grain: 0.28 }, finish: { gloss: 0.85, tooth: 0.02 } },
  newsprint:      { look: { bw: 1, contrast: 0.12, plates: 'k', screen: 'dots', halftone: 1, halftoneSize: 4.2, inkA: '#2a2826', stock: 'newsprint', age: 0.3, through: 0.55, grain: 0.12 }, finish: { gloss: 0.04, tooth: 0.75 } },
  comic:          { look: { saturation: 0.3, contrast: 0.18, screen: 'dots', halftone: 1, halftoneSize: 6.5, misreg: 1, stock: 'newsprint', age: 0.2, through: 0.2, grain: 0.08 }, finish: { gloss: 0.06, tooth: 0.6 } },
  xerox:          { look: { bw: 1, contrast: 0.75, plates: 'k', screen: 'grain', halftone: 1, halftoneSize: 3, inkA: '#161514', toner: 0.8, stock: 'offset', grain: 0.1 }, finish: { gloss: 0.12, tooth: 0.3 } },
  riso:           { look: { contrast: 0.15, plates: 'duo', screen: 'grain', halftone: 1, halftoneSize: 3.2, misreg: 1.2, inkA: '#2a4fd0', inkB: '#ff5a8a', stock: 'cotton', grain: 0.1 }, finish: { gloss: 0.03, tooth: 0.7 } },
  engraving:      { look: { bw: 1, contrast: 0.2, plates: 'k', screen: 'lines', halftone: 1, halftoneSize: 3.4, inkA: '#2b211a', stock: 'cotton', age: 0.45, grain: 0.1 }, finish: { gloss: 0.04, tooth: 0.55 } },
  cyanotype:      { look: { bw: 1, contrast: 0.15, plates: 'k', screen: 'none', inkA: '#12355f', stock: 'cotton', age: 0.1, grain: 0.15 }, finish: { gloss: 0.02, tooth: 0.85 } },
};
/** Full look for a preset name (every key present, so switching presets never leaves stale values behind). */
const lookFor = (name) => ({ ...BASE_LOOK, ...(LOOK_PRESETS[name] || LOOK_PRESETS.original).look, preset: name });
const DEFAULT_LOOK = lookFor('magazine');

// ---------------------------------------------------------------- paper surface + handling
const DEFAULT_PAPER = {
  preset: 'fresh',
  gloss: 0.75, tooth: 0.08,
  crumple: 0, crumpleSize: 0.5, wrinkle: 0, fold: 'none', foldDepth: 0.5, wear: 0, curl: 0,
  seed: 1,
};
const FRESH = { crumple: 0, crumpleSize: 0.5, wrinkle: 0, fold: 'none', foldDepth: 0.5, wear: 0, curl: 0 };
const PAPER_PRESETS = {
  fresh:       { ...FRESH },
  glued:       { ...FRESH, wrinkle: 0.5, curl: 0.1 },
  handled:     { ...FRESH, crumple: 0.22, crumpleSize: 0.7, wear: 0.25, curl: 0.2 },
  crumpled:    { ...FRESH, crumple: 0.65, crumpleSize: 0.5, wear: 0.3 },
  'balled up': { ...FRESH, crumple: 1, crumpleSize: 0.25, wrinkle: 0.2, wear: 0.55 },
  folded:      { ...FRESH, fold: 'quarters', foldDepth: 0.6, wear: 0.15 },
  'old map':   { ...FRESH, fold: 'map', foldDepth: 0.8, wrinkle: 0.2, wear: 0.5 },
};
const FOLDS = ['none', 'half', 'thirds', 'quarters', 'map'];

// ---------------------------------------------------------------- edges
const DEFAULT_EDGE = {
  preset: 'scissors',
  style: 'scissors', rough: 0.5, wobble: 0.35, border: 0, borderColor: '#fbf8f1', fibre: 0.6,
  shadow: 0.5, tape: 'none', tapeKind: 'paper', tapeColor: '#efe6c8', seed: 1,
};
const EDGE_PRESETS = {
  clean:      { style: 'clean', rough: 0, wobble: 0, border: 0 },
  scissors:   { style: 'scissors', rough: 0.5, wobble: 0.35, border: 0 },
  'hand cut': { style: 'scissors', rough: 0.35, wobble: 0.8, border: -6 },
  sticker:    { style: 'scissors', rough: 0.45, wobble: 0.3, border: 10, borderColor: '#ffffff' },
  torn:       { style: 'torn', rough: 0.6, wobble: 0.45, border: 0, fibre: 0.65 },
  'torn rim': { style: 'torn', rough: 0.6, wobble: 0.4, border: 7, borderColor: '#f7f3e8', fibre: 0.5 },
  'torn raw': { style: 'torn', rough: 0.75, wobble: 0.55, border: 0, fibre: 0.15 },
};
const TAPE_KINDS = { paper: 'masking tape', clear: 'clear tape', washi: 'washi tape' };

/** Bring a piece saved by an older version up to the current shape. Returns true if it changed. */
function migratePiece(p) {
  if (p.paper && p.look?.plates) return false;
  const oldLook = p.look || {};
  const renamed = { faded: 'sun-bleached', sepia: 'old photo', 'b&w': 'b&w photo', 'pop dots': 'comic' };
  const name = renamed[oldLook.preset] || oldLook.preset;
  if (LOOK_PRESETS[name]) p.look = lookFor(name);
  else p.look = { ...BASE_LOOK, ...oldLook, screen: oldLook.halftone > 0 ? 'dots' : 'none', preset: 'custom' };
  const finish = (LOOK_PRESETS[name] || LOOK_PRESETS.original).finish;
  p.paper = { ...DEFAULT_PAPER, ...finish, seed: p.edge?.seed || 1 };
  if (p.edge) {
    if (p.edge.preset === 'torn') p.edge.preset = 'torn rim';
    p.edge = { ...DEFAULT_EDGE, ...p.edge };
    if (p.edge.preset === 'torn raw') p.edge.fibre = 0.15;
  }
  return true;
}

// ---------------------------------------------------------------- noise
function hash2(x, y, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function valueNoise(x, y, seed, smooth) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  if (smooth) { fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); }
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function makeRng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}
const smooth01 = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const COS = new Float32Array(1024);
for (let i = 0; i < 1024; i++) COS[i] = Math.cos((i / 1024) * Math.PI * 2);
const cosT = (x) => COS[((x - Math.floor(x)) * 1024) & 1023];

// ---------------------------------------------------------------- helpers
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
const ctx2d = (c) => c.getContext('2d', { willReadFrequently: true });

function hexToRgb(hex) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || '');
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [255, 255, 255];
}
const hex01 = (hex) => hexToRgb(hex).map((v) => v / 255);

function alphaBBox(data, w, h, thr) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > thr) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** Signed distance (px) to the edge of an alpha mask: negative inside, positive outside. */
function signedDistance(alpha, w, h) {
  const n = w * h, d = new Float32Array(n), BIG = 1e5;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const a = alpha[i];
      if (a > 0 && a < 255) { d[i] = Math.abs(a / 255 - 0.5); continue; }
      const s = a >= 128;
      const edge = (x > 0 && (alpha[i - 1] >= 128) !== s) || (x < w - 1 && (alpha[i + 1] >= 128) !== s)
        || (y > 0 && (alpha[i - w] >= 128) !== s) || (y < h - 1 && (alpha[i + w] >= 128) !== s);
      d[i] = edge ? 0.5 : BIG;
    }
  }
  const D2 = 1.41421;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      let v = d[i];
      if (x > 0 && d[i - 1] + 1 < v) v = d[i - 1] + 1;
      if (y > 0) {
        if (d[i - w] + 1 < v) v = d[i - w] + 1;
        if (x > 0 && d[i - w - 1] + D2 < v) v = d[i - w - 1] + D2;
        if (x < w - 1 && d[i - w + 1] + D2 < v) v = d[i - w + 1] + D2;
      }
      d[i] = v;
    }
  }
  for (let y = h - 1, i = n - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--, i--) {
      let v = d[i];
      if (x < w - 1 && d[i + 1] + 1 < v) v = d[i + 1] + 1;
      if (y < h - 1) {
        if (d[i + w] + 1 < v) v = d[i + w] + 1;
        if (x < w - 1 && d[i + w + 1] + D2 < v) v = d[i + w + 1] + D2;
        if (x > 0 && d[i + w - 1] + D2 < v) v = d[i + w - 1] + D2;
      }
      d[i] = v;
    }
  }
  for (let i = 0; i < n; i++) if (alpha[i] >= 128) d[i] = -d[i];
  return d;
}

/**
 * Soft matte edges (an AI cut, a feathered brush) still carry some of the old background's colour, which shows up
 * as a dark or coloured rim around the piece. Give each partly transparent pixel the colour of the nearest solid
 * pixel of the picture instead. Rewrites px in place.
 */
function decontaminate(px, srcA, w, h) {
  const R = 3, SOLID = 250;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const a = srcA[i];
      if (a === 0 || a >= SOLID) continue;
      let best = -1, bd = 1e9;
      for (let dy = -R; dy <= R; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx, d = dx * dx + dy * dy;
          if (d < bd && srcA[j] >= SOLID) { bd = d; best = j; }
        }
      }
      if (best >= 0) {
        const s = best * 4, t = i * 4;
        px[t] = px[s]; px[t + 1] = px[s + 1]; px[t + 2] = px[s + 2];
      }
    }
  }
}

function bil(arr, gw, gh, gx, gy) {
  const x0 = gx | 0, y0 = gy | 0;
  const x1 = x0 + 1 < gw ? x0 + 1 : x0, y1 = y0 + 1 < gh ? y0 + 1 : y0;
  const fx = gx - x0, fy = gy - y0;
  const a = arr[y0 * gw + x0], b = arr[y0 * gw + x1], c = arr[y1 * gw + x0], d = arr[y1 * gw + x1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

// ---------------------------------------------------------------- tone (what the picture looked like before printing)
function hueMatrix(deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ];
}

function toneStage(px, srcA, n, L) {
  const hm = L.hue ? hueMatrix(L.hue) : null;
  const sat = 1 + L.saturation, con = 1 + L.contrast * (L.contrast > 0 ? 1.5 : 1);
  const bri = L.brightness * 70, warm = L.warmth * 28;
  const levels = L.posterize >= 2 ? Math.round(L.posterize) : 0;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    if (!srcA[p]) continue;
    let r = px[i], g = px[i + 1], b = px[i + 2];
    if (hm) {
      const r2 = hm[0] * r + hm[1] * g + hm[2] * b, g2 = hm[3] * r + hm[4] * g + hm[5] * b, b2 = hm[6] * r + hm[7] * g + hm[8] * b;
      r = r2; g = g2; b = b2;
    }
    let lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (sat !== 1) { r = lum + (r - lum) * sat; g = lum + (g - lum) * sat; b = lum + (b - lum) * sat; }
    if (warm) { r += warm; g += warm * 0.3; b -= warm; }
    r += bri; g += bri; b += bri;
    if (con !== 1) { r = (r - 128) * con + 128; g = (g - 128) * con + 128; b = (b - 128) * con + 128; }
    if (L.bw) {
      lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r += (lum - r) * L.bw; g += (lum - g) * L.bw; b += (lum - b) * L.bw;
    }
    if (L.sepia) {
      // toned silver print: deep brown shadows up to cream highlights
      let t = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      let sr, sg, sb;
      if (t < 0.5) { const k = t * 2; sr = 50 + (160 - 50) * k; sg = 32 + (124 - 32) * k; sb = 20 + (92 - 20) * k; }
      else { const k = (t - 0.5) * 2; sr = 160 + (254 - 160) * k; sg = 124 + (241 - 124) * k; sb = 92 + (214 - 92) * k; }
      r += (sr - r) * L.sepia; g += (sg - g) * L.sepia; b += (sb - b) * L.sepia;
    }
    if (levels) {
      const q = 255 / (levels - 1);
      r = Math.round(r / q) * q; g = Math.round(g / q) * q; b = Math.round(b / q) * q;
    }
    px[i] = r; px[i + 1] = g; px[i + 2] = b;
  }
}

// ---------------------------------------------------------------- print (ink on white paper)
const INK = { c: [0.05, 0.62, 0.86], m: [0.86, 0.1, 0.47], y: [0.99, 0.9, 0.1], k: [0.11, 0.1, 0.1] };

function makeScreen(type, cell, angleDeg, seed) {
  const a = (angleDeg * Math.PI) / 180, ca = Math.cos(a) / cell, sa = Math.sin(a) / cell;
  const aaw = Math.min(0.6, 1.15 / cell);
  if (type === 'dots') {
    return (cov, x, y) => {
      const t = 0.5 + 0.25 * (cosT(x * ca + y * sa) + cosT(y * ca - x * sa));
      const v = (cov * (1 + aaw) - aaw * 0.5 - t) / aaw + 0.5;
      return v <= 0 ? 0 : v >= 1 ? 1 : v;
    };
  }
  if (type === 'lines') {
    const w2 = aaw * 2;
    return (cov, x, y) => {
      const uu = x * ca + y * sa;
      const vv = y * ca - x * sa + 0.13 * cosT(uu * 0.21 + 0.3) + 0.05 * cosT(uu * 0.83);
      const t1 = Math.abs(2 * (vv - Math.floor(vv)) - 1);
      const c1 = cov * 1.5 > 1 ? 1 : cov * 1.5;
      let v = (c1 * (1 + w2) - w2 * 0.5 - t1) / w2 + 0.5;
      const c2 = (cov - 0.52) * 1.8;
      if (c2 > 0) { // cross-hatch in the shadows
        const t2 = Math.abs(2 * (uu - Math.floor(uu)) - 1);
        const v2 = (c2 - t2) / w2 + 0.5;
        if (v2 > v) v = v2;
      }
      return v <= 0 ? 0 : v >= 1 ? 1 : v;
    };
  }
  const gs = Math.max(1, cell * 0.3);
  return (cov, x, y) => {
    const t = 0.6 * hash2(Math.floor(x / gs), Math.floor(y / gs), seed) + 0.4 * valueNoise(x / (gs * 2.7), y / (gs * 2.7), seed + 1, true);
    const v = (cov - t) * 3.2 + 0.5;
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  };
}

/** Turn the toned picture into ink on a white sheet. Rewrites px in place. */
function printStage(px, srcA, w, h, L, stock, u, ox0, oy0, seed) {
  const n = w * h, dmin = stock.dmin, keep = 1 - dmin;
  const cell = Math.max(0.5, L.halftoneSize) * u;
  const scr = L.screen;
  let ht = scr === 'none' ? 0 : L.halftone;
  if (scr !== 'grain') ht *= smooth01(1.7, 3.2, cell); // too fine to resolve at this size: print it as continuous tone
  const mis = L.misreg || 0;
  const plates = L.plates;
  const off = (dx, dy) => Math.round(dy * mis * u) * w + Math.round(dx * mis * u);
  // fading: which inks have gone. cast < 0: the cyan went and the print turned warm and reddish, like an old
  // snapshot; cast > 0: yellow and magenta went and it turned pale blue, like a poster left in a shop window.
  // Black ink is carbon and barely fades at all.
  const fade = L.fade || 0, cast = L.cast || 0;
  const fc = 1 - fade * Math.min(1, Math.max(0.05, 0.4 - 0.5 * cast)), fm = 1 - fade * Math.min(1, Math.max(0.05, 0.4 + 0.35 * cast));
  const fy = 1 - fade * Math.min(1, Math.max(0.05, 0.4 + 0.6 * cast)), fk = 1 - fade * (L.stock === 'photo' ? 0.4 : 0.22);

  if (plates === 'cmyk') {
    if (ht < 0.004 && mis < 0.004 && fade < 0.004) {
      if (dmin > 0) {
        for (let p = 0, i = 0; p < n; p++, i += 4) {
          if (!srcA[p]) continue;
          px[i] = px[i] * keep + dmin * 255; px[i + 1] = px[i + 1] * keep + dmin * 255; px[i + 2] = px[i + 2] * keep + dmin * 255;
        }
      }
      return;
    }
    const C = new Uint8Array(n), M = new Uint8Array(n), Y = new Uint8Array(n), K = new Uint8Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      if (!srcA[p]) continue;
      const c = 255 - px[i], m = 255 - px[i + 1], y = 255 - px[i + 2];
      const k = Math.min(c, m, y) * 0.9, d = 255 - k;
      K[p] = k * fk;
      if (d > 0.5) { C[p] = ((c - k) / d) * 255 * fc; M[p] = ((m - k) / d) * 255 * fm; Y[p] = ((y - k) / d) * 255 * fy; }
    }
    const oc = off(0.9, 0.35), om = off(-0.55, 0.75), oy = off(0.25, -0.9);
    const sC = ht ? makeScreen(scr, cell, 15, seed + 11) : null, sM = ht ? makeScreen(scr, cell, 75, seed + 12) : null;
    const sY = ht ? makeScreen(scr, cell, 0, seed + 13) : null, sK = ht ? makeScreen(scr, cell, 45, seed + 14) : null;
    const { c: IC, m: IM, y: IY, k: IK } = INK;
    for (let yy = 0, p = 0; yy < h; yy++) {
      const yr = yy + oy0;
      for (let xx = 0; xx < w; xx++, p++) {
        if (!srcA[p]) continue;
        const i = p * 4, xr = xx + ox0;
        let j = p + oc; const c = (j >= 0 && j < n && srcA[j] ? C[j] : C[p]) / 255;
        j = p + om; const m = (j >= 0 && j < n && srcA[j] ? M[j] : M[p]) / 255;
        j = p + oy; const y = (j >= 0 && j < n && srcA[j] ? Y[j] : Y[p]) / 255;
        const k = K[p] / 255;
        // continuous-tone version (exactly the picture when the plates line up)
        let r = (1 - c) * (1 - k), g = (1 - m) * (1 - k), b = (1 - y) * (1 - k);
        if (ht) {
          const ic = sC(c, xr, yr), im = sM(m, xr, yr), iy = sY(y, xr, yr), ik = sK(k, xr, yr);
          const sr = (1 - ic * (1 - IC[0])) * (1 - im * (1 - IM[0])) * (1 - iy * (1 - IY[0])) * (1 - ik * (1 - IK[0]));
          const sg = (1 - ic * (1 - IC[1])) * (1 - im * (1 - IM[1])) * (1 - iy * (1 - IY[1])) * (1 - ik * (1 - IK[1]));
          const sb = (1 - ic * (1 - IC[2])) * (1 - im * (1 - IM[2])) * (1 - iy * (1 - IY[2])) * (1 - ik * (1 - IK[2]));
          r += (sr - r) * ht; g += (sg - g) * ht; b += (sb - b) * ht;
        }
        px[i] = (r * keep + dmin) * 255; px[i + 1] = (g * keep + dmin) * 255; px[i + 2] = (b * keep + dmin) * 255;
      }
    }
    return;
  }

  // spot inks: one (k) or two (duo) plates of a single colour each
  const duo = plates === 'duo';
  const A = new Uint8Array(n), B = duo ? new Uint8Array(n) : null;
  const toner = L.toner || 0;
  for (let yy = 0, p = 0; yy < h; yy++) {
    const Yb = (yy + oy0) / u;
    for (let xx = 0; xx < w; xx++, p++) {
      if (!srcA[p]) continue;
      const i = p * 4, r = px[i], g = px[i + 1], b = px[i + 2];
      let a = 255 - (0.299 * r + 0.587 * g + 0.114 * b);
      if (duo) { a = a * 0.8 + (255 - r) * 0.2; B[p] = (255 - b) * (1 - fade * 0.6); }
      if (toner) {
        const Xb = (xx + ox0) / u;
        // a tired copier: streaks down the page, patches where the toner didn't take, stray specks
        a += toner * 46 * (valueNoise(Xb / 5.5, Yb / 420, seed + 21, true) - 0.5);
        const drop = valueNoise(Xb / 70, Yb / 70, seed + 22, true) * 0.55 + valueNoise(Xb / 17, Yb / 17, seed + 24, true) * 0.3 + valueNoise(Xb / 4, Yb / 4, seed + 25, true) * 0.15;
        if (drop > 0.55) a *= 1 - toner * 0.7 * smooth01(0.55, 0.72, drop);
        if (hash2(Math.floor(Xb / 1.2), Math.floor(Yb / 1.2), seed + 23) > 1 - toner * 0.0035) a = 255;
        a = (a - 128) * (1 + toner) + 128;
      }
      a *= 1 - fade * 0.5;
      A[p] = a < 0 ? 0 : a > 255 ? 255 : a;
    }
  }
  const sA = ht ? makeScreen(scr, cell, 45, seed + 14) : null;
  const sB = ht && duo ? makeScreen(scr, cell, 15, seed + 15) : null;
  const ob = duo ? off(1.1, -0.6) : 0;
  const ia = hex01(L.inkA), ib = hex01(L.inkB);
  for (let yy = 0, p = 0; yy < h; yy++) {
    const yr = yy + oy0;
    for (let xx = 0; xx < w; xx++, p++) {
      if (!srcA[p]) continue;
      const i = p * 4, xr = xx + ox0;
      let a = A[p] / 255;
      if (ht) a += (sA(a, xr, yr) - a) * ht;
      a *= keep;
      let r = 1 - a * (1 - ia[0]), g = 1 - a * (1 - ia[1]), b = 1 - a * (1 - ia[2]);
      if (duo) {
        const j = p + ob;
        let bb = (j >= 0 && j < n && srcA[j] ? B[j] : B[p]) / 255;
        if (ht) bb += (sB(bb, xr, yr) - bb) * ht;
        bb *= keep * 0.92;
        r *= 1 - bb * (1 - ib[0]); g *= 1 - bb * (1 - ib[1]); b *= 1 - bb * (1 - ib[2]);
      }
      px[i] = r * 255; px[i + 1] = g * 255; px[i + 2] = b * 255;
    }
  }
}

// ---------------------------------------------------------------- show-through (the other side of the page)
const WORDS = 'the of and to in a is that for it as was with be by on not he this are or his from at which but have an had they you were their one all we can her has there been if more when will would who so no said out up into than them only new some could time these two may then first any like now such over man even most made after also did many before must through years where much way well down should because each just those people how too little state good very make world still own see men work long get here between both life being under never day same another know while last might us great old year off come since against go came right used take three'.split(' ');

function ghostText(w, h, u, seed) {
  const c = makeCanvas(w, h), ctx = ctx2d(c), rng = makeRng(seed + 31);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.rotate((rng() - 0.5) * 0.05 + (rng() < 0.25 ? Math.PI / 2 : 0));
  ctx.scale(-1, 1); // we are reading it from behind
  const R = Math.hypot(w, h) / 2 + 4;
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'top';
  const colW = 128 * u, gut = 11 * u, lh = 9.2 * u, fs = 7.4 * u;
  const body = `${fs}px Georgia, 'Times New Roman', serif`, head = `bold ${fs * 2.7}px Georgia, 'Times New Roman', serif`;
  const word = () => WORDS[(rng() * WORDS.length) | 0];
  const line = (len) => { let s = word(); while (s.length < len) s += ' ' + word(); return s; };
  for (let x = -R - rng() * colW; x < R; x += colW + gut) {
    let y = -R - rng() * 40 * u;
    while (y < R) {
      const r = rng();
      if (r < 0.05) {
        ctx.font = head;
        const lines = 1 + ((rng() * 2) | 0);
        for (let k = 0; k < lines; k++, y += fs * 3.1) ctx.fillText(line(9), x, y, colW);
        y += lh * 0.6;
      } else if (r < 0.08) {
        ctx.globalAlpha = 0.45;
        ctx.fillRect(x, y, colW, colW * (0.5 + rng() * 0.3));
        ctx.globalAlpha = 1;
        y += colW * 0.82 + lh;
      } else {
        ctx.font = body;
        const lines = 4 + ((rng() * 13) | 0);
        for (let k = 0; k < lines; k++, y += lh) ctx.fillText(line(k === lines - 1 ? 14 : 38), x, y, k === lines - 1 ? undefined : colW);
        y += lh * 0.7;
      }
    }
  }
  const d = ctx.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = d[i * 4];
  return g;
}

// ---------------------------------------------------------------- handling: crumples, glue wrinkles, folds
function foldLines(kind, bb, rng) {
  const w = bb.x1 - bb.x0, h = bb.y1 - bb.y0, cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
  const tall = h >= w;
  const jit = () => (rng() - 0.5) * 0.03;
  // a line across the long side at fraction f (0..1), or across the short side when `other`
  const mk = (f, other, sign, dep = -1) => {
    const alongY = tall !== other; // true: the crease runs left-right, at a given y
    const a = (alongY ? Math.PI / 2 : 0) + jit();
    const ff = f + (rng() - 0.5) * 0.02;
    return { x: alongY ? cx : bb.x0 + w * ff, y: alongY ? bb.y0 + h * ff : cy, nx: Math.cos(a), ny: Math.sin(a), sign, dep };
  };
  if (kind === 'half') return [mk(0.5, false, 1)];
  if (kind === 'thirds') return [mk(1 / 3, false, 1), mk(2 / 3, false, 1)];
  if (kind === 'quarters') return [mk(0.5, false, 1), mk(0.5, true, 1, 0)];
  if (kind === 'map') return [mk(0.25, false, -1), mk(0.5, false, 1), mk(0.75, false, -1), mk(0.5, true, 1, 1)];
  return [];
}

/** Coarse (about one sample per board px) slope + crease fields for the damage a piece has taken. */
function buildDamage(PP, ow, oh, u, ox0, oy0, bbB) {
  const cr = PP.crumple, wr = PP.wrinkle, fold = PP.fold && PP.fold !== 'none' ? PP.foldDepth : 0;
  if (cr <= 0 && wr <= 0 && fold <= 0) return null;
  const seed = PP.seed | 0;
  const step = Math.max(1, Math.round(u));
  const gw = Math.ceil(ow / step) + 2, gh = Math.ceil(oh / step) + 2, gn = gw * gh;
  const sx = new Float32Array(gn), sy = new Float32Array(gn), ridge = new Float32Array(gn), valley = new Float32Array(gn);
  const bstep = step / u;
  const hw = wr > 0 ? new Float32Array(gn) : null;
  const rng = makeRng(seed + 300);
  const wa = rng() * Math.PI, wc = Math.cos(wa), ws = Math.sin(wa);
  const lines = fold > 0 ? foldLines(PP.fold, bbB, rng) : [];
  const S1 = 34 + PP.crumpleSize * 150;
  const octs = [[S1, 0.3 * cr, seed + 200], [S1 / 2.3, 0.22 * cr, seed + 203], [S1 / 5.5, 0.12 * cr, seed + 206]];
  const TAU = Math.PI * 2;
  for (let gy = 0, gi = 0; gy < gh; gy++) {
    const Y = (gy * step + oy0) / u;
    for (let gx = 0; gx < gw; gx++, gi++) {
      const X = (gx * step + ox0) / u;
      let ax = 0, ay = 0, rd = 0, vl = 0;
      if (cr > 0) {
        // crumpled paper = flat facets, each tilted its own way, meeting in sharp creases (a warped Voronoi mesh)
        const wx = X + (valueNoise(X / 70, Y / 70, seed + 210, true) - 0.5) * S1 * 0.2;
        const wy = Y + (valueNoise(X / 70 + 31.7, Y / 70 + 11.3, seed + 211, true) - 0.5) * S1 * 0.2;
        for (let o = 0; o < 3; o++) {
          const S = octs[o][0], amp = octs[o][1], sd = octs[o][2];
          const px = wx / S, py = wy / S, cx = Math.floor(px), cy = Math.floor(py);
          let d1 = 1e9, d2 = 1e9, i1 = 0, j1 = 0, i2 = 0, j2 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0;
          for (let j = -1; j <= 1; j++) {
            for (let i = -1; i <= 1; i++) {
              const ix = cx + i, iy = cy + j;
              const dx = ix + hash2(ix, iy, sd) - px, dy = iy + hash2(ix, iy, sd + 1) - py;
              const d = dx * dx + dy * dy;
              if (d < d1) { d2 = d1; i2 = i1; j2 = j1; x2 = x1; y2 = y1; d1 = d; i1 = ix; j1 = iy; x1 = dx; y1 = dy; }
              else if (d < d2) { d2 = d; i2 = ix; j2 = iy; x2 = dx; y2 = dy; }
            }
          }
          const a1 = hash2(i1, j1, sd + 2) * TAU, m1 = Math.sqrt(hash2(i1, j1, sd + 3)) * amp;
          const a2 = hash2(i2, j2, sd + 2) * TAU, m2 = Math.sqrt(hash2(i2, j2, sd + 3)) * amp;
          // each facet is tilted its own way and bulges a little between its creases (now and then it dishes instead)
          const b1 = (hash2(i1, j1, sd + 4) - 0.3) * 2.4 * amp, b2 = (hash2(i2, j2, sd + 4) - 0.3) * 2.4 * amp;
          const g1x = Math.cos(a1) * m1 + b1 * x1, g1y = Math.sin(a1) * m1 + b1 * y1;
          const g2x = Math.cos(a2) * m2 + b2 * x2, g2y = Math.sin(a2) * m2 + b2 * y2;
          const ex = x2 - x1, ey = y2 - y1, el = Math.sqrt(ex * ex + ey * ey) || 1;
          const db = ((d2 - d1) / (2 * el)) * S; // board px to the crease between the two nearest facets
          const t = db < 1.3 ? db / 1.3 : 1;
          ax += (g1x + g2x) * 0.5 * (1 - t) + g1x * t;
          ay += (g1y + g2y) * 0.5 * (1 - t) + g1y * t;
          if (db < 1.5) {
            // how sharply the paper bends here decides how visible the crease is
            const conv = ((g2x - g1x) * ex + (g2y - g1y) * ey) / el;
            const st = Math.min(1, Math.abs(conv) / 0.42) * (1 - db / 1.5);
            if (conv > 0) vl += st; else rd += st;
          }
        }
      }
      if (hw) {
        // wet glue buckles thin paper into long soft ripples
        const a = X * wc + Y * ws, b = Y * wc - X * ws;
        const n1 = valueNoise(a / 24, b / 90, seed + 220, true), r1 = 1 - Math.abs(2 * n1 - 1);
        const n2 = valueNoise(X / 55, Y / 55, seed + 221, true);
        const patch = 0.2 + 0.8 * smooth01(0.35, 0.7, valueNoise(X / 110, Y / 110, seed + 222, true)); // some areas took the glue flat
        hw[gi] = wr * (2.8 * r1 * r1 * (0.3 + n2) * patch + 2.2 * n2);
      }
      for (let k = 0; k < lines.length; k++) {
        const ln = lines[k];
        const d = (X - ln.x) * ln.nx + (Y - ln.y) * ln.ny;
        let s = ln.sign;
        if (ln.dep >= 0) { const o = lines[ln.dep]; if ((X - o.x) * o.nx + (Y - o.y) * o.ny < 0) s = -s; }
        const kk = fold * 0.42 * s * (d < 0 ? -1 : 1) * Math.exp(-Math.abs(d) / 24) * smooth01(0, 0.8, Math.abs(d));
        ax += kk * ln.nx; ay += kk * ln.ny;
        const lnv = Math.exp(-(d * d) / 0.9) * Math.min(1, fold * 1.6);
        if (s > 0) vl += lnv; else rd += lnv;
      }
      sx[gi] = ax; sy[gi] = ay; ridge[gi] = rd > 1 ? 1 : rd; valley[gi] = vl > 1 ? 1 : vl;
    }
  }
  if (hw) {
    for (let gy = 1; gy < gh - 1; gy++) {
      for (let gx = 1; gx < gw - 1; gx++) {
        const gi = gy * gw + gx;
        sx[gi] += (hw[gi + 1] - hw[gi - 1]) / (2 * bstep);
        sy[gi] += (hw[gi + gw] - hw[gi - gw]) / (2 * bstep);
      }
    }
  }
  return { sx, sy, ridge, valley, gw, gh, step };
}

// ---------------------------------------------------------------- tape
function tapePath(ctx, hl, ht, thick, jag) {
  const teeth = 7;
  ctx.beginPath();
  ctx.moveTo(-hl, -ht);
  ctx.lineTo(hl, -ht);
  for (let i = 1; i <= teeth; i++) ctx.lineTo(hl + (i % 2 ? 1 : -1) * thick * 0.07 * jag[i], -ht + (thick * i) / teeth);
  ctx.lineTo(-hl, ht);
  for (let i = teeth - 1; i >= 0; i--) ctx.lineTo(-hl + (i % 2 ? 1 : -1) * thick * 0.07 * jag[8 + i], -ht + (thick * i) / teeth);
  ctx.closePath();
}

function drawTape(ctx, rctx, cx, cy, len, thick, angle, E, u, rng) {
  const kind = E.tapeKind || 'paper';
  const [r, g, b] = hexToRgb(E.tapeColor);
  const hl = len / 2, ht = thick / 2;
  const jag = Array.from({ length: 16 }, () => 0.4 + rng());
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.shadowColor = 'rgba(20,12,4,0.3)';
  ctx.shadowBlur = 1.8 * u;
  ctx.shadowOffsetX = 0.4 * u;
  ctx.shadowOffsetY = 0.8 * u;
  tapePath(ctx, hl, ht, thick, jag);
  if (kind === 'clear') {
    ctx.fillStyle = 'rgba(236,224,176,0.2)';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = Math.max(0.6, 0.5 * u);
    ctx.strokeStyle = 'rgba(120,100,50,0.2)';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fillRect(-hl, -ht + thick * 0.12, len, thick * 0.2);
  } else {
    ctx.fillStyle = `rgba(${r},${g},${b},${kind === 'washi' ? 0.8 : 0.9})`;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.save();
    ctx.clip();
    if (kind === 'washi') {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 2.2 * u;
      for (let x = -hl - thick; x < hl + thick; x += 6.5 * u) { ctx.beginPath(); ctx.moveTo(x, ht); ctx.lineTo(x + thick, -ht); ctx.stroke(); }
    } else {
      // crêpe: fine ridges across the tape
      ctx.lineWidth = Math.max(0.5, 0.45 * u);
      for (let x = -hl; x < hl; x += (0.9 + rng() * 1.4) * u) {
        ctx.strokeStyle = rng() < 0.5 ? 'rgba(0,0,0,0.055)' : 'rgba(255,255,255,0.09)';
        ctx.beginPath(); ctx.moveTo(x, -ht); ctx.lineTo(x + (rng() - 0.5) * u, ht); ctx.stroke();
      }
    }
    const grad = ctx.createLinearGradient(0, -ht, 0, ht);
    grad.addColorStop(0, 'rgba(255,255,255,0.1)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.08)');
    ctx.fillStyle = grad;
    ctx.fillRect(-hl - thick, -ht, len + thick * 2, thick);
    ctx.restore();
  }
  ctx.restore();

  const gloss = kind === 'clear' ? 0.96 : kind === 'washi' ? 0.22 : 0.16;
  rctx.save();
  rctx.translate(cx, cy);
  rctx.rotate(angle);
  tapePath(rctx, hl, ht, thick, jag);
  rctx.fillStyle = `rgb(128,128,${Math.round(gloss * 255)})`;
  rctx.fill();
  rctx.restore();
}

// ---------------------------------------------------------------- the piece
const LX = -0.5, LY = -0.62, LZ = 0.605; // the baked light: over your left shoulder

/**
 * Render one cutout.
 * @returns {{canvas, relief, cx, cy, q}} cx/cy = centre of the result in source-pixel coords; the canvases
 *   are at `q` render px per source px.
 */
function renderPiece({ src, mask, look, edge, paper, unit = 1, q = 1 }) {
  const E = { ...DEFAULT_EDGE, ...edge }, L = { ...DEFAULT_LOOK, ...look }, PP = { ...DEFAULT_PAPER, ...paper };
  const stock = STOCKS[L.stock] || STOCKS.none;
  q = Math.min(1, Math.max(0.04, q));
  const W = Math.max(1, Math.round(src.width * q)), H = Math.max(1, Math.round(src.height * q));
  const u = unit * q, invu = 1 / u;
  const base = makeCanvas(W, H), bctx = ctx2d(base);
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(src, 0, 0, W, H);
  if (mask) {
    bctx.globalCompositeOperation = 'destination-in';
    bctx.drawImage(mask, 0, 0, W, H);
    bctx.globalCompositeOperation = 'source-over';
  }
  const full = bctx.getImageData(0, 0, W, H);
  const bb = alphaBBox(full.data, W, H, 8);
  if (!bb) return { canvas: makeCanvas(1, 1), relief: makeCanvas(1, 1), cx: src.width / 2, cy: src.height / 2, q };
  const cw = bb.x1 - bb.x0 + 1, ch = bb.y1 - bb.y0 + 1;

  const style = E.style, seed = E.seed | 0;
  const border = E.border; // board px; < 0 = cut into the picture
  const amp = style === 'clean' ? 0 : E.rough * (style === 'torn' ? 11 : 6);
  const wob = style === 'clean' ? 0 : (E.wobble ?? 0) * 16;
  const total = amp + wob;
  const fibreMax = style === 'torn' ? (E.fibre ?? 0) * 13 : 0;
  const hasTape = E.tape !== 'none';
  const pad = Math.ceil((Math.max(0, border) + (border > 0 ? total * 1.3 : 0) + (hasTape ? 18 : 0) + 6) * u) + 2;
  const ow = cw + pad * 2, oh = ch + pad * 2, n = ow * oh;
  const ox0 = bb.x0 - pad, oy0 = bb.y0 - pad; // render px from the source origin to this canvas' origin

  // the cut picture, padded
  const px = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < ch; y++) {
    const s = ((bb.y0 + y) * W + bb.x0) * 4;
    px.set(full.data.subarray(s, s + cw * 4), ((y + pad) * ow + pad) * 4);
  }
  const srcA = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) srcA[i] = px[i * 4 + 3];
  decontaminate(px, srcA, ow, oh);

  // ---- the sheet's outline, and where its printed surface has been torn away
  const sd = signedDistance(srcA, ow, oh);
  const bEff = border > 0.25 ? border : Math.min(0, border) - total - (style === 'torn' ? 0.4 : 0); // rough cuts stay inside the picture
  const simple = style === 'clean' && Math.abs(border) < 0.25;
  const paperA = new Uint8ClampedArray(n);
  const surfA = fibreMax > 0 ? new Uint8ClampedArray(n) : null;
  const eArr = new Float32Array(n); // board px to the finished edge (negative inside)
  {
    const torn = style === 'torn';
    const outer = total + 2.5, inner = -(total + fibreMax * 1.7 + 3);
    const rngT = makeRng(seed + 5), ta = rngT() * Math.PI * 2, tdx = Math.cos(ta), tdy = Math.sin(ta);
    const aaK = torn ? u * 0.75 : u;
    for (let y = 0, i = 0; y < oh; y++) {
      const Y = (y + oy0) * invu;
      for (let x = 0; x < ow; x++, i++) {
        if (simple) { paperA[i] = srcA[i]; eArr[i] = sd[i] * invu; continue; }
        const e0 = sd[i] * invu - bEff;
        if (e0 > outer) { eArr[i] = e0; continue; }
        if (e0 < inner) { paperA[i] = 255; if (surfA) surfA[i] = 255; eArr[i] = e0; continue; }
        const X = (x + ox0) * invu;
        let fine;
        if (torn) fine = valueNoise(X / 34, Y / 34, seed, true) * 0.55 + valueNoise(X / 11, Y / 11, seed + 1, true) * 0.3 + valueNoise(X / 3.5, Y / 3.5, seed + 2, true) * 0.15;
        else if (amp > 0) fine = valueNoise(X / 45, Y / 45, seed, false) * 0.85 + valueNoise(X / 14, Y / 14, seed + 3, false) * 0.15;
        else fine = 0.5;
        const wave = wob > 0 ? valueNoise(X / 230, Y / 230, seed + 500, true) * 0.75 + valueNoise(X / 95, Y / 95, seed + 501, true) * 0.25 : 0.5;
        let e = e0 + (fine - 0.5) * 2 * amp + (wave - 0.5) * 2 * wob;
        if (torn) e += (hash2(x, y, seed + 9) - 0.5) * 0.7; // fuzzy fibres along the tear
        eArr[i] = e;
        let a = 0.5 - e * aaK;
        a = a < 0 ? 0 : a > 1 ? 1 : a;
        paperA[i] = a * 255;
        if (surfA && a > 0) {
          // a tear rips the printed face away unevenly, wider on the side the tear was pulled towards
          const sl = x > 0 ? sd[i - 1] : sd[i], sr = x < ow - 1 ? sd[i + 1] : sd[i];
          const st = y > 0 ? sd[i - ow] : sd[i], sb = y < oh - 1 ? sd[i + ow] : sd[i];
          const gx = sr - sl, gy = sb - st, gl = Math.sqrt(gx * gx + gy * gy) || 1;
          const dirT = 0.5 + (0.5 * (gx * tdx + gy * tdy)) / gl;
          const shape = smooth01(0.3, 0.72, valueNoise(X / 38, Y / 38, seed + 900, true));
          const fw = fibreMax * (0.1 + 0.9 * shape * (0.25 + 0.75 * dirT))
            + (valueNoise(X / 2.4, Y / 2.4, seed + 901, true) - 0.5) * fibreMax * 0.55 + (hash2(x, y, seed + 902) - 0.5) * 0.9;
          let s = 0.5 - (e + (fw > 0 ? fw : 0)) * u * 0.8;
          s = s < 0 ? 0 : s > 1 ? 1 : s;
          surfA[i] = s * 255;
        }
      }
    }
  }

  // ---- colour: tone, then print
  toneStage(px, srcA, n, L);
  printStage(px, srcA, ow, oh, L, stock, u, ox0, oy0, seed);

  // ---- surface relief
  const bbB = { x0: bb.x0 * invu, y0: bb.y0 * invu, x1: bb.x1 * invu, y1: bb.y1 * invu };
  const dmg = buildDamage(PP, ow, oh, u, ox0, oy0, bbB);
  const pseed = PP.seed | 0;
  const tooth = PP.tooth, curl = PP.curl;
  const Hf = new Float32Array(n);
  for (let y = 0, i = 0; y < oh; y++) {
    const Y = (y + oy0) * invu;
    for (let x = 0; x < ow; x++, i++) {
      if (!paperA[i]) continue;
      const e = eArr[i];
      // a sheet's cut edge is a fraction of a millimetre thick: only the faintest bevel, or it reads as a drawn outline
      const rim = smooth01(0, 2.2, -e);
      let hgt = 0.05 * rim;
      if (surfA) hgt += 0.2 * (surfA[i] / 255);
      if (tooth > 0) {
        const X = (x + ox0) * invu;
        // fade the tooth out at the edge so it doesn't step against the empty pixels outside
        hgt += rim * tooth * 0.085 * ((valueNoise(X / 1.3, Y / 1.3, pseed + 60, true) - 0.5) * 2 + (valueNoise(X / 4.5, Y / 0.9, pseed + 61, true) - 0.5) * 1.2);
      }
      if (curl > 0 && e > -40) hgt += curl * 5 * Math.exp(e / 9);
      Hf[i] = hgt;
    }
  }

  // ---- put it together
  const outImg = new ImageData(ow, oh), od = outImg.data;
  const relImg = new ImageData(ow, oh), rd = relImg.data;
  const tint = stock.tint, fleck = stock.fleck, crack = stock.crack, coreW = stock.core;
  const [bcr, bcg, bcb] = hex01(E.borderColor);
  const age = L.age, through = L.through || 0, wear = PP.wear, gloss0 = PP.gloss;
  const ghost = through > 0 ? ghostText(ow, oh, u, seed) : null;
  const grainAmt = L.grain * 46;
  for (let y = 1, i = ow; y < oh - 1; y++) {
    const Y = (y + oy0) * invu;
    i = y * ow;
    for (let x = 0; x < ow; x++, i++) {
      const pa = paperA[i];
      if (!pa || x === 0 || x === ow - 1) continue;
      const X = (x + ox0) * invu, j = i * 4;
      const din = -eArr[i];
      // the bare sheet
      let p0 = tint[0], p1 = tint[1], p2 = tint[2];
      if (fleck > 0) {
        const f1 = valueNoise(X * 0.9, Y * 0.28, seed + 70, true), f2 = valueNoise(X / 7, Y / 7, seed + 71, true);
        let m = 1 + (f2 - 0.5) * 0.07 * fleck;
        if (f1 > 0.8) m -= (f1 - 0.8) * 1.3 * fleck; else if (f1 < 0.16) m += (0.16 - f1) * 0.6 * fleck;
        p0 *= m; p1 *= m; p2 *= m;
      }
      if (ghost) { const m = 1 - ghost[i] * through * (0.2 / 255); p0 *= m; p1 *= m; p2 *= m; }
      if (age > 0) {
        // yellowing: blotchy, and strongest where air got at the edges
        const bl = valueNoise(X / 85, Y / 85, seed + 80, true) * 0.7 + valueNoise(X / 23, Y / 23, seed + 81, true) * 0.3;
        let a = age * (0.5 + 0.9 * (bl - 0.35)) + (din < 45 ? age * age * 0.55 * Math.exp(-din / 11) : 0);
        a = a < 0 ? 0 : a > 1.3 ? 1.3 : a;
        p0 *= 1 - 0.07 * a; p1 *= 1 - 0.17 * a; p2 *= 1 - 0.4 * a;
        if (age > 0.3) {
          const fx = valueNoise(X / 5.5, Y / 5.5, seed + 82, true);
          if (fx > 0.74) { // foxing
            let s = (fx - 0.74) * 6 * smooth01(0.45, 0.7, valueNoise(X / 60, Y / 60, seed + 83, true)) * (age - 0.3) * 1.6;
            s = s > 0.5 ? 0.5 : s;
            p0 *= 1 - 0.25 * s; p1 *= 1 - 0.45 * s; p2 *= 1 - 0.7 * s;
          }
        }
      }
      // printed face: the picture where there is one, bare margin where there isn't
      const img = srcA[i] / 255;
      let r = p0 * bcr, g = p1 * bcg, b = p2 * bcb;
      if (img > 0) {
        r += (p0 * px[j] / 255 - r) * img; g += (p1 * px[j + 1] / 255 - g) * img; b += (p2 * px[j + 2] / 255 - b) * img;
      }
      // the white inside of the sheet, where the face is torn or worn away
      const cn = 1 + (valueNoise(X / 1.1, Y / 1.1, seed + 90, true) - 0.5) * 0.1;
      const c0 = (p0 + (0.975 - p0) * coreW) * cn, c1 = (p1 + (0.965 - p1) * coreW) * cn, c2 = (p2 + (0.945 - p2) * coreW) * cn;
      const surf = surfA ? surfA[i] / 255 : 1;
      // slopes
      let sx = (Hf[i + 1] - Hf[i - 1]) * 0.5 * u, sy = (Hf[i + ow] - Hf[i - ow]) * 0.5 * u;
      let ridge = 0, valley = 0;
      if (dmg) {
        const gx = x / dmg.step, gy = y / dmg.step;
        sx += bil(dmg.sx, dmg.gw, dmg.gh, gx, gy); sy += bil(dmg.sy, dmg.gw, dmg.gh, gx, gy);
        ridge = bil(dmg.ridge, dmg.gw, dmg.gh, gx, gy); valley = bil(dmg.valley, dmg.gw, dmg.gh, gx, gy);
      }
      // ink cracks and rubs off along creases, at the edges and in scuffs
      let wr = 0;
      if (ridge > 0 || valley > 0) {
        const broken = 0.25 + 0.75 * smooth01(0.3, 0.7, valueNoise(X / 7, Y / 7, pseed + 98, true)); // cracks come and go along a crease
        wr = (ridge * (0.38 * crack + wear * 0.9) + valley * (0.06 * crack + wear * 0.25)) * broken;
      }
      if (wear > 0) {
        if (din < 5) wr += wear * (1 - din / 5) * valueNoise(X / 3, Y / 3, pseed + 95, true) * 0.9;
        const sc = valueNoise(X / 2.6, Y / 2.6, pseed + 96, true) * valueNoise(X / 34, Y / 34, pseed + 97, true);
        if (sc > 0.45) wr += (sc - 0.45) * 2.4 * wear;
      }
      wr = (wr > 1 ? 1 : wr) * 0.85;
      const face = surf * (1 - wr);
      r = c0 + (r - c0) * face; g = c1 + (g - c1) * face; b = c2 + (b - c2) * face;
      // fixed light from the top left
      const len = Math.sqrt(sx * sx + sy * sy + 1);
      let sh = (LZ - sx * LX - sy * LY) / (len * LZ);
      sh = sh * (1 - valley * 0.2) + ridge * 0.04;
      sh = sh < 0.45 ? 0.45 : sh > 1.6 ? 1.6 : sh;
      // facets turned to the light also pick up a little of its glare, which is what shows a crumple on dark ink
      const glare = sh > 1 ? (sh - 1) * (0.05 + 0.2 * gloss0) * face * 255 : 0;
      r = r * sh * 255 + glare; g = g * sh * 255 + glare; b = b * sh * 255 + glare * 0.96;
      if (grainAmt) {
        const l = (r * 0.3 + g * 0.59 + b * 0.11) / 255, wgt = 0.45 + 2.2 * l * (1 - (l > 1 ? 1 : l));
        const nz = (hash2(Math.floor(X * 1.7), Math.floor(Y * 1.7), seed + 7) + hash2(Math.floor(X * 0.75), Math.floor(Y * 0.75), seed + 8) - 1) * grainAmt * wgt;
        r += nz; g += nz; b += nz;
      }
      od[j] = r; od[j + 1] = g; od[j + 2] = b; od[j + 3] = pa;
      let gl = gloss0 * (0.3 + 0.7 * face) * (1 - 0.35 * (ridge + valley > 1 ? 1 : ridge + valley));
      rd[j] = (-sx / len) * 127.5 + 127.5; rd[j + 1] = (-sy / len) * 127.5 + 127.5; rd[j + 2] = gl * 255; rd[j + 3] = pa;
    }
  }

  const body = makeCanvas(ow, oh);
  body.getContext('2d').putImageData(outImg, 0, 0);
  const out = makeCanvas(ow, oh), octx = out.getContext('2d');
  // a tight contact shadow: paper lying on paper
  const cs = Math.min(1, E.shadow * 2.5);
  if (cs > 0) {
    octx.shadowColor = `rgba(28,16,6,${0.42 * cs})`;
    octx.shadowBlur = 2.4 * u;
    octx.shadowOffsetX = 0.5 * u;
    octx.shadowOffsetY = 0.9 * u;
  }
  octx.drawImage(body, 0, 0);
  octx.shadowColor = 'transparent';
  const relief = makeCanvas(ow, oh), rctx = relief.getContext('2d');
  rctx.putImageData(relImg, 0, 0);

  if (hasTape) {
    const rng = makeRng(seed + 11);
    const thick = 20 * u, rim = Math.max(0, border) * u;
    if (E.tape === 'top') {
      const len = Math.min(cw * 0.55, 140 * u);
      drawTape(octx, rctx, ow / 2 + (rng() - 0.5) * cw * 0.15, pad - rim * 0.3, len, thick, (rng() - 0.5) * 0.25, E, u, rng);
    } else {
      const len = Math.min(Math.min(cw, ch) * 0.45, 90 * u);
      drawTape(octx, rctx, pad + len * 0.18, pad + len * 0.18, len, thick, -Math.PI / 4 + (rng() - 0.5) * 0.2, E, u, rng);
      drawTape(octx, rctx, ow - pad - len * 0.18, pad + len * 0.18, len, thick, Math.PI / 4 + (rng() - 0.5) * 0.2, E, u, rng);
    }
  }

  return { canvas: out, relief, cx: (ox0 + ow / 2) / q, cy: (oy0 + oh / 2) / q, q };
}

// ---------------------------------------------------------------- the board everything is glued to
const BOARD_KINDS = { paper: 'paper', kraft: 'kraft card', linen: 'linen', cork: 'cork' };

function renderBoard(w, h, color, grain, kind = 'paper') {
  const c = makeCanvas(w, h), ctx = ctx2d(c), relief = makeCanvas(w, h), rctx = relief.getContext('2d');
  const n = w * h, [cr, cg, cb] = hexToRgb(color);
  const Hh = new Float32Array(n), A = new Float32Array(n);
  const rng = makeRng(5), g = grain;
  const f = Math.PI / 1.6;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      let hh = 0, a = 1;
      if (kind === 'kraft') {
        hh = g * (0.5 * (valueNoise(x / 14, y / 1.6, 4, true) - 0.5) + 0.22 * (valueNoise(x / 2, y / 2, 3, true) - 0.5));
        const fl = valueNoise(x / 5, y / 1.1, 6, true);
        a = 1 + g * ((valueNoise(x / 40, y / 3, 7, true) - 0.5) * 0.1 + (valueNoise(x / 120, y / 120, 9, true) - 0.5) * 0.09 + (rng() - 0.5) * 0.04);
        if (fl > 0.8) a -= (fl - 0.8) * 0.9 * g; else if (fl < 0.14) a += (0.14 - fl) * 0.5 * g;
      } else if (kind === 'linen') {
        const thr = (valueNoise(x / 34, y / 1.7, 4, true) - 0.5) * 0.5 + (valueNoise(x / 1.7, y / 34, 5, true) - 0.5) * 0.5;
        hh = g * 0.55 * (0.25 * (Math.cos(x * f) + Math.cos(y * f)) + 0.3 * thr);
        a = 1 + g * ((valueNoise(x / 90, y / 90, 9, true) - 0.5) * 0.06 + thr * 0.05 + (rng() - 0.5) * 0.03);
      } else if (kind === 'cork') {
        const S = 6.5, pxx = x / S, pyy = y / S, cx = Math.floor(pxx), cy = Math.floor(pyy);
        let d1 = 9, ci = 0, cj = 0;
        for (let jj = -1; jj <= 1; jj++) for (let ii = -1; ii <= 1; ii++) {
          const ix = cx + ii, iy = cy + jj, dx = ix + hash2(ix, iy, 11) - pxx, dy = iy + hash2(ix, iy, 12) - pyy, d = dx * dx + dy * dy;
          if (d < d1) { d1 = d; ci = ix; cj = iy; }
        }
        const v = hash2(ci, cj, 13);
        hh = g * 0.5 * (v - Math.sqrt(d1) * 0.6);
        a = 1 + g * ((v - 0.5) * 0.36 - (v > 0.9 ? 0.3 : 0) + (valueNoise(x / 70, y / 70, 9, true) - 0.5) * 0.1 + (rng() - 0.5) * 0.05);
      } else {
        hh = g * (0.16 * (valueNoise(x / 2.2, y / 2.2, 4, true) - 0.5) + 0.12 * (valueNoise(x / 6, y / 1.2, 3, true) - 0.5));
        a = 1 + g * ((valueNoise(x / 90, y / 90, 9, true) - 0.5) * 0.085 + (rng() - 0.5) * 0.035);
      }
      Hh[i] = hh; A[i] = a;
    }
  }
  const id = ctx.createImageData(w, h), d = id.data, rid = new ImageData(w, h), rd = rid.data;
  const gloss = kind === 'cork' ? 0.02 : kind === 'paper' ? 0.1 : 0.07;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const sx = x > 0 && x < w - 1 ? (Hh[i + 1] - Hh[i - 1]) * 0.5 : 0, sy = y > 0 && y < h - 1 ? (Hh[i + w] - Hh[i - w]) * 0.5 : 0;
      const len = Math.sqrt(sx * sx + sy * sy + 1);
      const sh = ((LZ - sx * LX - sy * LY) / (len * LZ)) * A[i], j = i * 4;
      d[j] = cr * sh; d[j + 1] = cg * sh; d[j + 2] = cb * sh; d[j + 3] = 255;
      rd[j] = (-sx / len) * 127.5 + 127.5; rd[j + 1] = (-sy / len) * 127.5 + 127.5; rd[j + 2] = gloss * 255; rd[j + 3] = 255;
    }
  }
  ctx.putImageData(id, 0, 0);
  rctx.putImageData(rid, 0, 0);
  return { canvas: c, relief };
}

// Magazine-style text clippings: single labels ("Sweet Honey") or ransom-note letters.

const FONTS = [
  'Abril Fatface', 'Playfair Display', 'Bodoni Moda', 'DM Serif Display', 'Anton', 'Bebas Neue',
  'Archivo Black', 'Rubik Mono One', 'Shrikhand', 'Righteous', 'Courier Prime', 'Caveat',
];

const RANSOM_COLORS = [
  ['#111111', '#ffffff'], ['#ffffff', '#111111'], ['#f5e663', '#111111'], ['#e0245e', '#ffffff'],
  ['#f3efe6', '#b3121b'], ['#1d3fb3', '#ffffff'], ['#fbd1dc', '#111111'], ['#f3efe6', '#111111'],
];

const DEFAULT_TEXT = {
  text: 'Hello!', mode: 'label', font: 'Abril Fatface', color: '#111111', bg: '#ffffff',
  italic: false, upper: false, padding: 0.35, seed: 1,
};

function textRng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

async function ensureFonts(p) {
  const fonts = p.mode === 'ransom' ? FONTS : [p.font];
  await Promise.all(fonts.map((f) => document.fonts.load(`${p.italic ? 'italic ' : ''}100px "${f}"`).catch(() => {})));
}

function renderTextSource(p) {
  const size = 140;
  const text = p.upper ? p.text.toUpperCase() : p.text;
  const lines = text.split('\n');
  const meas = makeCanvas(1, 1).getContext('2d');

  if (p.mode !== 'ransom') {
    const font = `${p.italic ? 'italic ' : ''}${size}px "${p.font}"`;
    meas.font = font;
    const lh = size * 1.12;
    const w = Math.max(...lines.map((l) => meas.measureText(l).width));
    const pad = size * p.padding;
    const c = makeCanvas(w + pad * 2, lh * lines.length + pad * 1.2);
    const ctx = c.getContext('2d');
    if (p.mode === 'label') { ctx.fillStyle = p.bg; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.font = font; ctx.fillStyle = p.color; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    lines.forEach((l, i) => ctx.fillText(l, c.width / 2, pad * 0.6 + lh * (i + 0.5)));
    return c;
  }

  // ransom: every letter cut from a different "magazine"
  const r = textRng(p.seed);
  const glyphs = lines.map((l) => [...l].map((ch) => {
    const font = FONTS[Math.floor(r() * FONTS.length)];
    const [bg, fg] = RANSOM_COLORS[Math.floor(r() * RANSOM_COLORS.length)];
    const sz = size * (0.8 + r() * 0.45);
    const f = `${r() < 0.25 ? 'italic ' : ''}${sz}px "${font}"`;
    meas.font = f;
    const w = ch === ' ' ? size * 0.35 : meas.measureText(ch).width + sz * 0.3;
    return { ch, f, bg, fg, sz, w, h: sz * 1.15, rot: (r() - 0.5) * 0.22, dy: (r() - 0.5) * size * 0.15 };
  }));
  const lineW = glyphs.map((g) => g.reduce((s, x) => s + x.w * 0.96, 0));
  const lineH = size * 1.45;
  const c = makeCanvas(Math.max(...lineW) + size * 0.6, lineH * lines.length + size * 0.4);
  const ctx = c.getContext('2d');
  glyphs.forEach((line, li) => {
    let x = (c.width - lineW[li]) / 2;
    const cy = size * 0.2 + lineH * (li + 0.5);
    for (const g of line) {
      if (g.ch !== ' ') {
        ctx.save();
        ctx.translate(x + g.w / 2, cy + g.dy);
        ctx.rotate(g.rot);
        ctx.fillStyle = g.bg;
        ctx.fillRect(-g.w / 2, -g.h / 2, g.w, g.h);
        ctx.font = g.f; ctx.fillStyle = g.fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(g.ch, 0, g.sz * 0.04);
        ctx.restore();
      }
      x += g.w * 0.96;
    }
  });
  return c;
}

function openTextDialog(initial) {
  return new Promise((resolve) => {
    const p = { ...DEFAULT_TEXT, ...initial };
    const root = document.createElement('div');
    root.className = 'modal';
    root.innerHTML = `
      <div class="modal-card text-card">
        <header><h2>Text clipping</h2></header>
        <div class="text-body">
          <div class="text-form">
            <label>Words <textarea data-k="text" rows="2"></textarea></label>
            <label>Style
              <select data-k="mode">
                <option value="label">Label (letters on paper)</option>
                <option value="ransom">Ransom note (mixed letters)</option>
                <option value="plain">Just the letters</option>
              </select>
            </label>
            <label data-hide-ransom>Font <select data-k="font">${FONTS.map((f) => `<option style="font-family:'${f}'">${f}</option>`).join('')}</select></label>
            <div class="row" data-hide-ransom>
              <label>Ink <input type="color" data-k="color"></label>
              <label>Paper <input type="color" data-k="bg"></label>
            </div>
            <div class="row">
              <label class="check"><input type="checkbox" data-k="upper"> CAPS</label>
              <label class="check" data-hide-ransom><input type="checkbox" data-k="italic"> Italic</label>
              <button data-act="shuffle" data-show-ransom>Shuffle letters</button>
            </div>
            <label data-hide-ransom>Padding <input type="range" min="0.05" max="1" step="0.05" data-k="padding"></label>
          </div>
          <div class="text-preview"></div>
        </div>
        <footer><span class="spacer"></span><button data-act="cancel">Cancel</button><button data-act="ok" class="primary">${initial ? 'Update' : 'Add to board'}</button></footer>
      </div>`;
    document.body.appendChild(root);
    const prev = root.querySelector('.text-preview');
    const fields = root.querySelectorAll('[data-k]');
    fields.forEach((el) => {
      const k = el.dataset.k;
      if (el.type === 'checkbox') el.checked = p[k]; else el.value = p[k];
      el.addEventListener('input', () => { p[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value; refresh(); });
    });
    async function refresh() {
      root.querySelectorAll('[data-hide-ransom]').forEach((e) => (e.style.display = p.mode === 'ransom' ? 'none' : ''));
      root.querySelectorAll('[data-show-ransom]').forEach((e) => (e.style.display = p.mode === 'ransom' ? '' : 'none'));
      await ensureFonts(p);
      const c = renderTextSource(p);
      c.style.maxWidth = '100%'; c.style.maxHeight = '100%';
      prev.replaceChildren(c);
    }
    root.querySelector('[data-act="shuffle"]').onclick = () => { p.seed = Math.floor(Math.random() * 1e6); refresh(); };
    const close = (v) => { root.remove(); resolve(v); };
    root.querySelector('[data-act="cancel"]').onclick = () => close(null);
    root.querySelector('[data-act="ok"]').onclick = () => (p.text.trim() ? close(p) : null);
    root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(null); });
    refresh();
    setTimeout(() => root.querySelector('textarea').select(), 30);
  });
}

// The light layer: a WebGL canvas laid over the collage that draws only reflections.
//
// Each piece of paper has a "relief" image (R,G = surface normal, B = gloss, A = coverage). For every pixel
// we bounce the line of sight off the paper and see whether it lands on a soft window above the table (plus a
// small lamp off to the side). Glossy stock gets a clear sheen that slides as the camera moves; matte stock
// gets next to nothing; crumpled facets and tape catch the light one at a time.
//
// The canvas is opaque black and meant to sit on top with `mix-blend-mode: screen`, so black = no change.
// Pieces are drawn back to front and each one blacks out whatever reflection is underneath it.
//
// Shared by the editor (src/main.js) and the published site (site/viewer.js). No dependencies.

const VS = `
attribute vec2 aPos;
uniform vec2 uSize, uFlip;
uniform mat3 uT, uM, uV;
uniform float uPersp;
varying vec2 vUv, vB;
void main() {
  vec3 q = uT * vec3((aPos - 0.5) * uSize * uFlip, 0.0);
  float w = 1.0 - q.z / uPersp;
  vec3 b = uM * vec3(q.xy, w);
  vec3 c = uV * b;
  gl_Position = vec4(c.xy, 0.0, c.z);
  vB = (uM * vec3(q.xy, 1.0)).xy;
  vUv = aPos;
}`;

const FS = `
precision highp float;
uniform sampler2D uTex;
uniform mat3 uN;
uniform vec3 uCam, uL2;
uniform vec4 uL1;
uniform float uLH, uD, uGain, uOpacity;
varying vec2 vUv, vB;
void main() {
  vec4 t = texture2D(uTex, vUv);
  float a = t.a * uOpacity;
  if (a < 0.004) discard;
  vec3 d = t.rgb / max(t.a, 0.004);
  vec2 e = d.xy * 2.0 - 1.0;
  vec3 N = normalize(uN * vec3(e, sqrt(max(0.02, 1.0 - dot(e, e)))));
  float gloss = d.b;
  vec3 P = vec3(vB, 0.0);
  vec3 V = normalize(uCam - P);
  vec3 R = reflect(-V, N);
  vec2 q = P.xy + R.xy * (uLH / max(R.z, 0.08));
  float rough = 1.0 - gloss;
  float soft = mix(0.05, 0.8, rough * rough) * uD;
  vec2 bd = abs(q - uL1.xy) - uL1.zw;
  float win = (1.0 - smoothstep(-soft, soft, bd.x)) * (1.0 - smoothstep(-soft, soft, bd.y));
  // glazing bars, only resolved by really glossy surfaces
  vec2 bar = abs(q - uL1.xy) / uL1.zw;
  float bars = smoothstep(0.0, 0.05 + rough * 0.9, bar.x) * smoothstep(0.0, 0.07 + rough * 0.9, bar.y);
  win *= mix(1.0, bars, smoothstep(0.75, 0.97, gloss) * 0.55);
  float lamp = 1.0 - smoothstep(uL2.z - soft * 0.6, uL2.z + soft * 0.9, length(q - uL2.xy));
  float s = (win + 0.42 * lamp) * gloss * (0.2 + 0.5 * gloss);
  s += pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.3 * gloss;
  s = clamp(s * uGain, 0.0, 1.0) * a;
  gl_FragColor = vec4(vec3(1.0, 0.985, 0.95) * s, a);
}`;

const IDENT3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function createLit(canvas) {
  const opts = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false };
  let gl = canvas.getContext('webgl2', opts);
  const gl2 = !!gl;
  if (!gl) gl = canvas.getContext('webgl', opts);
  if (!gl) return null;

  const sources = new Map(); // id -> canvas / image, kept so textures can be rebuilt after a context loss
  const textures = new Map();
  let prog, U, lost = false;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function init() {
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    U = {};
    for (const name of ['uSize', 'uFlip', 'uT', 'uM', 'uV', 'uPersp', 'uTex', 'uN', 'uCam', 'uL1', 'uL2', 'uLH', 'uD', 'uGain', 'uOpacity']) {
      U[name] = gl.getUniformLocation(prog, name);
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.uniform1i(U.uTex, 0);
    gl.clearColor(0, 0, 0, 1);
  }
  function upload(id, src) {
    let tex = textures.get(id);
    if (!tex) { tex = gl.createTexture(); textures.set(id, tex); }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (gl2) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
  }

  try { init(); } catch (err) { console.warn('light layer disabled:', err); return null; }

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    textures.clear();
    try { init(); for (const [id, src] of sources) upload(id, src); api.onrestore?.(); } catch (err) { console.warn(err); lost = true; }
  });

  const api = {
    onrestore: null,
    /** Give (or replace) the relief image for a piece. */
    setTexture(id, src) {
      sources.set(id, src);
      if (!lost) try { upload(id, src); } catch (err) { console.warn('relief upload failed', err); }
    },
    drop(id) {
      sources.delete(id);
      const t = textures.get(id);
      if (t) { gl.deleteTexture(t); textures.delete(id); }
    },
    has: (id) => textures.has(id),
    /**
     * Draw one frame.
     * @param f.view   [a,b,c,d,e,f] board px -> canvas backing px
     * @param f.board  {w,h} board size (sets the scale of the room the light lives in)
     * @param f.cam    {x,y} where the viewer's eye is over the board, in board px
     * @param f.gain   overall strength (0 = off)
     * @param f.items  back to front: {id, w, h, m:[a,b,c,d,e,f] local px (centred) -> board px, opacity,
     *                 flip:[fx,fy], tilt:[rx,ry] radians, persp}
     */
    draw(f) {
      if (lost) return;
      const W = canvas.width, H = canvas.height;
      gl.viewport(0, 0, W, H);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!(f.gain > 0)) return;
      const D = Math.max(f.board.w, f.board.h), cx = f.board.w / 2, cy = f.board.h / 2;
      const v = f.view;
      gl.uniformMatrix3fv(U.uV, false, [(2 * v[0]) / W, (-2 * v[1]) / H, 0, (2 * v[2]) / W, (-2 * v[3]) / H, 0, (2 * v[4]) / W - 1, 1 - (2 * v[5]) / H, 1]);
      gl.uniform3f(U.uCam, f.cam.x, f.cam.y, 1.6 * D);
      gl.uniform4f(U.uL1, cx - 0.5 * D, cy - 0.72 * D, 0.38 * D, 0.28 * D);
      gl.uniform3f(U.uL2, cx + 0.95 * D, cy + 0.45 * D, 0.2 * D);
      gl.uniform1f(U.uLH, 1.4 * D);
      gl.uniform1f(U.uD, D);
      gl.uniform1f(U.uGain, f.gain);
      gl.activeTexture(gl.TEXTURE0);
      for (const it of f.items) {
        const tex = textures.get(it.id);
        if (!tex) continue;
        const m = it.m, s = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
        const fl = it.flip || [1, 1];
        let T = IDENT3, N;
        // in-plane part of the normal transform (rotation, and mirroring if the piece is flipped)
        const r00 = (m[0] / s) * fl[0], r10 = (m[1] / s) * fl[0], r01 = (m[2] / s) * fl[1], r11 = (m[3] / s) * fl[1];
        if (it.tilt && (it.tilt[0] || it.tilt[1])) {
          const cxr = Math.cos(it.tilt[0]), sxr = Math.sin(it.tilt[0]), cyr = Math.cos(it.tilt[1]), syr = Math.sin(it.tilt[1]);
          // CSS rotateX(rx) * rotateY(ry), column-major
          T = [cyr, sxr * syr, -cxr * syr, 0, cxr, sxr, syr, -sxr * cyr, cxr * cyr];
          // N = Rz(piece) * T * flip
          const mul = (c0, c1, c2) => [m[0] / s * c0 + m[2] / s * c1, m[1] / s * c0 + m[3] / s * c1, c2];
          const a = mul(T[0] * fl[0], T[1] * fl[0], T[2] * fl[0]), b = mul(T[3] * fl[1], T[4] * fl[1], T[5] * fl[1]), c = mul(T[6], T[7], T[8]);
          N = [...a, ...b, ...c];
        } else {
          N = [r00, r10, 0, r01, r11, 0, 0, 0, 1];
        }
        gl.uniformMatrix3fv(U.uT, false, T);
        gl.uniformMatrix3fv(U.uN, false, N);
        gl.uniformMatrix3fv(U.uM, false, [m[0], m[1], 0, m[2], m[3], 0, m[4], m[5], 1]);
        gl.uniform2f(U.uSize, it.w, it.h);
        gl.uniform2f(U.uFlip, fl[0], fl[1]);
        gl.uniform1f(U.uPersp, it.persp || 1e9);
        gl.uniform1f(U.uOpacity, it.opacity ?? 1);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    },
  };
  return api;
}

window.CollageEngine = {
  STOCKS, LOOK_PRESETS, lookFor, PAPER_PRESETS, DEFAULT_PAPER, EDGE_PRESETS, DEFAULT_EDGE,
  makeCanvas, renderPiece, renderBoard, FONTS, renderTextSource, ensureFonts, createLit,
};
})();

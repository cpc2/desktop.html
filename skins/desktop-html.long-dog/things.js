// The things on its back. Every icon is printed again with the few inks of this press, in dots, with a black line cut
// round it. Folders are kennels, documents are pages, pictures are in frames, and the recycle bin is a fire hydrant.
(function () {
  'use strict';
  const { INK, PAPER, TEAL, RED, BLUE, GREEN, mix, clamp, noise, curve, dense, oval, trace, brush, dots, shape } = Ink;

  const PRESS = ['#fff2d8', '#ffc62b', '#ff8a1f', '#ff5590', '#ea3a32', '#00a39b', '#5fb548', '#3458c9', '#7b3fa6', '#1b1424', '#b9adb2', '#8fd3e8'].map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  const recipes = new Map();
  /** Which two inks, and how much of the second, come closest to a colour. */
  function recipe(r, g, b) {
    const key = (r >> 3) << 10 | (g >> 3) << 5 | b >> 3; let best = recipes.get(key); if (best) return best;
    let low = 1e12; const far = (x, y, z) => x * x * .9 + y * y * 1.5 + z * z * .6;
    for (let i = 0; i < PRESS.length; i++) for (let j = i; j < PRESS.length; j++) {
      const p = PRESS[i], q = PRESS[j], dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], l = dx * dx + dy * dy + dz * dz, t = l ? clamp(((r - p[0]) * dx + (g - p[1]) * dy + (b - p[2]) * dz) / l, 0, 1) : 0;
      const e = far(p[0] + dx * t - r, p[1] + dy * t - g, p[2] + dz * t - b) + l * t * (1 - t) * .10; if (e < low) { low = e; best = [p, q, t]; }
    }
    recipes.set(key, best); return best;
  }
  /** Prints a canvas in place with the inks above. `cell` is the distance between dots, in its pixels. */
  function print(c, cell) {
    const g = c.getContext('2d'), image = g.getImageData(0, 0, c.width, c.height), px = image.data, w = c.width, turn = .62, cs = Math.cos(turn) / cell, sn = Math.sin(turn) / cell;
    for (let y = 0, i = 0; y < c.height; y++) for (let x = 0; x < w; x++, i += 4) {
      if (px[i + 3] < 110) { px[i + 3] = 0; continue; }
      const [p, q, t] = recipe(px[i], px[i + 1], px[i + 2]), u = (x * cs + y * sn) * Math.PI * 2, v = (y * cs - x * sn) * Math.PI * 2, dot = .5 + (Math.cos(u) + Math.cos(v)) * .235, ink = t > dot ? q : p;
      px[i] = ink[0]; px[i + 1] = ink[1]; px[i + 2] = ink[2]; px[i + 3] = 255;
    }
    g.putImageData(image, 0, 0); return c;
  }
  /** Photographs keep colours of their own: a lighter one for the paper, a darker one for the dots. */
  function photo(c, cell) {
    const g = c.getContext('2d'), image = g.getImageData(0, 0, c.width, c.height), px = image.data, w = c.width, cs = Math.cos(.62) / cell, sn = Math.sin(.62) / cell, tally = new Uint32Array(256); let seen = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 109) { tally[(px[i] * 77 + px[i + 1] * 151 + px[i + 2] * 28) >> 8]++; seen++; } const at = (share) => { let n = 0, v = 0; while (v < 255 && (n += tally[v]) < seen * share) v++; return v; }, lo = Math.min(90, at(.02)), k = 255 / Math.max(90, at(.98) - lo);
    for (let y = 0, i = 0; y < c.height; y++) for (let x = 0; x < w; x++, i += 4) {
      if (px[i + 3] < 110) { px[i + 3] = 0; continue; }
      const u = (x * cs + y * sn) * Math.PI * 2, v = (y * cs - x * sn) * Math.PI * 2, dot = .5 + (Math.cos(u) + Math.cos(v)) * .235, grey = (px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11 - lo) * k, lum = 255 * Math.max(0, Math.min(1, grey / 255)) ** .8, dark = 1 - lum / 255 > dot;
      for (let j = 0; j < 3; j++) { const own = lum + ((px[i + j] - lo) * k - grey) * 1.35; px[i + j] = dark ? own * .62 + [27, 20, 36][j] * .3 : own * .8 + [255, 242, 216][j] * .24; } px[i + 3] = 255;
    }
    g.putImageData(image, 0, 0); return c;
  }
  function silhouette(c, color) { const s = Desk.canvas(c.width, c.height), g = s.getContext('2d'); g.drawImage(c, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, s.width, s.height); return s; }
  /** How far down the picture reaches, 0 to 1: a wide icon has air beneath it, and things should stand, not float. */
  function sole(icon) { const c = Desk.canvas(32), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(icon, 0, 0, 32, 32); const px = g.getImageData(0, 0, 32, 32).data; for (let y = 31; y >= 0; y--) for (let x = 0; x < 32; x++) if (px[(y * 32 + x) * 4 + 3] > 90) return (y + 1) / 32; return 1; }

  const edges = (points, k) => dense(points, true, Math.max(3, k * .7)); // straight sides the brush can still wobble along

  /** A blank sheet to draw one thing on: (0,0) is where it stands, y goes up into the negative. */
  function sheet(size, dpr) { const pad = Math.ceil(size * .14), side = size + pad * 2, c = Desk.canvas(Math.round(side * dpr)), g = c.getContext('2d'); g.scale(dpr, dpr); g.translate(side / 2, size + pad); return { c, g, side, foot: size + pad }; }
  /** `top` is how high it reaches in its middle, for whatever wants to sit on it. */
  function done({ c, side, foot }) {
    const w = 24, small = Desk.canvas(w), g = small.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, w, w); const px = g.getImageData(0, 0, w, w).data; let top = 0;
    for (let y = 0; y < w && !top; y++) for (let x = 10; x < 14; x++) if (px[(y * w + x) * 4 + 3] > 120) { top = foot - y / w * side; break; }
    return { c, side, foot, top: top || foot * .5 };
  }

  function appliance(icon, size, dpr, lit, seed, reach = 0) {
    const s = sheet(size, dpr), g = s.g, w = Math.max(2, size * .034), box = size * .93 * (reach || 1), drop = box * (1 - sole(icon)), n = 22, px = Math.round(box * dpr);
    const small = Desk.canvas(px), sg = small.getContext('2d', { willReadFrequently: true }); sg.imageSmoothingQuality = 'high'; sg.drawImage(icon, 0, 0, px, px);
    const hard = Desk.canvas(px), hg = hard.getContext('2d'); for (let i = 0; i < 3; i++) hg.drawImage(small, 0, 0); // firm up soft shadows
    const black = silhouette(hard, INK), white = silhouette(hard, PAPER), at = (c, x, y) => g.drawImage(c, -box / 2 + x, -box + drop + y - w * .4, box, box);
    const ring = (c, r, wob) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, q = r * (1 + wob * noise(i * .7, seed)); at(c, Math.cos(a) * q, Math.sin(a) * q); } };
    ring(black, w * 1.5, .45); ring(white, w * .55, 0); at(white, 0, 0);
    if (lit) at(small, 0, 0); else at(reach ? photo(small, Math.max(2.6, 2.6 * dpr)) : print(small, Math.max(3, Math.round(3.4 * dpr))), w * .3, w * .22);
    return done(s);
  }

  const ROOFS = [RED, TEAL, BLUE, GREEN, '#7b3fa6', '#ff8a1f'];
  function kennel(size, dpr, lit, seed) {
    const s = sheet(size, dpr), g = s.g, k = size / 10, w = Math.max(2, size * .04), P = (p) => edges(p.map(([x, y]) => [x * k, y * k]), k), slip = [k * .16, k * .12];
    const roof = ROOFS[seed % ROOFS.length], lean = ((seed >> 4) % 5 - 2) * .1;
    shape(g, P([[-3.6, 0], [-3.7, -5], [0, -8.6], [3.7, -5], [3.6, 0]]), { fill: '#ffd98a', line: w, seed, slip });
    for (const y of [-1.5, -3.1, -4.7]) brush(g, dense([[-3.5 * k, y * k], [-2.1 * k, (y + .1) * k]]), { width: w * .5, seed: 2 }), brush(g, dense([[2.1 * k, y * k], [3.5 * k, y * k]]), { width: w * .5, seed: 3 });
    const door = curve([[-1.9, 0], [-1.95, -2.6], [-1.3, -4.1], [0, -4.6], [1.3, -4.1], [1.95, -2.6], [1.9, 0]].map(([x, y]) => [x * k, y * k]), false, 4); g.fillStyle = INK; g.beginPath(); trace(g, door); g.fill();
    if (lit) for (const x of [-.75, .75]) { g.fillStyle = PAPER; g.beginPath(); trace(g, oval(x * k, -2.6 * k, .62 * k, .66 * k)); g.fill(); g.fillStyle = INK; g.beginPath(); g.arc((x + .1) * k, -2.5 * k, .3 * k, 0, 7); g.fill(); }
    for (const f of [-1, 1]) shape(g, P([[0, -9.7 + lean], [4.9 * f, -4.9], [4.3 * f, -3.9], [0, -8.2 + lean]]), { fill: roof, line: w, seed: seed + f, slip });
    g.fillStyle = dots(g, INK, .4, Math.max(4, k * .55)); g.beginPath(); trace(g, [[0, -8.9 * k], [4.7 * k, -4.6 * k], [4.3 * k, -4 * k], [0, -8.3 * k]]); g.fill();
    // a bone over the door
    g.save(); g.translate(0, -5.75 * k); g.rotate(lean); g.lineCap = 'round'; for (const [color, extra] of [[INK, w * 1.1], [PAPER, 0]]) { g.strokeStyle = g.fillStyle = color; g.lineWidth = k * .5 + extra; g.beginPath(); g.moveTo(-.8 * k, 0); g.lineTo(.8 * k, 0); g.stroke(); for (const x of [-.95, .95]) for (const y of [-.27, .27]) { g.beginPath(); g.arc(x * k, y * k, k * .34 + extra / 2, 0, 7); g.fill(); } } g.restore();
    return done(s);
  }
  
  function page(icon, size, dpr, lit, seed, picture) {
    const s = sheet(size, dpr), g = s.g, k = size / 10, w = Math.max(2, size * .038), slip = [k * .16, k * .12]; g.rotate(((seed % 7) - 3) * .012);
    const paste = (x, y, side) => { const px = Math.round(side * dpr), c = Desk.canvas(px); c.getContext('2d', { willReadFrequently: true }).drawImage(icon, 0, 0, px, px); g.drawImage(lit ? c : print(c, Math.max(3, Math.round(3.4 * dpr))), x, y, side, side); };
    if (picture) {
      shape(g, edges([[-4.5 * k, 0], [-4.6 * k, -8.4 * k], [4.6 * k, -8.5 * k], [4.5 * k, 0]], k), { fill: ROOFS[(seed + 2) % ROOFS.length], line: w, seed, slip }); g.save(); g.beginPath(); g.rect(-3.5 * k, -7.4 * k, 7 * k, 6.3 * k); g.fillStyle = PAPER; g.fill(); g.clip(); paste(-3.5 * k, -7.75 * k, 7 * k); g.restore();
      brush(g, edges([[-3.5 * k, -1.1 * k], [-3.5 * k, -7.4 * k], [3.5 * k, -7.4 * k], [3.5 * k, -1.1 * k]], k), { width: w * .7, seed, closed: true }); return done(s);
    }
    shape(g, edges([[-3.6 * k, 0], [-3.7 * k, -9.6 * k], [1.8 * k, -9.7 * k], [3.8 * k, -7.6 * k], [3.6 * k, 0]], k), { fill: '#fffaf0', line: w, seed, slip });
    shape(g, edges([[1.8 * k, -9.7 * k], [1.7 * k, -7.5 * k], [3.8 * k, -7.6 * k]], k), { fill: '#ffc62b', line: w * .8, seed, slip: [0, 0] }); paste(-2.8 * k, -7.7 * k, 5.4 * k);
    for (const [y, to] of [[-1.9, 2.4], [-.95, 1.1]]) brush(g, dense([[-2.4 * k, y * k], [to * k, y * k]]), { width: w * .55, seed: seed + y });
    return done(s);
  }

  function hydrant(size, dpr, lit) {
    const s = sheet(size, dpr), g = s.g, k = size / 10, w = Math.max(2, size * .04), slip = [k * .16, k * .12], P = (p) => edges(p.map(([x, y]) => [x * k, y * k]), k), C = (p) => curve(p.map(([x, y]) => [x * k, y * k]), true, 4), o = { line: w, slip };
    for (const f of [-1, 1]) { shape(g, P([[1.9 * f, -6.1], [3.4 * f, -6.2], [3.4 * f, -4], [1.9 * f, -4.1]]), { ...o, fill: '#c22a2a', seed: 2 }); shape(g, P([[3.3 * f, -6.5], [4.2 * f, -6.4], [4.2 * f, -3.8], [3.3 * f, -3.7]]), { ...o, fill: '#ffc62b', seed: 3 }); }
    shape(g, P([[-2.2, -.8], [-2.2, -7.2], [2.2, -7.2], [2.2, -.8]]), { ...o, fill: RED, seed: 4 }); g.fillStyle = dots(g, INK, .42, Math.max(4, k * .55)); g.fillRect(.8 * k, -7 * k, 1.3 * k, 6 * k);
    shape(g, C([[-2.3, -7.3], [-1.9, -8.7], [0, -9.5], [1.9, -8.7], [2.3, -7.3], [0, -7.2]]), { ...o, fill: RED, seed: 5 }); shape(g, P([[-.6, -9.4], [-.6, -10], [.6, -10], [.6, -9.4]]), { ...o, fill: '#ffc62b', seed: 6 });
    shape(g, P([[-2.9, -6.7], [-2.9, -7.6], [2.9, -7.6], [2.9, -6.7]]), { ...o, fill: '#ffc62b', seed: 7 }); shape(g, P([[-3, 0], [-3, -1.1], [3, -1.1], [3, 0]]), { ...o, fill: '#ffc62b', seed: 8 });
    shape(g, oval(0, -4.6 * k, 1.35 * k, 1.35 * k), { ...o, fill: '#ffc62b', seed: 9 }); g.fillStyle = INK; g.beginPath(); g.arc(0, -4.6 * k, .5 * k, 0, 7); g.fill();
    if (lit) for (const [x, y] of [[4.9, -5], [5.3, -3.6], [4.7, -2.2]]) shape(g, C([[x, y - .9], [x + .42, y], [x, y + .35], [x - .42, y]]), { fill: '#8fd3e8', line: w * .6, seed: 3, slip: [0, 0] });
    return done(s);
  }

  /** The two prints of an item: as it stands there, and as it looks when you point at it. */
  function make(item, size, dpr) {
    const seed = Desk.hash(item.name), one = (lit) => item.look?.pic ? appliance(item.look.pic, size, dpr, lit, seed, item.look.reach) : item.look?.toy ? Toys.draw(item.look.toy, item, size, dpr, lit) : item.kind === 'bin' ? hydrant(size, dpr, lit) : item.kind === 'folder' ? kennel(size, dpr, lit, seed) : item.kind === 'file' ? page(item.icon, size, dpr, lit, seed, /\.(jpe?g|png|gif|webp|bmp|heic|tiff?|svg)$/i.test(item.path)) : appliance(item.icon, size, dpr, lit, seed);
    let lit = null; const thing = one(false); return Object.assign(thing, { get lit() { return (lit ||= one(true)).c; }, dull() { lit = null; } });
  }

  /** A small bird that has moved in. `fly` 0 is sitting; otherwise the beat of its wings. */
  function bird(g, x, y, k, way, { fly = 0, look = 0, color = TEAL, seed = 1 } = {}) {
    const w = Math.max(1.6, k * .2), P = (p, c = true) => curve(p.map(([a, b]) => [a * k, b * k]), c, 3); g.save(); g.translate(x, y); g.scale(way, 1);
    if (!fly) for (const a of [-.25, .35]) brush(g, [[a * k, -.5 * k], [a * k, 0]], { width: w * .8, seed: 2 });
    shape(g, P([[-2.6, -1.9], [-1.4, -1.6], [-1.1, -.7], [0, -.3], [1.2, -.8], [1.5, -2], [1.35, -3.1], [.5, -3.6], [-.4, -3.0], [-1, -2.1]]), { fill: color, line: w, seed, slip: [k * .1, k * .08] });
    if (fly) { const u = Math.sin(fly * 26); shape(g, P([[-.7, -2], [.5, -2], [.1, -2 - u * 2.4], [-1.5, -2.2 - u * 3]]), { fill: PAPER, line: w, seed: 3, slip: [0, 0] }); } else brush(g, P([[-.9, -1.7], [-.2, -1.1], [.6, -1.6]], false), { width: w * .8, seed: 4 });
    const f = look ? -1 : 1, hx = .55; shape(g, [[(hx + .75 * f) * k, -2.9 * k], [(hx + 1.7 * f) * k, -2.5 * k], [(hx + .75 * f) * k, -2.2 * k]], { fill: '#ffc62b', line: w * .7, seed: 5, slip: [0, 0] });
    g.fillStyle = PAPER; g.beginPath(); g.arc((hx + .15 * f) * k, -2.75 * k, k * .34, 0, 7); g.fill(); g.fillStyle = INK; g.beginPath(); g.arc((hx + .25 * f) * k, -2.72 * k, k * .17, 0, 7); g.fill(); g.restore();
  }

  window.Things = { make, bird, sheet, done, print };
})();

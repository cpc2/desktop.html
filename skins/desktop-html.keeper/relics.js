// What the hands hold. An icon is struck like a medal: its shape swells from the edge, its lights and darks become
// height. Folders are kept in small shrines, documents under a seal, pictures in a locket, and what was thrown away in
// an urn; those were sculpted beforehand (sculpture.js).
(function () {
  'use strict';
  const N = 192, reliefs = {};
  const surface = () => { const c = Desk.canvas(N); return c.getContext('2d', { willReadFrequently: true }); };

  async function load() {
    await Promise.all(Object.entries(SCULPTURE.reliefs).map(async ([name, { image }]) => {
      const picture = new Image(); picture.src = image; await picture.decode();
      const g = surface(), read = (sx) => { g.drawImage(picture, sx, 0, picture.width / 2, picture.height, 0, 0, N, N); return g.getImageData(0, 0, N, N).data; };
      reliefs[name] = { shape: read(0), rest: read(picture.width / 2) };
    }));
  }

  function blur(a, radius) {
    const b = new Float32Array(N * N);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < N; y++) { let sum = 0; for (let x = -radius; x < N; x++) { if (x + radius < N) sum += a[y * N + x + radius]; if (x - radius - 1 >= 0) sum -= a[y * N + x - radius - 1]; if (x >= 0) b[y * N + x] = sum / (2 * radius + 1); } }
      for (let x = 0; x < N; x++) { let sum = 0; for (let y = -radius; y < N; y++) { if (y + radius < N) sum += b[(y + radius) * N + x]; if (y - radius - 1 >= 0) sum -= b[(y - radius - 1) * N + x]; if (y >= 0) a[y * N + x] = sum / (2 * radius + 1); } }
    }
    return a;
  }

  /** an icon as a medal: { relief, paint }, `inset` smaller than the whole field */
  function strike(icon, inset = 6) {
    const g = surface(); g.imageSmoothingQuality = 'high'; g.drawImage(icon, inset, inset, N - inset * 2, N - inset * 2);
    const px = g.getImageData(0, 0, N, N).data, mask = new Float32Array(N * N), light = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) mask[i] = px[i * 4 + 3] / 255;
    // stretch lights and darks over the full range, so that a pale or a dim icon still has something to engrave
    const seen = [];
    for (let i = 0; i < N * N; i++) if (mask[i] > .6) seen.push((px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11) / 255);
    seen.sort((a, b) => a - b);
    const low = seen[seen.length * .03 | 0] ?? 0, high = seen[seen.length * .97 | 0] ?? 1, range = high - low;
    const paint = new Uint8Array(N * N * 4), relief = new Uint8Array(N * N * 4);
    const stretch = Math.min(1, range * 3); // a flat single colour stays flat
    for (let i = 0; i < N * N; i++) {
      const v = (px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11) / 255;
      const t = range > .02 ? Math.min(1, Math.max(0, (v - low) / range)) : .6;
      light[i] = mask[i] * (.12 + .88 * (t * stretch + (1 - stretch) * Math.max(.55, v)));
      const lift = v > .01 ? Math.min(3, (light[i] / Math.max(mask[i], .01) * .7 + v * .3) / v) : 1;
      for (let c = 0; c < 3; c++) paint[i * 4 + c] = Math.min(255, (px[i * 4 + c] * Math.min(lift, 1.6) + (lift > 1.6 ? (lift - 1.6) * 28 : 0)) * mask[i]);
      paint[i * 4 + 3] = mask[i] * 255;
    }
    // the swelling: how far inside the shape, from three blurs of it
    const wide = blur(mask.slice(), 11), near = blur(mask.slice(), 4), fine = blur(light.slice(), 1);
    const height = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) height[i] = Math.max(0, wide[i] - .45) * .55 + Math.max(0, near[i] - .5) * .5 + fine[i] * .30;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, dx = height[y * N + Math.min(N - 1, x + 1)] - height[y * N + Math.max(0, x - 1)], dy = height[Math.min(N - 1, y + 1) * N + x] - height[Math.max(0, y - 1) * N + x];
      const nx = -dx * 7, ny = dy * 7, k = 1 / Math.hypot(nx, ny, 1);
      relief[i * 4] = (nx * k * .5 + .5) * 255; relief[i * 4 + 1] = (ny * k * .5 + .5) * 255; relief[i * 4 + 2] = 255; relief[i * 4 + 3] = Math.min(1, .3 + height[i] * .5) * 255;
    }
    return { relief, paint };
  }

  const GILT = [214, 162, 74], WAX = [172, 46, 38], CLAY = [196, 104, 62], VELLUM = [236, 220, 184];
  /** a sculpted vessel, with an icon in it if given: { icon, x, y, size } in shares of its width */
  function vessel(name, colour, inside) {
    const { shape, rest } = reliefs[name], relief = new Uint8Array(N * N * 4), paint = new Uint8Array(N * N * 4);
    for (let i = 0; i < N * N; i++) {
      const m = rest[i * 4 + 1];
      relief[i * 4] = shape[i * 4]; relief[i * 4 + 1] = shape[i * 4 + 1]; relief[i * 4 + 2] = shape[i * 4 + 2]; relief[i * 4 + 3] = rest[i * 4];
      for (let c = 0; c < 3; c++) paint[i * 4 + c] = colour[c] * m / 255;
      paint[i * 4 + 3] = m;
    }
    if (inside) {
      const g = surface(), small = strike(inside.icon, 2), size = Math.round(inside.size * N), sx = Math.round(inside.x * N - size / 2), sy = Math.round(inside.y * N - size / 2);
      const shrink = (data) => { const from = Desk.canvas(N); from.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.map((v, i) => i % 4 === 3 ? 255 : v)), N, N), 0, 0); g.clearRect(0, 0, N, N); g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, size, size); return g.getImageData(0, 0, size, size).data; };
      const maskOf = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) maskOf[i * 4] = small.paint[i * 4 + 3];
      const a = shrink(small.relief), b = shrink(small.paint), m = shrink(maskOf);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const from = (y * size + x) * 4, to = ((y + sy) * N + x + sx) * 4, k = m[from] / 255;
        const dx = (x / size - .5) * 2, dy = (y / size - .5) * 2;
        if (inside.oval && Math.hypot(dx * 1.18, dy) > 1) continue;
        if (k < .5) continue;
        for (let c = 0; c < 3; c++) { relief[to + c] = a[from + c]; paint[to + c] = b[from + c]; }
        relief[to + 3] = Math.min(255, relief[to + 3] + 14);
      }
    }
    return { relief, paint };
  }

  const SHRINES = ['chasse', 'chapel', 'barn', 'dome'];
  /** what an item looks like in the hand; `size` is how large it is drawn compared with an icon */
  function relicFor(item) {
    if (item.kind === 'bin') return { ...vessel('urn', CLAY), size: 1.0 };
    if (item.kind === 'folder') { const name = SHRINES[Desk.hash(item.name) % 4]; return { ...vessel(name, GILT), size: 1.12 }; }
    if (item.kind === 'file') {
      if (/\.(png|jpe?g|gif|webp|bmp|tiff?|heic|avif|svg)$/i.test(item.path)) return { ...vessel('locket', GILT, { icon: item.icon, x: .5, y: .555, size: .62, oval: true }), size: 1.0 };
      return { ...vessel('letter', VELLUM, { icon: item.icon, x: .5, y: .53, size: .40 }), size: 1.08 };
    }
    return { ...strike(item.icon), size: .80 };
  }

  window.Relics = { load, relicFor, N };
})();

// The cartoon: a full-size drawing of the window, cut line by cut line, the way a glazier lays it out on the bench.
//
// It fills three canvases for light.js: `glass` is the colour of every piece with the painting on it, `lead` the
// height of the came between the pieces, and `grain` one random grey per piece, which turns its streaks.
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const css = (c) => `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join()})`;
  const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  // the sky from the sun outwards, at four moments; the hours between are mixed from the two nearest
  const SKY = [
    { h: 0, sky: ['#dfeaff', '#93b4e6', '#4468b8', '#2a3f95', '#1f2670', '#150f45'], sun: ['#fbfaf0', '#cfdcf2', '#8fa9d8'], hill: ['#1d4a52', '#17395a', '#22265e'], sea: ['#a9c6ee', '#1f3f86'], light: 0.86 },
    { h: 6.5, sky: ['#fff0b4', '#ffc35a', '#f58a55', '#d6587a', '#7c4a9c', '#33347f'], sun: ['#fff6cf', '#ffd257', '#f2912d'], hill: ['#4f7a3c', '#2c6a5a', '#3a4a86'], sea: ['#ffd98a', '#4a5fa8'], light: 1 },
    { h: 10, sky: ['#fff5bd', '#ffe07a', '#b9e2c4', '#5fb9cf', '#2f80bd', '#214a96'], sun: ['#fffbe0', '#ffdf55', '#f5a623'], hill: ['#7ba53a', '#3d8546', '#2a6a72'], sea: ['#fff0a8', '#2f8fb5'], light: 1.12 },
    { h: 15.5, sky: ['#fff3b4', '#ffd968', '#a8dcc0', '#57aecb', '#2c74b4', '#20428c'], sun: ['#fff9d6', '#ffd84a', '#f29a1f'], hill: ['#86a536', '#4a8540', '#2a6470'], sea: ['#ffeb9c', '#2c84b0'], light: 1.12 },
    { h: 18.5, sky: ['#ffe58e', '#ffab3a', '#ee5f2e', '#c22f4c', '#72286e', '#2a1f5e'], sun: ['#fff0b0', '#ffbf38', '#e8641c'], hill: ['#5a6a2c', '#33553f', '#3b2f62'], sea: ['#ffb84a', '#5a2f78'], light: 1 },
    { h: 21, sky: ['#e2ebff', '#97b0e4', '#5463b4', '#3a3b92', '#28256d', '#180f45'], sun: ['#fbfaf0', '#cfdcf2', '#8fa9d8'], hill: ['#1f4c50', '#1a3a58', '#24265c'], sea: ['#aac4ee', '#26407f'], light: 0.86 },
    { h: 24, sky: ['#dfeaff', '#93b4e6', '#4468b8', '#2a3f95', '#1f2670', '#150f45'], sun: ['#fbfaf0', '#cfdcf2', '#8fa9d8'], hill: ['#1d4a52', '#17395a', '#22265e'], sea: ['#a9c6ee', '#1f3f86'], light: 0.86 },
  ];
  function palette(hour) {
    const i = Math.max(0, SKY.findIndex((s) => s.h > hour) - 1), a = SKY[i], b = SKY[i + 1], t = Math.max(0, Math.min(1, (hour - a.h) / (b.h - a.h)));
    const mix = (k) => a[k].map((c, n) => lerp(hex(c), hex(b[k][n]), t));
    return { sky: mix('sky'), sun: mix('sun'), hill: mix('hill'), sea: mix('sea'), light: a.light + (b.light - a.light) * t, night: hour < 5.5 || hour > 20 };
  }
  const ramp = (stops, t) => { const x = Math.max(0, Math.min(0.9999, t)) * (stops.length - 1), i = x | 0; return lerp(stops[i], stops[i + 1], x - i); };

  /** An icon as a glass painter would do it: a handful of flat enamels, and trace lines in black iron oxide. */
  function enamel(icon) {
    const n = 192, c = Desk.canvas(n), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(icon, 0, 0, n, n);
    const im = g.getImageData(0, 0, n, n), d = im.data, lum = new Float32Array(n * n), out = new Uint8ClampedArray(d.length);
    let r = 0, gr = 0, b = 0, sum = 0;
    for (let i = 0; i < n * n; i++) {
      const a = d[i * 4 + 3] / 255, R = d[i * 4], G = d[i * 4 + 1], B = d[i * 4 + 2], sat = Math.max(R, G, B) - Math.min(R, G, B);
      lum[i] = a * (0.3 * R + 0.59 * G + 0.11 * B) + (1 - a) * 330;
      const w = a * sat * sat; r += R * w; gr += G * w; b += B * w; sum += w;
    }
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = y * n + x, k = i * 4;
      const gx = lum[i + 1] - lum[i - 1] + 0.5 * (lum[i + 1 - n] - lum[i - 1 - n] + lum[i + 1 + n] - lum[i - 1 + n]);
      const gy = lum[i + n] - lum[i - n] + 0.5 * (lum[i + n + 1] - lum[i - n + 1] + lum[i + n - 1] - lum[i - n - 1]);
      const edge = Math.min(1, Math.max(0, (Math.hypot(gx, gy) - 95) / 170)) * 0.8;
      for (let q = 0; q < 3; q++) {
        const v = d[k + q], flat = v * 0.45 + Math.round(v / 51) * 51 * 0.55; // half way to flat colour
        out[k + q] = (flat * 0.94 + 10) * (1 - edge) + 22 * edge;
      }
      out[k + 3] = Math.max(d[k + 3], edge * 230 * (d[k + 3] > 0 || d[k + 7] > 0 || d[k - 1] > 0 ? 1 : 0));
    }
    g.putImageData(new ImageData(out, n, n), 0, 0);
    return { image: c, hue: sum > 5e5 ? [r / sum, gr / sum, b / sum] : null };
  }

  function draw({ w, h, dpr, hour, places, sun, day, scale }) {
    const rnd = Desk.random(20261222), pal = palette(hour);
    const [glass, lead, grain] = [0, 1, 2].map(() => Desk.canvas(Math.round(w * dpr), Math.round(h * dpr)));
    const [gg, lg, rg] = [glass, lead, grain].map((c) => { const g = c.getContext('2d'); g.scale(dpr, dpr); g.lineJoin = 'round'; g.lineCap = 'round'; return g; });
    lg.fillStyle = '#000'; lg.fillRect(0, 0, w, h);
    const wide = 6.5 * scale, thin = 3.6 * scale;

    const came = (path, width = wide) => { for (const [k, v] of [[1.25, 26], [1, 92], [0.74, 158], [0.48, 214], [0.22, 255]]) { lg.lineWidth = width * k; lg.strokeStyle = `rgb(${v},${v},${v})`; lg.stroke(path); } };
    const pane = (path, colour, tone = 0) => { gg.fillStyle = css(colour.map((v) => v * (1 + tone))); gg.fill(path); const v = (rnd() * 255) | 0; rg.fillStyle = `rgb(${v},${v},${v})`; rg.fill(path); };
    const solder = (x, y, r = wide * 0.72) => { for (const [k, v] of [[1, 150], [0.75, 210], [0.45, 255]]) { lg.fillStyle = `rgb(${v},${v},${v})`; lg.beginPath(); lg.arc(x, y, r * k, 0, TAU); lg.fill(); } };
    const blank = (path) => { lg.fillStyle = '#000'; lg.fill(path); };
    const circle = (x, y, r) => { const p = new Path2D(); p.arc(x, y, r, 0, TAU); return p; };
    const poly = (points) => { const p = new Path2D(); points.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p; };

    // ------------------------------------------------ sky: rays from the sun, each cut where the glazier pleased
    const far = Math.hypot(Math.max(sun.x, w - sun.x), Math.max(sun.y, h - sun.y)) + 40, rays = 36, edges = [];
    for (let i = 0; i < rays; i++) edges.push(((i + (i % 2 ? 0.17 : -0.17) + (rnd() - 0.5) * 0.22) / rays) * TAU - Math.PI / 2);
    const point = (a, r) => [sun.x + Math.cos(a) * r, sun.y + Math.sin(a) * r], joints = [];
    for (let i = 0; i < rays; i++) {
      const a0 = edges[i], a1 = i === rays - 1 ? edges[0] + TAU : edges[i + 1], bright = i % 2;
      let r0 = sun.r * 0.9, skip = rnd() * 60;
      for (let n = 0; r0 < far; n++) {
        const r1 = r0 + (58 + n * 16 + rnd() * 58 + skip) * scale; skip = 0;
        const bow = (rnd() - 0.5) * 16 * scale, pts = 6, top = [], bottom = [];
        for (let k = 0; k <= pts; k++) { const t = k / pts, a = a0 + (a1 - a0) * t, b = Math.sin(t * Math.PI) * bow; top.push(point(a, r1 + b)); bottom.push(point(a, r0 + (pane.last || 0) * Math.sin(t * Math.PI))); }
        pane.last = bow;
        const t = ((r0 + r1) / 2 - sun.r) / (far - sun.r), p = poly([...bottom, ...top.reverse()]);
        const c = ramp(pal.sky, Math.pow(t, 0.78) * 1.06 + (rnd() - 0.5) * 0.09 - bright * 0.045);
        pane(p, c, (rnd() - 0.5) * 0.2 + bright * 0.07); came(p, wide * 0.82); joints.push(point(a0, r1), point(a1, r1));
        r0 = r1;
      }
      pane.last = 0;
    }
    joints.forEach(([x, y]) => solder(x, y, wide * 0.6));
    if (pal.night) for (let i = 0, n = 0; i < 400 && n < 26; i++) { // stars, set where there is room
      const x = 60 + rnd() * (w - 120), y = 60 + rnd() * h * 0.62, r = (7 + rnd() * 9) * scale;
      if (Math.hypot(x - sun.x, y - sun.y) < sun.r * 2 || places.some((p) => Math.abs(p.x - x) < p.r + r * 2 && y > p.y - p.r - r * 2 && y < p.y + p.r * 1.75 + r)) continue;
      const s = []; for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU, q = k % 2 ? r * 0.36 : k % 4 ? r * 0.72 : r * 1.35; s.push([x + Math.cos(a) * q, y + Math.sin(a) * q]); }
      const p = poly(s); blank(p); pane(p, [255, 240, 190]); came(p, thin * 0.8); n++;
    }

    // ------------------------------------------------ sea and hills
    const shore = sun.shore, base = h + 10, wave = (x, k) => Math.sin(x / (120 * scale) + k * 2.1) * 4 * scale + Math.sin(x / (47 * scale) + k) * 2 * scale;
    let y0 = shore;
    for (let k = 0; y0 < base; k++) {
      const y1 = y0 + (15 + k * 5) * scale; let x = -30 - rnd() * 80;
      while (x < w + 40) {
        const x1 = x + (90 + rnd() * 150) * scale, pts = [];
        for (let i = 0; i <= 8; i++) { const q = x + ((x1 - x) * i) / 8; pts.push([q, y0 + (k ? wave(q, k) : 0)]); }
        for (let i = 8; i >= 0; i--) { const q = x + ((x1 - x) * i) / 8 - 12 * scale; pts.push([q, y1 + wave(q, k + 1)]); }
        const p = poly(pts), off = Math.abs((x + x1) / 2 - sun.x) / (sun.r * (1.1 + k * 0.32));
        blank(p); pane(p, lerp(pal.sea[0], pal.sea[1], Math.min(1, off * off * 0.7)), (rnd() - 0.5) * 0.24); came(p, wide * 0.72);
        x = x1;
      }
      y0 = y1;
    }
    for (const side of [-1, 1]) for (let layer = 2; layer >= 0; layer--) {
      const reach = (0.37 - layer * 0.03 + (side > 0 ? 0.025 : 0)) * w * (layer === 0 ? 0.78 : 1), rise = (52 + layer * 27) * scale, foot = side < 0 ? 0 : w;
      const ridge = (t) => { const e = 1 - t, y = Math.pow(e, 1.25) * rise + Math.sin(t * 7 + layer * 2 + side) * 7 * scale * e; return [foot + (side < 0 ? t : -t) * reach, shore + 8 * scale + layer * -4 * scale + (2 - layer) * 26 * scale - y]; };
      const cuts = 7 + layer, down = (t, k) => { const [x, y] = ridge(t); const thick = Math.sqrt(Math.min(1, (1 - t) * 1.7)); return [x + (side < 0 ? 1 : -1) * k * 20 * scale * thick, y + k * (34 + 10 * k) * scale * thick]; };
      for (let k = 0; k < 4; k++) for (let i = 0; i < cuts; i++) {
        const shift = k % 2 ? 0.5 / cuts : 0, t0 = Math.max(0, i / cuts - shift), t1 = i === cuts - 1 ? 1 : (i + 1) / cuts - shift, pts = [];
        for (let q = 0; q <= 5; q++) pts.push(down(t0 + ((t1 - t0) * q) / 5, k)); for (let q = 5; q >= 0; q--) pts.push(down(t0 + ((t1 - t0) * q) / 5, k + 1));
        const p = poly(pts); blank(p); pane(p, lerp(pal.hill[layer], pal.hill[Math.max(0, layer - 1)], k * 0.2), (rnd() - 0.5) * 0.3 - k * 0.06); came(p, wide * 0.72);
      }
    }
    // cypresses at either side, the darkest glass in the window
    for (const [fx, tall, fat] of [[0.052, 218, 25], [0.094, 150, 19], [0.128, 104, 14], [0.952, 200, 24], [0.91, 134, 17]]) {
      const x = fx * w, y = shore + 74 * scale, th = tall * scale, f = fat * scale, green = lerp(pal.hill[0], [16, 52, 38], 0.62);
      const flame = (k0, k1, from, to) => { const p = new Path2D(), W = (t) => f * Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + (1 - t) * 0.86)), 0.8) * (1 - t * 0.12), X = (t, k) => x + W(t) * k + Math.sin(t * 5) * 2.4 * scale; for (let i = 0; i <= 12; i++) { const t = from + ((to - from) * i) / 12; p[i ? 'lineTo' : 'moveTo'](X(t, k0), y - th * t); } for (let i = 12; i >= 0; i--) { const t = from + ((to - from) * i) / 12; p.lineTo(X(t, k1), y - th * t); } p.closePath(); return p; };
      blank(flame(-1, 1, 0, 1));
      for (const [a, b, s, e] of [[-1, 0.12, 0, 0.42], [0.12, 1, 0, 0.55], [-1, 0.12, 0.42, 0.78], [0.12, 1, 0.55, 1], [-1, 0.12, 0.78, 1]]) { const p = flame(a, b, s, e); pane(p, green, (rnd() - 0.3) * 0.7); came(p, thin); }
      came(flame(-1, 1, 0, 1), wide * 0.8);
    }

    // ------------------------------------------------ the sun, which is the clock
    const { x: sx, y: sy, r: sr } = sun;
    blank(circle(sx, sy, sr * 1.22));
    for (let i = 0; i < 24; i++) { // flames
      const a = (i / 24) * TAU, l = i % 2 ? 1.22 : 1.34, p = new Path2D(), q = (r, t) => point(a + t, r);
      p.moveTo(...q(sr * 0.98, -TAU / 48)); p.quadraticCurveTo(...q(sr * 1.12, -TAU / 60), ...q(sr * l, i % 2 ? 0.02 : 0)); p.quadraticCurveTo(...q(sr * 1.12, TAU / 60), ...q(sr * 0.98, TAU / 48)); p.closePath();
      blank(p); pane(p, i % 2 ? pal.sun[1] : pal.sun[2], (rnd() - 0.5) * 0.14); came(p, thin);
    }
    blank(circle(sx, sy, sr));
    for (let i = 0; i < 12; i++) { // the hours
      const a0 = ((i - 0.5) / 12) * TAU - Math.PI / 2, a1 = a0 + TAU / 12, p = new Path2D(); p.arc(sx, sy, sr, a0, a1); p.arc(sx, sy, sr * 0.7, a1, a0, true); p.closePath();
      pane(p, i % 2 ? lerp(pal.sun[0], pal.sun[1], 0.55) : pal.sun[0], (rnd() - 0.5) * 0.06); came(p, thin);
      gg.save(); gg.translate(...point((a0 + a1) / 2, sr * 0.845)); gg.rotate((a0 + a1) / 2 + Math.PI / 2 + (i > 3 && i < 9 ? Math.PI : 0));
      gg.fillStyle = 'rgba(38,20,8,.93)'; gg.font = `600 ${sr * 0.165}px "Palatino Linotype", Palatino, Georgia, serif`; gg.textAlign = 'center'; gg.textBaseline = 'middle';
      gg.fillText(['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'][i], 0, sr * 0.012); gg.restore();
    }
    for (let i = 0; i < 16; i++) { // the heart of it
      const a0 = (i / 16) * TAU, a1 = a0 + TAU / 16, p = new Path2D(); p.moveTo(...point(a0, sr * 0.3)); p.lineTo(...point(a0, sr * 0.7)); p.arc(sx, sy, sr * 0.7, a0, a1); p.lineTo(...point(a1, sr * 0.3)); p.closePath();
      pane(p, i % 2 ? pal.sun[1] : lerp(pal.sun[1], pal.sun[2], 0.6), (rnd() - 0.5) * 0.12); came(p, thin * 0.9);
    }
    const heart = circle(sx, sy, sr * 0.3); blank(heart); pane(heart, pal.sun[0]); came(heart, thin); came(circle(sx, sy, sr * 0.7), wide * 0.8); came(circle(sx, sy, sr), wide * 1.15);
    gg.fillStyle = 'rgba(38,20,8,.9)'; gg.textAlign = 'center'; gg.textBaseline = 'alphabetic';
    gg.font = `italic 600 ${27 * scale}px "Palatino Linotype", Palatino, Georgia, serif`; // the date, on a scroll over the water
    const words = `${day.week}, ${day.date}`, sw = gg.measureText(words).width / 2 + 34 * scale, sh = 21 * scale, cy = h - 62 * scale, curl = 9 * scale;
    for (const s of [-1, 1]) { const tail = new Path2D(); tail.moveTo(sx + s * (sw - 18 * scale), cy - sh + curl * 1.6); tail.lineTo(sx + s * (sw + 44 * scale), cy - sh + curl * 0.6); tail.lineTo(sx + s * (sw + 28 * scale), cy + curl * 0.8); tail.lineTo(sx + s * (sw + 44 * scale), cy + sh + curl * 1.2); tail.lineTo(sx + s * (sw - 18 * scale), cy + sh + curl * 1.4); tail.closePath(); blank(tail); pane(tail, [226, 160, 70]); came(tail, thin); }
    const scroll = new Path2D(); scroll.moveTo(sx - sw, cy - sh); scroll.quadraticCurveTo(sx, cy - sh + curl * 2, sx + sw, cy - sh); scroll.lineTo(sx + sw, cy + sh); scroll.quadraticCurveTo(sx, cy + sh + curl * 2, sx - sw, cy + sh); scroll.closePath();
    blank(scroll); pane(scroll, [255, 236, 180]); came(scroll, thin * 1.2); gg.fillStyle = 'rgba(30,14,4,.96)'; gg.fillText(words, sx, cy + 13 * scale);

    // ------------------------------------------------ one roundel per item
    places.forEach((p) => {
      const { x, y, r } = p, inner = r * 0.82, tint = p.enamel.hue ? lerp(p.enamel.hue, [255, 255, 255], 0.12) : [214, 160, 60], beads = 14;
      blank(circle(x, y, r));
      for (let i = 0; i < beads; i++) { const a0 = (i / beads) * TAU, a1 = a0 + TAU / beads, q = new Path2D(); q.arc(x, y, r, a0, a1); q.arc(x, y, inner, a1, a0, true); q.closePath(); pane(q, i % 2 ? tint : lerp(tint, [255, 236, 176], 0.72), (rnd() - 0.5) * 0.16); }
      const cuts = new Path2D(); for (let i = 0; i < beads; i++) { const a = (i / beads) * TAU; cuts.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner); cuts.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } came(cuts, thin * 0.7);
      const face = circle(x, y, inner); blank(face); pane(face, p.today ? pal.sun[1] : [250, 243, 222]);
      const vignette = gg.createRadialGradient(x, y, inner * 0.5, x, y, inner); vignette.addColorStop(0, 'rgba(150,110,50,0)'); vignette.addColorStop(1, 'rgba(126,84,30,.42)'); gg.fillStyle = vignette; gg.fill(face);
      const s = inner * (p.number ? 1.7 : 1.24); gg.imageSmoothingQuality = 'high'; gg.drawImage(p.enamel.image, x - s / 2, y - s / 2, s, s);
      came(face, thin); came(circle(x, y, r), wide * 0.95);
      // the name, on a strip of pale yellow glass let in below
      gg.font = `600 ${p.font}px "Palatino Linotype", Palatino, Georgia, serif`;
      const lines = p.lines, lh = p.font * 1.12, bw = Math.max(r * 0.9, ...lines.map((l) => gg.measureText(l).width + p.font * 1.1)), bh = lines.length * lh + p.font * 0.42, by = y + r - p.font * 0.1;
      const ribbon = new Path2D(); ribbon.moveTo(x - bw / 2, by + bh * 0.08); ribbon.quadraticCurveTo(x, by + p.font * 0.32, x + bw / 2, by + bh * 0.08); ribbon.lineTo(x + bw / 2 - p.font * 0.15, by + bh * 0.95); ribbon.quadraticCurveTo(x, by + bh + p.font * 0.32, x - bw / 2 + p.font * 0.15, by + bh * 0.95); ribbon.closePath();
      blank(ribbon); pane(ribbon, [255, 238, 186]); came(ribbon, thin);
      gg.fillStyle = 'rgba(30,14,4,.96)'; gg.textAlign = 'center'; gg.textBaseline = 'alphabetic'; lines.forEach((l, i) => gg.fillText(l, x, by + p.font * 1.24 + i * lh));
      p.bottom = by + bh; p.width = Math.max(bw, r * 2);
    });

    // ------------------------------------------------ the border and the iron frame
    const m = 26 * scale, inset = 7 * scale;
    const run = (length, place) => { const n = Math.round(length / (62 * scale)) | 1; for (let i = 0; i < n; i++) place((i / n) * length, ((i + 1) / n) * length, i); };
    const strip = (x, y, bw, bh, i) => { const p = new Path2D(); p.rect(x, y, bw, bh); blank(p); pane(p, [pal.sky[5], pal.sun[2], pal.sky[3], pal.sun[1]][i % 4], (rnd() - 0.5) * 0.3); came(p, thin); };
    run(w, (a, b, i) => { strip(a, inset, b - a, m - inset, i); strip(a, h - m, b - a, m - inset, i); });
    run(h - 2 * m, (a, b, i) => { strip(inset, m + a, m - inset, b - a, i); strip(w - m, m + a, m - inset, b - a, i); });
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) { const cx = x ? w - (m + inset) / 2 : (m + inset) / 2, cy = y ? h - (m + inset) / 2 : (m + inset) / 2, s = (m - inset) / 2, p = new Path2D(); p.rect(cx - s, cy - s, s * 2, s * 2); blank(p); pane(p, [178, 26, 40]); came(p, thin); }
    const frame = new Path2D(); frame.rect(m, m, w - 2 * m, h - 2 * m); came(frame, wide * 1.1);
    const outer = new Path2D(); outer.rect(inset / 2, inset / 2, w - inset, h - inset); came(outer, inset * 1.6);
    return { glass, lead, grain, light: pal.light };
  }

  /** The hands: two strips of came, soldered at the middle. Drawn over copies, so the window need not be redrawn. */
  function hands(lead, dpr, sun, date) {
    const c = Desk.canvas(lead.width, lead.height), g = c.getContext('2d'); g.drawImage(lead, 0, 0); g.scale(dpr, dpr); g.lineCap = 'round'; g.lineJoin = 'round';
    const m = date.getMinutes() / 60, hour = ((date.getHours() % 12) + m) / 12;
    const hand = (turn, length, width) => {
      const a = turn * TAU - Math.PI / 2, p = new Path2D(), at = (r, off) => [sun.x + Math.cos(a) * r - Math.sin(a) * off, sun.y + Math.sin(a) * r + Math.cos(a) * off];
      p.moveTo(...at(-sun.r * 0.14, 0)); p.lineTo(...at(sun.r * length * 0.66, width)); p.lineTo(...at(sun.r * length, 0)); p.lineTo(...at(sun.r * length * 0.66, -width)); p.closePath();
      for (const [k, v] of [[1, 60], [0.7, 140], [0.4, 215]]) { g.strokeStyle = g.fillStyle = `rgb(${v},${v},${v})`; g.lineWidth = sun.r * 0.032 * k; g.stroke(p); if (k < 1) g.fill(p); }
      g.strokeStyle = '#fff'; g.lineWidth = sun.r * 0.012; g.beginPath(); g.moveTo(...at(-sun.r * 0.12, 0)); g.lineTo(...at(sun.r * length * 0.96, 0)); g.stroke();
    };
    hand(hour, 0.56, sun.r * 0.042); hand(m, 0.86, sun.r * 0.03);
    for (const [k, v] of [[1, 90], [0.8, 170], [0.5, 255]]) { g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.arc(sun.x, sun.y, sun.r * 0.062 * k, 0, TAU); g.fill(); }
    return c;
  }

  window.Cartoon = { draw, hands, enamel };
})();

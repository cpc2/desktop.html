// The room and the metal: everything that is painted once and then only looked at.
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const PAINT = {
    red: { base: '#d12c1f', ink: '#fbf3e2', dark: '#7a130d' }, black: { base: '#1d1d1f', ink: '#f6f1e6', dark: '#000000' },
    yellow: { base: '#f0b40e', ink: '#fff6d2', dark: '#1d1a12' }, blue: { base: '#1f4c9c', ink: '#f4f1e8', dark: '#0b1e48' },
    white: { base: '#f6f3ea', ink: '#ffffff', dark: '#1b1b1c' }, orange: { base: '#e86a1b', ink: '#fff3dc', dark: '#7c2c04' },
  };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

  /** Outlines as Calder cut them: by eye, no two alike. Radius by angle, for a leaf of radius 1. */
  const SHAPES = [
    (a) => 1 + 0.1 * Math.cos(a * 2 + 0.5) + 0.07 * Math.cos(a * 3),
    (a) => 0.93 + 0.17 * Math.cos(a - 0.4) ** 3 + 0.08 * Math.cos(3 * a + 1),
    (a) => 0.96 + 0.14 * Math.cos(3 * a + 1.57),
    (a) => 0.95 + 0.19 * Math.max(0, Math.cos(a - 2.7)) ** 3 + 0.07 * Math.cos(2 * a),
    (a) => 0.98 + 0.09 * Math.sin(2 * a) + 0.08 * Math.cos(a + 2),
    (a) => 0.95 + 0.2 * Math.max(0, Math.cos(a + 0.35)) ** 4 + 0.09 * Math.max(0, Math.cos(a - 3.4)) ** 2,
  ];
  function outline(seed) {
    const rnd = Desk.random(seed), f = SHAPES[Math.floor(rnd() * SHAPES.length)], flip = rnd() < 0.5 ? -1 : 1, turn = (rnd() - 0.5) * 0.5, pts = [];
    for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU, r = f(a); pts.push([Math.cos(a + turn) * r * flip, Math.sin(a + turn) * r * 0.94]); }
    const top = Math.min(...pts.map((p) => p[1])), peak = pts.find((p) => p[1] === top);
    return { pts, top, hang: peak[0] };
  }
  const trace = (g, o, r) => { g.beginPath(); o.pts.forEach(([x, y], i) => (i ? g.lineTo(x * r, y * r) : g.moveTo(x * r, y * r))); g.closePath(); };

  /** The icon in two paints: the leaf's own colour, and one other. */
  function twoPaints(icon, paint, n) {
    const c = Desk.canvas(n), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(icon, 0, 0, n, n);
    const im = g.getImageData(0, 0, n, n), d = im.data, bins = new Uint32Array(256); let total = 0;
    const lum = (k) => (d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11) | 0;
    for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 128) { bins[lum(k)]++; total++; }
    const at = (share) => { let s = 0; for (let i = 0; i < 256; i++) { s += bins[i]; if (s >= total * share) return i; } return 255; };
    let lo = at(0.04), hi = at(0.96); if (hi - lo < 40) { lo = Math.max(0, lo - 90); hi = Math.min(255, hi + 20); }
    const light = rgb(paint.ink), dark = rgb(paint.dark);
    for (let k = 0; k < d.length; k += 4) {
      let t = Math.max(0, Math.min(1, (lum(k) - lo) / (hi - lo))); t = t * t * (3 - 2 * t);
      for (let i = 0; i < 3; i++) d[k + i] = dark[i] + (light[i] - dark[i]) * t;
    }
    g.putImageData(im, 0, 0);
    return c;
  }

  /** One leaf of sheet metal, painted; drawn twice, plain and with the icon in its own colours. */
  function leaf(item, colour, r, dpr) {
    const paint = PAINT[colour], shape = outline(Desk.hash(item.id || item.name)), side = Math.ceil(r * 1.32), n = side * 2 * dpr;
    const make = (full) => {
      const c = Desk.canvas(n), g = c.getContext('2d'); g.scale(dpr, dpr); g.translate(side, side);
      g.fillStyle = '#0003'; g.save(); g.translate(0.8, 1.4); trace(g, shape, r); g.fillStyle = colour === 'white' ? '#a49c8c' : '#120e0c'; g.fill(); g.restore(); // the thickness of the sheet
      trace(g, shape, r); g.fillStyle = paint.base; g.fill();
      g.save(); g.clip();
      const sheen = g.createLinearGradient(-r, -r, r * 0.8, r); sheen.addColorStop(0, 'rgba(255,255,255,.17)'); sheen.addColorStop(0.45, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(0,0,0,.2)'); g.fillStyle = sheen; g.fillRect(-side, -side, side * 2, side * 2);
      const rnd = Desk.random(Desk.hash(item.name)); // brush marks
      g.lineCap = 'round'; for (let i = 0; i < 46; i++) { g.strokeStyle = rnd() < 0.5 ? 'rgba(255,255,255,.022)' : 'rgba(0,0,0,.03)'; g.lineWidth = 1 + rnd() * 3; const y = (rnd() * 2.4 - 1.2) * r, x = (rnd() * 2 - 1.4) * r; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r * (0.4 + rnd()), y + r * 0.12); g.stroke(); }
      g.restore();
      const s = r * (item.number ? 1.5 : 1.02);
      g.imageSmoothingQuality = 'high'; g.drawImage(full ? item.icon : twoPaints(item.icon, paint, Math.round(s * dpr * 1.5)), -s / 2, -s / 2 + r * 0.03, s, s);
      trace(g, shape, r - 0.6); g.lineWidth = 1; g.strokeStyle = colour === 'white' ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.2)'; g.stroke();
      g.fillStyle = 'rgba(20,16,14,.85)'; g.beginPath(); g.arc(shape.hang * r, shape.top * r + r * 0.085, Math.max(1.4, r * 0.032), 0, TAU); g.fill(); // the hole it hangs from
      return c;
    };
    return { plain: make(false), full: item.number ? null : make(true), side, shape, r, outline: shape };
  }

  // ---------------------------------------------------------------- wall, floor and light
  /** Where the light comes from at this hour, and how much of it there is. */
  function lighting(hour) {
    const sun = Math.max(0, Math.min(1, Math.sin(((hour - 6.6) / 13.2) * Math.PI) * 1.6)) * (hour > 6.6 && hour < 19.8 ? 1 : 0);
    const across = (hour - 13) / 6.4; // -1 morning … 1 evening
    return { sun, across, low: Math.abs(across), dx: 26 + 22 * across * -1, dy: 34 - 8 * Math.abs(across) };
  }

  function paintRoom(canvas, w, h, dpr, hour, k) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const g = canvas.getContext('2d'); g.scale(dpr, dpr);
    const L = lighting(hour), mix = (a, b, t) => `rgb(${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t)).join()})`, floor = h - 74 * k;
    const wall = g.createLinearGradient(0, 0, 0, floor); wall.addColorStop(0, mix('#8d8373', '#dcd6c9', L.sun)); wall.addColorStop(0.55, mix('#b3a793', '#e9e4d9', L.sun)); wall.addColorStop(1, mix('#9c907d', '#dfd9cc', L.sun));
    g.fillStyle = wall; g.fillRect(0, 0, w, floor);

    if (L.sun < 1) { // spotlights from the ceiling, one for each third of the wall
      g.globalCompositeOperation = 'screen';
      for (const x of [0.17, 0.5, 0.83]) {
        const p = g.createRadialGradient(x * w, h * 0.34, 0, x * w, h * 0.42, h * 0.72); p.addColorStop(0, `rgba(255,232,190,${0.62 * (1 - L.sun)})`); p.addColorStop(0.45, `rgba(255,222,176,${0.3 * (1 - L.sun)})`); p.addColorStop(1, 'rgba(255,214,160,0)');
        g.fillStyle = p; g.fillRect(0, 0, w, floor);
      }
      g.globalCompositeOperation = 'source-over';
    }
    if (L.sun > 0.02) { // a tall window somewhere behind you, laid across the wall by the sun
      const c = Desk.canvas(w / 4, floor / 4), q = c.getContext('2d'); q.scale(0.25, 0.25);
      const warm = L.low ** 2, lean = -L.across * 0.55, x0 = w * (0.5 + L.across * 0.3) - 330 * k, y0 = (60 + 150 * L.low) * k, pw = 200 * k, ph = 215 * k, gap = 17 * k;
      q.filter = `blur(${(0.9 + 1.3 * L.low) * k}px)`; q.fillStyle = `rgba(255,${Math.round(250 - 40 * warm)},${Math.round(230 - 84 * warm)},${0.7 * Math.min(1, L.sun)})`;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const x = x0 + i * (pw + gap), y = y0 + j * (ph + gap), s = (yy) => (yy - y0) * lean; q.beginPath(); q.moveTo(x + s(y), y + i * 13 * k * L.across); q.lineTo(x + pw + s(y), y + (i + 1) * 13 * k * L.across); q.lineTo(x + pw + s(y + ph), y + ph + (i + 1) * 13 * k * L.across); q.lineTo(x + s(y + ph), y + ph + i * 13 * k * L.across); q.closePath(); q.fill(); }
      g.save(); g.beginPath(); g.rect(0, 0, w, floor); g.clip(); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, w, floor); g.restore();
    }

    // polished concrete, and the shadow gap where it meets the wall
    const ground = g.createLinearGradient(0, floor, 0, h); ground.addColorStop(0, mix('#5d564c', '#a8a196', L.sun)); ground.addColorStop(1, mix('#474139', '#8f887d', L.sun));
    g.fillStyle = ground; g.fillRect(0, floor, w, h - floor);
    const glow = g.createLinearGradient(0, floor, 0, h); glow.addColorStop(0, `rgba(255,246,226,${0.3 + 0.12 * L.sun})`); glow.addColorStop(1, 'rgba(255,246,226,0)'); g.fillStyle = glow; g.fillRect(0, floor, w, h - floor);
    g.fillStyle = 'rgba(24,20,17,.72)'; g.fillRect(0, floor - 5 * k, w, 5 * k); g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(0, floor, w, 1);

    // a bench, for anyone who wants to stay
    const bx = 64 * k, bw = 292 * k, by = floor + 20 * k, bh = 13 * k, sit = by - 46 * k;
    g.save(); g.filter = `blur(${7 * k}px)`; g.fillStyle = 'rgba(20,16,12,.42)'; g.beginPath(); g.ellipse(bx + bw / 2 + 12 * k, by + 5 * k, bw * 0.52, 9 * k, 0, 0, TAU); g.fill(); g.restore();
    g.fillStyle = '#17171a'; for (const x of [0.09, 0.87]) g.fillRect(bx + bw * x, sit + bh, 9 * k, by - sit - bh + 3 * k);
    const seat = g.createLinearGradient(0, sit, 0, sit + bh); seat.addColorStop(0, '#c89255'); seat.addColorStop(0.3, '#a8733a'); seat.addColorStop(1, '#6f4720'); g.fillStyle = seat; g.beginPath(); g.roundRect(bx, sit, bw, bh, 2 * k); g.fill();
    g.fillStyle = 'rgba(255,240,210,.4)'; g.fillRect(bx, sit, bw, 1.4);

    // plaster: roller marks and a little grain, so the wall is a wall
    const t = Desk.canvas(256), q = t.getContext('2d'), im = q.createImageData(256, 256), rnd = Desk.random(5);
    for (let i = 0; i < 65536; i++) { const v = rnd() * 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; } q.putImageData(im, 0, 0);
    g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.13; g.fillStyle = g.createPattern(t, 'repeat'); g.fillRect(0, 0, w, h);
    g.save(); g.scale(4.7, 2.3); g.globalAlpha = 0.1; g.imageSmoothingEnabled = true; g.fillRect(0, 0, w, h); g.restore();
    g.globalAlpha = 1; g.globalCompositeOperation = 'multiply';
    const corner = g.createRadialGradient(w / 2, h * 0.42, h * 0.5, w / 2, h * 0.45, w * 0.68); corner.addColorStop(0, 'rgba(120,100,78,0)'); corner.addColorStop(1, `rgba(96,78,58,${0.34 + 0.3 * (1 - L.sun)})`); g.fillStyle = corner; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
    return { ...L, floor };
  }

  window.Room = { leaf, trace, lighting, paintRoom, PAINT };
})();

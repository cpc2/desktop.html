// The strip of paper: where it hangs in the air, and what is on it. On the second monitor it is the whole day, falling
// from the mouth of a head in profile into a heap; on a single monitor it is one slip that comes out towards you.
(function () {
  'use strict';

  const mix = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);
  const bezier = (p, t) => { const u = 1 - t; return [0, 1, 2].map((i) => u * u * u * p[0][i] + 3 * u * u * t * p[1][i] + 3 * u * t * t * p[2][i] + t * t * t * p[3][i]); };

  /** Turns a line of { at: [x, y, z], turn, half } (turn 0: facing you, a quarter: edge on) into a strip for the press.
      `density`: how many dots of print go into one pixel of paper. */
  function weave(line, density, light) {
    const out = new Float32Array(line.length * 12); let long = 0;
    line.forEach((p, i) => {
      const next = line[Math.min(line.length - 1, i + 1)].at, before = line[Math.max(0, i - 1)].at;
      if (i) long += Math.hypot(p.at[0] - before[0], p.at[1] - before[1], p.at[2] - before[2]) * (typeof density === 'function' ? density(p) : density);
      const wx = Math.cos(p.turn) * p.half, wz = Math.sin(p.turn) * p.half, lean = (p.lean || 0) * p.half;
      const shade = p.shade ?? light(p, next, before);
      out.set([p.at[0] - wx, p.at[1] - lean, p.at[2] - wz, 0, long, shade, p.at[0] + wx, p.at[1] + lean, p.at[2] + wz, 1, long, shade], i * 12);
    });
    return { points: out, count: line.length * 2, long };
  }

  /** From the mouth, turning to face you as it falls, and down into folds. `heap`: 0..1, how much paper lies there. */
  function falling({ x, y, z, way, floor, half, heap, sway }) {
    const line = [], over = half * 1.5, top = [[x, y, z], [x + way * over * .55, y + half * .16, z + 20], [x + way * over * 1.10, y + half * .10, z + 40], [x + way * over * 1.16, y - half * .75, z + 60]];
    for (let i = 0; i <= 40; i++) { const t = i / 40; line.push({ at: bezier(top, t), turn: way * -(1 - ease(Math.min(1, t * 1.12))) * Math.PI / 2 * .90, half: mix(half * .40, half, ease(Math.min(1, t * 1.5))) }); }
    const [hx, hy, hz] = top[3], folds = Math.round(2 + heap * 7), rise = 15, lying = floor + folds * rise + half * .16;
    const steps = 50;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, yy = mix(hy, lying, t);
      line.push({ at: [hx + Math.sin(t * 3.1) * half * .10 * way + sway * Math.sin(t * 2), yy, hz + Math.sin(t * 5) * 26], turn: Math.sin(t * 3.3) * .20, half, lean: Math.sin(t * 2.6) * .02 });
    }
    // the heap: each fold lies on the last, seen a little from above
    const random = Desk.random(41), end = line[line.length - 1];
    let from = end.at.slice(), lean = 0, slide = 0;
    for (let f = 0; f < folds; f++) {
      const front = f % 2 === 0, level = lying - (f + 1) * rise, spread = half * (.16 + .07 * random() + f * .012), toZ = front ? spread * 2 : -spread * 2;
      const toLean = (random() - .5) * .20, toSlide = (random() - .5) * half * .34;
      const to = [end.at[0] + toSlide, level - (front ? spread : -spread * .75), end.at[2] + toZ - f * 6];
      for (let i = 1; i <= 14; i++) {
        const t = i / 14, bulge = Math.sin(Math.PI * t);
        line.push({ at: [mix(from[0], to[0], ease(t)), mix(from[1], to[1], t) + bulge * 5, mix(from[2], to[2], t) - f], turn: 0, half, lean: mix(lean, toLean, t), shade: front ? mix(.72, 1, t) : mix(.62, .22, bulge) });
      }
      from = to; lean = toLean; slide = toSlide;
    }
    return line;
  }

  /** Out of a mouth that faces you, wider as it comes nearer: `long` pixels of a strip that is `full` when all is out. */
  function towards({ x, y, z, from, half, long, full }) {
    const line = [], steps = 70;
    for (let i = 0; i <= steps; i++) {
      const down = long * i / steps, t = down / full, left = (long - down) / full;
      line.push({ at: [x + Math.sin(t * 2.6) * 6, y - down + Math.sin(Math.min(1, t * 9) * Math.PI) * 4, z + t * 12], turn: 0, half: mix(from, half, Math.min(1, t * 1.6) ** .75), lean: Math.sin(t * 3) * .02, shade: t < .07 ? mix(.4, 1, t / .07) : left < .05 ? mix(.66, 1, left / .05) : 1 });
    }
    return line;
  }

  const hanging = (p) => { const face = Math.abs(Math.cos(p.turn)); return Math.min(1, .30 + face * .74); };

  /** the day's slips under one another, the newest on top; no more than fits a texture */
  function compose(slips, iconOf, at) {
    const parts = [], lead = 168; let high = lead; // blank paper between the mouth and the newest slip, so that it hangs in full view
    for (let i = slips.length - 1; i >= 0 && high < 3100; i--) { const c = Paper.set(slips[i], iconOf(slips[i])); parts.push(c); high += c.height; }
    const top = Paper.heading(at); parts.push(top); high += top.height;
    const out = Desk.canvas(Paper.W, high), g = out.getContext('2d'); let y = lead;
    g.fillStyle = '#fff'; g.fillRect(0, 0, Paper.W, high);
    for (const p of parts) { g.drawImage(p, 0, y); y += p.height; }
    return { picture: out, newest: slips.length ? parts[0].height : 0, lead };
  }

  window.Oracle = { weave, falling, towards, hanging, compose };
})();

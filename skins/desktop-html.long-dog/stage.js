// What both ends of the dog need: the canvas, one clock for everything that moves, the line between the two monitors,
// a speech bubble and a few noises.
(function () {
  'use strict';
  const { INK, PAPER, mix, clamp, curve, trace, brush, shape, write, wrap, measure, noise } = Ink;
  const plate = document.getElementById('plate'), g = plate.getContext('2d', { alpha: false });
  const stage = { plate, g, W: 1, H: 1, dpr: 1, ground: Ink.GROUNDS[Ink.hour(Desk.now())], paint() {} };

  stage.measure = () => { stage.dpr = devicePixelRatio || 1; stage.W = innerWidth; stage.H = innerHeight; plate.width = Math.round(stage.W * stage.dpr); plate.height = Math.round(stage.H * stage.dpr); };
  /** A drawing kept apart so that it is only made again when it changes. */
  stage.layer = () => { let c = null, key = null; return (now, draw, dx = 0, dy = 0) => { const w = plate.width, h = plate.height; now += `|${w}|${h}`; if (now !== key) { key = now; if (!c || c.width !== w || c.height !== h) c = Desk.canvas(w, h); const q = c.getContext('2d'); q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, w, h); q.setTransform(stage.dpr, 0, 0, stage.dpr, 0, 0); draw(q); } g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(c, Math.round(dx * stage.dpr), Math.round(dy * stage.dpr)); g.restore(); }; };

  const moving = new Set(); let ticking = 0, last = 0, wanted = 0;
  const frame = () => { g.setTransform(stage.dpr, 0, 0, stage.dpr, 0, 0); g.fillStyle = stage.ground; g.fillRect(0, 0, stage.W, stage.H); stage.paint(g); };
  function tick(now) { const dt = Math.min(.034, (now - last) / 1000); last = now; for (const step of moving) if (step(dt, now) === false) moving.delete(step); frame(); ticking = moving.size ? requestAnimationFrame(tick) : 0; }
  /** `step(seconds)` runs before every frame until it returns false. At rest nothing runs at all. */
  stage.move = (step) => { moving.add(step); if (!ticking) { last = performance.now(); ticking = requestAnimationFrame(tick); } };
  stage.redraw = () => { if (!ticking && !wanted) wanted = requestAnimationFrame(() => { wanted = 0; if (!ticking) frame(); }); };
  stage.moving = moving;
  /** Runs from 0 to 1 in `time` seconds. When the Desktop is covered it goes straight to the end: nobody comes back to half a trick. */
  stage.over = (time, step, delay = 0) => new Promise((done) => {
    if (document.hidden) { step(1); setTimeout(done); return; }
    let t = -delay; const run = (dt) => { t += dt; if (t < 0) return; const u = Math.min(1, t / time); step(u); if (u >= 1) { done(); return false; } }; run.short = true; stage.move(run);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const step of [...moving]) if (step.short && step(1e4) === false) moving.delete(step); });

  // the two monitors talk over this; `say` reaches the other window only
  const air = 'BroadcastChannel' in window ? new BroadcastChannel('long-dog') : null, ears = {};
  air?.addEventListener('message', ({ data }) => ears[data?.what]?.(data));
  stage.say = (what, more = {}) => air?.postMessage({ what, ...more }); stage.hear = (what, f) => { ears[what] = f; };

  /** Whether another monitor shows this skin too, and on which side of the main one it is. */
  stage.pair = async (role) => {
    const asked = Desk.query.get('way'), b = Desk.bridge; if (!b) return { dual: Desk.query.has('dual') || role === 'second', way: asked ? +asked : -1 };
    try {
      const [here, all, config] = await Promise.all([b.getCurrentMonitor(), b.getMonitors(), b.getConfig()]), skins = config.skins || {}, mine = decodeURIComponent(location.pathname.split('/').slice(-2)[0]), of = (m) => skins.perMonitor?.[m.id]?.skinId ?? skins.activeSkinId;
      const main = all.find((m) => m.isPrimary) || here, others = (skins.activeMode === 'per-monitor' ? all : []).filter((m) => m.id !== main.id && of(m) === mine), other = role === 'second' ? here : others[0];
      return { dual: !!other && here.id !== 'span', way: other && other.bounds.left < main.bounds.left ? -1 : 1 };
    } catch { return { dual: false, way: -1 }; }
  };

  /** Clouds of paper, black line, black words. The tail points at (tx, ty). */
  stage.bubble = (q, text, x, y, size, tx, ty, grow = 1, wide = 330) => {
    let lines = wrap(text, size, wide, 6); for (let t = wide * .94; ; t *= .94) { const tight = wrap(text, size, t, 9); if (tight.length > lines.length || tight.join(' ') !== lines.join(' ')) break; lines = tight; } // no lonely last word
    const w = Math.max(size * 3, ...lines.map((l) => measure(l, size))) / 2 + size * 1.5, h = lines.length * size * .92 + size * .95, X = clamp(x, w + 10, stage.W - w - 10), Y = clamp(y, h + 10, stage.H - h - 10), black = Math.max(3, size * .24);
    q.save(); q.translate(X, Y); q.scale(grow, grow); const p = (v) => Math.sign(v) * Math.abs(v) ** .6, edge = curve(Array.from({ length: 28 }, (_, i) => { const t = i / 28 * Math.PI * 2; return [p(Math.cos(t)) * w * (1 + .02 * noise(i, 4)), p(Math.sin(t)) * h * (1 + .03 * noise(i, 6))]; }), true, 6);
    const dx = tx - X, dy = ty - Y, foot = clamp(dx * .5, -w * .62, w * .62), side = Math.sign(dy) || 1, long = Math.min(Math.abs(dy) - size, h + size * 3.6), tip = [foot + clamp(dx - foot, -size * 3, size * 3), side * Math.max(h + size * 1.6, long)], tail = (r, back) => [[foot - r, side * (h - back)], [mix(foot - r, tip[0], .6), mix(side * h, tip[1], .55)], tip, [mix(foot + r, tip[0], .5), mix(side * h, tip[1], .45)], [foot + r, side * (h - back)]];
    shape(q, curve(tail(size * .95, size * .5), false, 6), { fill: PAPER, line: black, seed: 11, bare: false, slip: [0, 0] }); shape(q, edge, { fill: PAPER, line: black, seed: 12, bare: false, slip: [0, 0] });
    q.fillStyle = PAPER; q.beginPath(); trace(q, [[foot - size * .95 + black * .5, side * (h - size * .6)], [foot - size * .95 + black * .75, side * (h + black * .75)], [foot + size * .95 - black * .75, side * (h + black * .75)], [foot + size * .95 - black * .5, side * (h - size * .6)]]); q.fill();
    lines.forEach((l, i) => write(q, l, 0, (i - (lines.length - 1) / 2) * size * 1.84 + size * .5, size, { seed: i + 3 })); q.restore();
  };

  // ---------------------------------------------------------------- noises, only when asked for
  stage.sound = false; let audio = null;
  stage.noise = (kind) => {
    if (!stage.sound) return; audio ||= new AudioContext(); const t = audio.currentTime, out = audio.createGain(); out.connect(audio.destination);
    const tone = (type, from, to, at, len, vol) => { const o = audio.createOscillator(), v = audio.createGain(); o.type = type; o.frequency.setValueAtTime(from, t + at); o.frequency.exponentialRampToValueAtTime(to, t + at + len); v.gain.setValueAtTime(0, t + at); v.gain.linearRampToValueAtTime(vol, t + at + .012); v.gain.exponentialRampToValueAtTime(.001, t + at + len); o.connect(v).connect(out); o.start(t + at); o.stop(t + at + len + .05); };
    const air = (at, len, vol, freq) => { const n = audio.createBuffer(1, audio.sampleRate * len, audio.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2; const s = audio.createBufferSource(), f = audio.createBiquadFilter(), v = audio.createGain(); s.buffer = n; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = .8; v.gain.value = vol; s.connect(f).connect(v).connect(out); s.start(t + at); };
    if (kind === 'boof') { tone('sawtooth', 210, 85, 0, .16, .16); tone('sine', 150, 60, 0, .2, .3); air(0, .14, .25, 700); } else if (kind === 'plop') tone('sine', 320, 640, 0, .09, .1); else if (kind === 'sneeze') { tone('sawtooth', 240, 420, 0, .5, .05); air(.62, .5, .9, 1800); tone('sawtooth', 500, 110, .62, .3, .14); } else if (kind === 'chirp') { tone('sine', 2400, 3300, 0, .07, .05); tone('sine', 2700, 3600, .1, .08, .05); }
  };

  { // paper showing through the ink, as one small tile
    const c = Desk.canvas(320), q = c.getContext('2d'), r = Desk.random(9); q.fillStyle = PAPER; for (let i = 0; i < 260; i++) { q.globalAlpha = .15 + r() * .55; q.beginPath(); q.arc(r() * 320, r() * 320, .25 + r() ** 4 * 1.3, 0, 7); q.fill(); } document.getElementById('paper').style.backgroundImage = `url(${c.toDataURL()})`;
  }
  window.Stage = stage;
})();

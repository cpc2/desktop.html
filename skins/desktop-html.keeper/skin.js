// The Keeper: one figure, one hand for every item on the Desktop. This file moves it and listens to you; engrave.js
// draws. Nothing is drawn while nothing moves: at rest a frame is only made for the minute hand of the halo and, now
// and then, for a finger that can't keep still.
(async function () {
  'use strict';
  const { turn } = Press, plate = document.getElementById('plate'), names = document.getElementById('names'), spots = document.getElementById('spots'), speech = document.getElementById('speech');
  const press = Press.start(plate);
  if (!press) { document.body.insertAdjacentHTML('beforeend', '<div id="fallback">The Keeper needs WebGL 2 to be drawn.</div>'); return; }

  const DAY = 864e5, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = (t) => t * t * (3 - 2 * t), out = (t) => 1 - (1 - t) ** 3;
  const today = (d = Desk.now()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const role = await Desk.role();
  const air = 'BroadcastChannel' in window ? new BroadcastChannel('keeper') : { postMessage() {}, addEventListener() {} };
  let W, H, S, dense; // the plate in device pixels, its unit, device pixels per CSS pixel
  function measure() {
    dense = devicePixelRatio || 1; W = Math.max(2, Math.round(innerWidth * dense)); H = Math.max(2, Math.round(innerHeight * dense)); S = Math.min(H, W * .66);
    press.resize(W, H);
  }

  // ---------------------------------------------------------------- one clock for everything that moves
  const moving = new Set(); let ticking = 0, last = 0;
  /** `step(seconds)` is called every frame until it returns false */
  function move(step) { moving.add(step); if (!ticking) { last = performance.now(); ticking = requestAnimationFrame(tick); } }
  let painted = () => {}, resting = 0;
  const idle = () => { clearTimeout(resting); resting = setTimeout(() => { if (!ticking) press.rest(); }, 6000); };
  function tick(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    for (const step of [...moving]) if (step(dt) === false) moving.delete(step);
    painted();
    ticking = moving.size ? requestAnimationFrame(tick) : 0;
    if (!ticking) idle();
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  /** runs `each(0..1)` over so many seconds */
  const over = (seconds, each) => new Promise((done) => {
    if (Desk.still) { each(1); painted(); return done(); }
    let t = 0; move((dt) => { t = Math.min(1, t + dt / seconds); each(t); if (t === 1) { done(); return false; } });
  });

  // a small printer, made of noise; off until asked for
  let sound = await Desk.store.get('sound', false), audio = null;
  function chatter(seconds) {
    if (!sound) return;
    try {
      audio ||= new AudioContext(); audio.resume();
      const n = audio.sampleRate * seconds | 0, b = audio.createBuffer(1, n, audio.sampleRate), d = b.getChannelData(0), random = Desk.random(7);
      for (let i = 0; i < n; i++) { const t = i / audio.sampleRate, step = (t * 118) % 1; d[i] = ((random() * 2 - 1) * Math.exp(-step * 9) * .5 + Math.sin(t * 6.283 * 236) * .10) * (Math.sin(t * 21) > -.75 ? 1 : .25) * Math.min(1, (seconds - t) * 12); }
      const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
      source.buffer = b; filter.type = 'bandpass'; filter.frequency.value = 2300; filter.Q.value = .7; gain.gain.value = .10;
      source.connect(filter).connect(gain).connect(audio.destination); source.start();
    } catch { /* a silent printer prints as well */ }
  }

  if (role === 'second') return second();
  window.HAND = null; // it is on the graphics card now

  // ================================================================ the figure
  let items = [];
  const loading = Promise.all([Desk.readItems(), Relics.load()]);
  let order = await Desk.store.get('order', []), namesOn = await Desk.store.get('names', true);
  const opened = await Desk.store.get('opened', {});      // id -> { last, day, count }
  let paper = await Desk.store.get('paper', { day: today(), slips: [] });
  const written = new Map();                               // when each item was last changed, which says something about it too
  async function readDates() {
    if (!Desk.bridge) { items.forEach((item) => { const h = Desk.hash(item.name + 'x') % 100; written.set(item.id, Date.now() - (h < 72 ? h / 6 : h * 6) * DAY); }); return; }
    try { for (const e of (await Desk.bridge.listDesktopItems()).items) written.set(e.fullPath, Date.parse(e.lastWriteTime) || Date.now()); } catch { /* then nothing is old */ }
  }
  const daysAsleep = (item) => (Date.now() - (opened[item.id]?.last ?? written.get(item.id) ?? Date.now())) / DAY;
  /** 0 flesh .. 1 stone, up to the fingertips after a year untouched */
  const stoneOf = (item) => { const k = clamp(Math.log(Math.max(1, daysAsleep(item) / 14)) / Math.log(365 / 14), 0, 1); return k <= 0 ? 0 : opened[item.id] ? .34 + .62 * k : .34 + .34 * k; };

  let hands = [], unit = 10, heart, lit = -1, query = '', looking = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 };
  const face = { wave: -50, glow: 0, cover: 1, slip: null };
  const fresh = { curl: [.9, .9, .9, .9, .9], lift: 0, colour: 0, size: 0, stone: 0, pulse: 60, out: 0, dx: 0, dy: 0, glow: 0 };

  function sort() {
    const known = new Map(order.map((id, i) => [id, i]));
    const at = (item) => known.get(item.id) ?? 1e6;
    items = items.map((item, i) => [item, at(item) + i / 1e4]).sort((a, b) => a[1] - b[1]).map((e) => e[0]);
  }

  // striking a medal takes a moment, so each is done once and keeps its place on the graphics card
  const struck = new Map(); let shelf = 0;
  function strikeNew() {
    if (items.length > shelf) { shelf = items.length + 6; press.room(shelf); struck.clear(); }
    const here = new Set(items.map((item) => item.id)); for (const id of struck.keys()) if (!here.has(id)) struck.delete(id);
    const taken = new Set([...struck.values()].map((s) => s.layer)); let free = 0, any = false;
    for (const item of items) {
      const was = struck.get(item.id); if (was?.icon === item.icon) continue;
      let layer = was?.layer; if (layer === undefined) { while (taken.has(free)) free++; layer = free; taken.add(layer); }
      const relic = Relics.relicFor(item); press.cast(layer, relic.relief, relic.paint); struck.set(item.id, { layer, icon: item.icon, size: relic.size }); any = true;
    }
    if (any) press.settle();
  }

  function build(keep) {
    measure(); sort();
    const plan = Body.arrange(Math.max(items.length, 6), W, H, { x: S * .235, y: S * .275 }), before = new Map(hands.filter((h) => h.item).map((h) => [h.item.id, h]));
    unit = plan.k; heart = [W / 2, H / 2];
    strikeNew();
    hands = plan.places.map((place, i) => {
      const random = Desk.random(i * 7919 + 13), v = () => random() - .5, item = items[i] || null, side = place.right ? -1 : 1;
      const g = item ? .20 + random() * .10 : .10 + random() * .12;
      const h = {
        i, item, side, seed: random() * 50, x: place.x, y: place.y, z: 560 - place.ring * 190, ring: place.ring, thick: v() * .2, bow: v() * .12, angle: place.angle,
        turned: turn.then(turn.about(0, 0, 1, place.angle - Math.PI / 2 + v() * .22), turn.then(turn.about(0, 1, 0, side * -.12 + v() * .35), turn.about(1, 0, 0, -.42 + v() * .25))),
        rest: [g + v() * .08, g + .03, g + .08 + v() * .05, g + .15 + v() * .1, .12 + random() * .12],
        now: { ...fresh, curl: [...fresh.curl] }, to: null, relic: null,
      };
      if (item) {
        const relic = struck.get(item.id);
        const p = turn.apply(h.turned, [0, 1.2, 3.0]), half = unit * 5.8 * relic.size, room = 20 * dense;
        h.relic = { half, layer: relic.layer, x: clamp(h.x + p[0] * unit, half + 4, W - half - 4), y: clamp(h.y + p[1] * unit, half + room, H - half - 4), z: h.z + p[2] * unit };
      }
      h.to = want(h);
      const old = item && before.get(item.id);
      if (keep) { h.now = old ? { ...old.now, curl: [...old.now.curl] } : { ...fresh, ...h.to, curl: [...h.to.curl] }; h.now.out = 1; h.awake = true; }
      return h;
    });
    label();
  }

  /** how a hand should be, given all that is going on */
  function want(h) {
    const found = !query || (h.item && matches(h.item)), reach = lit === h.i, to = { curl: [...h.rest], lift: 0, colour: 0, size: 1, stone: h.item ? h.stone ??= stoneOf(h.item) : 0, dx: 0, dy: 0, glow: -.24 };
    if (h.held) { to.dx = h.held[0]; to.dy = h.held[1]; to.lift = 1; to.colour = 1; to.curl = h.rest.map((c) => c + .12); return to; }
    if (!found) { to.curl = [.93, .95, .97, .99, .9]; to.size = .30; return to; }
    if (reach || (query && h.item)) { to.curl = h.rest.map((c) => c * .25); to.lift = reach ? 1 : .35; to.colour = reach ? 1 : query ? 1 : 0; to.glow = reach ? .5 : .15; }
    if (h.offered) { to.curl = h.rest.map((c, i) => i === 4 ? .5 : c + .3); }
    return to;
  }
  const folded = (text) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const matches = (item) => folded(item.name).includes(folded(query.trim()));

  // ---------------------------------------------------------------- drawing
  const handData = new Float32Array(20 * 400), armData = new Float32Array(20 * 400), relicData = new Float32Array(8 * 400), coverHands = new Float32Array(40), coverArms = new Float32Array(40);
  const dirty = []; let whole = true;
  const mark = (x, y, w, h) => dirty.push([x, y, x + w, y + h]);
  function markHand(h, arm) {
    const r = unit * 16.5, x = h.x, y = h.y; mark(x - r, y - r, r * 2, r * 2);
    if (h.relic) { const q = h.relic.half * 1.7; mark(h.relic.x + h.now.dx - q, h.relic.y + h.now.dy - q, q * 2, q * 2); }
    if (arm) mark(Math.min(x, heart[0]) - r * .5, Math.min(y, heart[1]) - r * .5, Math.abs(x - heart[0]) + r, Math.abs(y - heart[1]) + r);
  }
  const markFace = () => { const r = S * .335; mark(heart[0] - r * .92, heart[1] - r, r * 1.84, r * 2); };

  function fill(clip) {
    let n = 0, m = 0, k = 0; const reach = unit * 16.5;
    for (const h of hands) {
      const { now } = h, grown = out(now.out);
      if (now.out <= 0) continue;
      // while they grow, hands come out of the dark in the middle, on their way turning into place
      const x = heart[0] + (h.x - heart[0]) * grown, y = heart[1] + (h.y - heart[1]) * grown, z = h.z - (1 - grown) * 300;
      const sx = W / 2 + Math.cos(h.angle) * S * .07, sy = H / 2 + Math.sin(h.angle) * S * .09;
      const inClip = (x0, y0, x1, y1) => !clip || (x1 > clip[0] && x0 < clip[0] + clip[2] && y1 > clip[1] && y0 < clip[1] + clip[3]);
      const pulse = now.pulse;
      if (inClip(Math.min(x, sx) - reach * .6, Math.min(y, sy) - reach * .6, Math.max(x, sx) + reach * .6, Math.max(y, sy) + reach * .6)) {
        armData.set([x, y, z, unit, ...h.turned, sx, sy, z - 520, unit * .62, h.bow, h.side, 0, h.seed, now.stone, now.glow > 0 ? now.glow * .4 : now.glow, pulse, 1], m++ * 20);
      }
      if (inClip(x - reach, y - reach, x + reach, y + reach)) handData.set([x, y, z, unit, ...h.turned, ...now.curl, h.side, h.thick, h.seed, now.stone, now.glow, pulse, 0], n++ * 20);
      if (h.relic && now.size > .02) {
        const r = h.relic, s = r.half * now.size * (1 + now.lift * .28), rx = x + (r.x - h.x) * grown + now.dx, ry = y + (r.y - h.y) * grown + now.dy;
        if (inClip(rx - s, ry - s, rx + s, ry + s)) relicData.set([rx, ry, z + (r.z - h.z) * (.4 + .6 * now.size) + now.lift * unit * 7 + (h.held ? 700 : 0), s, r.layer, now.colour, now.glow, 0], k++ * 8);
      }
    }
    return { n, m, k };
  }

  function scene(first, count) {
    press.dark([W / 2, H / 2, S * .17, S * .2]);
    press.arms(armData, count.m, first); press.hands(unit > 15 * dense ? 1 : 0, handData, count.n, first); press.relics(relicData, count.k, first);
    press.dark([0, 0, 0, 0]);
    const time = Desk.now(), minute = time.getMinutes() / 60, hour = (time.getHours() % 12 + minute) / 12;
    press.clock([W / 2, H / 2, 790, S * .36], [S * .185, S * .215, S * .075, 0], [hour, minute, face.glow, 0], first);
    const k = S * .0145, tilt = turn.then(turn.about(0, 1, 0, looking.yaw), turn.about(1, 0, 0, .06 + looking.pitch));
    press.head([W / 2, H / 2 + S * .02, 800, k], tilt, [face.wave, face.glow * .6, 3.1, -13], first);
    if (face.cover > .01) {
      const up = ease(face.cover);
      for (const s of [1, -1]) {
        const at = s > 0 ? 0 : 1, hx = W / 2 + s * S * (.052 + .05 * (1 - up)), hy = H / 2 + S * (.005 - .36 * (1 - up)), hz = 800 + k * 13.5;
        const q = turn.then(turn.about(0, 0, 1, s * (.50 - .3 * (1 - up))), turn.then(turn.about(0, 1, 0, Math.PI + s * .25), turn.about(1, 0, 0, .10)));
        coverHands.set([hx, hy, hz, k * .86, ...q, .13, .10, .12, .17, .1, s, 0, 9 + s, 0, 0, 60, 0], at * 20);
        coverArms.set([hx, hy, hz, k * .86, ...q, W / 2 + s * S * .19, H / 2 - S * .66, 700, k * .9, .0, s, 0, 3 + s, 0, 0, 60, 1], at * 20);
      }
      press.dark([W / 2, H / 2 - S * .33, 0, 0]);
      press.arms(coverArms, 2, first); press.hands(0, coverHands, 2, first);
    }
    if (face.slip) face.slip(first);
  }

  function render() {
    if (whole) { const count = fill(); press.print((first) => scene(first, count), { scale: dense }); whole = false; dirty.length = 0; return; }
    // put together what overlaps, then draw each piece again
    const parts = [];
    for (let box of dirty.splice(0)) {
      for (let i = 0; i < parts.length; i++) { const p = parts[i]; if (box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1]) { box = [Math.min(box[0], p[0]), Math.min(box[1], p[1]), Math.max(box[2], p[2]), Math.max(box[3], p[3])]; parts.splice(i, 1); i = -1; } }
      parts.push(box);
    }
    for (const p of parts) {
      const x0 = clamp(Math.floor(p[0]), 0, W), y0 = clamp(Math.floor(p[1]), 0, H), x1 = clamp(Math.ceil(p[2]), 0, W), y1 = clamp(Math.ceil(p[3]), 0, H);
      if (x1 <= x0 || y1 <= y0) continue;
      const clip = [x0, y0, x1 - x0, y1 - y0], count = fill([x0 - 60, y0 - 60, clip[2] + 120, clip[3] + 120]);
      press.print((first) => scene(first, count), { clip, scale: dense });
    }
  }
  painted = () => { if (whole || dirty.length) render(); };

  // ---------------------------------------------------------------- hands follow what is wanted of them
  function follow(dt) {
    let busy = false;
    for (const h of hands) {
      if (!h.awake) continue;
      const { now, to } = h; let still = true;
      const go = (value, aim, speed) => { const next = value + (aim - value) * (1 - Math.exp(-dt * speed)); if (Math.abs(aim - next) < .004 * Math.max(1, Math.abs(aim) * .1)) return aim; still = false; return next; };
      const stiff = now.stone > .4 ? .55 : 1;
      for (let i = 0; i < 5; i++) now.curl[i] = go(now.curl[i], to.curl[i], (13 - i * 1.1) * stiff);
      now.lift = go(now.lift, to.lift, 13); now.colour = go(now.colour, to.colour, 11); now.size = go(now.size, to.size, 14); now.glow = go(now.glow, to.glow, 11); now.stone = go(now.stone, to.stone, 3.2);
      if (h.held) { now.dx = to.dx; now.dy = to.dy; } else { now.dx = go(now.dx, 0, 12); now.dy = go(now.dy, 0, 12); if (Math.abs(now.dx) + Math.abs(now.dy) < .6) now.dx = now.dy = 0; }
      markHand(h); h.awake = !still; busy ||= !still;
    }
    const turnBy = 1 - Math.exp(-dt * 7), dy = looking.toYaw - looking.yaw, dp = looking.toPitch - looking.pitch;
    if (Math.abs(dy) + Math.abs(dp) > .004) { looking.yaw += dy * turnBy; looking.pitch += dp * turnBy; markFace(); busy = true; }
    if (!busy) follow.on = false;
    return busy;
  }
  function wake(which = hands) {
    for (const h of which) { const to = want(h), a = h.to; if (h.awake || h.held || JSON.stringify(a) !== JSON.stringify(to)) h.awake = true; h.to = to; }
    if (Desk.still) { for (let i = 0; i < 40; i++) follow(.05); painted(); return; }
    if (!follow.on) { follow.on = true; move(follow); }
  }
  function lookAt(h) { if (face.slip) h = null; looking.toYaw = h ? clamp((h.x - heart[0]) / W * 1.15, -.5, .5) : 0; looking.toPitch = h ? clamp((heart[1] - h.y) / H * .6, -.26, .30) : 0; }

  function reach(h, on) {
    const was = hands[lit]; lit = on ? h.i : lit === h.i ? -1 : lit;
    if (was && was !== h) was.name?.classList.remove('lit');
    h.name?.classList.toggle('lit', lit === h.i); lookAt(hands[lit]); stir(); wake(was ? [was, h] : [h]);
  }

  // ---------------------------------------------------------------- names and buttons
  function label() {
    names.textContent = ''; spots.textContent = ''; names.classList.toggle('quiet', !namesOn);
    for (const h of [...hands].reverse()) {
      if (!h.item) continue;
      const { x, y, half } = h.relic, css = 1 / dense, slip = document.createElement('div');
      slip.className = 'name'; slip.textContent = h.item.name; slip.style.setProperty('--lean', `${((h.seed * 7) % 6 - 3).toFixed(1)}deg`);
      const wide = Math.max(96, half * 2.3 * css) / 2;
      slip.style.left = `${clamp(x * css, Math.min(wide, 60 + h.item.name.length), innerWidth - Math.min(wide, 60 + h.item.name.length))}px`; slip.style.top = `${Math.min(innerHeight - 19, (H - y + half * .80) * css)}px`; slip.style.maxWidth = `${wide * 2}px`;
      names.append(slip); h.name = slip;
      const spot = Desk.hotspot(h.item, {
        enter: () => { if (!drag) reach(h, true); }, leave: () => { if (!drag) reach(h, false); }, open: () => offer(h),
        menu: [[namesOn ? 'Hide the names' : 'Show the names', toggleNames], ['Settings of desktop.html', Desk.settings]],
      });
      spot.removeAttribute('title');
      const r = half * .86 * css; Object.assign(spot.style, { left: `${x * css - r}px`, top: `${(H - y) * css - r}px`, width: `${r * 2}px`, height: `${r * 2}px` });
      spot.addEventListener('pointerdown', (e) => take(e, h, spot)); spots.append(spot); h.spot = spot;
      if (query && !matches(h.item)) slip.classList.add('away');
    }
  }
  function toggleNames() { namesOn = !namesOn; names.classList.toggle('quiet', !namesOn); Desk.store.set('names', namesOn); for (const h of hands) h.spot && (h.spot.title = ''); label(); }

  // ---------------------------------------------------------------- from one hand to another
  let drag = null;
  function take(e, h, spot) {
    if (e.button !== 0) return;
    const start = [e.clientX, e.clientY]; let over = null, moved = false;
    const shift = (m) => {
      const dx = m.clientX - start[0], dy = m.clientY - start[1];
      if (!moved && Math.hypot(dx, dy) < 7) return;
      if (!moved) { moved = true; drag = h; spot.setPointerCapture(e.pointerId); h.name.classList.add('away'); }
      h.held = [dx * dense, -dy * dense];
      const x = m.clientX * dense, y = H - m.clientY * dense;
      const next = hands.filter((o) => o !== h).map((o) => [o, Math.hypot((o.relic?.x ?? o.x) - x, (o.relic?.y ?? o.y) - y)]).sort((a, b) => a[1] - b[1])[0];
      const target = next && next[1] < unit * 8 ? next[0] : null;
      if (target !== over) { const was = over; over = target; lit = over ? over.i : -1; lookAt(over); wake([was, over].filter(Boolean)); }
      wake([h]);
    };
    const drop = () => {
      removeEventListener('pointermove', shift); removeEventListener('pointerup', drop); removeEventListener('pointercancel', drop);
      if (!moved) return;
      addEventListener('click', (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true }); setTimeout(() => { drag = null; }, 0);
      const x = h.relic.x + h.held[0], y = h.relic.y + h.held[1]; h.held = null; lit = -1; lookAt(null);
      if (over) {
        // the two trade places; what is moved glides on from where it was let go
        const a = h.i, b = over.i, list = hands.map((o) => o.item); [list[a], list[b]] = [list[b], list[a]];
        items = list.filter(Boolean); order = items.map((o) => o.id); Desk.store.set('order', order);
        const other = over.relic && [over.relic.x, over.relic.y], moving_ = list[b].id, back = hands[b].item?.id;
        build(true); whole = true;
        for (const o of hands) {
          const from = o.item?.id === moving_ ? [x, y] : o.item?.id === back ? other : null;
          if (from && o.relic) { o.now.dx = from[0] - o.relic.x; o.now.dy = from[1] - o.relic.y; o.awake = true; o.now.pulse = 60; }
        }
      }
      h.name?.classList.remove('away'); wake(); whole = true; if (!follow.on) { follow.on = true; move(follow); }
    };
    addEventListener('pointermove', shift); addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
  }

  // ---------------------------------------------------------------- opening something
  let secondHere = 0;
  air.addEventListener('message', ({ data }) => {
    if (data === 'here') secondHere = Date.now();
    if (data === 'cut') { paper = { day: today(), slips: [] }; Desk.store.set('paper', paper); }
  });

  async function offer(h) {
    const item = h.item, at = Desk.now(), day = today(at), slept = Math.floor(daysAsleep(item)), before = opened[item.id], known = !!before;
    if (paper.day !== day) paper = { day, slips: [] };
    const count = before?.day === day ? before.count + 1 : 1;
    opened[item.id] = { last: Date.now(), day, count }; Desk.store.set('opened', opened);
    const waking = h.stone > 0; h.stone = 0; h.offered = true; query && ask(''); wake([h]);
    if (waking) shatter(h);
    const stats = await Promise.race([Desk.bridge?.getSystemStats().catch(() => null), wait(350)]);
    const slip = { id: item.id, name: item.name, kind: item.kind, no: paper.slips.length + 1, time: at.toTimeString().slice(0, 5), count,
      says: Paper.prophecy({ item, count, total: paper.slips.length, at, slept: waking ? slept : 0, known, stats, first: !paper.slips.length }) };
    paper.slips.push(slip); if (paper.slips.length > 200) paper.slips.shift(); Desk.store.set('paper', paper);
    // a swelling runs down the arm into the head
    const long = 20 + Math.hypot(h.x - heart[0], h.y - heart[1]) / unit;
    await over(.62, (t) => { h.now.pulse = 18 - long * t * t * .9 - t * 6; markHand(h, true); }); h.now.pulse = 60; markHand(h, true);
    h.offered = false; wake([h]);
    air.postMessage({ slip }); swallow();
    await wait(60); if (Date.now() - secondHere > 3000 || Desk.bridge && (await Desk.bridge.getMonitors()).length < 2) stickOut(slip, item);
  }
  /** a ring runs over the face, out from the eyes */
  const swallow = () => over(.9, (t) => { face.wave = -t * 3; face.glow = Math.sin(Math.PI * t); markFace(); }).then(() => { face.wave = 0; face.glow = 0; markFace(); });

  /** stone splits off the hand that opens after a long time */
  function shatter(h) {
    if (Desk.still) return;
    const css = 1 / dense, box = document.createElement('div'); Object.assign(box.style, { position: 'absolute', left: `${h.x * css}px`, top: `${(H - h.y) * css}px`, pointerEvents: 'none', zIndex: 5 });
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.28, r = Math.random() * unit * 6 * css, s = 4 + Math.random() * 11, piece = document.createElement('i');
      const points = Array.from({ length: 5 }, (_, k) => `${50 + Math.cos(k * 1.257 + Math.random() * .7) * 50}% ${50 + Math.sin(k * 1.257 + Math.random() * .7) * 50}%`).join(',');
      Object.assign(piece.style, { position: 'absolute', width: `${s}px`, height: `${s}px`, clipPath: `polygon(${points})`, background: `repeating-linear-gradient(${Math.random() * 180}deg, #fff 0 1.4px, #000 1.4px 3px)` });
      box.append(piece);
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      piece.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: `translate(${x * 2.1}px, ${y * 1.4 - 26}px) rotate(${Math.random() * 200 - 100}deg)`, offset: .3, easing: 'cubic-bezier(.5,0,1,.6)' },
        { transform: `translate(${x * 3.2}px, ${innerHeight}px) rotate(${Math.random() * 700 - 350}deg)` }], { duration: 1100 + Math.random() * 700, easing: 'ease-out', fill: 'forwards' });
    }
    document.body.append(box); setTimeout(() => box.remove(), 1900);
  }

  // ---------------------------------------------------------------- with one monitor, its own mouth says it
  let tongue = 0;
  async function stickOut(slip, item) {
    const mine = ++tongue, picture = Paper.set(slip, item.icon), print = press.sheet(picture, stickOut.sheet); stickOut.sheet = print;
    const y = H / 2 - S * .066, room = y - 14 * dense, from = S * .034; let half = Math.min(150 * dense, S * .16), full = room;
    const strip = (long) => Oracle.towards({ x: W / 2, y, z: 1010, from, half, long, full });
    // how long it has to be for the whole slip to be on it; narrower if that is more than there is room for
    let dots = 0; for (let i = 0; i < 12; i++) { dots = Oracle.weave(strip(full), (p) => Paper.W / 2 / p.half, () => 1).long; if (full === room && dots < picture.height) { half *= .95; continue; } full = Math.min(room, full * (picture.height + 6) / dots); }
    let hangs = 0; const box = () => mark(W / 2 - half - 14, 0, half * 2 + 28, y + 30);
    const covered = hands.filter((h) => h.name && Math.abs(h.relic.x - W / 2) < half + 60 * dense && h.relic.y - h.relic.half < y);
    const show = (t) => { hangs = full * t; covered.forEach((h) => h.name.classList.toggle('away', h.relic.y - h.relic.half * .8 > y - hangs - 20 && t > .02)); box(); };
    face.slip = (first) => {
      if (hangs < 6) return;
      const { points, count, long } = Oracle.weave(strip(hangs), (p) => Paper.W / 2 / p.half, () => 1);
      press.strip(points, count, print, [picture.height, Math.max(0, dots - long), 1, 0], first);
    };
    lookAt(null); wake([]);
    chatter(1.1); await over(1.15, (t) => { if (mine === tongue) show(ease(t)); });
    await Promise.race([wait(slip.says.length * 45 + 5200), new Promise((r) => { stickOut.away = r; })]);
    if (mine !== tongue) return;
    await over(.4, (t) => { if (mine === tongue) show(1 - t * t); }); if (mine === tongue) { face.slip = null; box(); painted(); lookAt(hands[lit]); wake([]); }
  }
  addEventListener('pointerdown', () => stickOut.away?.());

  // ---------------------------------------------------------------- typing looks for something
  function ask(text) {
    query = text; speech.hidden = !text; speech.textContent = text;
    speech.style.left = `${innerWidth / 2}px`; speech.style.top = `${(H / 2 + S * .078) / dense}px`;
    const first = text ? hands.find((h) => h.item && matches(h.item)) : null;
    hands.forEach((h) => { h.name?.classList.toggle('away', !!text && !matches(h.item)); h.name?.classList.toggle('lit', h === first); });
    lit = first ? first.i : -1; lookAt(first); wake(); stir();
  }
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || document.querySelector('.menu')) return;
    if (e.key === 'Escape' && query) ask('');
    else if (e.key === 'Backspace' && query) ask(query.slice(0, -1));
    else if (e.key === 'Enter' && query) { const h = hands[lit]; e.preventDefault(); if (h?.item) { ask(''); offer(h); Desk.open(h.item); } }
    else if (e.key.length === 1 && (query || e.key.trim()) && query.length < 24) { if (e.key === ' ') e.preventDefault(); ask(query + e.key); }
  });
  addEventListener('blur', () => { if (query) ask(''); });

  addEventListener('contextmenu', (e) => {
    if (e.target.closest('.spot, .menu')) return;
    Desk.openMenu(e.clientX, e.clientY, [[namesOn ? 'Hide the names' : 'Show the names', toggleNames], [sound ? 'Print quietly' : 'Let the printer be heard', () => { sound = !sound; Desk.store.set('sound', sound); air.postMessage({ sound }); if (sound) chatter(.5); }],
      ['Put everything back in order', () => { order = []; Desk.store.set('order', []); Desk.readItems().then((list) => { items = list; build(true); whole = true; wake(); move(() => false); }); }], ['Settings of desktop.html', Desk.settings]]);
  });

  // ---------------------------------------------------------------- rest: it covers its eyes when nobody is there
  let asleep = true, sleepTimer = 0; const NAP = 5 * 60e3;
  function cover(on) { if (asleep === on) return; asleep = on; const from = face.cover, to = on ? 1 : 0; cover.run = (cover.run || 0) + 1; const mine = cover.run; over(on ? 1.5 : .8, (t) => { if (mine === cover.run) { face.cover = from + (to - from) * ease(t); markFace(); mark(heart[0] - S * .28, 0, S * .56, heart[1]); } }); }
  function stir() { clearTimeout(sleepTimer); sleepTimer = setTimeout(() => cover(true), NAP); if (stir.ready) cover(false); }
  addEventListener('pointermove', () => { if (asleep || Date.now() - (stir.at || 0) > 2e4) { stir.at = Date.now(); stir(); } });

  let shown = true; Desk.bridge?.onEvent((e) => { if (e.type === 'desktopVisibilityChanged') shown = e.visible; });
  function twitch() {
    setTimeout(() => {
      if (shown && !document.hidden && !moving.size && !asleep && !query) {
        const h = hands[Math.random() * hands.length | 0], f = Math.random() * 5 | 0, base = [...h.now.curl], big = (.10 + Math.random() * .20) * (h.now.stone > .3 ? .15 : 1);
        over(.7 + Math.random() * .8, (t) => { if (h.awake) return; const k = Math.sin(Math.PI * t) ** 2 * big; h.now.curl = base.map((c, i) => c + k * Math.max(0, 1 - Math.abs(i - f) * .55)); markHand(h); });
      }
      twitch();
    }, 18e3 + Math.random() * 3e4);
  }

  // ---------------------------------------------------------------- begin
  measure(); heart = [W / 2, H / 2];
  if (!Desk.still) render(); // the figure alone, its eyes covered, while the icons are still being fetched
  [items] = await loading; await readDates(); whole = true;
  build();
  if (Desk.still) { face.cover = Desk.query.has('asleep') ? 1 : 0; asleep = false; hands.forEach((h) => { h.now = { ...fresh, ...h.to, curl: [...h.to.curl], out: 1 }; }); render(); }
  else {
    names.style.opacity = 0; render();
    over(2.5, (t) => {
      whole = true;
      for (const h of hands) { const k = clamp((t * 2.5 - .15 - h.ring * .22 - (h.i % 7) * .05) / 1.25, 0, 1); h.now.out = k; const open = ease(clamp((k - .45) / .55, 0, 1)); h.now.curl = h.to.curl.map((c) => .9 + (c - .9) * open); h.now.size = open; h.now.stone = h.to.stone * open; }
    }).then(() => { names.style.transition = 'opacity .4s'; names.style.opacity = 1; stir.ready = true; stir(); });
    twitch();
  }
  Desk.everyMinute(() => { if (shown) { markFace(); painted(); idle(); } });
  setInterval(() => { for (const h of hands) if (h.item) h.stone = stoneOf(h.item); wake(); }, 6 * 36e5);
  Desk.resized(() => { build(true); whole = true; painted(); wake(); });
  Desk.watch(async (list) => { items = list; await readDates(); build(true); whole = true; painted(); wake(); });
  plate.addEventListener('webglcontextrestored', () => location.reload()); plate.addEventListener('webglcontextlost', (e) => e.preventDefault());
  air.postMessage('who');
  window.Keeper = { hands: () => hands, reach, offer, ask, cover, stickOut, face, press }; // for trying things out from the console

  // ================================================================ the second monitor: the head that prints the day
  async function second() {
    air.postMessage('here'); air.addEventListener('message', ({ data }) => { if (data === 'who') air.postMessage('here'); if (data?.slip) add(data.slip); if (typeof data?.sound === 'boolean') sound = data.sound; });
    setInterval(() => air.postMessage('here'), 2000);
    const all = new Map((await Desk.readItems()).map((item) => [item.id, item])), blank = [...all.values()][0]?.icon || Desk.canvas(256);
    const iconOf = (slip) => all.get(slip.id)?.icon || blank;
    let day = await Desk.store.get('paper', { day: today(), slips: [] }); if (day.day !== today()) day = { day: today(), slips: [] };
    if (!Desk.bridge && !day.slips.length) { const some = [...all.values()]; [[11, 1], [3, 2], [20, 1], [25, 4], [7, 1]].forEach(([i, count], n) => some[i] && day.slips.push({ id: some[i].id, name: some[i].name, kind: some[i].kind, no: n + 1, time: `1${n}:2${n}`, count, says: Paper.prophecy({ item: some[i], count, total: n, at: Desk.now(), slept: 0, known: true, first: !n }) })); }
    let way = 1;
    if (Desk.bridge) try { const here = await Desk.bridge.getCurrentMonitor(), main = (await Desk.bridge.getMonitors()).find((m) => m.isPrimary); way = main && main.bounds.left < here.bounds.left ? -1 : 1; } catch { /* then it looks to the right */ }
    if (Desk.query.get('way')) way = +Desk.query.get('way');
    let composed, print, fed = 1e6, hidden = 0, pull = 0, want = 0, glow = 0, wave = 0, sway = 0, line, woven;
    function lay() {
      composed = Oracle.compose(day.slips, iconOf, Desk.now()); print = press.sheet(composed.picture, print);
    }
    const spot = () => {
      const k = Math.min(H * .0385, W * .024), x = W / 2 - way * Math.min(W * .19, k * 13.5), y = H * .545 + k * 6.03;
      return { k, x, y, mouth: [x + way * k * 8.75, y - k * 6.03 * 1.0] };
    };
    function hang() {
      const { k, mouth } = spot(), fit = clamp(H / dense / 1040, .6, 1.5), half = Paper.W * dense * .5 * fit;
      line = Oracle.falling({ x: mouth[0] - way * k * 1.5, y: mouth[1], z: 500, way, floor: 30 * dense, half, heap: clamp(day.slips.length / 14, 0, 1), sway });
      woven = Oracle.weave(line, 1 / dense / fit, Oracle.hanging);
    }
    const eyes = new Float32Array(20), arm = new Float32Array(20);
    function draw(first) {
      const { k, x, y, mouth } = spot(), q = turn.then(turn.about(0, 1, 0, way * Math.PI / 2 * .97), turn.about(1, 0, 0, -.02));
      press.dark([0, 0, 0, 0]);
      press.head([x, y, 0, k], q, [wave, glow * .35, 3.6, -17.4], first);
      // a hand over its eyes: it doesn't look at what it says
      const hq = turn.then(turn.about(0, 0, 1, way * -.62), turn.then(turn.about(0, 1, 0, Math.PI + way * .30), turn.about(1, 0, 0, .06)));
      eyes.set([x + way * k * 2.6, y + k * 1.3, k * 9.5, k * .98, ...hq, .12, .15, .19, .25, .12, -way, .12, 21, 0, 0, 60, 0]);
      arm.set([x + way * k * 2.6, y + k * 1.3, k * 9.5, k * .98, ...hq, x - way * k * 24, y - k * 20, -300, k * .95, way * -.04, -way, .12, 21, 0, 0, 60, 1]);
      press.arms(arm, 1, first); press.hands(1, eyes, 1, first);
      press.strip(woven.points, woven.count, print, [composed.picture.height, hidden + pull, fed, composed.lead], first);
    }
    const light = [way * .60, .30, .74], paint = () => press.print(draw, { scale: dense, light }); // the paper lights the face
    let changed = false; painted = () => { if (changed) { changed = false; paint(); } };
    if (!window.HAND_FINE) await new Promise((r) => { const s = document.createElement('script'); s.src = 'hand-fine.js'; s.onload = s.onerror = r; document.head.append(s); });
    if (window.HAND_FINE) press.addHand(HAND_FINE);
    window.HAND = window.HAND_FINE = null; // they are on the graphics card now

    async function add(slip) {
      if (day.day !== today()) day = { day: today(), slips: [] };
      day.slips.push(slip); if (!all.has(slip.id)) for (const item of await Desk.readItems()) all.set(item.id, item);
      lay(); hidden = composed.newest; fed = 0; pull = want = 0; hang(); const from = composed.newest, seconds = Math.max(1.2, from / 460);
      chatter(seconds);
      await over(seconds, (t) => { const stepped = Math.floor(t * from / 8) * 8; fed = stepped; hidden = from - (t === 1 ? from : stepped); glow = Math.sin(Math.PI * Math.min(1, t * 1.02)); wave = -t * 2; changed = true; });
      hidden = 0; fed = 1e6; glow = 0; wave = 0; changed = true; painted();
    }
    // the wheel pulls the paper back out of the heap, to read what was said before
    addEventListener('wheel', (e) => {
      want = clamp(want + e.deltaY * .9, 0, Math.max(0, composed.picture.height - 420));
      if (!addEventListener.pulling) { addEventListener.pulling = true; move((dt) => { pull += (want - pull) * (1 - Math.exp(-dt * 14)); changed = true; if (Math.abs(want - pull) < .6) { pull = want; addEventListener.pulling = false; return false; } }); }
    }, { passive: true });
    addEventListener('contextmenu', (e) => { if (!e.target.closest('.menu')) Desk.openMenu(e.clientX, e.clientY, [['Tear off today’s paper', () => { day = { day: today(), slips: [] }; air.postMessage('cut'); lay(); hang(); want = pull = 0; paint(); }], ['Settings of desktop.html', Desk.settings]]); });
    const begin = () => { measure(); hang(); paint(); };
    measure(); lay(); begin(); Desk.resized(begin);
    Desk.everyMinute(() => { if (day.day !== today()) { day = { day: today(), slips: [] }; lay(); hang(); paint(); } });
    window.Keeper = { add, day: () => day, press };
    idle();
  }
})().catch((error) => { console.error(error); window.desktop?.log?.('error', `The Keeper: ${error.stack || error}`); });

// Counterweight: the mobiles, how they balance and how they move.
//
// A mobile is a chain of arms. Each carries one leaf on its long side and, close in on its short side, the next arm
// with everything below it, which is what keeps the real ones level. Every arm turns about its own wire like a
// weathervane on a soft spring. When nothing moves any more the loop stops, until the air is stirred again.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id), work = $('work'), shade = $('shade'), room = $('room'), spots = $('spots');
  const g = work.getContext('2d'), sg = shade.getContext('2d'), SHADE = 4; // shadows are drawn small: they are blurred anyway
  const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  let role = 'main', items = [], mobiles = [], light = null, k = 1, dpr = 1, running = false, last = 0, calm = 0, gust = null, hot = null, hour = -1;
  const air = { x: 0, y: 0, vx: 0, vy: 0, t: 0 };

  // ---------------------------------------------------------------- building
  const measure = Desk.canvas(1).getContext('2d'), FACE = '"Bahnschrift", "DIN Alternate", "Segoe UI", sans-serif';
  function fold(name, size, width) {
    measure.font = `600 ${size}px ${FACE}`;
    const fits = (t) => measure.measureText(t).width <= width, lines = [];
    for (const word of name.split(/\s+/)) { const both = lines.length ? `${lines[lines.length - 1]} ${word}` : word; if (lines.length && fits(both)) lines[lines.length - 1] = both; else lines.push(word); }
    if (lines.length > 2) { lines[1] = lines.slice(1).join(' '); lines.length = 2; }
    return lines.map((l) => { if (fits(l)) return l; const t = [...l]; while (t.length > 1 && !fits(`${t.join('')}…`)) t.pop(); return `${t.join('').trimEnd()}…`; });
  }

  /** How many mobiles, and how large a leaf, for this many items in this much room. */
  function measureUp(n, w, h) {
    const label = 34 * k, most = (role === 'main' ? 72 : 104) * k; let best = null;
    for (let count = 1; count <= Math.min(9, n); count++) {
      const arms = Math.max(1, Math.ceil(n / count) - 1), width = w / count;
      // leaves hang on alternate sides: two of them fit across, and two steps down must clear a leaf and its name
      let r = Math.min(most, (width - 26 * k) / 4.75); const step = (q) => (h - 52 * k - 26 * k - 2.1 * q - label) / Math.max(1, arms);
      while (r > 12 && arms > 1 && 2 * step(r) < 2.16 * r + label) r -= 0.5;
      if (!best || r > best.r + 0.4) best = { count, r, width, step: Math.min(step(r), 1.7 * r + label + 30 * k) };
    }
    return best;
  }

  const palette = (item, i) => item.colour || (item.kind === 'folder' ? 'yellow' : item.kind === 'bin' ? 'black' : ['red', 'black', 'blue', 'white', 'red', 'black', 'orange', 'white', 'black', 'red'][i % 10]);

  function build(entrance = true) {
    const w = innerWidth, h = innerHeight, d = Desk.now();
    k = Math.min(w / 1920, h / 1040); dpr = Math.min(2, devicePixelRatio || 1);
    document.documentElement.style.setProperty('--k', k); document.body.classList.toggle('second', role !== 'main');
    work.width = Math.round(w * dpr); work.height = Math.round(h * dpr); shade.width = Math.ceil(w / SHADE); shade.height = Math.ceil(h / SHADE);
    light = Room.paintRoom(room, w, h, dpr, d.getHours() + d.getMinutes() / 60, k); hour = d.getHours();
    let list = items;
    if (role !== 'main') { // the second monitor: the week as one large mobile
      const monday = new Date(d); monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      list = Array.from({ length: 7 }, (_, i) => { const q = new Date(monday); q.setDate(monday.getDate() + i); const today = q.toDateString() === d.toDateString(); return { id: `day ${i}`, name: DAY[q.getDay()], number: true, colour: today ? 'red' : i > 4 ? 'white' : ['black', 'blue', 'black', 'yellow', 'black'][i] }; });
      for (const [i, day] of list.entries()) { const q = new Date(monday); q.setDate(monday.getDate() + i); day.icon = numeral(q.getDate(), /white|yellow/.test(day.colour)); }
    }
    const left = (role === 'main' ? 372 : 640) * k, right = 34 * k, plan = list.length ? measureUp(list.length, w - left - right, light.floor - 30 * k) : null;
    mobiles = [];
    let from = 0;
    for (let m = 0; plan && m < plan.count; m++) {
      const n = Math.round(((m + 1) * list.length) / plan.count) - from, part = list.slice(from, from + n), rnd = Desk.random(97 + m * 13 + list.length), x = left + plan.width * (m + 0.5);
      const r = plan.r, reach = plan.width / 2 - r * 1.14, least = Math.min(reach, r * 1.16 + 5 * k), arms = [];
      let side = m % 2 ? 1 : -1, off = 0;
      const count = Math.max(1, n - 1);
      for (let i = 0; i < count; i++) {
        const lastOne = i === count - 1, taper = 1 - 0.8 * (i / Math.max(1, count - 1)) ** 1.6, out = least + (reach - least) * Math.max(0, taper - (i % 4 > 1 ? 0.35 * rnd() : 0));
        // `off` is how far the wires above have already carried this arm from the middle
        const long = n === 1 ? 1 : out - side * off, short = lastOne ? (n === 1 ? 1 : least + side * off) : Math.max(9 * k, Math.min(long * 0.6, side * off + (12 + rnd() * 20) * k)); // back across the middle each time
        arms.push({ side, long, short, drop: plan.step * (i === count - 2 ? 2 : 1), wire: (12 + rnd() * 10) * k, rest: (rnd() - 0.5) * 0.5, yaw: 0, spin: 0, tilt: 0, roll: 0, bow: (10 + rnd() * 14) * k, leaves: [], x: 0, y: 0, z: 0 });
        off -= side * short; side = -side;
      }
      part.forEach((item, i) => {
        const arm = arms[Math.min(i, count - 1)], far = i < count, l = Room.leaf(item, palette(item, from + i), r, dpr);
        const size = Math.max(10.5, Math.min(role === 'main' ? 14 * k : 22 * k, r * 0.27));
        arm.leaves.push({ item, ...l, far, turn: 0, turning: 0, face: (rnd() - 0.5) * 0.7, swing: 0, swinging: 0, lift: 0, coin: 0, size, lines: fold(item.name, size, r * 2.35), x: 0, y: 0, z: 0 });
      });
      for (const a of arms) { a.yaw = a.rest + (entrance && !Desk.still ? (rnd() - 0.5) * 2.6 : 0); for (const l of a.leaves) l.turn = l.face + (entrance && !Desk.still ? (rnd() - 0.5) * 2 : 0); }
      mobiles.push({ x, arms, top: 26 * k, fall: entrance && !Desk.still ? 1 : 0, delay: m * 0.12, r });
      from += n;
    }
    words(d);
    spots.textContent = ''; hot = null;
    if (role === 'main') for (const l of leaves()) {
      l.button = Desk.hotspot(l.item, {
        enter: () => { hot = l; l.swinging += 0.5; wake(); }, leave: () => { if (hot === l) hot = null; wake(); },
        open: () => { l.coin = 1; wake(); }, menu: [['Set it spinning', () => { l.turning += 9; wake(); }]],
      });
      Object.assign(l.button.style, { width: `${l.r * 2.2}px`, height: `${l.r * 2.2 + l.size * 2.2}px` });
      spots.append(l.button);
    }
    pose(); paint(); place(); wake();
  }
  const leaves = () => mobiles.flatMap((m) => m.arms.flatMap((a) => a.leaves));

  function numeral(n, dark) {
    const c = Desk.canvas(256), q = c.getContext('2d'); q.fillStyle = dark ? '#000' : '#fff'; q.font = `700 ${n > 9 ? 178 : 200}px ${FACE}`; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText(String(n), 128, 138);
    return c;
  }

  const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
  function words(d) {
    $('clock').textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    $('date').textContent = `${DAY[d.getDay()]}\n${d.getDate()} ${MONTH[d.getMonth()]} ${d.getFullYear()}`;
    const n = items.length;
    $('plaque').textContent = role === 'main' ? `${NUMBER[n] || n} ${n === 1 ? 'work' : 'works'} from the Desktop.\nPainted sheet metal, steel wire, air.\nPlease touch.` : 'The Week, one of fifty-two.\nPainted sheet metal, steel wire, air.';
  }

  // ---------------------------------------------------------------- balance and motion
  /** Works out where everything hangs, from the ceiling down. */
  function pose() {
    for (const m of mobiles) {
      let x = m.x, y = m.top + 26 * k - m.fall * innerHeight * 1.05, z = 0;
      for (const a of m.arms) {
        a.x = x; a.y = y; a.z = z;
        const cx = Math.cos(a.yaw), sz = Math.sin(a.yaw), ends = [[a.side * a.long, a.long], [-a.side * a.short, a.short]].map(([o]) => ({ x: x + o * cx, y: y + Math.sin(a.tilt) * o + a.bow * 0.6, z: z + o * sz }));
        a.ends = ends;
        for (const l of a.leaves) {
          const e = ends[l.far ? 0 : 1], hang = a.wire + l.r;
          l.ax = e.x; l.ay = e.y; l.z = e.z;
          l.x = e.x + Math.sin(l.swing) * hang; l.y = e.y + Math.cos(l.swing) * hang;
        }
        x = ends[1].x; y = ends[1].y + a.drop - a.bow * 0.6; z = ends[1].z;
      }
    }
  }

  function step(dt) {
    let energy = 0;
    const speed = Math.hypot(air.vx, air.vy);
    for (const m of mobiles) {
      if (m.delay > 0) { m.delay -= dt; energy = 1; continue; }
      if (m.fall > 0) { m.fall = m.fall < 0.0008 ? 0 : m.fall * Math.exp(-dt * 3.4); energy = 1; }
      let carried = 0; // a turning arm drags a little on the one below
      for (const a of m.arms) {
        let torque = 0, push = 0;
        for (const l of a.leaves) {
          let fx = 0;
          if (speed > 4) { const q = Math.hypot(l.x - air.x, l.y - air.y) / (170 * k); if (q < 2.4) fx += Math.max(-1500, Math.min(1500, air.vx)) * Math.exp(-q * q) * 0.0075; }
          if (gust) { const q = (l.x - gust.x) / (300 * k); fx += gust.force * Math.exp(-q * q) * (0.75 + 0.25 * Math.sin(l.y * 0.02 + gust.x * 0.01)); }
          const arm = (l.far ? 1 : -1) * a.side;
          torque += fx * (Math.sin(a.yaw) * -arm * 0.8 + arm * 0.32); push += fx;
          l.swinging += (-26 * Math.sin(l.swing) - 1.9 * l.swinging + fx * 0.55) * dt; l.swing += l.swinging * dt;
          const facing = l === hot ? 0 : l.face + a.spin * 0.16;
          l.turning += ((l === hot ? 34 : 2.6) * Math.sin(facing - l.turn) - (l === hot ? 7 : 1.05) * l.turning + fx * 0.6 * (l.shape.hang > 0 ? 1 : -1)) * dt; l.turn += l.turning * dt;
          const want = l === hot ? 1 : 0; l.lift += (want - l.lift) * Math.min(1, dt * 11); if (Math.abs(want - l.lift) < 0.004) l.lift = want; else energy = 1;
          if (l.coin > 0) { l.coin = Math.max(0, l.coin - dt / 0.75); energy = 1; }
          energy = Math.max(energy, Math.abs(l.swinging) * 1.4, Math.abs(l.turning), Math.abs(Math.sin((facing - l.turn) / 2)) * 1.2);
        }
        a.spin += (-0.95 * (a.yaw - a.rest) - 0.8 * a.spin + torque * 0.5 + carried * 0.12) * dt; a.yaw += a.spin * dt;
        a.yaw = Math.max(-1.25, Math.min(1.25, a.yaw));
        a.roll += (-17 * a.tilt - 1.7 * a.roll + push * a.side * 0.05) * dt; a.tilt += a.roll * dt;
        carried = a.spin; energy = Math.max(energy, Math.abs(a.spin) * 1.5, Math.abs(a.yaw - a.rest) * 1.5, Math.abs(a.roll) * 3);
      }
    }
    air.vx *= Math.exp(-dt * 7); air.vy *= Math.exp(-dt * 7);
    if (gust) { gust.x += gust.speed * dt; if (Math.abs(gust.x - innerWidth / 2) > innerWidth * 0.9) gust = null; energy = 1; }
    return energy;
  }

  // ---------------------------------------------------------------- drawing
  function paint() {
    const w = innerWidth, h = innerHeight, hw = Math.max(1.2, 1.9 * k);
    // shadows first: the same shapes thrown on the wall, further the nearer they hang to you
    sg.setTransform(1, 0, 0, 1, 0, 0); sg.clearRect(0, 0, shade.width, shade.height); sg.filter = `blur(${Math.max(0.6, (1.5 + light.low * 0.6) * k)}px)`; sg.scale(1 / SHADE, 1 / SHADE);
    const ink = 0.2 + 0.13 * light.sun; sg.fillStyle = sg.strokeStyle = `rgba(74,56,44,${ink})`;
    const throwTo = (z) => [(light.dx * k) * (1 + z * 0.0042 / k), (light.dy * k) * (1 + z * 0.0042 / k)];
    const all = new Path2D(), wires = new Path2D();
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.lineCap = 'round'; g.lineJoin = 'round';

    for (const m of mobiles) {
      const first = m.arms[0]; if (!first) continue;
      const line = (path, ox = 0, oy = 0) => {
        path.moveTo(m.x + ox, oy); path.lineTo(first.x + ox, first.y + oy);
        m.arms.forEach((a, i) => {
          const [p, q] = a.ends; path.moveTo(p.x + ox, p.y + oy); path.quadraticCurveTo(a.x + ox + (p.x + q.x - 2 * a.x) * 0.05, a.y - a.bow * 0.75 + oy, q.x + ox, q.y + oy);
          const next = m.arms[i + 1]; if (next) { path.moveTo(q.x + ox, q.y + oy); path.lineTo(next.x + ox, next.y + oy); }
          for (const l of a.leaves) { path.moveTo(l.ax + ox, l.ay + oy); const c = Math.cos(l.turn), hx = l.shape.hang * l.r * c, hy = l.shape.top * l.r + l.r * 0.085; path.lineTo(l.x + hx * Math.cos(l.swing) + hy * -Math.sin(l.swing) * -1 + ox, l.y + hy + oy); }
        });
      };
      const [dx, dy] = throwTo(0); line(wires, dx, dy);
      const wire = new Path2D(); line(wire); g.strokeStyle = '#2a2826'; g.lineWidth = hw; g.stroke(wire);
      g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = hw * 0.3; g.stroke(wire);
      for (const a of m.arms) { // the eyes bent into the wire where one hangs from another
        g.strokeStyle = '#2a2826'; g.lineWidth = hw * 0.9; g.beginPath(); for (const [x, y] of [[a.x, a.y + 1.5 * k], ...a.ends.map((e) => [e.x, e.y])]) { g.moveTo(x + 3.2 * k, y); g.arc(x, y, 3.2 * k, 0, 7); } g.stroke();
      }
      g.fillStyle = '#2a2826'; g.fillRect(m.x - 15 * k, 0, 30 * k, 5 * k);
    }
    const order = leaves().sort((a, b) => a.z - b.z);
    for (const l of order) {
      const coin = l.coin ? Math.cos((1 - l.coin) ** 0.7 * Math.PI * 4) : 1, c = Math.cos(l.turn) * coin, near = 1 + l.z * 0.00016 / k + l.lift * 0.075, sx = Math.sign(c || 1) * Math.max(0.05, Math.abs(c)) * near;
      const [dx, dy] = throwTo(l.z + l.lift * 90 * k), p = new Path2D(); l.shape.pts.forEach(([x, y], i) => p[i ? 'lineTo' : 'moveTo'](l.x + dx + x * l.r * sx, l.y + dy + y * l.r * near)); p.closePath(); all.addPath(p);
      g.save(); g.translate(l.x, l.y); g.rotate(-l.swing); g.scale(sx, near);
      g.drawImage(l.plain, -l.side, -l.side, l.side * 2, l.side * 2);
      if (l.lift > 0.01 && l.full) { g.globalAlpha = l.lift; g.drawImage(l.full, -l.side, -l.side, l.side * 2, l.side * 2); g.globalAlpha = 1; }
      const away = Math.sin(l.turn) * (light.across > 0 ? -1 : 1); // metal turned from the light goes dark, towards it bright
      if (Math.abs(away) > 0.03) { Room.trace(g, l.shape, l.r); g.fillStyle = away > 0 ? `rgba(0,0,0,${Math.min(0.42, away * 0.42)})` : `rgba(255,255,255,${Math.min(0.2, -away * 0.2)})`; g.fill(); }
      g.restore();
    }
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    for (const l of order) {
      g.font = `600 ${l.size}px ${FACE}`; const y = l.y + l.r * 1.08 + l.size;
      g.strokeStyle = light.sun > 0.4 ? 'rgba(233,228,217,.82)' : 'rgba(196,183,160,.82)'; g.lineWidth = 3.5 * k; g.fillStyle = l.lift > 0.5 ? '#b3180f' : '#1c1a18';
      l.lines.forEach((t, i) => { g.strokeText(t, l.x, y + i * l.size * 1.12); g.fillText(t, l.x, y + i * l.size * 1.12); });
    }
    sg.fill(all); sg.lineWidth = hw * 1.8; sg.strokeStyle = `rgba(74,56,44,${ink * 0.8})`; sg.stroke(wires);
  }

  /** The buttons follow the leaves, once things have slowed down enough to be worth aiming at. */
  function place() { for (const l of leaves()) if (l.button) l.button.style.transform = `translate(${(l.x - l.r * 1.1).toFixed(1)}px, ${(l.y - l.r * 1.1).toFixed(1)}px)`; }

  function wake() { calm = 0; if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  let beat = 0;
  function frame(t) {
    const dt = Math.min(0.033, Math.max(0.001, (t - last) / 1000)); last = t;
    let energy = 0; for (let i = 0; i < 2; i++) energy = Math.max(energy, step(dt / 2));
    pose(); paint(); if (++beat % 6 === 0) place();
    calm = energy < 0.018 ? calm + 1 : 0;
    if (calm < 12) requestAnimationFrame(frame); else { running = false; place(); }
  }

  addEventListener('pointermove', (e) => {
    const t = performance.now(), dt = Math.max(8, t - air.t) / 1000;
    if (t - air.t < 120) { air.vx = air.vx * 0.6 + ((e.clientX - air.x) / dt) * 0.4; air.vy = air.vy * 0.6 + ((e.clientY - air.y) / dt) * 0.4; }
    air.x = e.clientX; air.y = e.clientY; air.t = t;
    // only air that reaches a leaf is worth waking up for
    if (!running && Math.hypot(air.vx, air.vy) > 60 && leaves().some((l) => Math.hypot(l.x - air.x, l.y - air.y) < 240 * k)) wake();
  });
  /** Somebody opens a door. */
  function breeze() { const way = Math.random() < 0.5 ? 1 : -1; gust = { x: way > 0 ? -innerWidth * 0.25 : innerWidth * 1.25, speed: way * 620 * k, force: way * 1.5 }; wake(); }
  function door() { setTimeout(() => { if (!document.hidden && !Desk.still) breeze(); door(); }, (4 + Math.random() * 6) * 60000); }

  function minute() {
    const d = Desk.now(); words(d);
    if (d.getHours() !== hour && role !== 'main') return build(false);
    if (d.getMinutes() % 20 === 0) { light = Room.paintRoom(room, innerWidth, innerHeight, dpr, d.getHours() + d.getMinutes() / 60, k); hour = d.getHours(); paint(); }
  }
  room.addEventListener('contextmenu', (e) => Desk.openMenu(e.clientX, e.clientY, [['Open a door', breeze], ['Settings', Desk.settings]]));
  window.Counterweight = { build, breeze, minute, state: () => ({ running, mobiles: mobiles.length, r: mobiles[0]?.r }) };

  (async () => {
    role = await Desk.role();
    items = role === 'main' ? await Desk.readItems() : [];
    build(); door();
    Desk.everyMinute(minute);
    Desk.resized(() => build(false));
    if (role === 'main') Desk.watch((list) => { items = list; build(false); });
  })();
})();

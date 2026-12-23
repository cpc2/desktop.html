// The end with the opinions. On its own monitor the neck comes swinging towards you and the head lies on its paws,
// with what you opened today balanced on its nose.
(function () {
  'use strict';
  const { INK, PAPER, mix, clamp, write } = Ink, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  /** What it has to say about a piece of news. All of it is true, as far as a dog can tell. */
  function words({ name, kind, times = 1, idle = 0, bird }) {
    const now = Desk.now(), h = now.getHours(), some = [];
    if (kind === 'bin') return pick(["That's my hydrant.", 'You went through the bin. I respect that.', 'I have also been through the bin.', 'Hydrant business. Say no more.']);
    if (bird) return pick(['There was a bird living on that.', `${name}. The bird has been told.`, 'I had got used to that bird.']);
    if (h < 5) return pick([`It is ${h || 12} in the morning. One of us is a dog. What's your excuse?`, `${name}. At this hour.`, 'I was asleep. All of me.']);
    if (times === 2) some.push(`${name}. Again.`, `Back to ${name}, then.`); if (times === 3) some.push(`${name}. Third time today. I counted.`); if (times > 3) some.push(`${name}. That makes ${times}. I can only count to ${times}.`, `${name} is wearing a groove in me.`);
    if (idle > 14 && times === 1) some.push(`${name}! I'd forgotten I was carrying that.`, `${Math.round(idle)} days I've been holding ${name}.`);
    if (kind === 'folder') some.push(`Someone lives in ${name}, you know.`, `${name}. Wipe your feet.`, `Knock before you open ${name}.`);
    if (kind === 'file') some.push(`${name}. I didn't read it.`, `${name}. I nearly ate that.`);
    if (kind === 'link') some.push(`${name}. That's not even in the house.`);
    if (times === 1 || !some.length) some.push(`News from the back: ${name}.`, `I felt that. ${name}.`, `${name}. That tickled.`, `It took a while to reach me, but: ${name}.`, `${name}. Is it food?`, `${name}. Fine.`, `My back legs just told me about ${name}.`);
    return pick(some);
  }

  async function start({ way }) {
    const stage = Stage, { move, over, redraw } = stage, spots = document.getElementById('spots');
    const f = { lid: .45, look: [-.8, .05], brow: 0, ear: 0, squint: 0, open: 0, nod: 0, tag: 0 }, REST = .45, today = () => Desk.now().toDateString();
    let items = [], k = 1, x = 0, y = 0, points = [], from = { T: 64, up: 60 }, enter = 0, lump = -1, boil = 0, bubble = null, tower = [], asleep = false, busy = false, wash = null, zs = [], shout = null, clock = '';
    let kept = await Desk.store.get('nose', null); if (kept?.day !== today()) kept = { day: today(), ids: [] };

    const time = (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    function measure() {
      stage.measure(); const { W, H } = stage; k = Math.min(H * .054, W * .0305); const a = k * 13 + W * .075, X = (v) => way < 0 ? v : W - v; x = X(a); y = H - k * 6.35;
      points = [[X(W * 1.05), H - from.up], [X(W * .985), H - from.up - 2], [X(W * .93), H - from.up - H * .1], [X(W * .955), H * .56], [X(W * .94), H * .27], [X((W * .94 + a + k * 10.5) / 2), H * .115], [X(a + k * 10.5), H * .27], ...(y - k * 3.4 - H * .27 > k * 9 ? [[X(a + k * 10.4), (H * .27 + y) / 2], [X(a + k * 10.3), y - k * 6.6]] : []), [X(a + k * 10.1), y - k * 3.4], [X(a + k * 9), y - k * .72], [X(a + k * 6.3), y + k * .42], [X(a + k * 4.3), y + k * .4]]; wash?.measure({ W, H, k, a, limit: y - k * 3.85 });
    }
    const slide = () => ({ x: (1 - enter) * -way * (stage.W * .75) }), still = stage.layer();
    stage.paint = (g) => {
      if (enter <= 0) return; const s = slide(); wash?.paint(g); g.save(); g.translate(s.x, 0);
      still(`${stage.ground}|${lump.toFixed(3)}|${from.T}|${from.up}`, (q) => {
        q.fillStyle = Ink.dots(q, INK, .34, 9); q.beginPath(); q.roundRect(way < 0 ? k * .6 : stage.W - k * 26, stage.H - k * .62, k * 25.4, k * .5, 9); q.fill();
        Dog.paw(q, x + way * k * 7.4, stage.H - k * .55, k * .95, way, { color: '#e8622a' }); Dog.neck(q, points, from.T, k * 4.95, { lump });
      }, s.x);
      for (const t of tower) if (!t.gone) thing(g, t);
      Dog.head(g, x, y + Math.sin(f.nod) * k * .2, k, way, f, { boil, hat: wash?.hat });
      Dog.paw(g, x + way * k * 4.4, stage.H - k * .3, k, way, { boil }); Dog.tag(g, x - way * k * 4.9, y + k * 3.5, k, clock, boil); g.restore(); if (enter >= 1) wash?.ground(g);
      for (const t of tower) if (t.free) thing(g, t);
      for (const z of zs) { g.globalAlpha = z.a; write(g, 'Z', z.x, z.y, z.size, { seed: 3, weight: .24 }); g.globalAlpha = 1; }
      if (shout) { g.save(); g.translate(shout.x, shout.y); g.rotate(shout.turn); g.scale(shout.grow, shout.grow); write(g, shout.text, 0, 0, k * 3.1, { weight: .42, seed: 5 }); write(g, shout.text, 0, 0, k * 3.1, { weight: .22, seed: 5, color: PAPER }); g.restore(); }
      if (bubble) stage.bubble(g, bubble.text, bubble.x, bubble.y, bubble.size, x + way * k * 9.6, y - k * 2.2, bubble.grow, k * 8.2);
    };
    function thing(g, t) { g.save(); g.translate(t.x, t.y); g.rotate(t.turn); g.scale(1 + t.squash * .5, 1 - t.squash); g.drawImage(t.hot ? t.thing.lit : t.thing.c, -t.thing.side / 2, -t.thing.foot, t.thing.side, t.thing.side); g.restore(); }

    // ---------------------------------------------------------------- the tower on its nose
    const MOST = 5; let sway = 0, swing = 0;
    const nose = () => ({ x: x + way * k * 8.3, y: y - k * .72 });
    /** Every storey leans a little more than the one below it. */
    function stack() { const n = nose(); let sx = n.x, sy = n.y + Math.sin(f.nod) * k * .2, lean = f.nod * .12 * way; tower.filter((t) => !t.free).forEach((t, i) => { lean += sway * .055 + t.off * .02; t.at = { x: sx + t.off * k * .16, y: sy, turn: lean }; sx += Math.sin(lean) * t.thing.top * .97; sy -= Math.cos(lean) * t.thing.top * .955; if (!t.air) Object.assign(t, t.at); }); }
    function rock(v) { swing += v; if (rock.on) return; rock.on = true; move((dt) => { swing += (-sway * 60 - swing * 2.6) * dt; sway += swing * dt; stack(); for (const t of tower) { t.vs += (-t.squash * 300 - t.vs * 14) * dt; t.squash = clamp(t.squash + t.vs * dt, -.25, .35); } if (Math.abs(sway) < .01 && Math.abs(swing) < .03 && tower.every((t) => Math.abs(t.squash) < .005)) { sway = swing = 0; tower.forEach((t) => { t.squash = t.vs = 0; }); stack(); rock.on = false; place(); return false; } }); }
    const print = (item) => { const size = Math.min(k * 1.95, 130); return { item, thing: Things.make(item, size, stage.dpr), off: ((Desk.hash(item.name) >> 5) % 5 - 2) * .5, x: 0, y: 0, turn: 0, squash: 0, vs: 0 }; };
    /** It is tossed up from behind the ears and caught on the nose. */
    async function toss(item) {
      const there = tower.find((t) => t.item.id === item.id); if (there) { there.vs = 3; rock(1.6); return; }
      const t = print(item), a = { x: x - way * k * 3.4, y: y - k * 2.2 }; t.air = true; tower.push(t); stack(); const top = stage.H * .06; Object.assign(t, a);
      await over(.62, (u) => { stack(); const b = t.at, c = Math.min(top, b.y - k * 3); t.x = mix(a.x, b.x, u); t.y = (1 - u) ** 2 * a.y + 2 * u * (1 - u) * (2 * c - (a.y + b.y) / 2) + u * u * b.y; t.turn = way * (1 - u) * -5.5; });
      t.air = false; t.vs = 5; f.nod += .25; over(.3, (u) => { f.nod = .25 * (1 - u); }); stage.noise('plop'); rock((Math.random() < .5 ? -1 : 1) * 2.4); keep();
    }
    const keep = () => { kept = { day: today(), ids: tower.filter((t) => !t.free).map((t) => t.item.id) }; Desk.store.set('nose', kept); };
    function place() { for (const t of tower) { if (t.free) continue; if (!t.spot) { t.spot = Desk.hotspot(t.item, { enter: () => { t.hot = true; rock(.5); }, leave: () => { t.hot = false; redraw(); }, open: () => news({ id: t.item.id, name: t.item.name, kind: t.item.kind, times: 2 }) }); spots.append(t.spot); } const w = t.thing.side * .8; Object.assign(t.spot.style, { left: `${t.x - w / 2}px`, top: `${t.y - t.thing.top}px`, width: `${w}px`, height: `${t.thing.top}px` }); } }

    async function sneeze() {
      if (busy) return; busy = true; bubble = null; if (asleep) stir(); stage.noise('sneeze'); const lid = f.lid;
      await over(.62, (t) => { const s = t * t; f.lid = mix(lid, .85, s); f.nod = -.9 * s + Math.sin(t * 40) * .05 * s; f.open = s; f.brow = s; f.ear = s * .25; wobble(); stack(); });
      const all = tower.filter((t) => !t.free); all.forEach((t, i) => { t.free = true; t.spot?.remove(); t.vx = way * (500 + 420 * i + Math.random() * 300); t.vy = -700 - Math.random() * 700 - i * 60; t.vt = way * (4 + Math.random() * 9); }); shout = { text: 'ACHOO!', x: x + way * k * 2.2, y: y - k * 7.2, turn: way * -.08, grow: .4 };
      if (all.length) move((dt) => { all.forEach((t) => { t.vy += 1900 * dt; t.x += t.vx * dt; t.y += t.vy * dt; t.turn += t.vt * dt; }); if (all.every((t) => t.y > stage.H + 260 || t.x < -300 || t.x > stage.W + 300)) { tower = tower.filter((t) => !all.includes(t)); return false; } });
      await over(.13, (t) => { f.nod = mix(-.9, 1.5, t); f.open = 1 - t * .4; f.squint = 1; f.lid = .9; f.ear = mix(.25, 1, t); if (t === 1) wash?.gust(1.5); shout.grow = mix(.4, 1.08, t); boil = (boil + 10) % 30; }); keep();
      await over(.75, (t) => { f.nod = 1.5 * (1 - t) ** 2; f.open = .6 * (1 - t); f.ear = (1 - t) ** 2 * Math.cos(t * 9); shout.grow = 1.08 - t * .08; }); await wait(450); shout = null; f.ear = 0; await over(.5, (t) => { f.squint = 1 - t; f.lid = mix(.9, REST, t); f.brow = 1 - t; });
      busy = false; say(pick(all.length ? ['Better.', 'I had been holding that in.', 'Sorry. That was everything you did today.', 'Bless me.'] : ['There was nothing on it. I just wanted to.', 'Bless me.']));
    }
    const wobble = () => { const now = performance.now(); if (now - (wobble.at || 0) > 130) { wobble.at = now; boil = (boil + 10) % 30; } };

    // ---------------------------------------------------------------- news arrives
    let talk = 0;
    async function say(text) {
      const mine = ++talk, b = bubble = { text, x: x + way * k * .3, y: y - k * 7.2, size: clamp(k * .42, 16, 30), grow: .3 }; await over(.24, (t) => { b.grow = .3 + .7 * (1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2); }); await wait(2600 + text.length * 50); if (mine !== talk) return; await over(.14, (t) => { b.grow = 1 - t * .9; }); if (bubble === b) bubble = null; redraw();
    }
    let line = Promise.resolve(); const news = (n) => { line = line.then(() => told(n)).catch((e) => console.error(e)); };
    async function told(n) {
      if (asleep) stir(); await over(.55, (t) => { lump = t * .97; wobble(); }); lump = -1; stage.noise('boof'); const item = items.find((i) => i.id === n.id); if (tower.filter((t) => !t.free).length >= MOST && item && !tower.some((t) => t.item.id === item.id)) await sneeze();
      over(.22, (t) => { f.ear = Math.sin(t * Math.PI / 2) * .75; f.brow = t; f.lid = mix(REST, .08, t); }); if (item) await toss(item); say(words(n)); await wait(1500); await over(.7, (t) => { const e = t * t * (3 - 2 * t); f.ear = .75 * (1 - e); f.brow = 1 - e; f.lid = mix(.08, REST, e); });
    }

    // ---------------------------------------------------------------- its eyes, and being stroked
    let want = [-.8, .05]; const follow = (dt) => { const q = 1 - Math.exp(-dt * 6); f.look[0] += (want[0] - f.look[0]) * q; f.look[1] += (want[1] - f.look[1]) * q; if (Math.hypot(want[0] - f.look[0], want[1] - f.look[1]) < .012) return false; };
    const see = (a, b) => { const to = [clamp(a, -1, 1), clamp(b, -.8, .9)]; if (Math.hypot(to[0] - want[0], to[1] - want[1]) > .07) { want = to; move(follow); } };
    let content = 0; function pet() { if (busy) return; const on = content > 0; content = 1.5; if (on) return; stage.say('happy'); let t = 0; move((dt) => { t += dt; content -= dt; const q = clamp(Math.min(t * 5, content * 3), 0, 1); f.lid = mix(REST, 1, q); f.ear = .1 * q * (1 + Math.sin(t * 6)); f.nod = Math.sin(t * 7) * .16 * q; stack(); wobble(); if (content <= 0) { f.lid = REST; f.ear = f.nod = 0; stack(); return false; } }); }
    let px = 0, py = 0, stroked = 0;
    addEventListener('pointermove', (e) => {
      const step = Math.hypot(e.clientX - px, e.clientY - py); px = e.clientX; py = e.clientY; stage.say('awake'); if (asleep) stir(); const ex = x + way * k * 2.35, ey = y - k * .95; see((px - ex) * way / (k * 7), (py - ey) / (k * 6)); const u = (px - x) * way / k, v = (py - y) / k;
      stroked = u > -4 && u < 6.5 && v > -3.4 && v < 4 && !e.target.closest?.('.spot') ? stroked + step : 0; if (stroked > k * 5) { stroked = k * 2; pet(); }
    });
    function doze() { asleep = true; over(1.6, (t) => { f.lid = mix(REST, 1, t); }); snore(); }
    function stir() { asleep = false; zs = []; over(.4, (t) => { f.lid = mix(1, REST, t); }); }
    async function snore() { while (asleep) { if (document.hidden) { await wait(4000); continue; } const z = { a: 1, x: 0, y: 0, size: 10 }; zs.push(z); await over(2.8, (t) => { z.x = x + way * k * (12 + t * .6) + Math.sin(t * 7) * k * .3; z.y = y - k * (1.6 + t * 6); z.size = k * (.6 + t * 1.3); z.a = 1 - t ** 3; f.nod = Math.sin(t * Math.PI) * -.12; stack(); }); zs = zs.filter((q) => q !== z); redraw(); await wait(9000); } }

    // ---------------------------------------------------------------- begin
    stage.hear('news', ({ news: n }) => news(n)); stage.hear('look', ({ x: a, y: b }) => { if (asleep) stir(); see(-1, (b - .6) * 1.2); }); stage.hear('pet', pet); stage.hear('sleep', () => { if (!asleep) doze(); }); stage.hear('wake', () => { if (asleep) stir(); }); stage.hear('sound', ({ on }) => { stage.sound = on; });
    let inside = false; const come = () => { if (inside) return; inside = true; if (Desk.still) { enter = 1; redraw(); wash?.arrive(); return; } over(1.15, (t) => { enter = 1 + 1.4 * (t - 1) ** 3 + .4 * (t - 1) ** 2; f.nod = Math.sin(t * 22) * .3 * (1 - t); f.ear = Math.max(0, Math.sin(t * 22)) * .4 * (1 - t); stack(); wobble(); }).then(() => { enter = 1; f.nod = f.ear = 0; stack(); place(); redraw(); wash?.arrive(); }); };
    stage.hear('coming', come); stage.hear('body', (b) => { from = { T: b.T, up: b.up }; measure(); redraw(); if (b.here) come(); });
    clock = time(Desk.now()); measure(); stage.say('hello'); if (!Desk.bridge) { from = { T: 64, up: 58 }; measure(); }
    await Looks.read(); items = await Looks.dress(await Desk.readItems()); if (!Desk.bridge && !kept.ids.length) kept.ids = ['Tea', 'Rocket', 'Letters', 'Fox'].filter((n) => items.some((i) => i.id === n)); tower = kept.ids.map((id) => items.find((i) => i.id === id)).filter(Boolean).slice(-MOST).map(print); stack(); place();
    wash = await Wash.start({ stage, way, say }); measure(); if (inside && enter >= 1) wash?.arrive(); (async function muse() { await wait(12e5 + Math.random() * 18e5); if (!asleep && !busy && !bubble && !document.hidden) { const r = wash.remark(); if (r) say(r); } muse(); })();
    setTimeout(come, Desk.bridge ? 7000 : 50); // should the other end never answer
    spots.addEventListener('contextmenu', (e) => e.stopPropagation());
    addEventListener('click', (e) => { if (e.target.closest?.('.spot, .menu')) return; const u = (e.clientX - x) * way / k, v = (e.clientY - y) / k; if (u > 10.4 && u < 13.2 && v > -1.7 && v < 1.4) sneeze(); });
    addEventListener('contextmenu', (e) => Desk.openMenu(e.clientX, e.clientY, [['Ask how it is', () => say(wash.remark() || 'Long. Thank you.')], ['Tickle its nose', sneeze], ...wash.menu().map(([label, act]) => [label, () => act(e.clientX, e.clientY)]), [stage.sound ? 'Hush the dog' : 'Let the dog be heard', () => { stage.sound = !stage.sound; Desk.store.set('sound', stage.sound); stage.say('sound', { on: stage.sound }); stage.noise('boof'); }], ...(Desk.bridge ? [['Settings of desktop.html', Desk.settings]] : [])]));
    const drop = (gone) => { if (gone.length) { gone.forEach((t) => t.spot?.remove()); tower = tower.filter((t) => !gone.includes(t)); keep(); stack(); place(); redraw(); } };
    const reprint = () => { tower.forEach((t) => t.spot?.remove()); tower = tower.filter((t) => !t.free).map((t) => print(items.find((i) => i.id === t.item.id) || t.item)); stack(); place(); redraw(); };
    stage.hear('looks', async () => { await Looks.read(); await Looks.dress(items); reprint(); });
    Desk.watch(async (list) => { items = await Looks.dress(list); drop(tower.filter((t) => !items.some((i) => i.id === t.item.id))); });
    stage.hear('off', ({ id, text }) => { drop(tower.filter((t) => t.item.id === id)); if (asleep) stir(); say(text); });
    Desk.everyMinute((now) => { clock = time(now); wash.minute(now); stage.ground = Ink.GROUNDS[Ink.hour(now)]; if (kept.day !== today()) { tower.forEach((t) => t.spot?.remove()); tower = []; keep(); } redraw(); });
    Desk.resized(() => { measure(); reprint(); });
    (async function blink() { for (;;) { await wait(7000 + Math.random() * 15000); if (asleep || busy || content > 0 || document.hidden) continue; if (Math.random() < .3) await over(.5, (t) => { f.ear = Math.sin(t * Math.PI) * .22; }); else { const l = f.lid; await over(.32, (t) => { f.lid = mix(l, 1, Math.sin(t * Math.PI)); }); f.lid = l; redraw(); } } })();
    window.LongDog = { wash, f, news, sneeze, pet, doze, stir, say, stage, get tower() { return tower; }, get in() { return enter; } };
  }
  window.Front = { start, words };
})();

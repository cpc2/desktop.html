// The long part. Every item has a place on the dog's back, counted from its tail. Whatever happens to the dog happens
// somewhere, and then travels.
(function () {
  'use strict';
  const { INK, PAPER, mix, clamp, noise, dots, shape, dense, write, wrap, measure } = Ink, DAY = 864e5, wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function start({ dual, way }) {
    const stage = Stage, { move, over, redraw } = stage, spots = document.getElementById('spots'), p = Dog.pose();
    let items = [], d = null, load = [], query = '', drag = null, asleep = false, named = await Desk.store.get('names', true), ready = false, walking = false, headAt = null, bubble = null;
    let opened = await Desk.store.get('opened', {}), written = new Map();
    const reading = Desk.readItems();

    // ---------------------------------------------------------------- the picture
    const floor = stage.layer(), worn = stage.layer(); let minute = 0, fur = 0, coat, boots;
    const clothes = () => `${minute}|${fur}|${p.off}|${p.lumps.filter((l) => d.turns.some((u) => Math.abs(l.u - u) < d.rowH)).map((l) => `${l.u.toFixed(1)},${l.size.toFixed(2)}`)}`;
    const stand = (h) => { const b = Dog.back(d, p, h.slot.s - d.tail); return { x: b.x + h.ox, y: b.y + h.oy + d.T * .07, lean: b.lean }; };
    stage.paint = (g) => {
      if (!d) return;
      floor(`${stage.ground}|${d.rows}|${d.T}`, (q) => { q.fillStyle = dots(q, INK, .34, 7); for (let r = 0; r < d.rows; r++) { const c = d.at(d.tail + d.legs.find((l) => l.row === r).u), a = r ? d.turn - d.T * .4 : d.T, b = r < d.rows - 1 ? stage.W - d.turn + d.T * .4 : stage.W, y = c.y + d.T / 2 + d.leg - 3; q.save(); if (d.dir(r) < 0) { q.translate(stage.W, 0); q.scale(-1, 1); } q.beginPath(); q.roundRect(a, y, b - a, Math.max(6, d.leg * .42), 6); q.fill(); q.restore(); } });
      for (const h of load) if (h !== drag) thing(g, h);
      boots(g, p, false); Dog.tail(g, d, p); coat(g, p); boots(g, p, true);
      if (walking) Dog.wear(g, d, p, Desk.now()); else { const y = Dog.low(d, p); worn(clothes(), (q) => Dog.wear(q, d, { ...p, stand: 1 }, Desk.now()), 0, y); }
      if (named) for (const h of load) if (h !== drag && h.hide < .5 && h.shown) label(g, h);
      if (d.whole || walking) { const n = headAt || d.at(d.neck), k = d.T / 4.9; if (headAt) { g.save(); g.translate(n.x, n.y); g.rotate(n.turn); Dog.head(g, 0, -d.T * .09, k, n.way, p.head, { boil: p.boil }); g.restore(); } else Dog.head(g, n.x, n.y - d.T * .09 + Dog.low(d, p), k, d.way, p.head, { boil: p.boil }); }
      for (const h of load) if (h.bird) nest(g, h);
      if (query) sign(g); if (drag) { thing(g, drag); label(g, drag); }
      if (bubble) stage.bubble(g, bubble.text, bubble.x, bubble.y, bubble.size, bubble.tx, bubble.ty, bubble.grow, 260);
      for (const z of snores) { g.globalAlpha = z.a; write(g, 'Z', z.x, z.y, z.size, { seed: 3 }); g.globalAlpha = 1; }
    };
    function thing(g, h) {
      if (!h.shown) return; const at = h === drag ? { x: drag.px, y: drag.py + d.icon * .55, lean: 0 } : stand(h), k = h.size * mix(1, .5, h.hide) * (1 + h.lit * .13), t = h.thing;
      g.save(); g.translate(at.x, at.y + h.hide * d.T * .95 - h.up); g.rotate(at.lean + h.tilt + h.sway); g.scale(k * (1 + h.squash * .5), k * (1 - h.squash)); g.drawImage(h.lit > .5 ? t.lit : t.c, -t.side / 2, -t.foot, t.side, t.side); g.restore();
    }
    function label(g, h) {
      const at = h === drag ? { x: drag.px, y: drag.py + d.icon * .6, lean: 0 } : stand(h), big = h.lit > .5 || h === drag, size = d.cap * (big ? 1.18 : 1), half = big ? Math.max(h.slot.wide * .8, 90) : h.slot.wide * .47, lines = big ? h.long : h.short;
      const y = at.y + d.T * (big ? .5 : .45); g.save(); g.translate(big ? clamp(at.x, half * .9, stage.W - half * .9) : at.x, y); g.rotate(at.lean);
      if (big) { const w = Math.max(...lines.map((l) => measure(l, size))) / 2 + size * .9, e = lines.length * size * .85 + size * .5; shape(g, dense([[-w, -e], [w, -e * .95], [w * .99, e], [-w, e * .96]], true), { fill: PAPER, line: Math.max(2, size * .28), seed: h.seed % 50, slip: [0, 0], bare: false }); }
      const letters = (q) => lines.forEach((l, i) => write(q, l, 0, (i - (lines.length - 1) / 2) * size * 1.6 + size * .5, size, { seed: h.seed % 90 + i, weight: .2, tidy: .3 }));
      if (big) letters(g); else { const w = Math.ceil(h.slot.wide), t = Math.ceil(size * 4.4); if (!h.print) { h.print = Desk.canvas(w * stage.dpr, t * stage.dpr); const q = h.print.getContext('2d'); q.scale(stage.dpr, stage.dpr); q.translate(w / 2, t / 2); letters(q); } g.drawImage(h.print, -w / 2, -t / 2, w, t); }
      g.restore();
    }
    function nest(g, h) {
      const b = h.bird; if (b.gone) return; const at = stand(h), k = Math.max(5, d.icon * .085);
      if (b.fly) Things.bird(g, b.x, b.y, k, b.vx > 0 ? 1 : -1, { fly: b.fly, seed: h.seed % 40 }); else if (h.shown && h.hide < .4) Things.bird(g, at.x + d.icon * .02, at.y - h.up - h.thing.top * h.size * (1 - h.squash) * (1 + h.lit * .13) + 2 < k * 4 ? Math.max(k * 4, at.y - h.up - h.thing.top) : at.y - h.up - h.thing.top * h.size * (1 - h.squash) * (1 + h.lit * .13) + 2, k, h.seed % 2 ? 1 : -1, { look: b.look, seed: h.seed % 40 });
    }
    /** What is typed is lettered into the emptiest part of the dog. */
    function sign(g) {
      const free = Array.from({ length: d.rows }, (_, r) => ({ r, n: load.filter((h) => h.slot.row === r && matches(h)).length + Math.abs(r - (d.rows - 1) / 2) * .4 })).sort((a, b) => a.n - b.n)[0].r;
      const y = d.at(d.tail + d.legs.find((l) => l.row === free).u).y - d.T / 2 - d.rowH * .1, size = Math.min(d.rowH * .3, (stage.W - d.turn * 2.4) / Math.max(1, measure(query, 1))); write(g, query, stage.W / 2, y, size, { color: INK, weight: .34 }); write(g, query, stage.W / 2, y, size, { color: load.some(matches) ? PAPER : Ink.RED, weight: .16 });
    }
    const clean = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''), matches = (h) => clean(h.item.name).includes(clean(query));

    // ---------------------------------------------------------------- things have weight
    const lively = (h) => Math.abs(h.up) > .3 || Math.abs(h.vy) > 4 || Math.abs(h.ox) > .4 || Math.abs(h.oy) > .4 || Math.abs(h.squash) > .004 || Math.abs(h.vs) > .05 || Math.abs(h.sway) > .003 || Math.abs(h.vw) > .03 || Math.abs(h.lit - h.want) > .02 || Math.abs(h.hide - h.away) > .01;
    function physics(dt) {
      let any = false;
      for (const h of load) {
        if (h.wait > 0) { h.wait -= dt; any = true; continue; } if (!h.shown) { h.shown = true; } if (!lively(h)) { h.lit = h.want; h.hide = h.away; h.up = h.vy = h.ox = h.oy = h.squash = h.vs = h.sway = h.vw = 0; continue; }
        any = true; const ease = 1 - Math.exp(-dt * 11); h.ox -= h.ox * ease; h.oy -= h.oy * ease; h.lit += (h.want - h.lit) * (1 - Math.exp(-dt * 22)); h.hide += (h.away - h.hide) * (1 - Math.exp(-dt * 13));
        if (h.up > 0 || h.vy > 0) { h.vy -= 2600 * dt; h.up += h.vy * dt; if (h.up <= 0) { const hit = -h.vy; h.up = 0; h.vy = hit > 260 ? hit * .22 : 0; h.vs += Math.min(5.5, hit * .0055); h.vw += (h.seed % 2 ? 1 : -1) * Math.min(1.6, hit * .0012); if (hit > 900) { nudge(h.slot.s - d.tail, .16); stage.noise('plop'); } } }
        h.vs += (-h.squash * 420 - h.vs * 17) * dt; h.squash = clamp(h.squash + h.vs * dt, -.3, .42); h.vw += (-h.sway * 190 - h.vw * 9) * dt; h.sway += h.vw * dt;
      }
      return any;
    }
    const live = () => move(live.step); live.step = (dt) => physics(dt) || !!drag;
    const jump = (h, v) => { if (h.up < 2) h.vy = Math.max(h.vy, v); h.up = Math.max(h.up, .01); live(); };

    // ---------------------------------------------------------------- the dog has nerves
    let boiled = 0; const boil = () => { const now = performance.now(); if (now - boiled > 130) { boiled = now; p.boil = (p.boil + 10) % 30; } };
    /** A dent where something lands, gone in a moment. */
    function nudge(u, size) { const l = { u, wide: 1.1, size: 0 }; p.lumps.push(l); over(.3, (t) => { l.size = -size * Math.sin(t * Math.PI); }).then(() => { p.lumps.splice(p.lumps.indexOf(l), 1); }); }
    /** News travels along the dog as a lump, and everything on the way gets a bump. Resolves when it is there. */
    async function ripple(from, to, { size = .42, wide = .95, hop = 330, time } = {}) {
      const l = { u: from, wide, size: 0 }, sign = Math.sign(to - from) || 1, len = Math.abs(to - from); time ??= .35 + 1.5 * len / d.length; p.lumps.push(l); let was = from;
      await over(time, (t) => { const e = t * t * (3 - 2 * t) * .4 + t * .6; l.u = mix(from, to, e); l.size = size * Math.min(1, t * 9); boil(); if (hop) for (const h of load) { const u = h.slot.s - d.tail; if ((u - was) * sign > 0 && (l.u - u) * sign >= 0 && !h.hide) jump(h, hop * (.75 + (h.seed % 50) / 100)); } was = l.u; });
      p.lumps.splice(p.lumps.indexOf(l), 1); redraw();
    }
    let glad = 0; const wag = (seconds) => { const on = glad > 0; glad = Math.max(glad, seconds); if (on) return; let t = 0; move((dt) => { glad -= dt; t += dt; p.wag = Math.sin(t * 15) * clamp(glad * 2.4, 0, 1); boil(); if (glad <= 0) { p.wag = 0; return false; } }); };
    function thump(leg, seconds) { if (p.kick) { if (p.kick.leg === leg) p.kick.left = seconds; return; } p.kick = { leg, t: 0, left: seconds }; move((dt) => { p.kick.t += dt; p.kick.left -= dt; boil(); if (p.kick.left <= 0) { p.kick = null; return false; } }); }

    // ---------------------------------------------------------------- opening something
    async function open(h) {
      const u = h.slot.s - d.tail, was = opened[h.item.id], today = Desk.now().toDateString(), idle = days(h.item), bird = !!h.bird && !h.bird.gone;
      opened[h.item.id] = { last: Date.now(), n: (was?.day === today ? was.n : 0) + 1, day: today }; Desk.store.set('opened', opened);
      jump(h, 620); h.vw += 2; if (bird) scare(h);
      const news = { id: h.item.id, name: h.item.name, kind: h.item.kind, times: opened[h.item.id].n, idle, bird }; if (query) search('');
      await wait(140); await ripple(u, d.length + d.T); if (dual) stage.say('news', { news }); else react(news); wait(500).then(() => wag(1.1));
    }
    async function react(news) {
      stage.noise('boof'); const f = p.head; over(.25, (t) => { f.ear = Math.sin(t * Math.PI / 2) * .8; f.brow = t; f.lid = mix(.45, .15, t); }); tell(Front.words(news)); await wait(2600); over(.5, (t) => { f.ear = .8 * (1 - t); f.brow = 1 - t; f.lid = mix(.15, .45, t); });
    }
    async function tell(text) {
      const n = d.at(d.neck), k = d.T / 4.9, tx = n.x + d.way * k * 11, ty = n.y - k * 1.6, mine = bubble = { text, x: n.x + d.way * k * 1, y: n.y - d.rowH * .82, tx, ty, size: clamp(d.cap * 1.35, 12, 18), grow: .3 };
      await over(.22, (t) => { mine.grow = .3 + .7 * (1 + 1.7 * (t - 1) ** 3 + .7 * (t - 1) ** 2); }); await wait(2200 + text.length * 45); await over(.12, (t) => { mine.grow = 1 - t * .9; }); if (bubble === mine) bubble = null; redraw();
    }

    // ---------------------------------------------------------------- birds move in on what is never used
    const days = (item) => (Date.now() - (opened[item.id]?.last ?? written.get(item.id) ?? Date.now())) / DAY;
    function settle() { const old = load.filter((h) => h.item.kind !== 'bin' && days(h.item) > 30).sort((a, b) => days(b.item) - days(a.item)).filter((h, i) => i < Math.max(2, load.length * .12)); load.forEach((h) => { if (!h.bird?.fly) h.bird = old.includes(h) ? h.bird || {} : null; }); }
    function scare(h) { const b = h.bird, at = stand(h); b.x = at.x; b.y = at.y - d.icon; b.vx = (h.seed % 2 ? 1 : -1) * 190; b.vy = -160; b.fly = .01; stage.noise('chirp'); move((dt) => { b.fly += dt; b.vy -= 420 * dt; b.vx *= 1 + dt; b.x += b.vx * dt; b.y += b.vy * dt + Math.sin(b.fly * 26) * 1.6; if (b.y < -60 || b.x < -60 || b.x > stage.W + 60) { h.bird = null; return false; } }); }

    // ---------------------------------------------------------------- pointer, dragging, scratching
    function take(e, h) {
      if (e.button) return; const x0 = e.clientX, y0 = e.clientY; let on = false; h.dragged = false;
      const shift = (m) => {
        if (!on) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 7) return; on = h.dragged = true; drag = h; h.want = 1; h.spot.setPointerCapture(e.pointerId); live(); }
        h.vw += clamp((m.clientX - (drag.px ?? m.clientX)) * -.02, -1, 1); drag.px = m.clientX; drag.py = m.clientY; let near = 0, far = 1e12;
        d.slots.forEach((s, i) => { const c = d.at(s.s), q = (c.x - m.clientX) ** 2 + ((c.y - d.T / 2 - d.icon / 2 - m.clientY) * 1.8) ** 2; if (q < far) { far = q; near = i; } });
        const at = load.indexOf(h); if (near !== at) { load.splice(at, 1); load.splice(near, 0, h); place(); }
      };
      const drop = () => {
        removeEventListener('pointermove', shift); removeEventListener('pointerup', drop); removeEventListener('pointercancel', drop); if (!on) return;
        const { px, py } = drag; drag = null; h.ox = h.oy = 0; const at = stand(h); h.ox = px - at.x; h.up = Math.max(1, at.y - py - d.icon * .55); h.oy = Math.max(0, py + d.icon * .55 - at.y); h.vy = 0; h.want = 0; place(); live(); Desk.store.set('order', load.map((q) => q.item.id)); setTimeout(() => { h.dragged = false; }, 50);
      };
      addEventListener('pointermove', shift); addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
    }
    let rub = 0, rubbed = 0, px = 0, py = 0;
    addEventListener('pointermove', (e) => {
      wake(); const step = Math.hypot(e.clientX - px, e.clientY - py), flip = Math.sign(e.clientX - px) !== rub.way && Math.abs(e.clientX - px) > 1; const was = rub.way; if (flip) rub = { way: Math.sign(e.clientX - px), turns: performance.now() - rubbed < 500 ? (rub.turns || 0) + 1 : 0, u: rub.u }; px = e.clientX; py = e.clientY;
      if (dual && ready && step > 0 && performance.now() - (tellHead.at || 0) > 160) { tellHead.at = performance.now(); tellHead(); }
      if (!dual && ready) watchPointer();
      if (!d || !ready || drag) return; let hit = null; for (const l of d.legs) { const c = d.at(d.tail + l.u); if (Math.abs(c.y - py) < d.T * .62 && (!hit || Math.abs(c.x - px) < Math.abs(hit.x - px))) hit = { x: c.x, l }; }
      if (!hit || e.buttons) return; if (flip) rubbed = performance.now(); if ((rub.turns || 0) >= 3) { thump(hit.l.i, .55); if (glad < .5) { wag(1.6); const far = d.length - hit.l.u; setTimeout(() => dual ? stage.say('pet') : pleased(), 200 + 1100 * far / d.length); } }
    });
    const tellHead = () => stage.say('look', { x: px / stage.W, y: py / stage.H });
    let gaze = [0, 0]; function watchPointer() { const n = d.at(d.neck), dx = (px - n.x) * d.way / stage.W * 2.4, dy = (py - n.y) / stage.H * 1.6; const to = [clamp(dx - .15, -1, 1), clamp(dy, -.7, .8)]; if (Math.hypot(to[0] - p.head.look[0], to[1] - p.head.look[1]) > .12) { gaze = to; move(look); } }
    const look = (dt) => { const l = p.head.look, k = 1 - Math.exp(-dt * 7); l[0] += (gaze[0] - l[0]) * k; l[1] += (gaze[1] - l[1]) * k; if (Math.hypot(gaze[0] - l[0], gaze[1] - l[1]) < .02) return false; };
    let purr = 0; function pleased() { const f = p.head, on = purr > 0; purr = 1.8; if (on) return; const from = f.lid; let t = 0; move((dt) => { t += dt; purr -= dt; const k = clamp(Math.min(t * 5, purr * 3), 0, 1); f.lid = mix(from, 1, k); f.ear = .15 * k; f.nod = Math.sin(t * 9) * .12 * k; if (purr <= 0) { f.lid = asleep ? 1 : .45; f.ear = f.nod = 0; return false; } }); }

    // ---------------------------------------------------------------- searching: everything else ducks behind the dog
    function search(text) { query = text; load.forEach((h) => { h.away = text && !matches(h) ? 1 : 0; h.spot.style.visibility = h.away ? 'hidden' : ''; }); const first = text && load.find(matches); load.forEach((h) => { h.want = h === first ? 1 : 0; }); if (text) load.filter(matches).forEach((h) => jump(h, 260)); live(); redraw(); }
    addEventListener('keydown', (e) => {
      if (!ready || document.querySelector('.menu') || e.ctrlKey || e.altKey || e.metaKey) return; wake();
      if (e.key === 'Escape') { if (query) search(''); } else if (e.key === 'Backspace') { if (query) search([...query].slice(0, -1).join('')); } else if (e.key === 'Enter' && query) { const h = load.find(matches); if (h) { Desk.open(h.item); open(h); } e.preventDefault(); } else if ([...e.key].length === 1 && (e.key !== ' ' || query)) { search((query + e.key).slice(0, 24)); e.preventDefault(); }
    });
    addEventListener('blur', () => { if (query) search(''); });

    // ---------------------------------------------------------------- places
    function place() {
      load.forEach((h, i) => { const s = d.slots[i]; if (h.slot === s) return; if (h.slot && h.shown && h !== drag && h.home === d) { const a = d.at(h.slot.s), b = d.at(s.s); h.ox += a.x - b.x; h.oy += a.y - b.y; if (a.y !== b.y) h.vw += 1.5; } h.slot = s; h.home = d; h.print = null; const w = s.wide * .95; h.short = wrap(h.item.name, d.cap, w, 2); h.long = wrap(h.item.name, d.cap * 1.18, Math.max(s.wide * 1.5, 170), 3); });
      const rest = Dog.pose(); load.forEach((h) => { const b = Dog.back(d, rest, h.slot.s - d.tail), w = d.icon * 1.12; Object.assign(h.spot.style, { left: `${b.x - w / 2}px`, top: `${b.y - d.icon * 1.04}px`, width: `${w}px`, height: `${d.icon * 1.04 + d.T * .55}px` }); }); live();
    }
    function build() {
      stage.measure(); const old = new Map(load.map((h) => [h.item.id, h])), at = new Map(order.map((id, i) => [id, i])); const list = items.filter((i) => !off.has(i.id)).sort((a, b) => (at.get(a.id) ?? 1e6) - (at.get(b.id) ?? 1e6));
      d = Dog.layout(Math.max(1, list.length), stage.W, stage.H, way, !dual); d.cap = clamp(d.T * .155, 8.2, 15); d.icon = Math.round(d.icon); fur++; coat = Dog.coat(d, stage.dpr); boots = Dog.boots(d, stage.dpr);
      load = list.map((item) => {
        let h = old.get(item.id); if (h && h.icon === item.icon && h.look === item.look && h.made === d.icon * stage.dpr) { h.item = item; h.spot.setAttribute('aria-label', item.name); return h; }
        const fresh = !h; h ||= { ox: 0, oy: 0, up: 0, vy: 0, squash: 0, vs: 0, sway: 0, vw: 0, lit: 0, want: 0, hide: 0, away: 0, size: 1, shown: false, wait: 0 }; const seed = Desk.hash(item.name); Object.assign(h, { item, icon: item.icon, look: item.look, seed, tilt: ((seed >> 3) % 9 - 4) * .009, made: d.icon * stage.dpr, slot: null }); const size = d.icon, dpr = stage.dpr; let made = null; Object.defineProperty(h, 'thing', { configurable: true, get: () => (made ||= Things.make(item, size, dpr)) }); // printed when first needed
        if (fresh) { h.isNew = true; h.spot = Desk.hotspot(item, { enter: () => { if (!drag && !query) { h.want = 1; if (h.bird) h.bird.look = 1; live(); } }, leave: () => { if (!drag && !query) { h.want = 0; if (h.bird) h.bird.look = 0; live(); } }, open: () => open(h), menu: [['Dress it up', () => { const r = h.spot.getBoundingClientRect(); Looks.choose(h.item, r.right + 12, r.top - 60, async () => { await Looks.dress(items); build(); jump(h, 380); redraw(); if (dual) stage.say('looks'); }); }], ['Take it off the dog', () => unload(h)]] }); h.spot.addEventListener('dragover', (e) => e.preventDefault()); h.spot.addEventListener('drop', async (e) => { e.preventDefault(); const f = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/')); if (!f) return; await Looks.give(h.item.id, f); await Looks.dress(items); build(); jump(h, 380); if (dual) stage.say('looks'); }); h.spot.removeAttribute('title'); h.spot.addEventListener('pointerdown', (e) => take(e, h)); h.spot.addEventListener('click', (e) => { if (h.dragged) { e.stopImmediatePropagation(); e.preventDefault(); } }, true); }
        return h;
      });
      for (const h of old.values()) if (!load.includes(h)) h.spot.remove(); load.forEach((h) => { h.slot = null; spots.append(h.spot); }); place(); settle();
      load.filter((h) => h.isNew).forEach((h, i) => { h.isNew = false; if (ready) fall(h, i * .08); }); if (dual && ready) body();
    }
    // ---------------------------------------------------------------- what it needn't carry
    const body = () => stage.say('body', { T: d.T, up: stage.H - d.at(d.neck - d.T).y, here: ready });
    const keepOff = () => Desk.store.set('off', [...off]);
    /** Only off the dog: the file stays where it is, and the dog's own menu puts it back. */
    async function unload(h) {
      h.want = 0; h.away = 1; live(); if (h.bird) scare(h); await wait(420); off.add(h.item.id); keepOff(); build(); wag(1.2); redraw();
      const text = ['Lighter already.', 'I was not going to say anything.', 'My back thanks you.', `${h.item.name}. We had an understanding.`][h.seed % 4]; if (dual) stage.say('off', { id: h.item.id, text }); else tell(text);
    }
    function putBack(...ids) { ids.forEach((id) => off.delete(id)); keepOff(); build(); redraw(); }
    function shed(x, y) { const away = items.filter((i) => off.has(i.id)); Desk.openMenu(x, y, [...(away.length > 1 ? [['All of it', () => putBack(...away.map((i) => i.id))]] : []), ...away.map((i) => [i.name, () => putBack(i.id)])]); }
    function fall(h, delay) { const y = stand(h).y; h.shown = false; h.wait = delay; h.up = y + d.icon * .3; h.vy = -900; live(); }
    let order = await Desk.store.get('order', []); const off = new Set(await Desk.store.get('off', []));
    async function dates() { if (!Desk.bridge) { items.forEach((i) => { const n = Desk.hash(i.name + 'q') % 100; written.set(i.id, Date.now() - (n < 84 ? n / 9 : n) * DAY); }); return; } try { for (const e of (await Desk.bridge.listDesktopItems()).items) written.set(e.fullPath, Date.parse(e.lastWriteTime) || Date.now()); } catch { /* then nothing is old */ } }

    // ---------------------------------------------------------------- it walks in, all of it, and is loaded up
    async function walkIn() {
      walking = p.walk = true; const all = d.length + d.tail + d.T * 3, k = d.T / 4.9; let told = false; p.off = -all; p.head.lid = .2;
      const print = load.slice(); move(() => { const h = print.shift(); return !!h?.thing; }); // one a frame, while nobody is looking at them
      await over(.75 + d.length / 8200, (t) => {
        const e = t < .82 ? t * 1.1 : 1 - (1 - .902) * (1 - (t - .82) / .18) ** 2; p.off = -all * (1 - e); p.step = p.off / d.T * 2.1; boil(); const s = d.neck + p.off, c = d.at(s); let turn = Math.atan2(c.nx, -c.ny), w = 1; if (Math.abs(turn) > Math.PI / 2) { turn -= Math.sign(turn) * Math.PI; w = -1; }
        headAt = { x: c.x, y: s < 0 ? -999 : c.y, turn, way: w }; if (dual && s > d.end - d.T * 5) { headAt.y = -999; if (!told) { told = true; stage.say('coming'); } }
      });
      p.off = 0; p.step = 0; headAt = null; walking = p.walk = false; p.head.lid = .45; if (dual && !told) stage.say('coming');
    }

    // ---------------------------------------------------------------- lying down, and small things nobody asked for
    const snores = []; let idle = 0;
    async function doze() {
      if (asleep || !ready || drag) return; asleep = true; if (dual) stage.say('sleep'); search(''); over(1.4, (t) => { p.stand = 1 - t * t * (3 - 2 * t); if (!dual) p.head.lid = mix(.45, 1, t); boil(); });
    }
    function wake() { clearTimeout(idle); idle = setTimeout(doze, 3e5); if (!asleep) return; asleep = false; if (dual) stage.say('wake'); over(.5, (t) => { p.stand = 1 + Math.sin(t * Math.PI) * .25 - (1 - t) ** 2; if (!dual) p.head.lid = mix(1, .45, t); boil(); }).then(() => { p.stand = 1; load.forEach((h) => jump(h, 200)); redraw(); }); }
    stage.hear('awake', wake); stage.hear('happy', () => wag(1.6));
    stage.hear('hello', () => { if (d) body(); });
    async function fidget() {
      await wait(16000 + Math.random() * 30000);
      if (ready && !document.hidden && !drag && !query) {
        if (asleep) { await ripple(d.length, 0, { size: .12, wide: 4, hop: 0, time: 4 }); if (!dual) await snore(); }
        else { const r = Math.random(), birds = load.filter((h) => h.bird && !h.bird.fly); if (r < .3) wag(.9); else if (r < .5) thump(Math.floor(Math.random() * d.legs.length), .5); else if (r < .75 && birds.length) { const h = birds[Math.floor(Math.random() * birds.length)]; h.bird.look = 1; redraw(); await wait(900); if (h.bird) h.bird.look = 0; redraw(); } else { const u = Math.random() * d.length * .7; await ripple(u, u + d.T * 5, { size: .2, hop: 120, time: 1.1 }); } }
      }
      fidget();
    }
    async function snore() { const n = d.at(d.neck), z = { x: n.x + d.way * d.T * 1.6, y: n.y - d.T * .5, size: 10, a: 1 }; snores.push(z); await over(2.6, (t) => { z.y = n.y - d.T * (.5 + t * 1.1); z.x += Math.sin(t * 8) * .5; z.size = 10 + t * 14; z.a = 1 - t * t; }); snores.splice(0, 1); redraw(); }

    addEventListener('contextmenu', (e) => { if (!ready) return; Desk.openMenu(e.clientX, e.clientY, [
      [named ? 'Hide the names' : 'Show the names', () => { named = !named; Desk.store.set('names', named); redraw(); }], [stage.sound ? 'Hush the dog' : 'Let the dog be heard', () => { stage.sound = !stage.sound; Desk.store.set('sound', stage.sound); stage.say('sound', { on: stage.sound }); stage.noise('boof'); }],
      ['Put everything back in order', () => { order = []; Desk.store.set('order', []); build(); }], ...(items.some((i) => off.has(i.id)) ? [[`Put something back on (${items.filter((i) => off.has(i.id)).length})`, () => shed(e.clientX, e.clientY)]] : []), ...(Desk.bridge ? [['Settings of desktop.html', Desk.settings]] : [])]); });

    // ---------------------------------------------------------------- begin
    await Looks.read(); items = await Looks.dress(await reading); await dates(); if (!Desk.still) { p.off = -1e6; walking = p.walk = true; headAt = { x: 0, y: -999, turn: 0, way: 1 }; } build(); if (!Desk.still) load.forEach((h) => { h.shown = false; h.wait = 1e9; }); minute = Desk.now().getMinutes(); if (dual) body();
    if (!Desk.still) { await walkIn(); load.forEach((h, i) => fall(h, i / load.length * .7 + (h.seed % 10) / 40)); ready = true; await wait(700); wag(1.4); }
    else { load.forEach((h) => { h.shown = true; h.wait = 0; }); if (dual) stage.say('coming'); }
    ready = true; redraw(); wake(); fidget();
    Desk.watch(async (list) => { items = await Looks.dress(list); await dates(); build(); redraw(); });
    Desk.everyMinute((now) => { minute = now.getMinutes(); stage.ground = Ink.GROUNDS[Ink.hour(now)]; if (!minute) settle(); redraw(); });
    Desk.resized(() => { build(); redraw(); });
    window.LongDog = { d, p, get load() { return load; }, open, doze, wake, search, wag, thump, react, stage, walkIn, get ready() { return ready; } };
  }
  window.Back = { start };
})();

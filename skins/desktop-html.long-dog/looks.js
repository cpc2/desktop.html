// The wardrobe: what every item looks like and is called on this dog. Kept as { id: { toy | plain | pic, name } }; the
// pictures themselves are kept one by one. Nothing here touches the files.
(function () {
  'use strict';
  let chosen = {}; const pics = new Map(), toys = new Map(), store = Desk.store;
  const load = (url) => new Promise((yes, no) => { const i = new Image(); i.onload = () => yes(i); i.onerror = no; i.src = url; });

  /** Cuts away empty edges and stands the picture in the middle of a square. `reach`: a wide one may be a bit bigger. */
  function square(image) {
    const W = image.naturalWidth || image.width, H = image.naturalHeight || image.height, f = Math.min(1, 420 / Math.max(W, H)), w = Math.max(1, Math.round(W * f)), h = Math.max(1, Math.round(H * f)), c = Desk.canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data; let l = w, t = h, r = -1, b = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 24) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; b = y; } if (r < 0) return null;
    const cw = r - l + 1, ch = b - t + 1, side = Math.max(cw, ch), out = Desk.canvas(side); out.getContext('2d').drawImage(c, l, t, cw, ch, (side - cw) / 2, side - ch, cw, ch); return { pic: out, reach: Math.min(1.24, Math.max(1, Math.sqrt(cw / ch))) };
  }
  async function picture(id) { if (!pics.has(id)) { const url = await store.get(`pic:${id}`, null); try { pics.set(id, url ? square(await load(url)) : null); } catch { pics.set(id, null); } } return pics.get(id); }
  /** Icons that several programs share are nobody's: Windows gives them to whatever has none. */
  function mark(icon) { const c = Desk.canvas(12), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(icon, 0, 0, 12, 12); return Array.from(g.getImageData(0, 0, 12, 12).data, (v) => v >> 5).join(''); }

  async function read() { chosen = await store.get('looks', {}); pics.clear(); }
  async function dress(items) {
    const seen = new Map(); for (const i of items) { i.own ??= i.name; if (i.kind !== 'app') continue; i.mark ??= mark(i.icon); seen.set(i.mark, (seen.get(i.mark) || 0) + 1); }
    const toy = (name) => { if (!toys.has(name)) toys.set(name, { toy: name }); return toys.get(name); };
    // no two alike until every one of them is taken
    const bare = (i) => seen.get(i.mark) > 1 || /\.(bat|cmd|ps1|vbs)$/i.test(i.path), taken = new Map(); for (const i of items) if (i.kind === 'app' && bare(i)) { const n = Toys.FOUND.length; let at = Desk.hash(i.own + '?') % n; for (let j = 0, used = new Set([...taken.values()].slice(-(taken.size % n) || taken.size)); j < n && taken.size % n && used.has(Toys.FOUND[at]); j++) at = (at + 1) % n; taken.set(i, Toys.FOUND[at]); }
    for (const i of items) { const c = chosen[i.id] || {}; i.name = c.name || i.own; i.look = (c.pic && await picture(i.id)) || (c.toy && Toys.has(c.toy) ? toy(c.toy) : null) || (!c.plain && taken.has(i) ? toy(taken.get(i)) : null); }
    return items;
  }
  async function set(id, change) { const c = { ...chosen[id], ...change }; for (const k in c) if (!c[k]) delete c[k]; if (Object.keys(c).length) chosen[id] = c; else delete chosen[id]; await store.set('looks', chosen); }
  /** Keeps a picture small enough to live in the settings. */
  async function give(id, file) {
    const url = URL.createObjectURL(file); let s; try { s = square(await load(url)); } finally { URL.revokeObjectURL(url); } if (!s) throw new Error('empty picture'); await store.set(`pic:${id}`, s.pic.toDataURL('image/webp', .9)); pics.set(id, s); await set(id, { pic: 1, toy: 0, plain: 0 });
  }

  // ---------------------------------------------------------------- the panel to choose from
  /** A sheet of paper with rows on it, placed like a menu. Returns it; `Desk.closeMenu()` doesn't know it, `shut` does. */
  let open = null; const shut = () => { open?.remove(); open = null; };
  function panel(x, y, fill) {
    Desk.closeMenu(); shut(); const p = open = document.createElement('div'); p.className = 'menu panel'; p.addEventListener('contextmenu', (e) => { e.stopPropagation(); e.preventDefault(); }); fill(p); document.body.append(p);
    p.style.left = `${Math.max(8, Math.min(x, innerWidth - p.offsetWidth - 8))}px`; p.style.top = `${Math.max(8, Math.min(y, innerHeight - p.offsetHeight - 8))}px`; return p;
  }
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  addEventListener('pointerdown', (e) => { if (open && !open.contains(e.target)) shut(); }, true); addEventListener('keydown', (e) => { if (open && e.key === 'Escape') { shut(); e.stopPropagation(); } }, true);

  function choose(item, x, y, changed) {
    const file = el('input', { type: 'file', accept: 'image/*', hidden: true }), use = async (change) => { await set(item.id, change); changed(); mark(); };
    file.addEventListener('change', async () => { if (!file.files[0]) return; try { await give(item.id, file.files[0]); changed(); mark(); } catch { said.textContent = 'That isn’t a picture I can carry.'; } });
    const name = el('input', { type: 'text', value: item.name, placeholder: item.own, maxLength: 60 }), said = el('p', { className: 'said' }); name.setAttribute('aria-label', 'Name'); name.addEventListener('change', () => use({ name: name.value.trim() === item.own ? '' : name.value.trim() })); name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { name.blur(); shut(); } });
    const grid = el('div', { className: 'grid' }), size = 58, cells = [];
    const cell = (label, look, on, act) => { const b = el('button', { type: 'button', title: label }); b.setAttribute('aria-label', label); const t = Things.make({ ...item, look }, size, devicePixelRatio || 1); t.c.style.width = t.c.style.height = `${t.side}px`; b.append(t.c); b.addEventListener('click', act); b.on = on; cells.push(b); grid.append(b); };
    const mark = () => { const c = chosen[item.id] || {}; cells.forEach((b) => b.setAttribute('aria-pressed', !!b.on(c, item.look))); };
    cell('As it is', null, (c, l) => !l, () => use({ plain: 1, toy: 0, pic: 0 })); if (pics.get(item.id)) cell('My picture', pics.get(item.id), (c) => c.pic, () => use({ pic: 1, toy: 0, plain: 0 }));
    for (const t of Toys.list) cell(t.name, { toy: t.id }, (c, l) => l?.toy === t.id, () => use({ toy: t.id, pic: 0, plain: 0 }));
    panel(x, y, (p) => p.append(name, grid, el('button', { type: 'button', textContent: 'A picture of my own…', onclick: () => file.click() }), file, said)); mark();
  }
  /** Asks for one line of text. */
  function ask(x, y, label, value, answer) { const i = el('input', { type: 'text', value, maxLength: 80 }), said = el('p', { className: 'said' }), send = async () => { said.textContent = 'Sniffing…'; const no = await answer(i.value.trim()); if (no) said.textContent = no; else shut(); }; i.setAttribute('aria-label', label); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); }); panel(x, y, (p) => p.append(el('p', { textContent: label }), i, el('button', { type: 'button', textContent: 'Good dog', onclick: send }), said)); i.focus(); i.select(); }

  window.Looks = { read, dress, set, give, choose, ask, shut };
})();

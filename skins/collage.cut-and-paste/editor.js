// The clipping editor (right-click a clipping, "Edit clipping…"): give a Desktop item a new picture (a file, a
// drop, Ctrl+V or an image link), cut it out with Collage Studio's scissors or the AI, and choose how it's printed,
// cut, taped and labelled, with a live preview. skin.js does the printing and saving; this file is only the UI.
//
//   ClippingEditor.open({ name, A, src, choices, preview(A, pic), save(A, pic), reset(), fetchImage(url), cutter, toast })
//     A        the item's art direction (look, edge, paper, tape, label, size, zone)
//     src      the current picture (a canvas) or null
//     pic      null when the picture is unchanged, else { src: canvas, rect: true if it's the whole photo }
//     title    the heading (default "Edit clipping") · note: the first status line · noPicture: no picture section
(function () {
  'use strict';
  const MAX = 1200; // longest side kept of a new picture
  const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function capped(img) {
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, k = Math.min(1, MAX / Math.max(w, h));
    const c = makeCanvas(w * k, h * k), ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  /** crop a canvas to where it isn't transparent */
  function trim(c) {
    const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0, j = 3; y < c.height; y++) for (let x = 0; x < c.width; x++, j += 4) if (d[j] > 8) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y;
    }
    if (x1 < 0) return null;
    const out = makeCanvas(x1 - x0 + 1, y1 - y0 + 1);
    out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    return out;
  }
  /** Drop the specks a cut leaves behind (any island under `frac` of the biggest one), which a sticker rim would
   *  otherwise blow up into little paper discs.. Returns how many pixels went. */
  function despeckle(c, frac = 0.04) {
    const W = c.width, H = c.height, n = W * H, ctx = c.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    const lab = new Int32Array(n), stack = new Int32Array(n), sizes = [0];
    const solid = (j) => d[j * 4 + 3] > 8;
    for (let i = 0; i < n; i++) {
      if (lab[i] || !solid(i)) continue;
      const id = sizes.length;
      let top = 0, size = 0;
      stack[top++] = i; lab[i] = id;
      while (top) {
        const j = stack[--top], x = j % W;
        size++;
        if (x > 0 && !lab[j - 1] && solid(j - 1)) { lab[j - 1] = id; stack[top++] = j - 1; }
        if (x < W - 1 && !lab[j + 1] && solid(j + 1)) { lab[j + 1] = id; stack[top++] = j + 1; }
        if (j >= W && !lab[j - W] && solid(j - W)) { lab[j - W] = id; stack[top++] = j - W; }
        if (j < n - W && !lab[j + W] && solid(j + W)) { lab[j + W] = id; stack[top++] = j + W; }
      }
      sizes.push(size);
    }
    let big = 0;
    for (const s of sizes) if (s > big) big = s;
    let removed = 0;
    for (let i = 0; i < n; i++) if (lab[i] && sizes[lab[i]] < big * frac) { d[i * 4 + 3] = 0; removed++; }
    if (removed) ctx.putImageData(img, 0, 0);
    return removed;
  }
  const prettify = (s) => s.replace(/^(b&w)/, 'b&w').replace(/^riso-(\w+)/, 'riso ($1)');

  function open(opts) {
    document.querySelector('.cnp-editor')?.remove();
    const A = structuredClone(opts.A); // the fine-tuning objects too, so Cancel leaves the saved ones alone
    // orig: what the next cut works on (every cut is applied to it straight away) · whole: the picture as it came in
    let orig = opts.src, mask = null, cut = opts.src, rect = !!opts.srcRect, picChanged = false, busy = false;
    let whole = opts.src, wholeRect = !!opts.srcRect;

    const root = el('div', 'modal ui cnp-editor');
    root.innerHTML = `
      <div class="modal-card ed-card">
        <header><h2>Edit clipping</h2><span class="ed-name"></span><span class="spacer"></span><button data-act="cancel" class="link" title="Esc">close</button></header>
        <div class="ed-body">
          <div class="ed-left">
            <div class="ed-preview"><canvas></canvas><div class="ed-drop">drop a picture</div></div>
            <p class="ed-status"></p>
          </div>
          <div class="ed-controls">
            <section class="ed-extra" hidden><h3>Clipping</h3>
              <label class="adj-row"><span>Name</span><input type="text" data-k="exName"><output></output></label>
              <label class="adj-row"><span>Opens</span><input type="text" data-k="exTarget" placeholder="a file, folder or link · empty: just to look at"><output></output></label>
              <p class="hint">Paste a path (Shift+right-click a file in Explorer, Copy as path) or a web address.</p>
            </section>
            <section class="ed-opts" hidden><h3>Options</h3><div class="ed-fields"></div></section>
            <section class="ed-place" hidden><h3>On the board</h3>
              <label class="adj-row" data-f="posX"><span>Across</span><input type="range" min="0" max="1" step="0.005" data-k="posX"><output></output></label>
              <label class="adj-row" data-f="posY"><span>Down</span><input type="range" min="0" max="1" step="0.005" data-k="posY"><output></output></label>
              <label class="adj-row" data-f="scale"><span>Size</span><input type="range" min="0.4" max="2.4" step="0.02" data-k="scale"><output></output></label>
              <label class="adj-row" data-f="angle"><span>Tilt</span><input type="range" min="-10" max="10" step="0.2" data-k="angle"><output></output></label>
            </section>
            <section class="ed-picture"><h3>Picture</h3>
              <div class="row"><button data-act="file">Choose file…</button><button data-act="paste" title="or press Ctrl+V">Paste</button>
                <input type="url" placeholder="…or an image link"><button data-act="url">Fetch</button></div>
              <div class="row"><button data-act="ai" class="accent">Cut out (AI)</button>
                <button data-act="scissors" title="Collage Studio's scissors: lasso, snips, shapes, erase and restore brushes, and the AI">✂ Scissors…</button>
                <button data-act="eraser" title="The scissors with the eraser brush in hand">Eraser…</button>
                <span class="spacer"></span><button data-act="whole" title="Undo the cutting: back to the picture as it came in">Whole picture</button></div>
              <p class="hint">Every cut is applied straight away, so the next one works on what's left. Drop a picture from Explorer or a browser onto this card, or press Ctrl+V with one copied.</p>
            </section>
            <section><h3>Printed as</h3><div class="chips" data-k="look"></div>
              <details class="adj" data-g="look"><summary>Adjust colour, ink &amp; paper stock</summary><div class="adj-body"></div></details></section>
            <section><h3>Edge</h3><div class="chips" data-k="edge"></div>
              <details class="adj" data-g="edge"><summary>Adjust the cut, border, shadow &amp; tape</summary><div class="adj-body"></div></details></section>
            <section><h3>Paper</h3><div class="chips" data-k="paper"></div>
              <details class="adj" data-g="paper"><summary>Adjust gloss, texture &amp; creases</summary><div class="adj-body"></div></details></section>
            <section><h3>Tape</h3><div class="chips" data-k="tape"></div></section>
            <section class="lbl"><h3>Label <label class="ed-show"><input type="checkbox" data-k="labelShow"> show</label></h3>
              <div class="lbl-body">
                <div class="chips" data-k="label"></div>
                <input type="text" data-k="labelText" title="Leave empty to use the item's name">
                <label class="adj-row ed-lcolor"><span>Colour</span><input type="color" data-k="labelColor"><output></output></label>
                <label class="adj-row"><span>Font</span><select data-k="labelFont"></select><output></output></label>
                <label class="adj-row"><span>Size</span><input type="range" min="0.5" max="2.5" step="0.05" data-k="labelSize"><output></output></label>
              </div>
            </section>
            <section class="ed-fade" hidden><h3>Faded <output></output></h3>
              <input type="range" min="0" max="1" step="0.02" data-k="wash" title="How far the picture is faded towards plain paper, so the clippings on it stand out">
            </section>
            <section class="ed-hover"><h3>Hover card</h3>
              <input type="text" data-k="subtitle" title="The line under the name when you point at the clipping">
            </section>
            <section class="two ed-size">
              <label><h3>Size <output></output></h3><input type="range" min="60" max="280" step="5" data-k="size"></label>
              <label><h3>Spread</h3><select data-k="zone"></select></label>
            </section>
          </div>
        </div>
        <footer><button data-act="reset" class="danger" title="Forget your changes to this clipping">Back to original</button><span class="spacer"></span>
          <button data-act="cancel">Cancel</button><button data-act="save" class="primary">Save</button></footer>
        <input type="file" accept="image/*" hidden>
      </div>`;
    document.body.appendChild(root);
    const $ = (s) => root.querySelector(s);
    $('.ed-name').textContent = opts.name;
    if (opts.title) $('h2').textContent = opts.title;
    if (opts.noPicture) $('.ed-picture').hidden = true;
    const statusEl = $('.ed-status'), view = $('.ed-preview canvas'), urlIn = $('input[type=url]'), fileIn = $('input[type=file]');
    const status = (s) => { statusEl.textContent = s || ''; };

    // ---- a spread's backdrop sheet: no label, hover card, size or spread, but how faded it is
    if (opts.kind === 'sheet') {
      $('h2').textContent = 'Edit sheet';
      for (const s of ['.lbl', '.ed-hover', '.ed-size']) $(s).hidden = true;
      const fade = $('.ed-fade'), wash = fade.querySelector('input'), out = fade.querySelector('output');
      fade.hidden = false;
      wash.value = A.wash ?? 0; out.textContent = Math.round(wash.value * 100) + '%';
      wash.oninput = () => { A.wash = +wash.value; out.textContent = Math.round(A.wash * 100) + '%'; schedulePreview(); };
    }

    // ---- a newsroom widget: its own options (opts.fields), where it sits on the board (posX/posY/scale/angle
    // in A) and how it's printed; no picture, label, hover card or spread
    const isWidget = opts.kind === 'widget';
    if (isWidget) {
      $('h2').textContent = 'Edit widget';
      for (const s of ['.ed-picture', '.lbl', '.ed-hover', '.ed-size']) $(s).hidden = true;
      const fields = opts.fields || [];
      if (fields.length) {
        $('.ed-opts').hidden = false;
        $('.ed-fields').replaceChildren(...fields.map((f) => {
          const row = el('label', 'adj-row'), out = el('output');
          row.append(el('span', null, f.label));
          const inp = el('input');
          if (f.kind === 'check') {
            inp.type = 'checkbox';
            inp.checked = A[f.k] === (f.on ?? true);
            inp.onchange = () => { A[f.k] = inp.checked ? (f.on ?? true) : (f.off ?? false); schedulePreview(); };
          } else if (f.kind === 'slider') {
            Object.assign(inp, { type: 'range', min: f.min, max: f.max, step: f.step || 1, value: A[f.k] });
            out.textContent = A[f.k];
            inp.oninput = () => { A[f.k] = +inp.value; out.textContent = inp.value; schedulePreview(); };
          } else {
            inp.type = f.kind === 'num' ? 'number' : 'text';
            if (f.kind === 'num') inp.step = 'any';
            inp.value = A[f.k] ?? '';
            if (f.hint) inp.title = f.hint;
            inp.oninput = () => { A[f.k] = f.kind === 'num' ? parseFloat(inp.value) : inp.value; schedulePreview(); };
          }
          row.append(inp, out);
          return row;
        }));
      }
      $('.ed-place').hidden = false;
      const bind = (k, fmt) => {
        const inp = $(`input[data-k=${k}]`), out = inp.nextElementSibling;
        inp.value = A[k]; out.textContent = fmt(A[k]);
        inp.oninput = () => { A[k] = +inp.value; out.textContent = fmt(A[k]); schedulePreview(); };
      };
      bind('posX', (v) => Math.round(v * 100) + '%');
      bind('posY', (v) => Math.round(v * 100) + '%');
      bind('scale', (v) => Math.round(v * 100) + '%');
      bind('angle', (v) => v.toFixed(1) + '°');
      if (!opts.place?.tilt) $('.ed-place label[data-f=angle]').hidden = true;
    }

    // ---- a clipping you added yourself: its name and what it opens
    const meta = opts.extra ? { ...opts.extra } : null;
    if (meta) {
      $('.ed-extra').hidden = false;
      const exName = $('input[data-k=exName]'), exTarget = $('input[data-k=exTarget]');
      exName.value = meta.name; exTarget.value = meta.target || '';
      exName.oninput = () => {
        meta.name = exName.value;
        $('.ed-name').textContent = meta.name.trim() || 'New clipping';
        $('input[data-k=labelText]').placeholder = meta.name.trim() || 'New clipping';
        schedulePreview();
      };
      // a pasted path often comes in quotes (Copy as path)
      exTarget.oninput = () => { meta.target = exTarget.value.trim().replace(/^"(.*)"$/, '$1'); };
    }

    // ---- the hover card's second line (empty: the photo's credit, or nothing for your own picture)
    const sub = $('input[data-k=subtitle]');
    sub.value = A.subtitle || '';
    sub.placeholder = opts.defaultSub || 'nothing under the name';
    sub.oninput = () => { A.subtitle = sub.value; };

    // ---- art direction controls
    function chips(key, list, fmt = prettify) {
      const box = $(`.chips[data-k="${key}"]`);
      box.replaceChildren(...list.map((v) => {
        const b = el('button', 'chip' + (A[key] === v ? ' on' : ''), fmt(v));
        b.onclick = () => {
          A[key] = v;
          box.querySelectorAll('.chip').forEach((c, i) => c.classList.toggle('on', list[i] === v));
          // a new preset starts from its own settings, as in Collage Studio; tape shows its options under Edge
          if (TWEAK[key]) { delete A[TWEAK[key]]; buildAdjust(key); }
          if (key === 'tape') buildAdjust('edge');
          schedulePreview();
        };
        return b;
      }));
    }

    // ---- fine-tuning: Collage Studio's sliders, on top of whichever preset is picked
    const TWEAK = { look: 'lookTweak', edge: 'edgeTweak', paper: 'paperTweak' };
    const pct = (v) => Math.round(v * 100);
    const STOCK_NAMES = { none: 'plain', coated: 'coated magazine', offset: 'uncoated book', newsprint: 'newsprint', photo: 'photo paper', cotton: 'cotton rag', kraft: 'kraft' };
    const SPEC = {
      look: (L) => [
        ['head', 'Colour'],
        ['slider', 'Brightness', 'brightness', -1, 1, 0.01, pct], ['slider', 'Contrast', 'contrast', -1, 1, 0.01, pct],
        ['slider', 'Saturation', 'saturation', -1, 1, 0.01, pct], ['slider', 'Hue', 'hue', -180, 180, 1, (v) => v + '°'],
        ['slider', 'Warmth', 'warmth', -1, 1, 0.01, pct], ['slider', 'Black & white', 'bw', 0, 1, 0.01, pct],
        ['slider', 'Sepia tone', 'sepia', 0, 1, 0.01, pct], ['slider', 'Faded dyes', 'fade', 0, 1, 0.01, pct],
        ['slider', 'Fades to', 'cast', -1, 1, 0.01, (v) => (v < -0.15 ? 'warm' : v > 0.15 ? 'blue' : 'even')],
        ['slider', 'Posterize', 'posterize', 0, 8, 1, (v) => (v < 2 ? 'off' : v)],
        ['head', 'Ink & press'],
        ['select', 'Inks', 'plates', [['cmyk', 'full colour (CMYK)'], ['k', 'one ink'], ['duo', 'two inks']]],
        L.plates !== 'cmyk' && ['color', 'Ink', 'inkA'], L.plates === 'duo' && ['color', 'Second ink', 'inkB'],
        ['select', 'Screen', 'screen', [['none', 'continuous tone'], ['dots', 'halftone dots'], ['lines', 'engraved lines'], ['grain', 'grain']]],
        L.screen !== 'none' && ['slider', 'Screen shows', 'halftone', 0, 1, 0.01, pct],
        L.screen !== 'none' && ['slider', 'Screen size', 'halftoneSize', 1.5, 20, 0.1, (v) => v + 'px'],
        L.plates !== 'k' && ['slider', 'Misregister', 'misreg', 0, 2, 0.01, pct],
        L.plates !== 'cmyk' && ['slider', 'Copier wear', 'toner', 0, 1, 0.01, pct],
        ['slider', 'Grain', 'grain', 0, 1, 0.01, pct],
        ['head', 'Paper stock'],
        ['select', 'Stock', 'stock', C.stocks.map((s) => [s, STOCK_NAMES[s] || s])],
        ['slider', 'Yellowing', 'age', 0, 1, 0.01, pct], ['slider', 'Show-through', 'through', 0, 1, 0.01, pct],
      ],
      edge: (E) => [
        ['select', 'Cut', 'style', [['clean', 'clean'], ['scissors', 'scissors'], ['torn', 'torn']]],
        ['slider', 'Roughness', 'rough', 0, 1, 0.01, pct], ['slider', 'Irregularity', 'wobble', 0, 1, 0.01, pct],
        E.style === 'torn' && ['slider', 'White fibre', 'fibre', 0, 1, 0.01, pct],
        ['slider', 'Border', 'border', -40, 40, 0.5, (v) => (v < 0 ? 'cut ' + -v : v > 0 ? '+' + v : '0')],
        ['color', 'Border paper', 'borderColor'],
        ['slider', 'Shadow', 'shadow', 0, 1, 0.01, pct],
        A.tape && A.tape !== 'none' && ['select', 'Tape type', 'tapeKind', [['paper', 'masking tape'], ['clear', 'clear tape'], ['washi', 'washi tape']]],
        A.tape && A.tape !== 'none' && ['color', 'Tape colour', 'tapeColor'],
        ['hint', 'Roughness = small jagged bits · Irregularity = long wobbles · White fibre = how much of the paper’s inside a tear shows · Border below 0 trims into the picture, above 0 adds a paper rim'],
      ],
      paper: (P) => [
        ['slider', 'Gloss', 'gloss', 0, 1, 0.01, pct], ['slider', 'Texture', 'tooth', 0, 1, 0.01, pct],
        ['slider', 'Crumple', 'crumple', 0, 1, 0.01, pct], ['slider', 'Crease size', 'crumpleSize', 0, 1, 0.01, pct],
        ['slider', 'Glue wrinkles', 'wrinkle', 0, 1, 0.01, pct],
        ['select', 'Folded', 'fold', [['none', 'no'], ['half', 'in half'], ['thirds', 'in thirds'], ['quarters', 'in quarters'], ['map', 'like a map']]],
        P.fold !== 'none' && ['slider', 'Fold depth', 'foldDepth', 0, 1, 0.01, pct],
        ['slider', 'Wear', 'wear', 0, 1, 0.01, pct], ['slider', 'Curling edges', 'curl', 0, 1, 0.01, pct],
        A.paper === 'auto' && ['hint', '“auto” picks a paper at random for each re-cut; these start from glued.'],
      ],
    };
    async function buildAdjust(g) {
      const det = $(`details[data-g="${g}"]`), body = det.querySelector('.adj-body');
      det.classList.toggle('tuned', !!A[TWEAK[g]] && Object.keys(A[TWEAK[g]]).length > 0);
      if (!det.open) return;
      const cur = (await opts.resolve(structuredClone(A), picChanged ? { src: cut, rect } : null))[g];
      const set = (key, v, rebuild) => {
        (A[TWEAK[g]] ||= {})[key] = v; cur[key] = v;
        det.classList.add('tuned'); schedulePreview();
        if (rebuild) buildAdjust(g);
      };
      const rows = SPEC[g](cur).filter(Boolean).map(([kind, label, key, ...a]) => {
        if (kind === 'head') return el('h4', null, label);
        if (kind === 'hint') return el('p', 'hint', label);
        const row = el('label', 'adj-row'), out = el('output');
        row.append(el('span', null, label));
        if (kind === 'slider') {
          const [min, max, step, fmt] = a, inp = el('input');
          Object.assign(inp, { type: 'range', min, max, step, value: cur[key] ?? 0, title: 'Double-click to put it back' });
          out.textContent = fmt(+inp.value);
          inp.oninput = () => { out.textContent = fmt(+inp.value); set(key, +inp.value); };
          inp.ondblclick = () => { if (A[TWEAK[g]]) delete A[TWEAK[g]][key]; schedulePreview(); buildAdjust(g); };
          row.append(inp, out);
        } else if (kind === 'select') {
          const sel = el('select');
          for (const [v, t] of a[0]) { const o = el('option', null, t); o.value = v; sel.appendChild(o); }
          sel.value = cur[key];
          sel.onchange = () => set(key, sel.value, true);
          row.append(sel, out);
        } else {
          const inp = el('input');
          Object.assign(inp, { type: 'color', value: cur[key] || '#ffffff' });
          inp.oninput = () => set(key, inp.value);
          row.append(inp, out);
        }
        return row;
      });
      const reset = el('button', 'link', 'Back to the preset');
      reset.onclick = (e) => { e.preventDefault(); delete A[TWEAK[g]]; schedulePreview(); buildAdjust(g); };
      body.replaceChildren(...rows, reset);
    }
    root.querySelectorAll('details.adj').forEach((d) => d.addEventListener('toggle', () => buildAdjust(d.dataset.g)));
    const C = opts.choices;
    chips('look', C.looks); chips('edge', C.edges);
    // a widget's "auto" keeps whatever the widget does by itself
    const wfmt = isWidget ? (v) => (v === 'auto' ? 'as made' : prettify(v)) : prettify;
    chips('paper', C.papers, wfmt); chips('tape', C.tapes, wfmt);
    // ---- the label: shown or not, its style, your own words, a font and a size
    if (A.label === 'none') { A.label = 'type'; A.labelHidden = true; } // how "no label" used to be saved
    A.label ||= 'type';
    // the old red and mustard strips are now one 'colour' strip, in whichever colour you like
    const P = C.palette || {};
    if (A.label === 'red' || A.label === 'mustard') { A.labelColor ||= A.label === 'red' ? P.red : P.mustard; A.label = 'colour'; }
    chips('label', C.labels, (v) => ({ type: 'typewriter', letters: 'just letters' }[v] || v));
    const lcolor = $('input[data-k=labelColor]'), lcolorRow = $('.ed-lcolor');
    const syncColour = () => {
      const on = A.label === 'colour' || A.label === 'letters';
      lcolorRow.hidden = !on;
      lcolorRow.querySelector('span').textContent = A.label === 'letters' ? 'Ink' : 'Paper';
      lcolor.value = A.labelColor || (A.label === 'letters' ? P.ink : P.red) || '#c8402c';
    };
    lcolor.oninput = () => { A.labelColor = lcolor.value; schedulePreview(); };
    $('.chips[data-k="label"]').addEventListener('click', syncColour);
    syncColour();
    const lblBody = $('.lbl-body'), show = $('input[data-k=labelShow]'), words = $('input[data-k=labelText]');
    const fontSel = $('select[data-k=labelFont]'), lsize = $('input[data-k=labelSize]'), lsizeOut = lsize.nextElementSibling;
    const syncLabel = () => {
      lblBody.classList.toggle('off', !!A.labelHidden);
      fontSel.disabled = A.label === 'ransom';
      fontSel.title = A.label === 'ransom' ? 'Ransom letters each come from a different magazine' : '';
    };
    show.checked = !A.labelHidden;
    show.onchange = () => { A.labelHidden = !show.checked; syncLabel(); schedulePreview(); };
    words.value = A.labelText || ''; words.placeholder = meta?.name || opts.name;
    words.oninput = () => { A.labelText = words.value; schedulePreview(); };
    const def = el('option', null, 'the style’s own'); def.value = 'default'; fontSel.appendChild(def);
    for (const [group, list] of Object.entries(C.fonts || {})) {
      const g = el('optgroup'); g.label = group;
      for (const f of list) { const o = el('option', null, f); o.value = f; o.style.fontFamily = `"${f}"`; g.appendChild(o); }
      fontSel.appendChild(g);
    }
    fontSel.value = A.labelFont || 'default';
    const faceSel = () => { fontSel.style.fontFamily = fontSel.value === 'default' ? '' : `"${fontSel.value}"`; };
    fontSel.onchange = () => { A.labelFont = fontSel.value; faceSel(); schedulePreview(); };
    faceSel();
    lsize.value = A.labelSize || 1; lsizeOut.textContent = Math.round(lsize.value * 100) + '%';
    lsize.oninput = () => { A.labelSize = +lsize.value; lsizeOut.textContent = Math.round(A.labelSize * 100) + '%'; schedulePreview(); };
    lsize.ondblclick = () => { lsize.value = 1; lsize.oninput(); };
    $('.chips[data-k="label"]').addEventListener('click', syncLabel);
    syncLabel();
    Object.keys(TWEAK).forEach(buildAdjust); // marks the sections you've already fine-tuned
    if (!isWidget) {
      const size = $('input[data-k=size]'), sizeOut = root.querySelector('section.two output');
      size.value = A.size; sizeOut.textContent = A.size;
      size.oninput = () => { A.size = +size.value; sizeOut.textContent = A.size; schedulePreview(); };
      const zone = $('select[data-k=zone]');
      for (const [id, title] of C.zones) { const o = el('option', null, title); o.value = id; zone.appendChild(o); }
      zone.value = A.zone;
      zone.onchange = () => { A.zone = zone.value; };
    }

    // ---- the live preview, on a patch of board so you can judge it in place
    let token = 0, timer;
    function schedulePreview() { clearTimeout(timer); timer = setTimeout(renderPreview, 120); }
    async function renderPreview() {
      const my = ++token;
      try {
        const c = await opts.preview({ ...A }, picChanged ? { src: cut, rect } : null, meta);
        if (my !== token) return;
        const box = view.parentElement.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
        view.width = box.width * dpr; view.height = box.height * dpr;
        const ctx = view.getContext('2d');
        ctx.clearRect(0, 0, view.width, view.height);
        const k = Math.min(1.6 * dpr, (view.width * 0.86) / c.width, (view.height * 0.86) / c.height);
        ctx.shadowColor = 'rgba(28,16,6,.35)'; ctx.shadowBlur = 8 * dpr; ctx.shadowOffsetY = 4 * dpr;
        ctx.drawImage(c, (view.width - c.width * k) / 2, (view.height - c.height * k) / 2, c.width * k, c.height * k);
      } catch (err) { status('preview failed: ' + (err.message || err)); }
    }

    // ---- getting a picture in
    function setPicture(c) {
      orig = c; mask = null; cut = c; rect = true; picChanged = true;
      whole = c; wholeRect = true;
      status('New picture. Cut it out with the AI or the scissors, or keep the whole photo.');
      schedulePreview(); buildAdjust('edge');
    }
    async function fromBlob(blob) {
      if (!blob || !/^image\//.test(blob.type || 'image/')) throw new Error('that isn’t a picture');
      setPicture(capped(await createImageBitmap(blob)));
    }
    async function fromUrl(url) {
      status('Fetching…');
      const data = await opts.fetchImage(url.trim(), BROWSER_UA);
      if (!/^data:image\//.test(data)) throw new Error('that link isn’t a picture');
      await fromBlob(await (await fetch(data)).blob());
    }
    const attempt = (fn) => async (...a) => {
      if (busy) return;
      busy = true; root.classList.add('busy');
      try { await fn(...a); } catch (err) { status(String(err.message || err)); } finally { busy = false; root.classList.remove('busy'); }
    };
    const loadUrl = attempt(fromUrl), loadBlob = attempt(fromBlob);

    $('[data-act=file]').onclick = () => fileIn.click();
    fileIn.onchange = () => fileIn.files[0] && loadBlob(fileIn.files[0]);
    $('[data-act=url]').onclick = () => urlIn.value.trim() && loadUrl(urlIn.value);
    urlIn.onkeydown = (e) => { if (e.key === 'Enter' && urlIn.value.trim()) loadUrl(urlIn.value); };
    $('[data-act=paste]').onclick = attempt(async () => {
      try {
        for (const item of await navigator.clipboard.read()) {
          const type = item.types.find((t) => t.startsWith('image/'));
          if (type) return fromBlob(await item.getType(type));
          if (item.types.includes('text/plain')) { const t = (await (await item.getType('text/plain')).text()).trim(); if (/^https?:\/\//.test(t)) return fromUrl(t); }
        }
        status('There’s no picture on the clipboard.');
      } catch { status('Press Ctrl+V to paste.'); }
    });
    function onPaste(e) {
      if (isWidget || opts.noPicture) return;
      const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); loadBlob(file); return; }
      const text = e.clipboardData?.getData('text/plain')?.trim();
      if (e.target !== urlIn && text && /^https?:\/\//.test(text)) { e.preventDefault(); urlIn.value = text; loadUrl(text); }
    }
    const card = $('.ed-card');
    card.addEventListener('dragover', (e) => { e.preventDefault(); if (!isWidget) root.classList.add('dropping'); });
    card.addEventListener('dragleave', (e) => { if (!card.contains(e.relatedTarget)) root.classList.remove('dropping'); });
    card.addEventListener('drop', (e) => {
      e.preventDefault(); root.classList.remove('dropping');
      if (isWidget || opts.noPicture) { status(isWidget ? 'A widget draws its own picture.' : 'These bring their own picture.'); return; }
      const dt = e.dataTransfer, file = [...dt.files].find((f) => f.type.startsWith('image/'));
      if (file) return loadBlob(file);
      // dragged out of a browser: the picture's own address, from the HTML if there is any
      const html = dt.getData('text/html'), src = html && new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.src;
      const url = src || dt.getData('text/uri-list').split('\n').find((l) => /^https?:/.test(l)) || dt.getData('text/plain');
      if (url && /^https?:\/\//.test(url.trim())) loadUrl(url);
      else status('Drop a picture, or a picture from a web page.');
    });

    // ---- cutting
    function applyMask() {
      const c = makeCanvas(orig.width, orig.height), ctx = c.getContext('2d');
      ctx.drawImage(orig, 0, 0);
      let holes = false;
      if (mask) {
        ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(mask, 0, 0, orig.width, orig.height);
        // a crisp scissor line: the paper engine draws its own smooth edge, and reads soft alpha as edge everywhere
        const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
        for (let j = 3; j < d.length; j += 4) { d[j] = d[j] >= 128 ? 255 : 0; if (!d[j]) holes = true; }
        ctx.putImageData(img, 0, 0);
        despeckle(c);
      }
      const t = trim(c);
      if (!t) { status('That cut leaves nothing behind.'); return false; }
      // applied: the cut-out is now the picture, so the next scissors / eraser / AI pass only sees what's left
      orig = cut = t; mask = null; rect = rect && !holes; picChanged = true;
      schedulePreview(); buildAdjust('edge');
      return true;
    }
    const scissors = (tool) => attempt(async () => {
      if (!orig) throw new Error('Choose a picture first.');
      const m = await opts.cutter.openCutter(orig, null, { tool, removeBackground: opts.removeBackground });
      if (m) { mask = m; if (applyMask()) status('Cut applied. “Whole picture” starts again from the picture as it came in.'); }
    });
    $('[data-act=scissors]').onclick = scissors('lasso');
    $('[data-act=eraser]').onclick = scissors('erase');
    $('[data-act=whole]').onclick = () => {
      if (!whole) return;
      orig = cut = whole; mask = null; rect = wholeRect; picChanged = true;
      status('Back to the whole picture.');
      schedulePreview(); buildAdjust('edge');
    };
    $('[data-act=ai]').onclick = attempt(async () => {
      if (!orig) throw new Error('Choose a picture first.');
      status('Waking up the AI (the first time it downloads its model, about 120 MB)…');
      const progress = (key, cur, total) => status(key.startsWith('fetch') ? `Downloading the AI… ${Math.round((cur / total) * 100)}%` : key === 'compute:start' ? 'Starting the AI…' : 'Cutting…');
      const m = makeCanvas(orig.width, orig.height), mctx = m.getContext('2d', { willReadFrequently: true });
      mctx.drawImage(await opts.segment(orig, progress), 0, 0, m.width, m.height);
      // a crisp scissor line, not a soft matte (same as Collage Studio)
      const id = mctx.getImageData(0, 0, m.width, m.height), d = id.data;
      for (let j = 0; j < d.length; j += 4) { const on = d[j + 3] >= 128; d[j] = d[j + 1] = d[j + 2] = 255; d[j + 3] = on ? 255 : 0; }
      mctx.putImageData(id, 0, 0);
      mask = m;
      if (applyMask()) status('Cut out and applied. Tidy it up with the eraser or the scissors if it missed a bit.');
    });

    // ---- closing
    function close() {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', schedulePreview);
      root.remove();
      opts.release?.(); // the AI's GPU memory goes with the editor
    }
    function onKey(e) {
      if (e.key === 'Escape' && !document.querySelector('.modal.cutter')) { e.stopPropagation(); cancel(); }
    }
    // closing without saving; a clipping that was only just added goes away again
    function cancel() { close(); opts.onCancel?.(); }
    root.querySelectorAll('[data-act=cancel]').forEach((b) => (b.onclick = cancel));
    $('[data-act=save]').onclick = attempt(async () => {
      status('Printing…');
      await opts.save({ ...A }, picChanged ? { src: cut, rect } : null, meta);
      close(); opts.toast?.('saved ' + (meta?.name?.trim() || opts.name));
    });
    $('[data-act=reset]').onclick = attempt(async () => { await opts.reset(); close(); opts.toast?.(opts.name + ' is back to the original'); });
    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', schedulePreview);
    if (opts.note) status(opts.note);
    else if (!orig && !isWidget) status(meta ? 'No picture yet: choose one, drop one or paste one.' : 'No picture yet: it’s printed from its Windows icon. Choose one, drop one or paste one.');
    renderPreview();
  }

  window.ClippingEditor = { open, despeckle };
})();

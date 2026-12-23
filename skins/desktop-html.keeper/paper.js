// What the Keeper prints. For everything you open it prints a slip: the thing as a saint, a litany, a prophecy made from
// what is really going on in this PC, and a barcode that scans (Code 128). One day's slips are one long ribbon.
(function () {
  'use strict';
  const W = 384; // the width of a 58 mm receipt printer's head, in dots
  const TEXT = '"Cascadia Mono", Consolas, "Courier New", monospace', BOOK = 'Georgia, "Times New Roman", serif';

  // ---------------------------------------------------------------- one-bit pictures
  const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
  /** an icon in black dots on white, the way a thermal printer does it: error diffusion, with its edges kept */
  function dither(icon, size) {
    const c = Desk.canvas(size), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(icon, 0, 0, size, size);
    const d = g.getImageData(0, 0, size, size), px = d.data, v = new Float32Array(size * size), a = new Float32Array(size * size);
    let low = 1, high = 0;
    for (let i = 0; i < v.length; i++) {
      a[i] = px[i * 4 + 3] / 255; v[i] = (px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11) / 255;
      if (a[i] > .6) { low = Math.min(low, v[i]); high = Math.max(high, v[i]); }
    }
    for (let i = 0; i < v.length; i++) v[i] = a[i] < .5 ? 1 : .08 + .84 * (high - low > .05 ? (v[i] - low) / (high - low) : .5);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x; let on = v[i] < .5 ? 0 : 1;
      if (a[i] < .5) on = 1; else {
        const e = v[i] - on;
        if (x + 1 < size) v[i + 1] += e * 7 / 16; if (y + 1 < size) { if (x) v[i + size - 1] += e * 3 / 16; v[i + size] += e * 5 / 16; if (x + 1 < size) v[i + size + 1] += e / 16; }
        const edge = !x || !y || x === size - 1 || y === size - 1 || a[i - 1] < .5 || a[i + 1] < .5 || a[i - size] < .5 || a[i + size] < .5;
        if (edge) on = 0;
      }
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = on * 255; px[i * 4 + 3] = a[i] < .5 ? 0 : 255;
    }
    g.putImageData(d, 0, 0); return c;
  }
  /** everything that isn't black or white yet becomes a pattern of dots */
  function harden(g, x, y, w, h) {
    const d = g.getImageData(x, y, w, h), px = d.data;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = (j * w + i) * 4, v = px[k] > (BAYER[(j & 7) * 8 + (i & 7)] + .5) * 1.5 + 80 ? 255 : 0;
      px[k] = px[k + 1] = px[k + 2] = v; px[k + 3] = 255;
    }
    g.putImageData(d, x, y);
  }

  // ---------------------------------------------------------------- Code 128, set B
  const BARS = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
  function code128(text) {
    const codes = [104, ...[...text].map((c) => { const v = c.charCodeAt(0) - 32; return v >= 0 && v < 95 ? v : 13; })];
    codes.push(codes.reduce((sum, v, i) => sum + v * (i || 1), 0) % 103, 106);
    return codes.map((v) => BARS[v]).join('');
  }
  function barcode(g, text, x, y, width, height) {
    const bars = code128(text), modules = [...bars].reduce((s, v) => s + +v, 0), unit = Math.max(1, Math.floor(width / (modules + 20)));
    let at = Math.round(x + (width - modules * unit) / 2);
    g.fillStyle = '#000';
    [...bars].forEach((v, i) => { if (i % 2 === 0) g.fillRect(at, y, v * unit, height); at += v * unit; });
  }
  /** plain letters a barcode can hold */
  const plain = (name) => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 .-]/g, '').trim();

  // ---------------------------------------------------------------- words
  const pick = (list, n) => list[((n % list.length) + list.length) % list.length];
  const ORDINAL = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
  const ordinal = (n) => ORDINAL[n] || `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
  const OFFICE = {
    app: ['OF THE OPEN DOOR', 'OF SMALL HOURS', 'OF THE LIT WINDOW', 'OF UNFINISHED THINGS', 'OF PATIENCE', 'OF THE SECOND TRY', 'OF LONG AFTERNOONS'],
    folder: ['OF THE MANY', 'OF WHAT IS PUT ASIDE', 'OF NESTED ROOMS', 'OF THE LOWER SHELF', 'OF THINGS KEPT TOGETHER'],
    link: ['OF FAR AWAY', 'OF THE THREAD', 'OF OTHER PLACES'], file: ['OF THE WRITTEN WORD', 'OF THE LAST VERSION', 'OF THE SEAL'],
    bin: ['OF THE LET GO', 'OF SECOND THOUGHTS'],
  };
  const LITANY = {
    app: ['open for us', 'remember us', 'wait for us', 'do not hang', 'start with us'], folder: ['hold for us', 'lose nothing', 'keep our order'],
    link: ['bring us there', 'answer us'], file: ['speak for us', 'do not be overwritten'], bin: ['forget for us', 'give back what we regret'],
  };

  /** a sentence that is true, said the way an oracle would */
  function prophecy({ item, count, total, at, slept, known, stats, first }) {
    const h = at.getHours(), said = [];
    if (slept > 13) said.push([9, !known ? pick(['I have held this out for a long time. You have come for it.', 'I had begun to turn to stone around it.'], total) : slept > 700 ? `This hand was stone for ${Math.round(slept / 365)} years. You have broken it open.` : `This hand had not opened for ${slept} days. It had begun to turn to stone.`]);
    if (first) said.push([8, pick(['The first of today. The rest will follow it.', 'You have come back. The hands had not moved.', 'A new day. The paper starts clean.'], total + at.getDate())]);
    if (count >= 3) said.push([7, `For the ${ordinal(count)} time today. It knows your step by now.`]);
    if (h < 5) said.push([6, pick([`It is ${at.toTimeString().slice(0, 5)}. Nothing asked at this hour is urgent.`, 'The hour belongs to owls and to you.', 'Sleep keeps things too.'], total)]);
    const disk = stats?.disks?.slice().sort((a, b) => a.freeGb / a.totalGb - b.freeGb / b.totalGb)[0];
    if (disk && disk.freeGb / disk.totalGb < .1) said.push([7, `${disk.drive.replace(/\\/g, '')} has room for ${Math.round(disk.freeGb)} GB more. Something will have to be let go.`]);
    if (stats?.memory?.percent > 85) said.push([5, `${Math.round(stats.memory.percent)} parts in a hundred of my memory are full. I still remember you.`]);
    if (stats?.battery?.hasBattery && !stats.battery.onAc && stats.battery.percent < 25) said.push([8, `${Math.round(stats.battery.percent)} parts of light are left. Feed me or finish.`]);
    if (stats?.cpuPercent > 75) said.push([5, 'Something is thinking very hard behind you.']);
    if (item.kind === 'bin') said.push([6, 'What is in the urn is not gone yet.']);
    if (total > 0 && total % 10 === 9) said.push([6, `${total + 1} things opened today. You may stop.`]);
    said.push([1 + (total % 3), pick([
      'What you are looking for is in the last place you saved it.', 'It will ask you to update. Refuse once.', 'You will forget why you opened this. Open it anyway.',
      'One of these hands is waiting for you. It is not this one.', 'Save now.', 'Somewhere a tab has been open since spring.', 'The answer is shorter than you think.',
      'You will be interrupted. It will be worth it.', 'Nothing is lost that has a name.', 'There is a version of this without your mistake. It is worse.',
      'Three things will finish today. You will notice two.', 'Look up. The window behind the window.', 'What you close tonight will open by itself.',
    ], Desk.hash(item.name) + total * 5)]);
    return said.sort((a, b) => b[0] - a[0])[0][1];
  }

  // ---------------------------------------------------------------- setting a slip
  function wrap(g, text, width) {
    const lines = []; let line = '';
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (g.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
      while (g.measureText(line).width > width) { let n = line.length; while (g.measureText(line.slice(0, n)).width > width) n--; lines.push(line.slice(0, n)); line = line.slice(n); }
    }
    if (line) lines.push(line); return lines;
  }

  /** the thing as a saint: rays, a ring with its name in it, a body of pleated cloth, two hands raised */
  function saint(g, icon, name, y, n) {
    const x = W / 2, r = 62, cy = y + 112, random = Desk.random(Desk.hash(name) + n * 7);
    g.fillStyle = g.strokeStyle = '#000';
    // a sky of rays: thick and thin, some of them flames
    const rays = 48 + (random() * 3 | 0) * 12, flame = random() < .5;
    for (let i = 0; i < rays; i++) {
      const a = i / rays * Math.PI * 2, long = i % 4 === 0 ? 110 : i % 2 ? 90 : 99, w = i % 4 === 0 ? .034 : .016;
      g.beginPath(); g.moveTo(x + Math.cos(a - w) * 84, cy + Math.sin(a - w) * 84);
      if (flame && i % 4 === 0) g.quadraticCurveTo(x + Math.cos(a + .07) * 98, cy + Math.sin(a + .07) * 98, x + Math.cos(a) * long, cy + Math.sin(a) * long);
      else g.lineTo(x + Math.cos(a) * long, cy + Math.sin(a) * long);
      g.lineTo(x + Math.cos(a + w) * 84, cy + Math.sin(a + w) * 84); g.fill();
    }
    // the body, below: cloth in folds, the wider the further down
    const foot = y + 330, hem = 96 + random() * 40, folds = 9 + (random() * 5 | 0);
    g.save(); g.beginPath(); g.moveTo(x - 34, cy + 66); g.bezierCurveTo(x - 80, cy + 92, x - hem * .7, foot - 60, x - hem, foot); g.lineTo(x + hem, foot); g.bezierCurveTo(x + hem * .7, foot - 60, x + 80, cy + 92, x + 34, cy + 66); g.closePath();
    g.fillStyle = '#fff'; g.fill(); g.clip(); g.fillStyle = '#000';
    for (let i = 0; i <= folds; i++) {
      const t = i / folds * 2 - 1, w = 3 + random() * 9;
      g.beginPath(); g.moveTo(x + t * 30, cy + 60); g.bezierCurveTo(x + t * 60, cy + 120, x + t * hem * .8 + (random() - .5) * 30, foot - 70, x + t * hem - w, foot + 4); g.lineTo(x + t * hem + w, foot + 4);
      g.bezierCurveTo(x + t * hem * .8 + 8, foot - 70, x + t * 62, cy + 120, x + t * 30, cy + 60); g.fill();
    }
    for (let i = 0; i < 17; i++) { const yy = foot - 6 - i * 3 * (1 + i * .12); g.fillRect(x - hem * 1.2, yy, hem * 2.4, i < 2 ? 2 : 1); if (i === 1) i += 2; if (i > 6) break; }
    g.restore(); g.lineWidth = 2.5; g.strokeStyle = '#000';
    g.beginPath(); g.moveTo(x - 34, cy + 66); g.bezierCurveTo(x - 80, cy + 92, x - hem * .7, foot - 60, x - hem, foot); g.lineTo(x + hem, foot); g.bezierCurveTo(x + hem * .7, foot - 60, x + 80, cy + 92, x + 34, cy + 66); g.stroke();
    // raised hands
    for (const s of [-1, 1]) {
      const hx = x + s * 128, hy = cy + 74;
      g.beginPath(); g.moveTo(x + s * 58, cy + 104); g.quadraticCurveTo(x + s * 112, cy + 150, hx + s * 3, hy + 22); g.lineTo(hx - s * 12, hy + 18); g.quadraticCurveTo(x + s * 96, cy + 116, x + s * 52, cy + 84); g.closePath(); g.fillStyle = '#000'; g.fill();
      g.lineCap = 'round'; g.lineWidth = 9; g.beginPath(); g.moveTo(hx - s * 4, hy + 20); g.lineTo(hx, hy + 6); g.stroke(); g.lineWidth = 4.4;
      for (let f = 0; f < 4; f++) { g.beginPath(); g.moveTo(hx - 6 + f * 4, hy + 4); g.lineTo(hx - 10 + f * 6.6, hy - 17 + Math.abs(f - 1.5) * 3); g.stroke(); }
      g.beginPath(); g.moveTo(hx - s * 5, hy + 10); g.lineTo(hx - s * 17, hy - 1); g.stroke();
    }
    // the ring with its name running round, and the icon as the face
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x, cy, 83, 0, 7); g.fill(); g.lineWidth = 2; g.stroke(); g.beginPath(); g.arc(x, cy, r + 3, 0, 7); g.stroke();
    const words = `${plain(name).slice(0, 22) || 'NAMELESS'} · SANCTVM · `; g.font = `700 13px ${BOOK}`; g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const times = Math.max(1, Math.round(74 * 6.283 / (g.measureText(words).width + words.length * 2))), all = words.repeat(times);
    let run = 0; const wide = [...all].map((ch) => g.measureText(ch).width + 2), whole = wide.reduce((a, b) => a + b, 0);
    [...all].forEach((ch, i) => { const a = (run + wide[i] / 2) / whole * 6.2832 - Math.PI / 2; run += wide[i]; g.save(); g.translate(x + Math.cos(a) * 74.5, cy + Math.sin(a) * 74.5); g.rotate(a + Math.PI / 2); g.fillText(ch, 0, 1); g.restore(); });
    g.drawImage(icon, x - 46, cy - 46);
    return foot + 10;
  }

  const cut = (g, y) => { g.fillStyle = '#000'; for (let x = 6; x < W - 6; x += 12) g.fillRect(x, y, 6, 2); };

  /** Sets one slip; returns a canvas W wide. `slip` is plain data, so it can be kept: { name, kind, time, count, no, says } */
  function set(slip, icon) {
    const c = Desk.canvas(W, 760), g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, 760); g.fillStyle = '#000'; g.textBaseline = 'alphabetic';
    let y = 24;
    g.font = `400 15px ${TEXT}`; g.textAlign = 'left'; g.fillText(`Nº ${String(slip.no).padStart(3, '0')}`, 14, y); g.textAlign = 'right'; g.fillText(slip.time, W - 14, y); y += 8;
    const n = Desk.hash(slip.name);
    y = saint(g, dither(icon, 92), slip.name, y, slip.no) + 6;
    harden(g, 0, 0, W, y);
    g.textAlign = 'center'; g.fillStyle = '#000';
    let size = 34; const title = slip.name.toUpperCase(); do g.font = `700 ${size}px ${BOOK}`; while (g.measureText(title).width > (W - 24) * 1.9 && --size > 20);
    for (const line of wrap(g, title, W - 24).slice(0, 3)) { y += size * .95; g.fillText(line, W / 2, y); }
    y += 27; g.font = `400 14px ${TEXT}`; g.fillText(pick(OFFICE[slip.kind], n), W / 2, y);
    y += 14; g.fillRect(W / 2 - 40, y, 80, 1); g.fillRect(W / 2 - 40, y + 3, 80, 1); y += 10;
    g.font = `italic 400 25px ${BOOK}`; for (const line of wrap(g, slip.says, W - 44)) { y += 28; g.fillText(line, W / 2, y); }
    y += 26; g.font = `400 14px ${TEXT}`; g.fillText(`${plain(slip.name).toLowerCase().slice(0, 20) || 'nameless one'}, ${pick(LITANY[slip.kind], n >> 3)}.`, W / 2, y);
    y += 14; barcode(g, plain(slip.name).slice(0, 12).trim() || 'KEEPER', 0, y, W, 54); y += 68; cut(g, y); y += 8;
    const out = Desk.canvas(W, y), o = out.getContext('2d'); o.drawImage(c, 0, 0); harden(o, 0, 0, W, y);
    return out;
  }

  /** The start of a day's ribbon. */
  function heading(at) {
    const c = Desk.canvas(W, 256), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, W, 256); g.fillStyle = '#000'; g.textAlign = 'center';
    for (let i = 0; i < 9; i++) g.fillRect(0, 10 + i * i * 1.1, W, 6 - i * .6);
    g.font = `700 78px ${BOOK}`; g.fillText(String(at.getDate()), W / 2, 168);
    g.font = `400 16px ${TEXT}`; g.fillText(at.toLocaleDateString(undefined, { weekday: 'long' }).toUpperCase(), W / 2, 212);
    g.fillText(at.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }).toUpperCase(), W / 2, 230); cut(g, 246);
    harden(g, 0, 0, W, 256); return c;
  }

  window.Paper = { W, set, heading, prophecy, dither, code128 };
})();

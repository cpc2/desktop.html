// The newsroom (second monitor): Wikipedia's picture of the day, a wall calendar, BBC World cuttings and a
// five-day market chart.
//
// Fetching goes through desktop.html's httpFetch (no CORS rules there) or, in a browser preview, Collage Studio's
// /api/proxy. Every draw* function returns a plain source canvas, drawn at `k` canvas px per board px at 1080p,
// which skin.js then prints, cuts and pins up with the paper engine.
(function () {
  'use strict';
  const bridge = window.desktop || null;
  const WIKI_UA = 'CutAndPaste/0.2 (desktop.html skin)';
  const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
  const INK = '#1b1a18', RED = '#c8261e', GREY = '#8b857a';

  // ------------------------------------------------------------------ network
  async function get(url, { binary = false, headers = {} } = {}) {
    if (bridge?.httpFetch) {
      const r = await bridge.httpFetch(url, { headers, asBase64: binary, timeoutMs: 20000, maxResponseBytes: 12e6 });
      if (!(r.status >= 200 && r.status < 300)) throw new Error(`HTTP ${r.status} for ${url}`);
      return binary ? `data:${(r.contentType || 'image/jpeg').split(';')[0]};base64,${r.bodyBase64}` : r.body;
    }
    const via = /^https?:$/.test(location.protocol) ? `/api/proxy?any=1&url=${encodeURIComponent(url)}` : url;
    const res = await fetch(via);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    if (!binary) return res.text();
    const blob = await res.blob();
    return new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(blob); });
  }

  const plain = (html) => new DOMParser().parseFromString(String(html || ''), 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
  const pad2 = (n) => String(n).padStart(2, '0');

  async function fetchPotd(date) {
    const y = date.getFullYear(), m = pad2(date.getMonth() + 1), d = pad2(date.getDate());
    const j = JSON.parse(await get(`https://en.wikipedia.org/api/rest_v1/feed/featured/${y}/${m}/${d}`, { headers: { 'User-Agent': WIKI_UA, Accept: 'application/json' } }));
    const im = j.image;
    const url = im?.thumbnail?.source || im?.image?.source;
    if (!url) return null;
    // "on this day", from the same feed: a few events, spread over the centuries
    const events = (j.onthisday || []).map((e) => ({ year: e.year, text: plain(e.text) })).filter((e) => e.year && e.text);
    const otd = events.length > 3 ? [events[0], events[Math.floor(events.length / 2)], events[events.length - 1]] : events;
    return {
      date: `${y}-${m}-${d}`, otd,
      title: plain(im.title).replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' '),
      desc: plain(im.description?.text),
      artist: plain(im.artist?.text),
      license: im.license?.type || '',
      page: im.file_page || `https://commons.wikimedia.org/wiki/${encodeURIComponent(im.title)}`,
      src: await get(url, { binary: true, headers: { 'User-Agent': WIKI_UA } }),
    };
  }

  async function fetchNews(count = 6) {
    const xml = await get('https://feeds.bbci.co.uk/news/world/rss.xml');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const items = [...doc.querySelectorAll('item')].slice(0, count);
    const out = [];
    for (const [i, it] of items.entries()) {
      const t = (sel) => it.querySelector(sel)?.textContent?.trim() || '';
      const thumb = it.getElementsByTagNameNS('*', 'thumbnail')[0]?.getAttribute('url');
      let img = null;
      if (thumb && i === 0) { try { img = await get(thumb.replace(/\/standard\/\d+\//, '/standard/640/'), { binary: true }); } catch {} }
      out.push({ title: plain(t('title')), desc: plain(t('description')), link: t('link'), time: Date.parse(t('pubDate')) || null, img });
    }
    return out;
  }

  async function fetchStock(symbol) {
    const j = JSON.parse(await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`, { headers: { 'User-Agent': BROWSER_UA } }));
    const r = j.chart?.result?.[0];
    if (!r?.timestamp) throw new Error('no chart data for ' + symbol);
    const q = r.indicators.quote[0];
    const days = r.timestamp.map((t, i) => ({ t: t * 1000, c: q.close[i] })).filter((p) => p.c != null);
    const last = r.meta.regularMarketPrice ?? days.at(-1).c;
    if (days.length) days.at(-1).c = last;
    const prev = days.length > 1 ? days.at(-2).c : r.meta.chartPreviousClose;
    return { symbol, currency: r.meta.currency, days, last, change: last - prev, pct: ((last - prev) / prev) * 100, at: r.meta.regularMarketTime * 1000 };
  }

  /** where the forecast is for when nobody said: the city this computer's time zone is named after */
  async function findPlace() {
    const [area, ...city] = Intl.DateTimeFormat().resolvedOptions().timeZone.split('/');
    const name = city.length && area !== 'Etc' ? city.at(-1).replace(/_/g, ' ') : 'London';
    const hit = JSON.parse(await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en&format=json`)).results?.[0];
    if (!hit) throw new Error('no coordinates for ' + name);
    return { place: hit.name, lat: hit.latitude, lon: hit.longitude };
  }

  /** Open-Meteo (free, no key): now, and today plus the next three days */
  async function fetchWeather(lat, lon) {
    const j = JSON.parse(await get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4`));
    if (!j.current || !j.daily) throw new Error('no forecast');
    return {
      now: { t: j.current.temperature_2m, code: j.current.weather_code },
      days: j.daily.time.map((date, i) => ({ date, code: j.daily.weather_code[i], max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i] })),
      at: Date.now(),
    };
  }
  // WMO weather codes -> words and a pictogram
  function wmo(code) {
    if (code === 0) return ['Clear', 'sun'];
    if (code === 1) return ['Mainly clear', 'sun'];
    if (code === 2) return ['Partly cloudy', 'part'];
    if (code === 3) return ['Overcast', 'cloud'];
    if (code === 45 || code === 48) return ['Fog', 'fog'];
    if (code >= 51 && code <= 57) return ['Drizzle', 'rain'];
    if (code >= 61 && code <= 67) return [code >= 65 ? 'Heavy rain' : 'Rain', 'rain'];
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['Snow', 'snow'];
    if (code >= 80 && code <= 82) return ['Showers', 'rain'];
    if (code >= 95) return ['Thunderstorms', 'storm'];
    return ['—', 'cloud'];
  }

  // ------------------------------------------------------------------ drawing helpers
  function canvas(w, h, k) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const ctx = c.getContext('2d');
    ctx.scale(k, k);
    return [c, ctx];
  }
  const scratch = document.createElement('canvas').getContext('2d');
  function wrap(text, font, maxW) {
    scratch.font = font;
    const lines = [];
    let line = [];
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const test = [...line, word].join(' ');
      if (line.length && scratch.measureText(test).width > maxW) { lines.push(line); line = [word]; } else line.push(word);
    }
    if (line.length) lines.push(line);
    return lines;
  }
  /** newspaper body copy: justified, last line ragged */
  function drawJustified(ctx, lines, x, y, w, lh, font) {
    ctx.font = font;
    const space = ctx.measureText(' ').width;
    lines.forEach((words, i) => {
      const widths = words.map((wd) => ctx.measureText(wd).width);
      const sum = widths.reduce((a, b) => a + b, 0);
      const gap = words.length > 1 ? (w - sum) / (words.length - 1) : 0;
      const justify = i < lines.length - 1 && gap < space * 3.2;
      let cx = x;
      words.forEach((wd, j) => { ctx.fillText(wd, cx, y + i * lh); cx += widths[j] + (justify ? gap : space); });
    });
  }
  /** a line that wobbles like it was drawn by hand */
  function handLine(ctx, pts, r, amp) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + (r() - 0.5) * amp, y + (r() - 0.5) * amp) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
  /** black-and-white newspaper halftone of a photo, cropped to cover w x h */
  function halftone(img, w, h, k, cell = 2.3) {
    const [c, ctx] = canvas(w, h, k);
    const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
    const g = document.createElement('canvas'); g.width = gw; g.height = gh;
    const gctx = g.getContext('2d', { willReadFrequently: true });
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const s = Math.max(gw / iw, gh / ih);
    gctx.drawImage(img, (gw - iw * s) / 2, (gh - ih * s) / 2, iw * s, ih * s);
    const d = gctx.getImageData(0, 0, gw, gh).data;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = INK;
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = (y * gw + x) * 4;
        const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        const dark = Math.pow(1 - lum, 0.9) * 1.05;
        if (dark < 0.03) continue;
        // a 45 degree screen: offset every other row
        const cx = (x + 0.5 + (y % 2) * 0.5) * cell, cy = (y + 0.5) * cell;
        ctx.beginPath(); ctx.arc(cx, cy, Math.min(cell * 0.74, Math.sqrt(dark) * cell * 0.62), 0, Math.PI * 2); ctx.fill();
      }
    }
    return c;
  }

  // ------------------------------------------------------------------ the wall calendar
  /** A spiral-bound month page, past days pencilled out and today ringed in red marker. */
  function drawCalendar(now, { w = 400, k = 2, locale } = {}) {
    const loc = locale || navigator.language || 'en-GB';
    let firstDay = 1;
    try { const L = new Intl.Locale(loc); firstDay = (L.getWeekInfo?.() || L.weekInfo)?.firstDay || 1; } catch {}
    const y = now.getFullYear(), mo = now.getMonth(), today = now.getDate();
    const first = new Date(y, mo, 1), daysIn = new Date(y, mo + 1, 0).getDate();
    const lead = (first.getDay() - (firstDay % 7) + 7) % 7;
    const rows = Math.ceil((lead + daysIn) / 7);
    const pad = 20, top = 16, headH = 118, wdH = 28, cw = (w - pad * 2) / 7, ch = cw * 1.04;
    const h = top + headH + wdH + rows * ch + pad * 0.9;
    const [c, ctx] = canvas(w, h, k);
    const r = rng(y * 400 + mo * 31 + today);

    // the page, with a notch for the hanger and punched holes for the wire
    ctx.fillStyle = '#fff'; ctx.fillRect(0, top, w, h - top);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath(); ctx.arc(w / 2, top, 13, 0, Math.PI); ctx.fill();
    const holes = [];
    for (let x = 16; x < w - 10; x += 11) if (Math.abs(x - w / 2) > 24) holes.push(x);
    for (const x of holes) { ctx.beginPath(); ctx.roundRect(x - 2.2, top + 6, 4.4, 6, 2); ctx.fill(); }
    ctx.globalCompositeOperation = 'source-over';

    // month and year
    const month = new Intl.DateTimeFormat(loc, { month: 'long' }).format(now);
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = RED; ctx.font = '400 54px "Abril Fatface"';
    ctx.fillText(month.charAt(0).toLocaleUpperCase(loc) + month.slice(1), pad, top + 76);
    ctx.fillStyle = INK; ctx.font = '600 26px "Bodoni Moda"'; ctx.textAlign = 'right';
    ctx.fillText(String(y), w - pad, top + 76);
    ctx.textAlign = 'left';
    ctx.fillRect(pad, top + 92, w - pad * 2, 2.2);
    ctx.fillRect(pad, top + 97, w - pad * 2, 0.8);

    // weekday initials
    const wd = (i) => new Date(2024, 0, 7 + ((firstDay + i) % 7)); // 7 Jan 2024 was a Sunday
    ctx.font = '700 12.5px "DM Sans"'; ctx.textAlign = 'center';
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = wd(i).getDay() === 0 ? RED : INK;
      ctx.fillText(new Intl.DateTimeFormat(loc, { weekday: 'narrow' }).format(wd(i)).toLocaleUpperCase(loc), pad + cw * (i + 0.5), top + headH + 4);
    }
    ctx.textAlign = 'left';

    // the grid
    const gy = top + headH + wdH - 12;
    ctx.strokeStyle = '#d8d1c2'; ctx.lineWidth = 1;
    for (let i = 0; i <= rows; i++) { ctx.beginPath(); ctx.moveTo(pad, gy + i * ch); ctx.lineTo(w - pad, gy + i * ch); ctx.stroke(); }
    for (let i = 1; i < 7; i++) { ctx.beginPath(); ctx.moveTo(pad + i * cw, gy); ctx.lineTo(pad + i * cw, gy + rows * ch); ctx.stroke(); }
    const cell = (n) => { const idx = lead + n - 1; return [pad + (idx % 7) * cw, gy + Math.floor(idx / 7) * ch]; };
    ctx.font = '600 23px "Bodoni Moda"'; ctx.textBaseline = 'top';
    for (let n = 1; n <= daysIn; n++) {
      const [x, yy] = cell(n);
      ctx.fillStyle = new Date(y, mo, n).getDay() === 0 ? RED : INK;
      ctx.fillText(String(n), x + 6, yy + 5);
    }
    // the neighbouring months, faint
    ctx.fillStyle = '#cfc8b9'; ctx.font = '600 17px "Bodoni Moda"';
    const prevDays = new Date(y, mo, 0).getDate();
    for (let i = 0; i < lead; i++) ctx.fillText(String(prevDays - lead + 1 + i), pad + i * cw + 6, gy + 5);
    for (let i = lead + daysIn, n = 1; i < rows * 7; i++, n++) ctx.fillText(String(n), pad + (i % 7) * cw + 6, gy + Math.floor(i / 7) * ch + 5);

    // pencil: every day that's gone is struck through
    ctx.lineCap = 'round';
    for (let n = 1; n < today; n++) {
      const [x, yy] = cell(n);
      ctx.strokeStyle = 'rgba(70,66,60,0.5)'; ctx.lineWidth = 1.5;
      // corner to corner, but low enough that the number stays readable
      const x0 = x + cw * (0.3 + r() * 0.05), y0 = yy + ch * (0.92 - r() * 0.04), x1 = x + cw * (0.92 - r() * 0.04), y1 = yy + ch * (0.3 + r() * 0.05);
      handLine(ctx, [[x0, y0], [(x0 + x1) / 2, (y0 + y1) / 2], [x1, y1]], r, 1.6);
      ctx.lineWidth = 0.8;
      handLine(ctx, [[x0 + 1, y0 + 0.5], [x1 + 0.5, y1 + 1]], r, 1);
    }
    // red marker: today, ringed a bit more than once round, like you would
    {
      const [x, yy] = cell(today);
      ctx.font = '600 23px "Bodoni Moda"';
      const nw = ctx.measureText(String(today)).width;
      const cx = x + 6 + nw / 2, cy = yy + 17, rx = Math.min(cw * 0.48, Math.max(nw / 2 + 10, 17)), ry = Math.min(ch * 0.4, 17.5);
      ctx.strokeStyle = 'rgba(205,30,24,0.86)'; ctx.lineWidth = 3.4;
      const a0 = -2.1 + r() * 0.6, turns = 1.18 + r() * 0.1, steps = 60;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, a = a0 + t * turns * Math.PI * 2;
        const rr = 1 + Math.sin(t * 9 + r()) * 0.03 + t * 0.1;
        const px = cx + Math.cos(a) * rx * rr, py = cy + Math.sin(a) * ry * rr;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.stroke();
    }

    // the wire: Wire-O loops through every hole, and the hanger in the middle
    ctx.lineCap = 'round';
    for (const x of holes) {
      ctx.strokeStyle = '#2f3034'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x - 1.3, top + 10); ctx.bezierCurveTo(x - 1.6, top - 6, x + 3.4, top - 6, x + 1.6, top + 10); ctx.stroke();
      ctx.strokeStyle = 'rgba(235,235,240,0.85)'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(x - 0.8, top + 4); ctx.bezierCurveTo(x - 0.9, top - 3.5, x + 1.6, top - 4.5, x + 1.8, top - 1); ctx.stroke();
    }
    ctx.strokeStyle = '#2f3034'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(w / 2 - 22, top + 2); ctx.lineTo(w / 2 - 6, top - 13); ctx.quadraticCurveTo(w / 2, top - 17, w / 2 + 6, top - 13); ctx.lineTo(w / 2 + 22, top + 2); ctx.stroke();
    return c;
  }

  /** ISO week number, for the calendar's hover card */
  function isoWeek(d) {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
    return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
  }

  // ------------------------------------------------------------------ news cuttings
  function ago(t, now) {
    if (!t) return '';
    const m = Math.round((now - t) / 60000), rtf = new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' });
    if (m < 60) return rtf.format(-Math.max(1, m), 'minute');
    if (m < 48 * 60) return rtf.format(-Math.round(m / 60), 'hour');
    return rtf.format(-Math.round(m / 1440), 'day');
  }

  /** One story clipped out of a broadsheet: kicker, headline, a halftone photo for the lead, justified copy. */
  function drawCutting(story, { w = 300, lead = false, img = null, k = 2, now = Date.now() } = {}) {
    const pad = lead ? 16 : 12, inner = w - pad * 2;
    const kickF = `700 ${lead ? 11 : 10}px "DM Sans"`;
    const headF = `${lead ? 800 : 700} ${lead ? 31 : 20}px "Playfair Display"`, headLH = lead ? 34 : 22.5;
    const bodyF = `${lead ? 15 : 13.5}px Georgia, "Times New Roman", serif`, bodyLH = lead ? 21 : 18.5;
    const head = wrap(story.title, headF, inner), body = wrap(story.desc, bodyF, inner);
    const photoH = lead && img ? Math.round(inner / 2.2) : 0;
    let h = pad + 14 + 10 + head.length * headLH + 8 + (photoH ? photoH + 12 : 0) + body.length * bodyLH + pad * 0.7;
    const [c, ctx] = canvas(w, h, k);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = INK; ctx.textBaseline = 'top';
    let y = pad;
    ctx.font = kickF;
    ctx.letterSpacing = '1.5px';
    ctx.fillText('WORLD', pad, y);
    const kw = ctx.measureText('WORLD ').width;
    ctx.fillStyle = GREY; ctx.letterSpacing = '0.5px';
    ctx.fillText(`·  ${ago(story.time, now).toUpperCase()}`, pad + kw, y);
    ctx.letterSpacing = '0px';
    y += 14;
    ctx.fillStyle = INK; ctx.fillRect(pad, y, inner, lead ? 1.6 : 1.1);
    y += 10;
    ctx.font = headF;
    head.forEach((ln, i) => ctx.fillText(ln.join(' '), pad, y + i * headLH));
    y += head.length * headLH + 8;
    if (photoH) { ctx.drawImage(halftone(img, inner, photoH, k), pad, y, inner, photoH); y += photoH + 12; }
    ctx.fillStyle = '#2b2925';
    drawJustified(ctx, body, pad, y, inner, bodyLH, bodyF);
    return c;
  }

  // ------------------------------------------------------------------ the market chart
  function drawStock(d, { name = d.symbol, w = 270, k = 2, now = Date.now() } = {}) {
    const pad = 12, inner = w - pad * 2, chartH = 112;
    const h = pad + 20 + 10 + 26 + 36 + 8 + chartH + 22 + 18 + pad * 0.5;
    const [c, ctx] = canvas(w, h, k);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    const num = (v, dp = 2) => v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
    let y = pad;
    // masthead bar
    ctx.fillStyle = INK; ctx.fillRect(pad, y, inner, 20);
    ctx.fillStyle = '#fff'; ctx.font = '800 11px "DM Sans"'; ctx.textBaseline = 'middle'; ctx.letterSpacing = '2px';
    ctx.fillText('MARKETS', pad + 8, y + 10.5);
    ctx.textAlign = 'right'; ctx.letterSpacing = '1px';
    ctx.fillText(new Date(d.at || now).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toUpperCase(), w - pad - 8, y + 10.5);
    ctx.textAlign = 'left'; ctx.letterSpacing = '0px';
    y += 30;
    ctx.fillStyle = INK; ctx.textBaseline = 'alphabetic';
    ctx.font = '800 23px "Bodoni Moda"'; ctx.fillText(name, pad, y + 20); // lining figures (Playfair's are old-style)
    y += 26;
    ctx.font = '700 30px "Bodoni Moda"'; ctx.fillText(num(d.last), pad, y + 28);
    const up = d.change >= 0;
    ctx.font = '700 12.5px "DM Sans"'; ctx.textAlign = 'right';
    ctx.fillText(`${up ? '▲' : '▼'} ${num(Math.abs(d.change))}`, w - pad, y + 13);
    ctx.fillText(`${up ? '+' : '−'}${num(Math.abs(d.pct))}%`, w - pad, y + 29);
    ctx.textAlign = 'left';
    y += 44;

    // the chart: dotted rules, a hatched area under the line, the five closes
    const vals = d.days.map((p) => p.c);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const span = (hi - lo) || hi * 0.01; lo -= span * 0.18; hi += span * 0.18;
    const labW = 40, cx0 = pad + 4, cx1 = w - pad - labW, cy0 = y + 4, cy1 = y + chartH;
    const X = (i) => cx0 + (vals.length > 1 ? (i / (vals.length - 1)) * (cx1 - cx0) : (cx1 - cx0) / 2);
    const Y = (v) => cy1 - ((v - lo) / (hi - lo)) * (cy1 - cy0);
    ctx.strokeStyle = '#9a948a'; ctx.lineWidth = 0.8; ctx.setLineDash([1.5, 2.5]);
    ctx.font = '500 9.5px "DM Sans"'; ctx.fillStyle = GREY; ctx.textBaseline = 'middle';
    for (let i = 0; i <= 3; i++) {
      const v = lo + ((hi - lo) * i) / 3, yy = Y(v);
      ctx.beginPath(); ctx.moveTo(cx0, yy); ctx.lineTo(cx1 + 4, yy); ctx.stroke();
      ctx.fillText(num(v, 0), cx1 + 8, yy);
    }
    ctx.setLineDash([]);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(X(0), cy1);
    vals.forEach((v, i) => ctx.lineTo(X(i), Y(v)));
    ctx.lineTo(X(vals.length - 1), cy1); ctx.closePath(); ctx.clip();
    ctx.strokeStyle = 'rgba(27,26,24,0.45)'; ctx.lineWidth = 0.8;
    for (let x = cx0 - chartH; x < cx1; x += 4) { ctx.beginPath(); ctx.moveTo(x, cy1); ctx.lineTo(x + chartH, cy1 - chartH); ctx.stroke(); }
    ctx.restore();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.lineJoin = 'round';
    ctx.beginPath(); vals.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)))); ctx.stroke();
    ctx.fillStyle = INK;
    vals.forEach((v, i) => { ctx.beginPath(); ctx.arc(X(i), Y(v), i === vals.length - 1 ? 3.6 : 2.2, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillRect(cx0, cy1, cx1 - cx0, 1.2);
    // day labels
    ctx.font = '700 10px "DM Sans"'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = INK;
    d.days.forEach((p, i) => ctx.fillText(new Date(p.t).toLocaleDateString('en-GB', { weekday: 'short' }).toUpperCase(), X(i), cy1 + 6));
    ctx.textAlign = 'left';
    ctx.font = 'italic 10.5px Georgia, serif'; ctx.fillStyle = GREY;
    ctx.fillText('Five-day close · Yahoo Finance', pad, cy1 + 24);
    return c;
  }

  // ------------------------------------------------------------------ the weather box
  /** a newspaper weather pictogram, in ink, centred on x,y, s across */
  function icon(ctx, kind, x, y, s) {
    ctx.save();
    ctx.translate(x, y); ctx.strokeStyle = ctx.fillStyle = INK; ctx.lineCap = 'round'; ctx.lineWidth = s * 0.06;
    const sun = (cx, cy, r) => {
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r * 1.4, cy + Math.sin(a) * r * 1.4); ctx.lineTo(cx + Math.cos(a) * r * 1.9, cy + Math.sin(a) * r * 1.9); ctx.stroke(); }
    };
    const cloud = (cx, cy, w, fill = '#fff') => {
      ctx.beginPath();
      ctx.arc(cx - w * 0.22, cy + w * 0.05, w * 0.2, Math.PI * 0.5, Math.PI * 1.5);
      ctx.arc(cx, cy - w * 0.08, w * 0.27, Math.PI, Math.PI * 2);
      ctx.arc(cx + w * 0.26, cy + w * 0.06, w * 0.19, Math.PI * 1.5, Math.PI * 0.5);
      ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.stroke(); ctx.fillStyle = INK;
    };
    if (kind === 'sun') sun(0, 0, s * 0.2);
    else if (kind === 'part') { sun(-s * 0.15, -s * 0.12, s * 0.15); cloud(s * 0.08, s * 0.1, s * 0.62); }
    else if (kind === 'fog') { cloud(0, -s * 0.1, s * 0.66); for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-s * 0.32, s * (0.18 + i * 0.1)); ctx.lineTo(s * 0.32, s * (0.18 + i * 0.1)); ctx.stroke(); } }
    else {
      cloud(0, -s * 0.12, s * 0.7);
      if (kind === 'rain') for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * s * 0.18, s * 0.18); ctx.lineTo(i * s * 0.18 - s * 0.06, s * 0.36); ctx.stroke(); }
      if (kind === 'snow') for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(i * s * 0.18, s * 0.27, s * 0.04, 0, Math.PI * 2); ctx.fill(); }
      if (kind === 'storm') { ctx.beginPath(); ctx.moveTo(s * 0.04, s * 0.1); ctx.lineTo(-s * 0.08, s * 0.28); ctx.lineTo(s * 0.04, s * 0.28); ctx.lineTo(-s * 0.06, s * 0.45); ctx.stroke(); }
    }
    ctx.restore();
  }
  function drawWeather(d, { place, w = 250, k = 2 } = {}) {
    const pad = 12, inner = w - pad * 2, dayW = inner / 3;
    const h = pad + 20 + 12 + 70 + 22 + 10 + 74 + pad * 0.6;
    const [c, ctx] = canvas(w, h, k);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    let y = pad;
    ctx.fillStyle = INK; ctx.fillRect(pad, y, inner, 20);
    ctx.fillStyle = '#fff'; ctx.font = '800 11px "DM Sans"'; ctx.textBaseline = 'middle'; ctx.letterSpacing = '2px';
    ctx.fillText('WEATHER', pad + 8, y + 10.5);
    ctx.textAlign = 'right'; ctx.letterSpacing = '1px'; ctx.fillText(place.toUpperCase(), w - pad - 8, y + 10.5);
    ctx.textAlign = 'left'; ctx.letterSpacing = '0px';
    y += 32;
    // now: a big pictogram and the temperature
    const [words, kind] = wmo(d.now.code), today = d.days[0];
    icon(ctx, kind, pad + 34, y + 32, 64);
    ctx.fillStyle = INK; ctx.textBaseline = 'alphabetic';
    ctx.font = '700 44px "Bodoni Moda"'; ctx.fillText(`${Math.round(d.now.t)}°`, pad + 78, y + 44);
    ctx.font = 'italic 13px Georgia, serif'; ctx.fillText(words, pad + 80, y + 64);
    y += 70;
    ctx.font = '700 11px "DM Sans"'; ctx.fillStyle = GREY;
    if (today) ctx.fillText(`TODAY  ${Math.round(today.max)}° / ${Math.round(today.min)}°`, pad, y + 12);
    y += 22;
    ctx.fillStyle = INK; ctx.fillRect(pad, y, inner, 1.1);
    y += 10;
    // the next three days
    ctx.textAlign = 'center';
    d.days.slice(1, 4).forEach((day, i) => {
      const cx = pad + dayW * (i + 0.5);
      ctx.font = '700 10px "DM Sans"'; ctx.fillStyle = INK; ctx.textBaseline = 'top';
      ctx.fillText(new Date(day.date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short' }).toUpperCase(), cx, y);
      icon(ctx, wmo(day.code)[1], cx, y + 36, 34);
      ctx.font = '600 12px "Bodoni Moda"'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(`${Math.round(day.max)}° ${Math.round(day.min)}°`, cx, y + 72);
      if (i) { ctx.fillStyle = '#c9c3b8'; ctx.fillRect(pad + dayW * i, y + 2, 0.8, 66); ctx.fillStyle = INK; }
    });
    ctx.textAlign = 'left';
    return c;
  }

  // ------------------------------------------------------------------ on this day
  function drawOnThisDay(events, { w = 440, k = 2, now = new Date() } = {}) {
    const pad = 14, inner = w - pad * 2, yearW = 46;
    const bodyF = '13.5px Georgia, "Times New Roman", serif', lh = 18;
    const blocks = events.map((e) => ({ year: String(e.year), lines: wrap(e.text, bodyF, inner - yearW) }));
    const h = pad + 16 + 10 + blocks.reduce((s, b) => s + Math.max(1, b.lines.length) * lh + 8, 0) + pad * 0.5;
    const [c, ctx] = canvas(w, h, k);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.textBaseline = 'top'; ctx.fillStyle = INK;
    let y = pad;
    ctx.font = '700 11px "DM Sans"'; ctx.letterSpacing = '1.5px';
    ctx.fillText('ON THIS DAY', pad, y);
    const kw = ctx.measureText('ON THIS DAY ').width;
    ctx.fillStyle = GREY; ctx.letterSpacing = '0.5px';
    ctx.fillText(`·  ${now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }).toUpperCase()}`, pad + kw, y);
    ctx.letterSpacing = '0px';
    y += 16;
    ctx.fillStyle = INK; ctx.fillRect(pad, y, inner, 1.4);
    y += 10;
    for (const b of blocks) {
      ctx.font = '700 15px "Bodoni Moda"'; ctx.fillStyle = INK;
      ctx.fillText(b.year, pad, y);
      ctx.fillStyle = '#2b2925';
      drawJustified(ctx, b.lines, pad + yearW, y + 1, inner - yearW, lh, bodyF);
      y += Math.max(1, b.lines.length) * lh + 8;
    }
    return c;
  }

  async function fontsReady() {
    await Promise.all(['400 54px "Abril Fatface"', '600 26px "Bodoni Moda"', '700 30px "Bodoni Moda"', '800 23px "Bodoni Moda"', '700 12px "DM Sans"', '800 12px "DM Sans"', '500 12px "DM Sans"',
      '800 31px "Playfair Display"', '700 20px "Playfair Display"'].map((f) => document.fonts.load(f).catch(() => {})));
  }

  window.Newsroom = { get, fetchPotd, fetchNews, fetchStock, fetchWeather, findPlace, drawCalendar, drawCutting, drawStock, drawWeather, drawOnThisDay, isoWeek, fontsReady };
})();

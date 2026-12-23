// What the dog brings in from outside: the forecast, the headlines, Wikipedia's day and one market. Everything it
// fetched is kept, so the line is never empty after a restart. Opened in a browser it makes all of it up.
(function () {
  'use strict';
  const bridge = Desk.bridge, ME = 'TheLongDog/1.1 (desktop.html skin)', BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
  async function get(url, { binary = false, agent } = {}) {
    const r = await bridge.httpFetch(url, { headers: agent ? { 'User-Agent': agent } : {}, asBase64: binary, timeoutMs: 20000, maxResponseBytes: 12e6 }); if (!(r.status >= 200 && r.status < 300)) throw new Error(`HTTP ${r.status} from ${new URL(url).host}`);
    return binary ? `data:${(r.contentType || 'image/jpeg').split(';')[0]};base64,${r.bodyBase64}` : r.body;
  }
  const plain = (html) => new DOMParser().parseFromString(String(html || ''), 'text/html').body.textContent.replace(/\s+/g, ' ').trim(), two = (n) => String(n).padStart(2, '0');

  async function find(name) {
    if (!bridge) return { place: name, lat: 1, lon: 1 }; const hit = JSON.parse(await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en&format=json`)).results?.[0];
    return hit ? { place: hit.name, lat: hit.latitude, lon: hit.longitude } : null;
  }
  /** Until somebody says where it is, it goes by the city this PC's time zone is named after. */
  async function guess() { const [area, ...city] = Intl.DateTimeFormat().resolvedOptions().timeZone.split('/'); return (await find(city.length && area !== 'Etc' ? city.at(-1).replace(/_/g, ' ') : 'London')) || find('London'); }

  const SOURCES = {
    async weather({ lat, lon }) {
      const j = JSON.parse(await get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4`));
      return { t: j.current.temperature_2m, code: j.current.weather_code, day: j.current.is_day, days: j.daily.time.map((date, i) => ({ date, code: j.daily.weather_code[i], max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i] })) };
    },
    async news() { const doc = new DOMParser().parseFromString(await get('https://feeds.bbci.co.uk/news/world/rss.xml'), 'application/xml'); return [...doc.querySelectorAll('item')].slice(0, 6).map((i) => ({ title: plain(i.querySelector('title')?.textContent), link: i.querySelector('link')?.textContent?.trim() || '' })).filter((n) => n.title && /^https:/.test(n.link)); },
    async day() {
      const d = new Date(), j = JSON.parse(await get(`https://en.wikipedia.org/api/rest_v1/feed/featured/${d.getFullYear()}/${two(d.getMonth() + 1)}/${two(d.getDate())}`, { agent: ME })), im = j.image, url = im?.thumbnail?.source || im?.image?.source;
      const past = (j.onthisday || []).map((e) => ({ year: e.year, text: plain(e.text), link: e.pages?.[0]?.content_urls?.desktop?.page || '' })).filter((e) => e.year && e.text && e.text.length < 130);
      return { date: d.toDateString(), past: past.length ? past[Math.floor(past.length / 2)] : null, title: plain(im?.title).replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' '), text: plain(im?.description?.text), page: im?.file_page || '', src: url ? await get(url, { binary: true, agent: ME }) : null };
    },
    async market({ symbol }) {
      const j = JSON.parse(await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1mo&interval=1d`, { agent: BROWSER })), r = j.chart?.result?.[0]; if (!r?.timestamp) throw new Error('no such symbol'); const c = r.indicators.quote[0].close.filter((v) => v != null); c[c.length - 1] = r.meta.regularMarketPrice ?? c.at(-1);
      return { symbol, name: r.meta.shortName || symbol, close: c, last: c.at(-1), pct: (c.at(-1) / c.at(-2) - 1) * 100 };
    },
  };
  const EVERY = { weather: 30, news: 45, day: 360, market: 20 }; // minutes

  function pretend(what) {
    const r = Desk.random(5), now = Desk.now(), on = (n) => new Date(now.getTime() + n * 864e5).toISOString().slice(0, 10);
    if (what === 'weather') { const code = +(Desk.query.get('sky') ?? 61); return { t: code > 70 && code < 78 ? -3 : 14.2, code, day: 1, days: [[0, 61, 15, 9], [1, 3, 17, 8], [2, 0, 21, 12], [3, 95, 16, 10]].map(([n, c, max, min]) => ({ date: on(n), code: c, max, min })) }; }
    if (what === 'news') return ['Lighthouse keeper finds lost umbrella after eleven years', 'Village bakery runs out of everything but opinions', 'Tram arrives early, nobody knows what to do'].map((title, i) => ({ title, link: `https://example.com/${i}` }));
    if (what === 'market') { let v = 100; const close = Array.from({ length: 22 }, () => (v *= 1 + (r() - .44) * .03)); return { symbol: 'BONE', name: 'Bones, various', close, last: close.at(-1), pct: (close.at(-1) / close.at(-2) - 1) * 100 }; }
    const c = Desk.canvas(480, 330), g = c.getContext('2d'); for (const [color, y] of [['#8fd3e8', 0], ['#ffd98a', 120], ['#ff8a1f', 175], ['#3458c9', 205]]) { g.fillStyle = color; g.fillRect(0, y, 480, 330); } g.fillStyle = '#ffc62b'; g.beginPath(); g.arc(330, 170, 46, 0, 7); g.fill(); g.fillStyle = '#1b2450'; g.beginPath(); g.moveTo(0, 330); g.lineTo(0, 190); g.lineTo(90, 110); g.lineTo(170, 215); g.lineTo(240, 170); g.lineTo(330, 260); g.lineTo(480, 230); g.lineTo(480, 330); g.fill(); g.fillStyle = '#fff2d8'; for (let i = 0; i < 9; i++) g.fillRect(300 + i % 3 * 8, 225 + i * 11, 60 - i * 3, 3);
    return { date: now.toDateString(), past: { year: 1888, text: 'A dog in Kent is awarded a medal and buries it the same day.', link: 'https://example.com/' }, title: 'Evening on the lake', page: 'https://example.com/', src: c.toDataURL() };
  }

  /** What there is, from the last time if need be; `changed(what)` when there is something newer. */
  async function start(asking, changed) {
    const have = {}, at = {}, busy = new Set();
    for (const what in EVERY) { if (!bridge) { have[what] = pretend(what); continue; } const kept = await Desk.store.get(`fetched:${what}`, null); if (kept) { have[what] = kept.data; at[what] = kept.at; } }
    async function go(what, now = false) {
      if (!bridge || busy.has(what)) return; const q = await asking(what); if (!q) return; const old = what === 'day' && have.day?.date !== new Date().toDateString(); if (!now && !old && Date.now() - (at[what] || 0) < EVERY[what] * 6e4) return; busy.add(what);
      try { have[what] = await SOURCES[what](q); at[what] = Date.now(); await Desk.store.set(`fetched:${what}`, { at: at[what], data: have[what] }); changed(what); }
      catch (e) { console.warn(`Nothing new about ${what}:`, e.message); at[what] = Date.now() - (EVERY[what] - 5) * 6e4; if (now) throw e; } finally { busy.delete(what); } // and again in five minutes
    }
    return { have, go, all: () => { for (const what in EVERY) go(what); } };
  }
  const sky = (code) => code <= 1 ? 'sun' : code === 2 ? 'part' : code === 3 ? 'cloud' : code < 50 ? 'fog' : code >= 95 ? 'storm' : (code >= 71 && code <= 77) || code === 85 || code === 86 ? 'snow' : 'rain';
  window.Fetch = { start, find, guess, sky };
})();

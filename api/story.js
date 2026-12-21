// Recap story images (1080×1920, for Instagram stories): /api/story?y=2026&c=favs
// One image per recap card, drawn from the same numbers as the on-site Recap.
// Like /api/og, everything comes from the data; the query only picks the year and card.
import { ImageResponse } from '@vercel/og';
import { loadData, recapStats, artistImage, venueImage } from './_lib/la-share.js';
import { logoSrc, getFonts, inline, h, img } from './_lib/og-kit.js';
import { THEMES, themeFor } from '../js/live-archive/themes.js';

export const config = { maxDuration: 30 };

const W = 1080, H = 1920, PAD = 88;
export const STORY_CARDS = ['intro', 'months', 'venue', 'map', 'fresh', 'friends', 'night', 'favs', 'years', 'end'];

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const theme = name => THEMES.find(t => t.name === name);
const cityName = c => String(c || '').replace(/,\s*[A-Z]{2}$/, '');
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
// Shrink long names so they fit the line box (Inter 800 uppercase is ~0.62em per character)
const fit = (text, max, box, lines = 2) => Math.max(48, Math.min(max, Math.floor((box * lines) / (Math.max(String(text).length, 4) * 0.66))));

// ── Building blocks ────────────────────────────

const kicker = (t, style = {}) => h('div', { fontSize: 32, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase', ...style }, t);
const sub = (t, style = {}) => h('div', { fontSize: 40, fontWeight: 500, lineHeight: 1.2, ...style }, t);
const head = (t, size = 96, style = {}) => h('div', { fontSize: size, fontWeight: 800, lineHeight: 0.95, letterSpacing: -2, textTransform: 'uppercase', ...style }, t);

// A photo the way the site shows it: greyscale, multiplied into the theme colour
function photo(src, t, w, hgt, style = {}) {
  return h('div', { width: w, height: hgt, background: t.bg, overflow: 'hidden', flexShrink: 0, ...style },
    src ? img(src, { width: w, height: hgt, objectFit: 'cover', objectPosition: 'center 25%', filter: 'grayscale(1) contrast(1.15)', mixBlendMode: 'multiply', opacity: t.photo }) : null);
}

function frame(t, body, { year, dark = false } = {}) {
  const fg = dark ? '#fff' : t.fg;
  return h('div', { width: W, height: H, background: dark ? '#000' : t.bg, color: fg, fontFamily: 'Inter', position: 'relative', flexDirection: 'column' },
    body,
    // Header and footer sit inside Instagram's safe area
    h('div', { position: 'absolute', top: 132, left: PAD, right: PAD, alignItems: 'center', justifyContent: 'space-between' },
      h('div', { alignItems: 'center' },
        img(logoSrc(fg), { width: 52, height: 52 }),
        h('div', { marginLeft: 18, fontSize: 26, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase' }, 'Live Archive')),
      h('div', { fontSize: 26, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase' }, `${year} Recap`)),
    h('div', { position: 'absolute', bottom: 150, left: PAD, right: PAD, fontSize: 26, fontWeight: 500, letterSpacing: 1, opacity: 0.85 }, 'davidmccrindle.com/live-archive'));
}

// Body that starts below the header and stops above the footer
const column = (style, ...kids) => h('div', { position: 'absolute', top: 260, left: PAD, right: PAD, bottom: 230, flexDirection: 'column', ...style }, ...kids);

const pics = (urls, width) => Promise.all(urls.map(u => inline(u, width)));

// ── Cards ──────────────────────────────────────

const CARDS = {
  async intro(st, d) {
    const t = theme('lime');
    const names = st.faces.filter(n => artistImage(d, n)).slice(0, 8);
    const ph = await pics(names.map(n => artistImage(d, n)), 400);
    const size = Math.floor((W - PAD * 2 - 3 * 14) / 4);
    const tile = i => photo(ph[i], themeFor(names[i]), size, size, { marginLeft: i % 4 ? 14 : 0, marginTop: i % 2 ? size * 0.18 : 0 });
    return frame(t, column({},
      kicker('David’s year in shows'),
      h('div', { fontSize: 330, fontWeight: 800, letterSpacing: -16, lineHeight: 0.82, marginTop: 30, marginLeft: -12 }, String(st.year)),
      kicker('Recap', { fontSize: 60, letterSpacing: 10, marginTop: 18 }),
      h('div', { marginTop: 70, alignItems: 'flex-end' },
        h('div', { fontSize: 150, fontWeight: 800, lineHeight: 0.85, letterSpacing: -4 }, String(st.shows.length)),
        h('div', { fontSize: 52, fontWeight: 800, marginLeft: 18, textTransform: 'uppercase', marginBottom: 8 }, st.shows.length === 1 ? 'show' : 'shows')),
      sub(`${plural(st.acts, 'act')} on stage · ${plural(st.venues.length, 'venue')}`, { marginTop: 14 }),
      names.length ? h('div', { flexDirection: 'column', marginTop: 'auto' },
        h('div', {}, [0, 1, 2, 3].filter(i => i < names.length).map(tile)),
        names.length > 4 ? h('div', { marginTop: 14 }, [4, 5, 6, 7].filter(i => i < names.length).map(tile)) : null) : null,
    ), { year: st.year });
  },

  async months(st, d) {
    const t = theme('electric');
    const max = Math.max(...st.months.map(m => m.length), 1);
    const chartH = 560, colW = (W - PAD * 2) / 12;
    const dot = Math.min(52, colW - 18, Math.floor(chartH / (max * 1.35)));
    const gap = Math.max(4, Math.floor(dot * 0.3));
    const top = st.months[st.busiest].filter((s, i, arr) => arr.findIndex(x => x.artist === s.artist) === i).slice(0, 4);
    const ph = await pics(top.map(s => artistImage(d, s.artist)), 300);
    const fsz = 190;
    return frame(t, column({},
      kicker('David’s year in months'),
      h('div', { height: chartH + 60, marginTop: 40, alignItems: 'flex-end' },
        st.months.map((m, i) => h('div', { width: colW, flexDirection: 'column', alignItems: 'center' },
          h('div', { flexDirection: 'column-reverse', alignItems: 'center' },
            m.map((_, j) => h('div', { width: dot, height: dot, borderRadius: dot, background: i === st.busiest ? t.fg : 'rgba(255,255,255,0.55)', marginBottom: j ? gap : 0 }))),
          h('div', { marginTop: 18, fontSize: 22, fontWeight: 800, opacity: i === st.busiest ? 1 : 0.75 }, MON[i])))),
      head(`${MONTH[st.busiest]} was David’s busiest month`, 88, { marginTop: 56 }),
      sub(`${plural(st.months[st.busiest].length, 'show')}${st.months.filter(m => !m.length).length ? ` · ${plural(st.months.filter(m => !m.length).length, 'quiet month')}` : ''}`, { marginTop: 18 }),
      h('div', { marginTop: 'auto' }, top.map((s, i) => h('div', { flexDirection: 'column', width: fsz, marginLeft: i ? 26 : 0 },
        photo(ph[i], themeFor(s.artist), fsz, fsz),
        h('div', { marginTop: 10, fontSize: 22, fontWeight: 800, textTransform: 'uppercase', lineHeight: 1.05, maxHeight: 48, overflow: 'hidden' }, s.artist)))),
    ), { year: st.year });
  },

  async venue(st, d) {
    const tv = st.venues[0];
    if (!tv) return null;
    const t = themeFor(tv.v.name);
    const [ph] = await pics([venueImage(d, tv.v) || artistImage(d, tv.v.shows[0].artist)], 1100);
    const allTime = tv.v.shows.length;
    const since = tv.v.shows.at(-1).date.slice(0, 4);
    return frame(t, h('div', { flexDirection: 'column', width: W, height: H },
      photo(ph, t, W, 980),
      h('div', { flexDirection: 'column', padding: `56px ${PAD}px 0` },
        kicker('David’s #1 venue'),
        head(tv.v.name, fit(tv.v.name, 120, W - PAD * 2), { marginTop: 18 }),
        h('div', { fontSize: 110, fontWeight: 800, marginTop: 26, lineHeight: 0.9, letterSpacing: -3 }, `${tv.n} ${tv.n === 1 ? 'night' : 'nights'}`),
        sub(allTime > tv.n ? `${allTime} all-time, since ${since}` : 'All of them this year', { marginTop: 16 }))),
    { year: st.year });
  },

  async map(st) {
    const located = st.shows.filter(s => s.lat && s.lng);
    if (!located.length) return null;
    const t = theme('plum');
    const [topCity, topN] = st.cities[0] || ['', 0];
    const box = { w: W - PAD * 2, h: 720 };
    const { svg, labels } = routeSvg(located, st, box);
    return frame(t, column({},
      kicker('On the map'),
      topCity ? head(`${topN} in ${topCity}`, fit(`${topN} in ${topCity}`, 110, W - PAD * 2), { marginTop: 18 }) : null,
      sub(`${plural(st.cities.length, 'city', 'cities')} · ${plural(st.countries.size, 'country', 'countries')}`, { marginTop: 16 }),
      h('div', { position: 'relative', width: box.w, height: box.h, marginTop: 50 },
        img(svg, { position: 'absolute', left: 0, top: 0, width: box.w, height: box.h }),
        labels.map(l => h('div', { position: 'absolute', top: l.y + 30, left: Math.max(0, Math.min(box.w - 300, l.x - 150)), width: 300, justifyContent: 'center', fontSize: 24, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase' }, l.name))),
      st.far ? h('div', { flexDirection: 'column', marginTop: 'auto' },
        kicker(`Furthest from ${st.home?.name === 'Minneapolis' ? 'home' : st.home?.name}`, { fontSize: 26 }),
        h('div', { fontSize: 50, fontWeight: 800, lineHeight: 1.1, marginTop: 10 }, `${Math.round(st.far.d).toLocaleString('en-US')} miles to ${st.far.s.artist} in ${cityName(st.far.s.city)}`)) : null,
    ), { year: st.year });
  },

  async fresh(st, d) {
    if (!st.fresh.length) return null;
    const t = theme('pink');
    const names = st.fresh.filter(n => artistImage(d, n)).slice(0, 8);
    const ph = await pics(names.map(n => artistImage(d, n)), 300);
    const size = Math.floor((W - PAD * 2 - 3 * 14) / 4);
    const list = st.fresh.slice(0, 24).join(' · ') + (st.fresh.length > 24 ? ' …' : '');
    return frame(t, column({},
      kicker('First-timers'),
      h('div', { fontSize: 340, fontWeight: 800, lineHeight: 0.82, letterSpacing: -14, marginTop: 30, marginLeft: -10 }, String(st.fresh.length)),
      head(`${st.fresh.length === 1 ? 'artist' : 'artists'} David had never seen before`, 70, { marginTop: 26, letterSpacing: -1 }),
      names.length ? h('div', { flexWrap: 'wrap', marginTop: 54 }, names.map((n, i) => photo(ph[i], themeFor(n), size, size, { marginLeft: i % 4 ? 14 : 0, marginTop: i >= 4 ? 14 : 0 }))) : null,
      h('div', { marginTop: 40, fontSize: 28, fontWeight: 800, lineHeight: 1.3, textTransform: 'uppercase', maxHeight: 220, overflow: 'hidden' }, list),
    ), { year: st.year });
  },

  async friends(st, d) {
    const top = st.friends[0];
    if (!top) return null;
    const t = themeFor(top.name);
    const [ph] = await pics([artistImage(d, top.name)], 1100);
    const rest = st.friends.slice(1, 4);
    return frame(t, h('div', { flexDirection: 'column', width: W, height: H },
      photo(ph, t, W, 900),
      h('div', { flexDirection: 'column', padding: `52px ${PAD}px 0` },
        kicker('Old friends'),
        h('div', { fontSize: 120, fontWeight: 800, lineHeight: 0.9, letterSpacing: -3, marginTop: 18 }, `David’s ${ordinal(top.upTo)}`),
        head(`${top.name} show`, fit(`${top.name} show`, 96, W - PAD * 2), { marginTop: 14 }),
        sub(`${top.thisYear > 1 ? `${top.thisYear} this year · ` : ''}first seen ${top.since}`, { marginTop: 16 }),
        rest.length ? h('div', { flexDirection: 'column', marginTop: 34 }, rest.map(f => h('div', { justifyContent: 'space-between', fontSize: 30, fontWeight: 800, textTransform: 'uppercase', padding: '12px 0', borderTop: `2px solid ${t.fg}` },
          h('div', {}, f.name), h('div', { fontWeight: 500, textTransform: 'none' }, `${ordinal(f.upTo)} time`)))) : null)),
    { year: st.year });
  },

  async night(st) {
    const t = theme('orange');
    const dmax = Math.max(...st.days, 1);
    const order = [1, 2, 3, 4, 5, 6, 0];
    const barW = W - PAD * 2 - 120 - 80;
    return frame(t, column({},
      kicker('Gig night'),
      head(`${DAYS[st.topDay]} is gig night`, 120, { marginTop: 20 }),
      h('div', { flexDirection: 'column', marginTop: 80 }, order.map(dn => h('div', { alignItems: 'center', marginTop: 22 },
        h('div', { width: 120, fontSize: 34, fontWeight: 800, textTransform: 'uppercase' }, DAYS[dn].slice(0, 3)),
        h('div', { width: barW, height: 74, alignItems: 'center' },
          h('div', { width: Math.max(10, Math.round(barW * st.days[dn] / dmax)), height: 74, background: dn === st.topDay ? t.fg : 'rgba(28,7,0,0.35)' })),
        h('div', { width: 80, justifyContent: 'flex-end', fontSize: 34, fontWeight: 800 }, String(st.days[dn]))))),
      sub(`${st.days[st.topDay]} of ${st.shows.length} shows`, { marginTop: 50 }),
    ), { year: st.year });
  },

  async favs(st, d) {
    const top = st.favs.slice(0, 3);
    if (!top.length) return null;
    const ph = await pics(top.map(s => artistImage(d, s.artist)), 700);
    const colTop = 300, colH = H - colTop, gap = 6;
    const colW = Math.floor((W - gap * (top.length - 1)) / top.length);
    const cols = top.map((s, i) => {
      const t = themeFor(s.artist);
      const dt = new Date(`${s.date}T12:00:00`);
      const rank = ordinal(s.favRank);
      return h('div', { position: 'relative', width: colW, height: colH, marginLeft: i ? gap : 0, background: t.bg, color: t.fg, flexDirection: 'column', overflow: 'hidden' },
        h('div', { position: 'absolute', left: 0, top: 0 }, photo(ph[i], t, colW, colH)),
        h('div', { position: 'absolute', left: 0, top: 0, background: t.bg, padding: '20px 26px 18px 30px', flexDirection: 'column' },
          s.favRank < 9 ? h('div', { fontSize: top.length === 1 ? 130 : 96, fontWeight: 800, letterSpacing: -4, lineHeight: 0.85 }, rank) : null,
          h('div', { fontSize: s.favRank < 9 ? 18 : 26, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase', marginTop: s.favRank < 9 ? 8 : 0 }, 'Favourite')),
        h('div', { position: 'absolute', left: 0, right: 0, bottom: 0, background: t.bg, flexDirection: 'column', padding: '28px 30px 190px' },
          h('div', { fontSize: fit(s.artist, top.length === 1 ? 96 : 52, colW - 60, 3), fontWeight: 800, lineHeight: 0.95, textTransform: 'uppercase' }, s.artist),
          h('div', { fontSize: 22, fontWeight: 800, marginTop: 14, opacity: 0.85 }, `${dt.getDate()} ${MONTH[dt.getMonth()]}`),
          s.venue ? h('div', { fontSize: 22, fontWeight: 500, marginTop: 4, opacity: 0.85 }, s.venue) : null,
          s.note ? h('div', { fontSize: 24, fontWeight: 300, fontStyle: 'italic', lineHeight: 1.25, marginTop: 16, maxHeight: 150, overflow: 'hidden' }, `“${s.note}”`) : null));
    });
    const t = { bg: '#000', fg: '#fff', photo: 1 };
    return h('div', { width: W, height: H, background: '#000', color: '#fff', fontFamily: 'Inter', position: 'relative', flexDirection: 'column' },
      h('div', { position: 'absolute', top: colTop, left: 0, width: W, height: colH }, cols),
      h('div', { position: 'absolute', top: 132, left: PAD, right: PAD, alignItems: 'center', justifyContent: 'space-between' },
        h('div', { alignItems: 'center' },
          img(logoSrc(t.fg), { width: 52, height: 52 }),
          h('div', { marginLeft: 18, fontSize: 26, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase' }, `David’s top ${top.length} of ${st.year}`)),
        h('div', { fontSize: 26, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase' }, `${st.year} Recap`)),
      h('div', { position: 'absolute', top: 210, left: PAD, fontSize: 22, fontWeight: 500, opacity: 0.8 }, 'davidmccrindle.com/live-archive'));
  },

  async years(st) {
    if (st.perYear.length < 2) return null;
    const t = theme('sky');
    const y = String(st.year);
    const chrono = [...st.perYear].sort((p, q) => p[0].localeCompare(q[0]));
    const ymax = Math.max(...chrono.map(([, c]) => c));
    const chartH = 760, gap = 6;
    const barW = Math.floor((W - PAD * 2 - gap * (chrono.length - 1)) / chrono.length);
    const line = st.rank === 1 ? 'David’s biggest year ever' : `David’s ${ordinal(st.rank)} biggest year of ${st.perYear.length}`;
    const diff = st.shows.length - st.prev;
    const label = k => k === y || k === chrono[0][0] || k === chrono.at(-1)[0];
    return frame(t, column({},
      kicker(`${y} vs every year`),
      head(line, 96, { marginTop: 20 }),
      st.prev ? sub(diff === 0 ? `Same as ${st.year - 1}` : `${diff > 0 ? '+' : '−'}${Math.abs(diff)} on ${st.year - 1}`, { marginTop: 16 }) : null,
      h('div', { marginTop: 'auto', height: chartH + 50, alignItems: 'flex-end' }, chrono.map(([k, c], i) => h('div', { width: barW, marginLeft: i ? gap : 0, flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: chartH + 50, position: 'relative' },
        h('div', { width: barW, height: Math.max(6, Math.round(chartH * c / ymax)), background: k === y ? t.fg : 'rgba(6,26,64,0.3)' }),
        h('div', { height: 50, alignItems: 'flex-end', fontSize: 20, fontWeight: 800, width: 80, justifyContent: 'center' }, label(k) ? k : '')))),
    ), { year: st.year });
  },

  async end(st, d) {
    const names = st.faces.filter(n => artistImage(d, n)).slice(0, 24);
    const ph = await pics(names.map(n => artistImage(d, n)), 300);
    const size = W / 4;
    const tiles = names.map((n, i) => h('div', { position: 'absolute', left: (i % 4) * size, top: Math.floor(i / 4) * size }, photo(ph[i], themeFor(n), size, size)));
    return h('div', { width: W, height: H, background: '#000', color: '#fff', fontFamily: 'Inter', position: 'relative', flexDirection: 'column' },
      ...tiles,
      h('div', { position: 'absolute', left: 0, right: 0, bottom: 0, height: 1100, backgroundImage: 'linear-gradient(to top, #000 45%, rgba(0,0,0,0.75) 70%, rgba(0,0,0,0))' }),
      h('div', { position: 'absolute', left: PAD, right: PAD, bottom: 260, flexDirection: 'column' },
        head(`That was ${st.year}.`, 132),
        h('div', { fontSize: 60, fontWeight: 800, marginTop: 20 }, `See you in ${st.year + 1}.`),
        sub(`${plural(st.shows.length, 'show')} · ${plural(st.acts, 'act')} · ${plural(st.venues.length, 'venue')}`, { marginTop: 40 })),
      h('div', { position: 'absolute', bottom: 150, left: PAD, right: PAD, alignItems: 'center' },
        img(logoSrc('#fff'), { width: 44, height: 44 }),
        h('div', { marginLeft: 16, fontSize: 26, fontWeight: 500 }, 'davidmccrindle.com/live-archive')));
  },
};

// The year's route as an SVG: dashed line show to show, a dot per venue, and the long
// line out to the furthest show. Mercator, fitted to the box.
function routeSvg(shows, st, box) {
  const pts = shows.map(s => [s.lng, s.lat]);
  if (st.far && st.home) pts.push([st.home.lng, st.home.lat]);
  const merc = ([lng, lat]) => [lng, (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
  const P = pts.map(merc);
  let [x0, x1, y0, y1] = [Math.min(...P.map(p => p[0])), Math.max(...P.map(p => p[0])), Math.min(...P.map(p => p[1])), Math.max(...P.map(p => p[1]))];
  const minSpan = 0.6;
  if (x1 - x0 < minSpan) { const c = (x0 + x1) / 2; x0 = c - minSpan / 2; x1 = c + minSpan / 2; }
  if (y1 - y0 < minSpan) { const c = (y0 + y1) / 2; y0 = c - minSpan / 2; y1 = c + minSpan / 2; }
  const pad = 50;
  const k = Math.min((box.w - pad * 2) / (x1 - x0), (box.h - pad * 2) / (y1 - y0));
  const ox = (box.w - (x1 - x0) * k) / 2, oy = (box.h - (y1 - y0) * k) / 2;
  const xy = ll => { const [x, y] = merc(ll); return [ox + (x - x0) * k, box.h - (oy + (y - y0) * k)]; };
  const route = shows.map(s => xy([s.lng, s.lat]).map(n => n.toFixed(1)).join(',')).join(' ');
  const counts = new Map();
  shows.forEach(s => { const key = `${s.lng},${s.lat}`; counts.set(key, (counts.get(key) || 0) + 1); });
  let far = '';
  if (st.far && st.home) {
    const [a, b] = xy([st.home.lng, st.home.lat]);
    const [c, e] = xy([st.far.s.lng, st.far.s.lat]);
    far = `<line x1="${a}" y1="${b}" x2="${c}" y2="${e}" stroke="#ff3d9a" stroke-width="6"/><circle cx="${c}" cy="${e}" r="20" fill="#ff3d9a"/>`;
  }
  const dots = [...counts.entries()].map(([key, n]) => {
    const [x, y] = xy(key.split(',').map(Number));
    const r = n >= 10 ? 24 : n >= 3 ? 18 : 12;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r + 10}" fill="#d8ff3a" fill-opacity="0.25"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="#f6ffe4"/>`;
  }).join('');
  // One label per city, at its busiest venue; skip any that would sit on top of a bigger one
  const byCity = new Map();
  shows.forEach(s => { const c = cityName(s.city); if (c) byCity.set(c, (byCity.get(c) || []).concat(s)); });
  const labels = [];
  [...byCity.entries()].sort((a, b) => b[1].length - a[1].length).forEach(([name, list]) => {
    const [x, y] = xy([list[0].lng, list[0].lat]);
    if (labels.some(l => Math.abs(l.x - x) < 220 && Math.abs(l.y - y) < 44)) return;
    labels.push({ name, x, y });
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}" viewBox="0 0 ${box.w} ${box.h}">
    <polyline points="${route}" fill="none" stroke="#46f0ff" stroke-width="4" stroke-opacity="0.8" stroke-dasharray="8 12"/>${far}${dots}</svg>`;
  return { svg: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, labels };
}

export async function renderStory(y, c) {
  if (!STORY_CARDS.includes(c)) return null;
  const [d, fonts] = await Promise.all([loadData(), getFonts()]);
  const st = recapStats(d, y);
  if (!st) return null;
  const tree = await CARDS[c](st, d);
  if (!tree) return null;
  const out = new ImageResponse(tree, { width: W, height: H, fonts });
  return Buffer.from(await out.arrayBuffer());
}

export default async function handler(req, res) {
  const y = Number(req.query.y);
  const c = String(req.query.c || '');
  try {
    const buf = await renderStory(y, c);
    if (!buf) { res.setHeader('Cache-Control', 'no-store'); return res.status(404).json({ error: 'No such story' }); }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `inline; filename="live-archive-${y}-${c}.png"`);
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).send(buf);
  } catch (e) {
    console.error('story', e);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).json({ error: 'Could not draw the story' });
  }
}

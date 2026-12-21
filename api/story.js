// Recap share images (1080×1350, Instagram's 4:5 portrait post size): /api/story?y=2026&c=favs
// One image per recap card, drawn from the same numbers as the on-site Recap; post them
// together as a carousel. Content stays inside ~70px side margins, so Instagram's 3:4
// profile-grid crop doesn't cut anything.
// Like /api/og, everything comes from the data; the query only picks the year and card.
import { ImageResponse } from '@vercel/og';
import { loadData, recapStats, artistImage, venueImage } from './_lib/la-share.js';
import { logoSrc, getFonts, inline, h, img } from './_lib/og-kit.js';
import { THEMES, themeFor } from '../js/live-archive/themes.js';

export const config = { maxDuration: 30 };

const W = 1080, H = 1350, PAD = 80;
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
const fit = (text, max, box, lines = 2) => Math.max(44, Math.min(max, Math.floor((box * lines) / (Math.max(String(text).length, 4) * 0.66))));

// ── Building blocks ────────────────────────────

const kicker = (t, style = {}) => h('div', { fontSize: 28, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase', ...style }, t);
const sub = (t, style = {}) => h('div', { fontSize: 34, fontWeight: 500, lineHeight: 1.2, ...style }, t);
const head = (t, size = 84, style = {}) => h('div', { fontSize: size, fontWeight: 800, lineHeight: 0.95, letterSpacing: -2, textTransform: 'uppercase', ...style }, t);

// A photo the way the site shows it: greyscale, multiplied into the theme colour
function photo(src, t, w, hgt, style = {}) {
  return h('div', { width: w, height: hgt, background: t.bg, overflow: 'hidden', flexShrink: 0, ...style },
    src ? img(src, { width: w, height: hgt, objectFit: 'cover', objectPosition: 'center 25%', filter: 'grayscale(1) contrast(1.15)', mixBlendMode: 'multiply', opacity: t.photo }) : null);
}

const brand = (fg, right) => h('div', { position: 'absolute', top: 52, left: PAD, right: PAD, alignItems: 'center', justifyContent: 'space-between' },
  h('div', { alignItems: 'center' },
    img(logoSrc(fg), { width: 46, height: 46 }),
    h('div', { marginLeft: 16, fontSize: 24, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase' }, 'Live Archive')),
  h('div', { fontSize: 24, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase' }, right));
const footer = (style = {}) => h('div', { position: 'absolute', bottom: 46, left: PAD, right: PAD, fontSize: 22, fontWeight: 500, letterSpacing: 1, opacity: 0.85, ...style }, 'davidmccrindle.com/live-archive');

function frame(t, body, { year } = {}) {
  return h('div', { width: W, height: H, background: t.bg, color: t.fg, fontFamily: 'Inter', position: 'relative', flexDirection: 'column' },
    body, brand(t.fg, `${year} Recap`), footer());
}

// Body that starts below the header and stops above the footer
const column = (style, ...kids) => h('div', { position: 'absolute', top: 150, left: PAD, right: PAD, bottom: 110, flexDirection: 'column', ...style }, ...kids);

const pics = (urls, width) => Promise.all(urls.map(u => inline(u, width)));
const TILE_GAP = 14;
const tileSize = n => Math.floor((W - PAD * 2 - (n - 1) * TILE_GAP) / n);

// ── Cards ──────────────────────────────────────

const CARDS = {
  async intro(st, d) {
    const t = theme('lime');
    const names = st.faces.filter(n => artistImage(d, n)).slice(0, 4);
    const ph = await pics(names.map(n => artistImage(d, n)), 400);
    const size = tileSize(4);
    return frame(t, column({},
      kicker('David’s year in shows'),
      h('div', { fontSize: 270, fontWeight: 800, letterSpacing: -13, lineHeight: 0.82, marginTop: 26, marginLeft: -10 }, String(st.year)),
      kicker('Recap', { fontSize: 50, letterSpacing: 10, marginTop: 14 }),
      h('div', { marginTop: 44, alignItems: 'flex-end' },
        h('div', { fontSize: 120, fontWeight: 800, lineHeight: 0.85, letterSpacing: -4 }, String(st.shows.length)),
        h('div', { fontSize: 44, fontWeight: 800, marginLeft: 16, textTransform: 'uppercase', marginBottom: 6 }, st.shows.length === 1 ? 'show' : 'shows')),
      sub(`${plural(st.acts, 'act')} on stage · ${plural(st.venues.length, 'venue')}`, { marginTop: 12 }),
      names.length ? h('div', { marginTop: 'auto', alignItems: 'flex-start' }, names.map((n, i) => photo(ph[i], themeFor(n), size, size, { marginLeft: i ? TILE_GAP : 0, marginTop: i % 2 ? 0 : 30 }))) : null,
    ), { year: st.year });
  },

  async months(st, d) {
    const t = theme('electric');
    const max = Math.max(...st.months.map(m => m.length), 1);
    const chartH = 340, colW = (W - PAD * 2) / 12;
    const dot = Math.min(46, colW - 20, Math.floor(chartH / (max * 1.35)));
    const gap = Math.max(4, Math.floor(dot * 0.3));
    const top = st.months[st.busiest].filter((s, i, arr) => arr.findIndex(x => x.artist === s.artist) === i).slice(0, 5);
    const ph = await pics(top.map(s => artistImage(d, s.artist)), 300);
    const fsz = tileSize(5);
    const quiet = st.months.filter(m => !m.length).length;
    return frame(t, column({},
      kicker('David’s year in months'),
      h('div', { height: chartH + 50, marginTop: 30, alignItems: 'flex-end' },
        st.months.map((m, i) => h('div', { width: colW, flexDirection: 'column', alignItems: 'center' },
          h('div', { flexDirection: 'column-reverse', alignItems: 'center' },
            m.map((_, j) => h('div', { width: dot, height: dot, borderRadius: dot, background: i === st.busiest ? t.fg : 'rgba(255,255,255,0.55)', marginBottom: j ? gap : 0 }))),
          h('div', { marginTop: 14, fontSize: 19, fontWeight: 800, opacity: i === st.busiest ? 1 : 0.75 }, MON[i])))),
      head(`${MONTH[st.busiest]} was David’s busiest month`, 70, { marginTop: 40 }),
      sub(`${plural(st.months[st.busiest].length, 'show')}${quiet ? ` · ${plural(quiet, 'quiet month')}` : ''}`, { marginTop: 14 }),
      h('div', { marginTop: 'auto' }, top.map((s, i) => h('div', { flexDirection: 'column', width: fsz, marginLeft: i ? TILE_GAP : 0 },
        photo(ph[i], themeFor(s.artist), fsz, fsz),
        h('div', { marginTop: 8, fontSize: 18, fontWeight: 800, textTransform: 'uppercase', lineHeight: 1.05, maxHeight: 40, overflow: 'hidden' }, s.artist)))),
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
      photo(ph, t, W, 640),
      h('div', { flexDirection: 'column', padding: `44px ${PAD}px 0` },
        kicker('David’s #1 venue'),
        head(tv.v.name, fit(tv.v.name, 104, W - PAD * 2), { marginTop: 14 }),
        h('div', { fontSize: 92, fontWeight: 800, marginTop: 22, lineHeight: 0.9, letterSpacing: -3 }, `${tv.n} ${tv.n === 1 ? 'night' : 'nights'}`),
        sub(allTime > tv.n ? `${allTime} all-time, since ${since}` : 'All of them this year', { marginTop: 14 }))),
    { year: st.year });
  },

  async map(st) {
    const located = st.shows.filter(s => s.lat && s.lng);
    if (!located.length) return null;
    const t = theme('plum');
    const [topCity, topN] = st.cities[0] || ['', 0];
    const box = { w: W, h: 700 }, mapTop = 400;
    const m = await routeMap(located, st, box);
    const headline = topCity ? `${topN} in ${topCity}` : '';
    return frame(t, h('div', { width: W, height: H, position: 'relative' },
      // The real map, dark like the site's, with the year's route drawn over it
      h('div', { position: 'absolute', left: 0, top: mapTop, width: box.w, height: box.h, overflow: 'hidden', background: '#262626' },
        m.tiles.map(tl => img(tl.src, { position: 'absolute', left: tl.left, top: tl.top, width: 256, height: 256, filter: 'invert(1) hue-rotate(180deg) brightness(0.8) contrast(0.9) saturate(0.15)' })),
        img(m.svg, { position: 'absolute', left: 0, top: 0, width: box.w, height: box.h }),
        m.labels.map(l => h('div', { position: 'absolute', top: l.y + 28, left: Math.max(PAD - 10, Math.min(box.w - PAD - 290, l.x - 150)), width: 300, justifyContent: 'center' },
          h('div', { background: t.bg, padding: '4px 10px', fontSize: 20, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase' }, l.name))),
        h('div', { position: 'absolute', right: PAD, bottom: 8, fontSize: 13, fontWeight: 500, color: '#9a9a9a' }, '© OpenStreetMap contributors')),
      h('div', { position: 'absolute', top: 150, left: PAD, right: PAD, flexDirection: 'column' },
        kicker('On the map'),
        headline ? head(headline, fit(headline, 92, W - PAD * 2, 1), { marginTop: 14 }) : null,
        sub(`${plural(st.cities.length, 'city', 'cities')} · ${plural(st.countries.size, 'country', 'countries')}`, { marginTop: 12 })),
      st.far ? h('div', { position: 'absolute', top: mapTop + box.h + 28, left: PAD, right: PAD, flexDirection: 'column' },
        kicker(`Furthest from ${st.home?.name === 'Minneapolis' ? 'home' : st.home?.name}`, { fontSize: 22 }),
        h('div', { fontSize: 38, fontWeight: 800, lineHeight: 1.1, marginTop: 8 }, `${Math.round(st.far.d).toLocaleString('en-US')} miles to ${st.far.s.artist} in ${cityName(st.far.s.city)}`)) : null,
    ), { year: st.year });
  },

  async fresh(st, d) {
    if (!st.fresh.length) return null;
    const t = theme('pink');
    const names = st.fresh.filter(n => artistImage(d, n)).slice(0, 5);
    const ph = await pics(names.map(n => artistImage(d, n)), 300);
    const size = tileSize(5);
    const list = st.fresh.slice(0, 18).join(' · ') + (st.fresh.length > 18 ? ' …' : '');
    return frame(t, column({},
      kicker('First-timers'),
      h('div', { fontSize: 250, fontWeight: 800, lineHeight: 0.82, letterSpacing: -10, marginTop: 24, marginLeft: -8 }, String(st.fresh.length)),
      head(`${st.fresh.length === 1 ? 'artist' : 'artists'} David had never seen before`, 60, { marginTop: 22, letterSpacing: -1 }),
      names.length ? h('div', { marginTop: 40 }, names.map((n, i) => photo(ph[i], themeFor(n), size, size, { marginLeft: i ? TILE_GAP : 0 }))) : null,
      h('div', { marginTop: 30, fontSize: 24, fontWeight: 800, lineHeight: 1.3, textTransform: 'uppercase', maxHeight: 160, overflow: 'hidden' }, list),
    ), { year: st.year });
  },

  async friends(st, d) {
    const top = st.friends[0];
    if (!top) return null;
    const t = themeFor(top.name);
    const [ph] = await pics([artistImage(d, top.name)], 1100);
    const rest = st.friends.slice(1, 3);
    return frame(t, h('div', { flexDirection: 'column', width: W, height: H },
      photo(ph, t, W, 640),
      h('div', { flexDirection: 'column', padding: `40px ${PAD}px 0` },
        kicker('Old friends'),
        h('div', { fontSize: 96, fontWeight: 800, lineHeight: 0.9, letterSpacing: -3, marginTop: 14 }, `David’s ${ordinal(top.upTo)}`),
        head(`${top.name} show`, fit(`${top.name} show`, 80, W - PAD * 2), { marginTop: 12 }),
        sub(`${top.thisYear > 1 ? `${top.thisYear} this year · ` : ''}first seen ${top.since}`, { marginTop: 14 }),
        rest.length ? h('div', { flexDirection: 'column', marginTop: 26 }, rest.map(f => h('div', { justifyContent: 'space-between', fontSize: 26, fontWeight: 800, textTransform: 'uppercase', padding: '10px 0', borderTop: `2px solid ${t.fg}` },
          h('div', {}, f.name), h('div', { fontWeight: 500, textTransform: 'none' }, `${ordinal(f.upTo)} time`)))) : null)),
    { year: st.year });
  },

  async night(st) {
    const t = theme('orange');
    const dmax = Math.max(...st.days, 1);
    const order = [1, 2, 3, 4, 5, 6, 0];
    const barW = W - PAD * 2 - 110 - 70;
    return frame(t, column({},
      kicker('Gig night'),
      head(`${DAYS[st.topDay]} is gig night`, 100, { marginTop: 16 }),
      h('div', { flexDirection: 'column', marginTop: 50 }, order.map(dn => h('div', { alignItems: 'center', marginTop: 16 },
        h('div', { width: 110, fontSize: 30, fontWeight: 800, textTransform: 'uppercase' }, DAYS[dn].slice(0, 3)),
        h('div', { width: barW, height: 58, alignItems: 'center' },
          h('div', { width: Math.max(10, Math.round(barW * st.days[dn] / dmax)), height: 58, background: dn === st.topDay ? t.fg : 'rgba(28,7,0,0.35)' })),
        h('div', { width: 70, justifyContent: 'flex-end', fontSize: 30, fontWeight: 800 }, String(st.days[dn]))))),
      sub(`${st.days[st.topDay]} of ${st.shows.length} shows`, { marginTop: 36 }),
    ), { year: st.year });
  },

  async favs(st, d) {
    const top = st.favs.slice(0, 3);
    if (!top.length) return null;
    const ph = await pics(top.map(s => artistImage(d, s.artist)), 700);
    const colTop = 140, colH = H - colTop, gap = 6;
    const colW = Math.floor((W - gap * (top.length - 1)) / top.length);
    const cols = top.map((s, i) => {
      const t = themeFor(s.artist);
      const dt = new Date(`${s.date}T12:00:00`);
      const ranked = s.favRank < 9;
      // The outer columns keep their text inside the post's side margins
      const padL = i === 0 ? PAD - 20 : 26, padR = i === top.length - 1 ? PAD - 20 : 22;
      return h('div', { position: 'relative', width: colW, height: colH, marginLeft: i ? gap : 0, background: t.bg, color: t.fg, flexDirection: 'column', overflow: 'hidden' },
        h('div', { position: 'absolute', left: 0, top: 0 }, photo(ph[i], t, colW, colH)),
        h('div', { position: 'absolute', left: 0, top: 0, background: t.bg, padding: `16px 22px 14px ${padL}px`, flexDirection: 'column' },
          ranked ? h('div', { fontSize: top.length === 1 ? 84 : 56, fontWeight: 800, letterSpacing: -3, lineHeight: 0.85 }, ordinal(s.favRank)) : null,
          h('div', { fontSize: 16, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase', marginTop: ranked ? 8 : 0 }, 'Favourite')),
        h('div', { position: 'absolute', left: 0, right: 0, bottom: 0, background: t.bg, flexDirection: 'column', padding: `24px ${padR}px 56px ${padL}px` },
          h('div', { fontSize: fit(s.artist, top.length === 1 ? 88 : 46, colW - padL - padR, 3), fontWeight: 800, lineHeight: 0.95, textTransform: 'uppercase' }, s.artist),
          h('div', { fontSize: 20, fontWeight: 800, marginTop: 12, opacity: 0.85 }, `${dt.getDate()} ${MONTH[dt.getMonth()]}`),
          s.venue ? h('div', { fontSize: 20, fontWeight: 500, marginTop: 4, opacity: 0.85 }, s.venue) : null,
          s.note ? h('div', { fontSize: 21, fontWeight: 300, fontStyle: 'italic', lineHeight: 1.25, marginTop: 12, maxHeight: 108, overflow: 'hidden' }, `“${s.note}”`) : null));
    });
    return h('div', { width: W, height: H, background: '#000', color: '#fff', fontFamily: 'Inter', position: 'relative', flexDirection: 'column' },
      h('div', { position: 'absolute', top: colTop, left: 0, width: W, height: colH }, cols),
      h('div', { position: 'absolute', top: 52, left: PAD, right: PAD, alignItems: 'center', justifyContent: 'space-between' },
        h('div', { alignItems: 'center' },
          img(logoSrc('#fff'), { width: 46, height: 46 }),
          h('div', { marginLeft: 16, fontSize: 24, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase' }, `David’s top ${top.length} of ${st.year}`)),
        h('div', { fontSize: 20, fontWeight: 500, opacity: 0.85 }, 'davidmccrindle.com/live-archive')));
  },

  async years(st) {
    if (st.perYear.length < 2) return null;
    const t = theme('sky');
    const y = String(st.year);
    const chrono = [...st.perYear].sort((p, q) => p[0].localeCompare(q[0]));
    const ymax = Math.max(...chrono.map(([, c]) => c));
    const chartH = 520, gap = 6;
    const barW = Math.floor((W - PAD * 2 - gap * (chrono.length - 1)) / chrono.length);
    const line = st.rank === 1 ? 'David’s biggest year ever' : `David’s ${ordinal(st.rank)} biggest year of ${st.perYear.length}`;
    const diff = st.shows.length - st.prev;
    const label = k => k === y || k === chrono[0][0] || k === chrono.at(-1)[0];
    return frame(t, column({},
      kicker(`${y} vs every year`),
      head(line, 80, { marginTop: 16 }),
      st.prev ? sub(diff === 0 ? `Same as ${st.year - 1}` : `${diff > 0 ? '+' : '−'}${Math.abs(diff)} on ${st.year - 1}`, { marginTop: 14 }) : null,
      h('div', { marginTop: 'auto', height: chartH + 44, alignItems: 'flex-end' }, chrono.map(([k, c], i) => h('div', { width: barW, marginLeft: i ? gap : 0, flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: chartH + 44 },
        h('div', { width: barW, height: Math.max(6, Math.round(chartH * c / ymax)), background: k === y ? t.fg : 'rgba(6,26,64,0.3)' }),
        h('div', { height: 44, alignItems: 'flex-end', fontSize: 18, fontWeight: 800, width: 70, justifyContent: 'center' }, label(k) ? k : '')))),
    ), { year: st.year });
  },

  async end(st, d) {
    const names = st.faces.filter(n => artistImage(d, n)).slice(0, 16);
    const ph = await pics(names.map(n => artistImage(d, n)), 300);
    const size = W / 4;
    const tiles = names.map((n, i) => h('div', { position: 'absolute', left: (i % 4) * size, top: Math.floor(i / 4) * size }, photo(ph[i], themeFor(n), size, size)));
    const line = `That was ${st.year}.`;
    return h('div', { width: W, height: H, background: '#000', color: '#fff', fontFamily: 'Inter', position: 'relative', flexDirection: 'column' },
      ...tiles,
      h('div', { position: 'absolute', left: 0, right: 0, bottom: 0, height: 860, backgroundImage: 'linear-gradient(to top, #000 50%, rgba(0,0,0,0.75) 72%, rgba(0,0,0,0))' }),
      h('div', { position: 'absolute', left: PAD, right: PAD, bottom: 130, flexDirection: 'column' },
        head(line, fit(line, 112, W - PAD * 2, 1)),
        h('div', { fontSize: 52, fontWeight: 800, marginTop: 16 }, `See you in ${st.year + 1}.`),
        sub(`${plural(st.shows.length, 'show')} · ${plural(st.acts, 'act')} · ${plural(st.venues.length, 'venue')}`, { marginTop: 30 })),
      h('div', { position: 'absolute', bottom: 46, left: PAD, right: PAD, alignItems: 'center' },
        img(logoSrc('#fff'), { width: 40, height: 40 }),
        h('div', { marginLeft: 14, fontSize: 22, fontWeight: 500 }, 'davidmccrindle.com/live-archive')));
  },
};

// The year's route on real map tiles (web Mercator, like the site's Leaflet map): pick the
// closest zoom that fits every show (and home), fetch the tiles that cover the box, and
// draw the route, venue dots and the line out to the furthest show on top.
const TILE = 256;
const worldX = (lng, z) => ((lng + 180) / 360) * TILE * 2 ** z;
const worldY = (lat, z) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE * 2 ** z; };

async function routeMap(shows, st, box) {
  const pts = shows.map(s => [s.lng, s.lat]);
  if (st.far && st.home) pts.push([st.home.lng, st.home.lat]);
  const pad = 110;
  let z = 12;
  for (; z > 1; z--) {
    const xs = pts.map(p => worldX(p[0], z)), ys = pts.map(p => worldY(p[1], z));
    if (Math.max(...xs) - Math.min(...xs) <= box.w - pad * 2 && Math.max(...ys) - Math.min(...ys) <= box.h - pad * 2) break;
  }
  const xs = pts.map(p => worldX(p[0], z)), ys = pts.map(p => worldY(p[1], z));
  const ox = (Math.max(...xs) + Math.min(...xs)) / 2 - box.w / 2;
  const oy = (Math.max(...ys) + Math.min(...ys)) / 2 - box.h / 2;
  const xy = ([lng, lat]) => [worldX(lng, z) - ox, worldY(lat, z) - oy];

  const n = 2 ** z, want = [];
  for (let ty = Math.floor(oy / TILE); ty <= Math.floor((oy + box.h) / TILE); ty++) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + box.w) / TILE); tx++) {
      want.push({ url: `https://tile.openstreetmap.org/${z}/${((tx % n) + n) % n}/${ty}.png`, left: Math.round(tx * TILE - ox), top: Math.round(ty * TILE - oy) });
    }
  }
  const srcs = await Promise.all(want.map(w => inline(w.url)));
  const tiles = want.map((w, i) => ({ ...w, src: srcs[i] })).filter(w => w.src);

  const route = shows.map(s => xy([s.lng, s.lat]).map(v => v.toFixed(1)).join(',')).join(' ');
  const counts = new Map();
  shows.forEach(s => { const key = `${s.lng},${s.lat}`; counts.set(key, (counts.get(key) || 0) + 1); });
  let far = '';
  if (st.far && st.home) {
    const [a, b] = xy([st.home.lng, st.home.lat]);
    const [c, e] = xy([st.far.s.lng, st.far.s.lat]);
    far = `<line x1="${a}" y1="${b}" x2="${c}" y2="${e}" stroke="#ff3d9a" stroke-width="6"/><circle cx="${c}" cy="${e}" r="20" fill="#ff3d9a"/>`;
  }
  const dots = [...counts.entries()].map(([key, c]) => {
    const [x, y] = xy(key.split(',').map(Number));
    const r = c >= 10 ? 24 : c >= 3 ? 18 : 12;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r + 10}" fill="#d8ff3a" fill-opacity="0.3"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="#f6ffe4"/>`;
  }).join('');
  // One label per city, at its busiest venue; skip any that would sit on top of a bigger one
  const byCity = new Map();
  shows.forEach(s => { const c = cityName(s.city); if (c) byCity.set(c, (byCity.get(c) || []).concat(s)); });
  const labels = [];
  [...byCity.entries()].sort((a, b) => b[1].length - a[1].length).forEach(([name, list]) => {
    const [x, y] = xy([list[0].lng, list[0].lat]);
    if (x < 0 || y < 0 || x > box.w || y > box.h - 40) return;
    if (labels.some(l => Math.abs(l.x - x) < 220 && Math.abs(l.y - y) < 44)) return;
    labels.push({ name, x, y });
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}" viewBox="0 0 ${box.w} ${box.h}">
    <polyline points="${route}" fill="none" stroke="#46f0ff" stroke-width="4" stroke-opacity="0.85" stroke-dasharray="8 12"/>${far}${dots}</svg>`;
  return { tiles, svg: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, labels };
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

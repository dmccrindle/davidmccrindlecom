// Live Archive share cards: works out the title, description and card content for a
// /live-archive/... path. Used by api/la-page.js (meta tags) and api/og.js (the image),
// so a link preview always matches the page it points to.
import { getAll, hasStore, SHEETS_CSV_URL } from './la-core.js';
import { buildModel, artistRecFrom, cityKey } from '../../js/live-archive/model.js';
import { yearStats } from '../../js/live-archive/recap.js';
import { themeFor, setThemeDb, THEMES } from '../../js/live-archive/themes.js';
import { slugify } from '../../js/live-archive/keys.js';

export const SITE = 'https://www.davidmccrindle.com';
const BASE = '/live-archive';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const UK = {
  Glasgow: 'Scotland', Edinburgh: 'Scotland', Aberdeen: 'Scotland', Dundee: 'Scotland', Ayr: 'Scotland', Irvine: 'Scotland', Balado: 'Scotland',
  London: 'England', Manchester: 'England', Newcastle: 'England', Bristol: 'England', Birmingham: 'England', Leeds: 'England',
  Cardiff: 'Wales', Belfast: 'Northern Ireland',
};

function parseCSVLine(line) {
  const r = []; let c = ''; let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { r.push(c); c = ''; }
    else c += ch;
  }
  r.push(c);
  return r;
}

// Mirrors js/concert-archive/data.js parseData (same rows, same order) so show numbers match.
export function parseShows(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const start = /^\d{1,2}\/\d{1,2}\/\d{4}/.test(lines[0] || '') ? 0 : 1;
  const shows = [];
  for (let i = start; i < lines.length; i++) {
    const c = parseCSVLine(lines[i]);
    if (c.length < 6) continue;
    const rawDate = (c[0] || '').trim();
    const artist = (c[1] || '').trim();
    if (!rawDate || !artist) continue;
    const dp = rawDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const city = (c[6] || '').trim().replace(/\bSt\.\s+/g, 'St ');
    let country = (c[7] || '').trim();
    if (country === 'UK' && UK[city]) country = UK[city];
    shows.push({
      date: dp ? `${dp[3]}-${dp[1].padStart(2, '0')}-${dp[2].padStart(2, '0')}` : rawDate,
      artist,
      support: (c[2] || '').trim(),
      festival: (c[3] || '').trim().toLowerCase() === 'yes',
      tour: (c[4] || '').trim(),
      venue: (c[5] || '').trim(),
      city,
      country,
      notes: (c[9] || '').trim(),
    });
  }
  shows.sort((a, b) => b.date.localeCompare(a.date));
  return shows;
}

// Sheet + store, kept warm between invocations of the same instance.
let cache = null;
export async function loadData() {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) return cache;
  const [text, db] = await Promise.all([
    fetch(SHEETS_CSV_URL).then(r => (r.ok ? r.text() : '')),
    hasStore() ? getAll().catch(() => ({})) : {},
  ]);
  const shows = parseShows(text);
  const m = buildModel(shows, db);
  setThemeDb(db);
  cache = { at: Date.now(), shows, db, ...m };
  return cache;
}

const fmtDate = iso => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
const cityName = c => String(c || '').replace(/,\s*[A-Z]{2}$/, '');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Same rule as the site: a year's recap opens in December of that year.
export function recapReady(y, now = new Date()) {
  const t = now.getFullYear();
  return y < t || (y === t && now.getMonth() === 11);
}

export const artistImage = (d, name) => artistRecFrom(d.db, name)?.image || '';
export const venueImage = (d, v) => d.db.venues?.[v.key]?.image || '';

// The same numbers the on-site Recap shows (null until the year's recap opens)
export function recapStats(d, y) {
  return y && recapReady(y) ? yearStats(y, {
    shows: d.shows, artists: d.artists, venues: d.venues, themeFor, cityKey,
    hasImage: name => !!artistImage(d, name),
  }) : null;
}

// Everything a page and its card need. `path` is what follows /live-archive/.
export function describe(d, path) {
  const parts = String(path || '').split('/').map(x => { try { return decodeURIComponent(x).trim(); } catch { return ''; } }).filter(Boolean);
  const [sec, id] = parts;
  const total = d.shows.length;
  const first = d.shows.at(-1)?.date.slice(0, 4) || '';
  const home = {
    title: 'Live Archive | David McCrindle',
    desc: `Every gig David McCrindle has been to since ${first}: ${total} shows, ${d.artists.size} artists and ${d.venues.size} venues, mapped.`,
    card: {
      kind: 'home', theme: THEMES.find(t => t.name === 'electric'),
      brand: 'David McCrindle', kicker: `Every gig since ${first}`, head: 'Live Archive',
      stats: [[total, 'Shows'], [d.artists.size, 'Artists'], [d.venues.size, 'Venues']],
      images: [...d.artists.values()].sort((a, b) => b.shows.length - a.shows.length).map(a => artistImage(d, a.name)).filter(Boolean).slice(0, 6),
    },
  };
  const out = o => ({ ...o, path: parts.length ? `${BASE}/${parts.map(encodeURIComponent).join('/')}` : `${BASE}/` });
  if (!sec) return out(home);

  if (sec === 'recap') {
    const y = Number(id);
    const st = recapStats(d, y);
    if (!st) return out(home);
    const top = st.venues[0]?.v;
    const cities = st.cities.length;
    return out({
      title: `David's ${y} Recap | Live Archive`,
      desc: `${plural(st.shows.length, 'show')}, ${plural(st.acts, 'act')} and ${plural(st.venues.length, 'venue')} across ${cities} ${cities === 1 ? 'city' : 'cities'}${top ? `. Most visited: ${top.name}` : ''}. David's year in live music.`,
      card: {
        kind: 'recap', theme: THEMES.find(t => t.name === 'lime'),
        kicker: "David's year in shows", head: String(y), sub: 'Recap',
        stats: [[st.shows.length, 'Shows'], [st.acts, 'Acts'], [st.venues.length, 'Venues']],
        images: st.faces.map(n => artistImage(d, n)).filter(Boolean).slice(0, 6),
      },
    });
  }

  if (sec === 'stats') {
    if (id && !['artists', 'places', 'time'].includes(id)) return out(home);
    const top = [...d.artists.values()].sort((a, b) => b.shows.length - a.shows.length)[0];
    return out({
      ...home,
      title: "David's All-time Stats | Live Archive",
      desc: `${total} shows since ${first}. Most seen: ${top?.name} (${top?.shows.length}). Top acts, venues, cities, gig nights and the biggest years.`,
      card: { ...home.card, theme: THEMES.find(t => t.name === 'lime'), kicker: `Every gig since ${first}`, head: 'All-time Stats' },
    });
  }

  if (sec === 'dates') {
    const s = id && d.byNum.get(Number(id));
    if (!s) {
      if (id) return out(home);
      return out({ ...home, title: 'Dates | Live Archive', desc: `${total} shows by date, from ${first} to today.` });
    }
    const with_ = s.supports.length ? ` With ${s.supports.slice(0, 3).join(', ')}${s.supports.length > 3 ? ' and more' : ''}.` : '';
    const seen = d.artists.get(s.artist)?.shows.length || 1;
    const nth = seen > 1 ? ` David's ${ordinal(s.artistNth)} time seeing ${s.artist}.` : '';
    const where = [s.venue, cityName(s.city)].filter(Boolean).join(', ');
    return out({
      title: `${s.artist}, ${fmtDate(s.date)} | Live Archive`,
      desc: `${s.artist} at ${where || 'an unknown venue'} on ${fmtDate(s.date)}.${with_}${nth}`,
      card: {
        kind: 'show', theme: themeFor(s.artist),
        kicker: `Show #${s.num} · ${fmtDate(s.date)}`, head: s.artist, sub: where,
        images: [artistImage(d, s.artist)].filter(Boolean),
      },
    });
  }

  if (sec === 'artists') {
    const a = id && d.artBySlug.get(slugify(id));
    if (!a) {
      if (id) return out(home);
      return out({ ...home, title: 'Artists | Live Archive', desc: `${d.artists.size} artists David has seen live since ${first}.` });
    }
    const n = a.shows.length;
    const firstS = a.shows.at(-1), last = a.shows[0];
    return out({
      title: `${a.name} | Live Archive`,
      desc: n === 1
        ? `David saw ${a.name} at ${firstS.venue || cityName(firstS.city)} on ${fmtDate(firstS.date)}.`
        : `David has seen ${a.name} ${n} times, from ${firstS.date.slice(0, 4)} at ${firstS.venue || cityName(firstS.city)} to ${last.date.slice(0, 4)} at ${last.venue || cityName(last.city)}.`,
      card: {
        kind: 'artist', theme: themeFor(a.name),
        kicker: 'Seen live', head: a.name,
        stats: [[n, n === 1 ? 'Show' : 'Shows'], [firstS.date.slice(0, 4), 'First']],
        images: [artistImage(d, a.name)].filter(Boolean),
      },
    });
  }

  if (sec === 'venues') {
    const v = id && d.venBySlug.get(id);
    if (!v) {
      if (id) return out(home);
      return out({ ...home, title: 'Venues | Live Archive', desc: `${d.venues.size} venues David has seen shows at since ${first}.` });
    }
    const n = v.shows.length;
    const since = v.shows.at(-1).date.slice(0, 4);
    return out({
      title: `${v.name}, ${cityName(v.city)} | Live Archive`,
      desc: `${plural(n, 'show')} at ${v.name}${n > 1 ? ` since ${since}` : ` in ${since}`}. Most recent: ${v.shows[0].artist}, ${fmtDate(v.shows[0].date)}.`,
      card: {
        kind: 'venue', theme: themeFor(v.name),
        kicker: cityName(v.city) || 'Venue', head: v.name,
        stats: [[n, n === 1 ? 'Show' : 'Shows'], [since, 'Since']],
        images: [venueImage(d, v) || artistImage(d, v.shows[0].artist)].filter(Boolean),
      },
    });
  }

  return out(home);
}

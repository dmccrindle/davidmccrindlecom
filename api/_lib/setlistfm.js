// setlist.fm lookups for Live Archive shows. Results are cached in Upstash (la:setlists,
// showKey -> JSON record) by api/setlist.js and scripts/la-setlists.mjs.
//
// Record: { status: 'found' | 'empty' | 'none' | 'skip', id, url, tour, songs, sets: [{ name, encore, songs: [{ name, cover, with, info, tape }] }], checkedAt }
//   found  a setlist with songs     empty  the show is on setlist.fm but nobody's added songs
//   none   no match (yet)           skip   festivals and comedy, which aren't looked up
// setlist.fm's terms ask that every setlist links back to its page, so `url` is always kept.

export const SETLISTS = 'la:setlists';
const API = 'https://api.setlist.fm/rest/1.0';

export const hasSetlistKey = () => !!process.env.SETLISTFM_API_KEY;

const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const cityOf = c => String(c || '').replace(/,\s*[A-Z]{2}$/, '');

async function get(path, params) {
  const u = new URL(API + path);
  Object.entries(params).forEach(([k, v]) => v && u.searchParams.set(k, v));
  const r = await fetch(u, {
    headers: { 'x-api-key': process.env.SETLISTFM_API_KEY, Accept: 'application/json', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(8000),
  });
  if (r.status === 404) return null; // setlist.fm answers "no results" with a 404
  if (r.status === 429) throw Object.assign(new Error('setlist.fm rate limit'), { rateLimited: true });
  if (!r.ok) throw new Error(`setlist.fm ${r.status}`);
  return r.json();
}

function shape(sl) {
  const sets = (sl.sets?.set || []).map(set => ({
    name: set.name || '',
    encore: set.encore || 0,
    songs: (set.song || []).filter(x => x.name || x.tape).map(x => ({
      name: x.name || '',
      ...(x.cover?.name ? { cover: x.cover.name } : {}),
      ...(x.with?.name ? { with: x.with.name } : {}),
      ...(x.info ? { info: x.info } : {}),
      ...(x.tape ? { tape: true } : {}),
    })),
  })).filter(set => set.songs.length);
  const songs = sets.reduce((n, set) => n + set.songs.filter(x => !x.tape && x.name).length, 0);
  return {
    status: songs ? 'found' : 'empty',
    id: sl.id,
    url: sl.url,
    tour: sl.tour?.name || '',
    venue: sl.venue?.name || '',
    songs,
    sets,
  };
}

// Best of several setlists for the same artist and day: right city, then right venue, then the one with songs
function pick(list, show) {
  const city = norm(cityOf(show.city)), venue = norm(show.venue);
  const score = sl => (norm(sl.venue?.city?.name) === city ? 4 : 0)
    + (venue && norm(sl.venue?.name).includes(venue.split(' ')[0]) ? 2 : 0)
    + (sl.sets?.set?.length ? 1 : 0);
  return [...list].sort((a, b) => score(b) - score(a))[0];
}

// `show` is a model show (canonical artist name, ISO date); `mbid` is the artist's MusicBrainz id if known.
export async function lookupSetlist(show, mbid) {
  const checkedAt = new Date().toISOString();
  if (show.festival || show.kind === 'comedy') return { status: 'skip', checkedAt };
  const [y, m, d] = show.date.split('-');
  const date = `${d}-${m}-${y}`;
  let res = mbid ? await get('/search/setlists', { artistMbid: mbid, date }) : null;
  if (!res?.setlist?.length) res = await get('/search/setlists', { artistName: show.artist, date });
  // Name searches are fuzzy: keep only this artist's setlists
  const want = norm(show.artist);
  const sameArtist = sl => {
    const got = norm(sl.artist?.name);
    return (mbid && sl.artist?.mbid === mbid) || got === want || got.startsWith(`${want} feat`) || got.startsWith(`${want} with `);
  };
  const list = (res?.setlist || []).filter(sameArtist);
  if (!list.length) return { status: 'none', checkedAt };
  return { ...shape(pick(list, show)), checkedAt };
}

// A specific setlist, by id or setlist.fm URL (for the CMS when the automatic match is wrong)
export async function setlistById(idOrUrl) {
  const id = String(idOrUrl || '').match(/([0-9a-f]{6,8})(?:\.html)?\s*$/i)?.[1];
  if (!id) throw new Error('That doesn’t look like a setlist.fm link or id');
  const sl = await get(`/setlist/${id}`, {});
  if (!sl) throw new Error('setlist.fm has no setlist with that id');
  return { ...shape(sl), manual: true, checkedAt: new Date().toISOString() };
}

// Should a cached record be looked up again? Songs get added in the days after a show,
// so recent misses are retried daily; older misses every few months.
export function isStale(rec, showDate, now = Date.now()) {
  if (!rec) return true;
  if (rec.status === 'found' || rec.status === 'skip' || rec.manual) return false;
  const age = now - new Date(rec.checkedAt || 0).getTime();
  const showAge = now - new Date(`${showDate}T12:00:00Z`).getTime();
  const day = 864e5;
  return showAge < 60 * day ? age > day : age > 120 * day;
}

// Daily cron: look up recent shows (last `days`) that don't have a setlist yet, so new
// setlists arrive without anyone having to open the show page. `d` is loadData()'s model.
export async function refreshRecent(d, { days = 60, max = 40, getAllCached, save, mbidFor } = {}) {
  if (!hasSetlistKey()) return { skipped: 'no SETLISTFM_API_KEY' };
  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const cached = await getAllCached();
  const due = d.shows.filter(s => s.date <= today && s.date >= from && isStale(cached[s.key], s.date, Date.now() + 36e5)).slice(0, max);
  const out = { checked: 0, found: 0 };
  for (const s of due) {
    try {
      const rec = await lookupSetlist(s, mbidFor(s.artist));
      await save(s.key, rec);
      out.checked++;
      if (rec.status === 'found') out.found++;
    } catch (e) {
      if (e.rateLimited) break;
    }
    await new Promise(r => setTimeout(r, 600));
  }
  return out;
}

// ── CMS: fill the Add show form from setlist.fm ──────────────
// Country and city in the sheet's own format: "Minneapolis, MN", "Glasgow" + Scotland, "Dublin" + Ireland.
const COUNTRY = { US: 'US', IE: 'Ireland', DE: 'Germany', SE: 'Sweden', NO: 'Norway', CA: 'Canada' };
const NATIONS = ['Scotland', 'England', 'Wales', 'Northern Ireland'];
const UK_CITY = { glasgow: 'Scotland', edinburgh: 'Scotland', aberdeen: 'Scotland', dundee: 'Scotland', belfast: 'Northern Ireland', cardiff: 'Wales' };
const isoDate = d => { const [dd, mm, yy] = String(d || '').split('-'); return yy ? `${yy}-${mm}-${dd}` : ''; };

export function toSheetShow(sl) {
  const c = sl.venue?.city || {};
  const code = c.country?.code || '';
  let city = String(c.name || '').replace(/^Saint /, 'St ');
  let country = COUNTRY[code] || c.country?.name || code;
  if (code === 'US' || code === 'CA') city = c.stateCode ? `${city}, ${c.stateCode}` : city;
  if (code === 'GB') country = NATIONS.find(n => n === c.state) || UK_CITY[norm(city)] || 'UK';
  const songs = (sl.sets?.set || []).reduce((n, set) => n + (set.song || []).filter(x => x.name && !x.tape).length, 0);
  return {
    id: sl.id, url: sl.url, date: isoDate(sl.eventDate),
    artist: sl.artist?.name || '', mbid: sl.artist?.mbid || '',
    venue: sl.venue?.name || '', venueId: sl.venue?.id || '', city, country,
    tour: sl.tour?.name || '', songs,
  };
}

// By setlist.fm link/id, or by artist (+ optional ISO date). Exact name matches first.
export async function findShows({ url = '', artist = '', date = '' }) {
  const id = String(url).match(/([0-9a-f]{6,8})(?:\.html)?\s*$/i)?.[1];
  if (url) {
    if (!id) throw new Error('That doesn’t look like a setlist.fm link');
    const sl = await get(`/setlist/${id}`, {});
    return sl ? [toSheetShow(sl)] : [];
  }
  if (!artist.trim()) throw new Error('Type an artist or paste a setlist.fm link');
  const [y, m, d] = String(date).split('-');
  const res = await get('/search/setlists', { artistName: artist.trim(), date: d ? `${d}-${m}-${y}` : '', year: !d && /^\d{4}$/.test(date) ? date : '' });
  const want = norm(artist);
  return (res?.setlist || []).map(toSheetShow)
    .sort((a, b) => (norm(b.artist) === want) - (norm(a.artist) === want))
    .slice(0, 20);
}

// Everyone else with a setlist at that venue on that day: the support acts (or the festival bill).
export async function sameBill(venueId, date, artist) {
  if (!/^[0-9a-f]{6,10}$/i.test(String(venueId)) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const [y, m, d] = date.split('-');
  const res = await get('/search/setlists', { venueId, date: `${d}-${m}-${y}` });
  const main = norm(artist);
  const seen = new Set();
  return (res?.setlist || []).map(sl => sl.artist?.name).filter(n => {
    const k = norm(n);
    if (!n || k === main || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

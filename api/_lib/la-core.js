import { findArtistImage } from '../../js/live-archive/artist-match.js';
// Live Archive data layer: Upstash store, sheet parsing, venue geocoding and artist lookup.
// Shared by api/live-archive.js and scripts/la-import.mjs. Files under api/_lib are not routes.
//
// Redis layout
//   la:venues        HASH  venueKey  -> JSON venue record
//   la:venue_alias   HASH  rawKey    -> canonical venueKey   (merged duplicates)
//   la:artists       HASH  slug      -> JSON artist record
//   la:artist_alias  HASH  rawSlug   -> canonical slug
//   la:shows         HASH  showKey   -> JSON { fav, note }   (CMS favourites for the Recap; showKey = date|artist-slug)
// venueKey = slugify(venue) + '|' + cityKey(city), identical to the front end's s.vkey.

export const K = {
  venues: 'la:venues',
  venueAlias: 'la:venue_alias',
  artists: 'la:artists',
  artistAlias: 'la:artist_alias',
  shows: 'la:shows',
  photos: 'la:photos', // photos uploaded in the CMS: 'artist:<slug>' / 'venue:<key>' / 'home:<id>' -> base64 JPEG
  home: 'la:home_photos', // STRING: JSON [{id, alt, w, h, v}] — the homepage "Focused on good times" carousel, in order
};

export const SHEETS_CSV_URL = 'https://docs.google.com/spreadsheets/d/1gxpotmHLzFGaP7GhPWzcEqILO8cB_U0H6YubtvwJ4R4/export?format=csv&gid=1073946958';
const UA = 'live-archive-sync/1.0';

// ── Upstash ─────────────────────────────────────

export function hasStore() {
  return !!(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

export async function redis(cmd) {
  const r = await fetch(process.env.UPSTASH_REDIS_REST_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

export async function pipeline(cmds) {
  if (!cmds.length) return [];
  const r = await fetch(`${process.env.UPSTASH_REDIS_REST_URL}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  const j = await r.json();
  return j.map(x => x.result);
}

function hashToObject(arr, parse = true) {
  const o = {};
  for (let i = 0; i < (arr || []).length; i += 2) {
    if (!parse) { o[arr[i]] = arr[i + 1]; continue; }
    try { o[arr[i]] = JSON.parse(arr[i + 1]); } catch {}
  }
  return o;
}

export async function getAll() {
  const [v, va, a, aa, sh] = await pipeline([
    ['HGETALL', K.venues], ['HGETALL', K.venueAlias], ['HGETALL', K.artists], ['HGETALL', K.artistAlias], ['HGETALL', K.shows],
  ]);
  return {
    venues: hashToObject(v),
    venueAliases: hashToObject(va, false),
    artists: hashToObject(a),
    artistAliases: hashToObject(aa, false),
    shows: hashToObject(sh),
  };
}

export async function getOne(hash, field) {
  const raw = await redis(['HGET', hash, field]);
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}

export async function putOne(hash, field, rec) {
  await redis(['HSET', hash, field, JSON.stringify(rec)]);
  return rec;
}

// ── Keys (must match js/live-archive/main.js) ──

export function slugify(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function cityKey(city) {
  return slugify(String(city || '').replace(/,?\s*[A-Z]{2}$/, ''));
}

export const venueKey = (venue, city) => `${slugify(venue)}|${cityKey(city)}`;

// ── Sheet ───────────────────────────────────────

function parseCSVLine(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

// Returns unique venues and acts found in the sheet.
export async function readSheet(fallbackText) {
  let text = fallbackText;
  if (!text) {
    const r = await fetch(SHEETS_CSV_URL);
    if (!r.ok) throw new Error(`Sheet fetch failed: ${r.status}`);
    text = await r.text();
  }
  const venues = new Map();
  const acts = new Map();
  const addAct = (name, festival) => {
    const slug = slugify(name);
    if (!slug) return;
    const a = acts.get(slug) || { slug, name, festival: false, count: 0 };
    a.count++;
    a.festival = a.festival || festival;
    acts.set(slug, a);
  };
  text.split('\n').slice(1).forEach(line => {
    if (!line.trim()) return;
    const c = parseCSVLine(line.trim()).map(x => x.trim());
    const [, artist, support, fest, , venue, city, country] = c;
    if (!artist) return;
    const festival = (fest || '').toLowerCase() === 'yes';
    addAct(artist, festival);
    (support || '').split(';').map(x => x.trim()).filter(Boolean).forEach(n => addAct(n, false));
    if (venue) {
      const key = venueKey(venue, city);
      const v = venues.get(key) || { key, name: venue, city, country, count: 0 };
      v.count++;
      venues.set(key, v);
    }
  });
  return { venues: [...venues.values()], acts: [...acts.values()] };
}

// ── HTTP helpers ────────────────────────────────

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Wikimedia (Wikipedia + Wikidata) rate-limits unidentified clients hard, so every
// call goes through one queue and 429s back off and retry.
let wmNext = 0;
async function wmGate() {
  const wait = wmNext - Date.now();
  wmNext = Math.max(Date.now(), wmNext) + 1000;
  if (wait > 0) await sleep(wait);
}

async function getJson(url, headers = {}) {
  const wm = /wikipedia\.org|wikidata\.org/.test(url);
  for (let attempt = 0; ; attempt++) {
    if (wm) await wmGate();
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
    if (r.status === 429 && attempt < 3) {
      const after = Number(r.headers.get('retry-after')) || [5, 20, 60][attempt];
      await sleep(after * 1000);
      continue;
    }
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.json();
  }
}

// Nominatim and MusicBrainz both ask for at most one request per second.
function throttled(gap) {
  let next = 0;
  return async fn => {
    const wait = next - Date.now();
    next = Math.max(Date.now(), next) + gap;
    if (wait > 0) await sleep(wait);
    return fn();
  };
}
const nomQ = throttled(1100);
const nominatim = path => nomQ(() => getJson(`https://nominatim.openstreetmap.org/${path}`, { 'Accept-Language': 'en' }));

// ── Venue geocoding ─────────────────────────────

const COUNTRY_NAMES = { US: 'USA', USA: 'USA', UK: 'United Kingdom' };
const VENUE_TYPES = new Set([
  'theatre', 'nightclub', 'arts_centre', 'stadium', 'music_venue', 'concert_hall', 'events_venue',
  'pub', 'bar', 'community_centre', 'park', 'sports_centre', 'exhibition_centre', 'cinema',
  'conference_centre', 'social_centre', 'restaurant', 'cafe', 'amphitheatre', 'festival_grounds',
  'ice_rink', 'arena', 'hall', 'university', 'college', 'casino', 'church', 'attraction', 'stage',
]);
const STOP = new Set(['the', 'a', 'of', 'and', 'at', 'club', 'hall', 'theatre', 'theater', 'venue', 'music', 'live']);

function tokens(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ').replace(/['’.]/g, '').split(/[^a-z0-9]+/).filter(Boolean)
    .map(t => (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t));
}

function similarity(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.length || !B.length) return 0;
  if (A.join(' ') === B.join(' ')) return 1;
  const sig = t => t.filter(x => !STOP.has(x));
  const sa = new Set(sig(A).length ? sig(A) : A), sb = new Set(sig(B).length ? sig(B) : B);
  let inter = 0;
  sa.forEach(x => { if (sb.has(x)) inter++; });
  return inter / Math.max(sa.size, sb.size);
}

function km(a, b) {
  const R = 6371, d = Math.PI / 180;
  const x = Math.sin((b[0] - a[0]) * d / 2) ** 2
    + Math.cos(a[0] * d) * Math.cos(b[0] * d) * Math.sin((b[1] - a[1]) * d / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function formatAddress(a = {}) {
  const street = [a.house_number, a.road || a.pedestrian || a.footway].filter(Boolean).join(' ');
  const locality = a.city || a.town || a.village || a.suburb || a.hamlet || '';
  const tail = [locality, a.postcode].filter(Boolean).join(' ');
  return [street, tail].filter(Boolean).join(', ');
}

const cityCache = new Map();
async function cityCentre(city, country) {
  const k = `${city}|${country}`;
  if (cityCache.has(k)) return cityCache.get(k);
  let c = null;
  try {
    const d = await nominatim(`search?format=jsonv2&limit=1&q=${encodeURIComponent([city, COUNTRY_NAMES[country] || country].filter(Boolean).join(', '))}`);
    if (d[0]) c = [parseFloat(d[0].lat), parseFloat(d[0].lon)];
  } catch {}
  cityCache.set(k, c);
  return c;
}

function candidate(r, name, centre) {
  const label = r.namedetails?.name || r.name || r.display_name.split(',')[0];
  const sim = Math.max(similarity(name, label), similarity(name, r.namedetails?.['name:en']), similarity(name, r.namedetails?.alt_name), similarity(name, r.namedetails?.old_name));
  const pt = [parseFloat(r.lat), parseFloat(r.lon)];
  const dist = centre ? km(centre, pt) : 0;
  const venueish = VENUE_TYPES.has(r.type) || ['amenity', 'leisure', 'building', 'tourism', 'entertainment'].includes(r.category);
  const score = sim + (venueish ? 0.15 : 0) - (dist > 40 ? 1 : dist > 15 ? 0.2 : 0);
  return {
    score, sim, dist, venueish,
    lat: pt[0], lng: pt[1],
    label,
    address: formatAddress(r.address),
    osm: r.osm_type && r.osm_id ? `${r.osm_type}/${r.osm_id}` : '',
    type: r.type,
  };
}

// Free-text search used by the CMS "look up" button.
export async function searchPlaces(q) {
  const d = await nominatim(`search?format=jsonv2&addressdetails=1&namedetails=1&limit=6&q=${encodeURIComponent(q)}`);
  return d.map(r => candidate(r, q, null)).map(({ lat, lng, label, address, osm, type }) => ({ lat, lng, label, address, osm, type }));
}

async function viaWikidata(name, centre) {
  if (!centre) return null;
  const s = await getJson(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=6&search=${encodeURIComponent(name)}`);
  const ids = (s.search || []).map(x => x.id);
  if (!ids.length) return null;
  const e = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels&languages=en&ids=${ids.join('|')}`);
  for (const id of ids) {
    const ent = e.entities?.[id];
    const v = ent?.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
    if (!v) continue;
    const pt = [v.latitude, v.longitude];
    if (km(centre, pt) > 30) continue;
    if (similarity(name, ent.labels?.en?.value) < 0.5) continue;
    let address = '';
    try {
      const rev = await nominatim(`reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${pt[0]}&lon=${pt[1]}`);
      address = formatAddress(rev.address);
    } catch {}
    return { lat: pt[0], lng: pt[1], address, wikidata: id };
  }
  return null;
}

// Best-effort coordinates + address for a venue.
// confidence: high (name match, venue-type place), medium, low, city (fell back to city centre).
export async function geocodeVenue({ name, city, country }) {
  const centre = await cityCentre(city, country);
  const place = [city, COUNTRY_NAMES[country] || country].filter(Boolean).join(', ');
  let cands = [];
  const run = async q => {
    try {
      const d = await nominatim(`search?format=jsonv2&addressdetails=1&namedetails=1&limit=6&${q}`);
      cands.push(...d.map(r => candidate(r, name, centre)).filter(c => c.dist <= 40));
    } catch {}
  };
  await run(`q=${encodeURIComponent(`${name}, ${place}`)}`);
  if (centre && !cands.some(c => c.sim >= 0.8)) {
    // Name-only search bounded to ~15km around the city catches places OSM names differently
    const [la, lo] = centre, d = 0.15;
    const bare = name.replace(/^the\s+/i, '');
    const box = `bounded=1&viewbox=${lo - d * 1.6},${la + d},${lo + d * 1.6},${la - d}`;
    await run(`${box}&q=${encodeURIComponent(bare)}`);
    const singular = bare.split(/\s+/).map(w => (w.length > 3 && /[^s]s$/i.test(w) ? w.slice(0, -1) : w)).join(' ');
    if (singular !== bare && !cands.some(c => c.sim >= 0.8)) await run(`${box}&q=${encodeURIComponent(singular)}`);
  }
  cands.sort((a, b) => b.score - a.score);
  const best = cands[0] || null;

  if (best && best.sim >= 0.5) {
    const confidence = best.sim >= 0.8 && best.venueish && best.dist <= 12 ? 'high' : best.sim >= 0.65 ? 'medium' : 'low';
    return { lat: best.lat, lng: best.lng, address: best.address, osm: best.osm, source: 'osm', confidence };
  }

  try {
    const w = await viaWikidata(name, centre);
    if (w) return { ...w, source: 'wikidata', confidence: 'medium' };
  } catch {}

  if (best) return { lat: best.lat, lng: best.lng, address: best.address, osm: best.osm, source: 'osm', confidence: 'low' };
  if (centre) return { lat: centre[0], lng: centre[1], address: '', source: 'city', confidence: 'city' };
  return { lat: null, lng: null, address: '', source: 'none', confidence: 'city' };
}

// ── Images (Wikipedia / Wikidata / MusicBrainz) ─

const WIDTH = 1200;
const WAPI = 'https://en.wikipedia.org/w/api.php?format=json&';

function pickPage(pages) {
  if (!pages) return null;
  const list = Object.values(pages).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  for (const p of list) {
    if (p.pageprops && 'disambiguation' in p.pageprops) continue;
    if (p.thumbnail?.source) return { image: p.thumbnail.source, wiki: p.title };
  }
  return null;
}
const byTitle = async t => pickPage((await getJson(`${WAPI}action=query&redirects=1&prop=pageimages|pageprops&piprop=thumbnail&pithumbsize=${WIDTH}&titles=${encodeURIComponent(t)}`)).query?.pages);
const safe = p => p.catch(() => null);

export async function resolveArtist(name, festival = false) {
  const r = await findArtistImage(name, { festival, get: url => getJson(url), deezer: true }).catch(() => null);
  return r || { image: null };
}

// Venue names are often generic ("Arches", "Academy"), so only accept a page whose title matches.
export async function resolveVenueImage(name, city) {
  const cityName = String(city || '').replace(/,?\s*[A-Z]{2}$/, '');
  const matches = p => p && similarity(name, String(p.wiki).replace(/\s*\(.*\)$/, '')) >= 0.6;
  const tries = [
    () => byTitle(`${name} (${cityName})`),
    () => byTitle(`${name} (venue)`),
    () => byTitle(`${name} (nightclub)`),
    // A bare title is only safe for distinctive, multi-word names ("Barrowland Ballroom", not "Arches")
    async () => (tokens(name).filter(t => !STOP.has(t)).length >= 2 ? byTitle(name) : null),
    async () => {
      const d = await getJson(`${WAPI}action=query&generator=search&gsrlimit=5&gsrsearch=${encodeURIComponent(`${name} ${cityName}`)}&prop=pageimages|pageprops&piprop=thumbnail&pithumbsize=${WIDTH}`);
      const pages = Object.values(d.query?.pages || {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      const hit = pages.find(p => p.thumbnail?.source && !(p.pageprops && 'disambiguation' in p.pageprops) && matches({ wiki: p.title }));
      return hit ? { image: hit.thumbnail.source, wiki: hit.title } : null;
    },
  ];
  for (const t of tries) {
    const p = await safe(t());
    if (matches(p)) return p.image;
  }
  return null;
}

// ── Record builders ─────────────────────────────

export async function buildVenue(v) {
  const g = await geocodeVenue(v);
  const image = await resolveVenueImage(v.name, v.city);
  return {
    key: v.key, name: v.name, city: v.city, country: v.country,
    address: g.address || '', lat: g.lat, lng: g.lng,
    source: g.source, confidence: g.confidence, osm: g.osm || '', wikidata: g.wikidata || '',
    image, verified: false, updatedAt: new Date().toISOString(),
  };
}

export async function buildArtist(a) {
  const r = await resolveArtist(a.name, a.festival);
  return {
    slug: a.slug, name: a.name, festival: !!a.festival,
    image: r.image || null, imageSource: r.imageSource || '', imagePos: '',
    wiki: r.wiki || '', mbid: r.mbid || '', wikidata: r.wikidata || '', deezer: r.deezer || '',
    theme: '', verified: false, updatedAt: new Date().toISOString(),
  };
}

// ── Sync: add anything in the sheet that the store doesn't know yet ──

export async function sync({ budgetMs = 45000, sheetText } = {}) {
  const start = Date.now();
  const { venues, acts } = await readSheet(sheetText);
  const [vk, va, ak, aa] = await pipeline([
    ['HKEYS', K.venues], ['HKEYS', K.venueAlias], ['HKEYS', K.artists], ['HKEYS', K.artistAlias],
  ]);
  const knownV = new Set([...(vk || []), ...(va || [])]);
  const knownA = new Set([...(ak || []), ...(aa || [])]);
  const missingV = venues.filter(v => !knownV.has(v.key));
  const missingA = acts.filter(a => !knownA.has(a.slug));
  const added = { venues: [], artists: [] };

  for (const v of missingV) {
    if (Date.now() - start > budgetMs) break;
    const rec = await buildVenue(v);
    await redis(['HSETNX', K.venues, v.key, JSON.stringify(rec)]);
    added.venues.push(v.key);
  }
  for (const a of missingA) {
    if (Date.now() - start > budgetMs) break;
    const rec = await buildArtist(a);
    await redis(['HSETNX', K.artists, a.slug, JSON.stringify(rec)]);
    added.artists.push(a.slug);
  }
  return {
    added,
    remaining: {
      venues: missingV.length - added.venues.length,
      artists: missingA.length - added.artists.length,
    },
  };
}

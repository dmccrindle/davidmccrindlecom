// Artist photo lookup shared by the browser and the importer.
// Wikidata-first: find items whose name matches exactly and that are performers,
// pick the best known one (most Wikipedia language editions), and prefer its Commons
// photo (P18) over the Wikipedia lead image, which is often a logo or album cover.

const WIDTH = 1200;
const WD = 'https://www.wikidata.org/w/api.php?format=json&origin=*&';
const WP = 'https://en.wikipedia.org/w/api.php?format=json&origin=*&';

// Instance-of values that mean "this is a performer"
const PERFORMER_TYPES = new Set([
  'Q5', // human
  'Q215380', // musical group
  'Q5741069', // rock band
  'Q2088357', // musical ensemble
  'Q9212979', // musical duo
  'Q281643', // trio
  'Q56816954', // pop group
  'Q105756498', // musical project
  'Q641066', // girl group
  'Q216337', // boy band
]);
const PERFORMER_DESC = /\b(band|musician|singer|rapper|dj|duo|trio|group|comedian|comic|songwriter|producer|composer|guitarist|drummer|bassist|pianist|vocalist|orchestra|choir|ensemble|artist|entertainer|poet|performer|act)\b/i;
// Never a real act, whatever else the entity claims (e.g. the Joker has a MusicBrainz id and the alias "Jack White")
const FICTIONAL_DESC = /\b(fictional|character|mascot)\b/i;
const NOT_PERFORMER_DESC = /\b(album|song|single|film|episode|novel|television|tv series|video game|book|painting|ship|genus|species|village|town|city|river|company|disambiguation)\b/i;
const FESTIVAL_DESC = /\b(festival|fest|event|concert series|gathering)\b/i;

export const normName = s => String(s || '')
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '')
  .replace(/\s*\(.*?\)\s*/g, ' ').replace(/[^a-z0-9]+/g, '');

const commons = file => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${WIDTH}`;
const claimIds = (ent, p) => (ent.claims?.[p] || []).map(c => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
const claimStr = (ent, p) => ent.claims?.[p]?.find(c => c.rank !== 'deprecated')?.mainsnak?.datavalue?.value;

const fetchJson = async url => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
};

function namesOf(ent) {
  const out = [ent.labels?.en?.value, ...(ent.aliases?.en || []).map(a => a.value)];
  const t = ent.sitelinks?.enwiki?.title;
  if (t) out.push(t);
  return out.filter(Boolean).map(normName);
}

function scoreEntity(ent, name, festival) {
  if (!namesOf(ent).includes(normName(name))) return -1;
  const desc = ent.descriptions?.en?.value || '';
  if (festival) {
    if (!FESTIVAL_DESC.test(desc) && !/festival/i.test(ent.labels?.en?.value || '')) return -1;
  } else {
    const types = claimIds(ent, 'P31');
    const hasMb = !!ent.claims?.P434;
    if (FICTIONAL_DESC.test(desc)) return -1;
    const descOk = PERFORMER_DESC.test(desc), descBad = NOT_PERFORMER_DESC.test(desc);
    // Groups count on type alone; people need a performer description (not every "Travis" is a musician)
    const group = types.some(t => t !== 'Q5' && PERFORMER_TYPES.has(t));
    if (!(hasMb || (group && !descBad) || (descOk && !descBad))) return -1;
  }
  const sitelinks = Object.keys(ent.sitelinks || {}).length;
  return sitelinks + (ent.claims?.P434 ? 25 : 0) + (ent.sitelinks?.enwiki ? 10 : 0) + (claimStr(ent, 'P18') ? 5 : 0);
}

async function leadImage(get, title) {
  const d = await get(`${WP}action=query&redirects=1&prop=pageimages|pageprops&piprop=thumbnail&pithumbsize=${WIDTH}&titles=${encodeURIComponent(title)}`);
  const p = Object.values(d.query?.pages || {})[0];
  if (!p || (p.pageprops && 'disambiguation' in p.pageprops)) return null;
  return p.thumbnail?.source || null;
}

// Deezer covers small acts Wikipedia doesn't. Exact names only, and skip catch-all
// profiles that merge every act with a common name (hundreds of albums).
async function viaDeezer(get, name) {
  const d = await get(`https://api.deezer.com/search/artist?limit=10&q=${encodeURIComponent(name)}`);
  const hit = (d.data || [])
    .filter(a => normName(a.name) === normName(name) && a.nb_album <= 150 && a.picture_xl && !a.picture_xl.includes('/artist//'))
    .sort((a, b) => b.nb_fan - a.nb_fan)[0];
  return hit ? { image: hit.picture_xl, imageSource: 'deezer', deezer: String(hit.id) } : null;
}

// Returns { image, imageSource, wiki, wikidata, mbid, desc } or null.
// get: url -> parsed JSON (lets the importer add throttling + a User-Agent).
// deezer: also try Deezer (server only; its API has no CORS headers).
export async function findArtistImage(name, { festival = false, get = fetchJson, mbid = '', deezer = false } = {}) {
  const wd = await wikidataMatch(get, name, festival, mbid).catch(() => null);
  if (wd?.image) return wd;
  const dz = deezer && !festival ? await viaDeezer(get, name).catch(() => null) : null;
  if (dz) return { ...(wd || {}), ...dz };
  return wd;
}

async function wikidataMatch(get, name, festival, mbid) {
  const queries = [name];
  if (/^the\s+/i.test(name)) queries.push(name.replace(/^the\s+/i, ''));
  else queries.push(`The ${name}`);

  const ids = new Set();
  for (const q of queries) {
    const s = await get(`${WD}action=wbsearchentities&language=en&uselang=en&type=item&limit=12&search=${encodeURIComponent(q)}`);
    (s.search || []).forEach(x => ids.add(x.id));
  }
  if (!ids.size) return null;
  const e = await get(`${WD}action=wbgetentities&props=labels|aliases|descriptions|claims|sitelinks&languages=en&ids=${[...ids].slice(0, 50).join('|')}`);
  const ents = Object.values(e.entities || {});

  // A known MusicBrainz id settles it outright
  let best = mbid ? ents.find(x => claimStr(x, 'P434') === mbid) : null;
  if (!best) {
    const ranked = ents.map(x => [scoreEntity(x, name, festival), x]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]);
    best = ranked[0]?.[1];
  }
  if (!best) return null;

  const out = {
    wikidata: best.id,
    wiki: best.sitelinks?.enwiki?.title || '',
    mbid: claimStr(best, 'P434') || mbid || '',
    desc: best.descriptions?.en?.value || '',
    image: null, imageSource: '',
  };
  const file = claimStr(best, 'P18');
  if (file) return { ...out, image: commons(file), imageSource: 'commons' };
  if (out.wiki) {
    const lead = await leadImage(get, out.wiki).catch(() => null);
    if (lead && !/logo|\.svg/i.test(lead)) return { ...out, image: lead, imageSource: 'wikipedia' };
  }
  return out;
}

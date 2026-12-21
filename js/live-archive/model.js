// Live Archive data model, shared by the site (main.js) and the share-card
// functions (api/la-page.js), so show numbers, slugs and counts always agree.
import { slugify, showKey } from './keys.js';

export const cityKey = city => slugify(String(city || '').replace(/,?\s*[A-Z]{2}$/, ''));

export function artistRecFrom(db, name) {
  const slug = slugify(name);
  return db.artists?.[db.artistAliases?.[slug] || slug] || null;
}

// `shows` is newest first (as parseData returns it); records are annotated in place.
// Favourites in the order David ranked them (ties by date)
export const byFavRank = (a, b) => a.favRank - b.favRank || a.date.localeCompare(b.date);

export function buildModel(shows, db) {
  const byNum = new Map();
  const artists = new Map();
  const venues = new Map();
  const artBySlug = new Map();
  const venBySlug = new Map();
  const canon = name => artistRecFrom(db, name)?.name || name;

  const asc = [...shows].reverse();
  const visits = new Map();
  const seen = new Map();
  asc.forEach((s, i) => {
    s.num = i + 1;
    const raw = slugify(s.venue) + '|' + cityKey(s.city);
    s.vkey = db.venueAliases?.[raw] || raw;
    const vr = db.venues?.[s.vkey];
    if (vr) {
      s.venue = vr.name || s.venue;
      s.city = vr.city || s.city;
      s.address = vr.address || '';
      if (vr.lat != null && vr.lng != null) { s.lat = vr.lat; s.lng = vr.lng; }
    }
    s.key = showKey(s);
    const meta = db.shows?.[s.key];
    s.fav = !!meta?.fav;
    // 1st / 2nd / 3rd favourite of the year; older unranked favourites sort after them
    s.favRank = s.fav ? ([1, 2, 3].includes(meta.fav) ? meta.fav : 9) : 0;
    s.note = meta?.note || s.notes || '';
    // Festival comes from the sheet; comedy is set in the CMS and stored with the show record
    s.kind = s.festival ? 'festival' : meta?.kind === 'comedy' ? 'comedy' : 'band';
    s.artist = canon(s.artist);
    if (s.support) s.support = s.support.split(';').map(x => canon(x.trim())).join('; ');
    const n = (visits.get(s.vkey) || 0) + 1;
    visits.set(s.vkey, n);
    s.venueNth = n;
    s.supports = (s.support || '').split(';').map(x => x.trim()).filter(Boolean);
    s.acts = s.festival ? s.supports : [s.artist, ...s.supports];
    // Count every appearance (headline or support) up to this show
    s.acts.forEach(name => seen.set(name, (seen.get(name) || 0) + 1));
    s.artistNth = seen.get(s.artist) || 0;
    byNum.set(s.num, s);
  });

  shows.forEach(s => {
    s.acts.forEach(name => {
      if (!artists.has(name)) artists.set(name, { name, slug: slugify(name), shows: [] });
      artists.get(name).shows.push(s);
    });
    if (!s.venue) return;
    if (!venues.has(s.vkey)) {
      venues.set(s.vkey, { key: s.vkey, name: s.venue, city: s.city, country: s.country, address: s.address || '', shows: [] });
    }
    venues.get(s.vkey).shows.push(s);
  });

  artists.forEach(a => artBySlug.set(a.slug, a));

  const baseCount = new Map();
  venues.forEach(v => baseCount.set(slugify(v.name), (baseCount.get(slugify(v.name)) || 0) + 1));
  venues.forEach(v => {
    const base = slugify(v.name);
    v.slug = baseCount.get(base) > 1 ? `${base}-${cityKey(v.city)}` : base;
    const located = v.shows.find(s => s.lat);
    v.lat = located?.lat;
    v.lng = located?.lng;
    venBySlug.set(v.slug, v);
  });

  return { byNum, artists, venues, artBySlug, venBySlug };
}

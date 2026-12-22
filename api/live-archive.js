// Live Archive venues + artists.
//   GET  /api/live-archive               public: all venues, artists and aliases
//   GET  /api/live-archive?action=photo&id=…  an uploaded artist/venue photo (api/_lib/la-photo.js)
//   GET  /api/live-archive?action=cron   Vercel cron (Bearer CRON_SECRET): add new venues/artists from the sheet,
//                                        then look for setlists for the last 60 days of shows
//   POST /api/live-archive {action, ...} CMS only (cms_token cookie)
//        saveShow {key, patch: {fav, note, kind}} favourites (fav = rank 1-3) for the yearly Recap; kind 'comedy' marks comedy shows
//        uploadPhoto {kind: 'artist'|'venue', id, data: 'data:image/jpeg;base64,...', imagePos}  David's own photo
//        removePhoto {kind, id}  drop it and go back to the automatic image
//   GET  /api/live-archive?action=homePhotos   public: the homepage carousel photos [{url, alt, w, h}]
//   POST homePhotoAdd {data, alt, w, h} / homePhotoRemove {id} / homePhotoOrder {ids}   CMS: manage them
import {
  K, hasStore, getAll, getOne, putOne, redis, pipeline, sync,
  geocodeVenue, searchPlaces, resolveArtist, resolveVenueImage,
} from './_lib/la-core.js';
import { loadData } from './_lib/la-share.js';
import { artistRecFrom } from '../js/live-archive/model.js';
import { SETLISTS, refreshRecent } from './_lib/setlistfm.js';
import { PHOTO_ID, photoUrl, isPhotoUrl, servePhoto } from './_lib/la-photo.js';

export const config = { maxDuration: 60 };

function getCookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : null;
}

async function isCms(req) {
  if (req.laDevBypass) return true; // set only by the local Vite dev middleware
  const token = getCookie(req, 'cms_token');
  const secret = process.env.CMS_SECRET;
  if (!token || !secret) return false;
  const { createHmac } = await import('crypto');
  return token === createHmac('sha256', secret).update('cms:authenticated').digest('hex');
}

const now = () => new Date().toISOString();
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const str = v => (v == null ? '' : String(v).trim());

// Fields the CMS may edit
const VENUE_FIELDS = { name: str, city: str, country: str, address: str, lat: num, lng: num, image: str, imagePos: str, verified: Boolean };
const ARTIST_FIELDS = { name: str, image: str, imagePos: str, theme: str, mbid: str, verified: Boolean };

function applyPatch(rec, patch, fields) {
  for (const [k, fn] of Object.entries(fields)) if (k in (patch || {})) rec[k] = fn(patch[k]);
  rec.updatedAt = now();
  return rec;
}

// Uploaded photos live in their own hash; the record's image points at /api/live-archive?action=photo.
const MAX_PHOTO = 650 * 1024;
const photoTarget = kind => (kind === 'venue' ? { kind: 'venue', hash: K.venues } : { kind: 'artist', hash: K.artists });
const isUpload = isPhotoUrl;
// When a record stops using its uploaded photo, delete the stored bytes.
async function dropPhoto(kind, id, before, after) {
  if (isUpload(before) && before !== after) await redis(['HDEL', K.photos, `${kind}:${id}`]);
}

// Point every alias of `from` (and `from` itself) at `into`.
async function merge(aliasHash, recHash, from, into) {
  if (!from || !into || from === into) throw new Error('from and into must differ');
  const aliases = await redis(['HGETALL', aliasHash]) || [];
  const cmds = [['HSET', aliasHash, from, into], ['HDEL', recHash, from]];
  for (let i = 0; i < aliases.length; i += 2) if (aliases[i + 1] === from) cmds.push(['HSET', aliasHash, aliases[i], into]);
  await pipeline(cmds);
}

// Homepage carousel photos: the order + captions in one JSON list, the bytes in the photos hash.
async function homeList() {
  try { const l = JSON.parse(await redis(['GET', K.home]) || '[]'); return Array.isArray(l) ? l : []; }
  catch { return []; }
}
const homeOut = p => ({ id: p.id, alt: p.alt || '', w: p.w || 0, h: p.h || 0,
  url: `/api/live-archive?action=photo&id=${encodeURIComponent('home:' + p.id)}&v=${p.v || '0'}` });

export default async function handler(req, res) {
  if (!hasStore()) return res.status(503).json({ error: 'Upstash is not configured' });
  const action = req.query?.action || req.body?.action;

  try {
    if (req.method === 'GET' && !action) {
      res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=86400');
      return res.status(200).json(await getAll());
    }

    if (req.method === 'GET' && action === 'photo') return await servePhoto(req, res);

    if (req.method === 'GET' && action === 'homePhotos') {
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=86400');
      return res.status(200).json((await homeList()).map(homeOut));
    }

    if (req.method === 'GET' && action === 'cron') {
      const secret = process.env.CRON_SECRET;
      if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).end();
      const synced = await sync({ budgetMs: 35000 });
      // Then pick up setlists added since recent shows (they often appear a few days later)
      let setlists = null;
      try {
        const d = await loadData();
        setlists = await refreshRecent(d, {
          getAllCached: async () => {
            const raw = await redis(['HGETALL', SETLISTS]) || [];
            const o = {};
            for (let i = 0; i < raw.length; i += 2) { try { o[raw[i]] = JSON.parse(raw[i + 1]); } catch {} }
            return o;
          },
          save: (key, rec) => putOne(SETLISTS, key, rec),
          mbidFor: name => artistRecFrom(d.db, name)?.mbid,
        });
      } catch (e) { setlists = { error: e.message }; }
      return res.status(200).json({ ...synced, setlists });
    }

    if (req.method !== 'POST') return res.status(405).end();
    if (!await isCms(req)) return res.status(401).json({ error: 'Unauthorized' });
    const b = req.body || {};

    switch (action) {
      case 'sync':
        return res.status(200).json(await sync({ budgetMs: 40000 }));

      case 'search':
        return res.status(200).json(await searchPlaces(str(b.q)));

      case 'saveVenue': {
        const rec = await getOne(K.venues, b.key);
        if (!rec) return res.status(404).json({ error: 'No such venue' });
        const before = rec.image;
        applyPatch(rec, b.patch, VENUE_FIELDS);
        if (rec.image !== before) { await dropPhoto('venue', b.key, before, rec.image); if (!isUpload(rec.image)) rec.imageSource = rec.image ? 'url' : ''; }
        if (b.patch && ('lat' in b.patch || 'lng' in b.patch)) { rec.source = 'manual'; rec.confidence = 'high'; }
        return res.status(200).json(await putOne(K.venues, b.key, rec));
      }

      case 'regeocodeVenue': {
        const rec = await getOne(K.venues, b.key);
        if (!rec) return res.status(404).json({ error: 'No such venue' });
        const g = await geocodeVenue(rec);
        Object.assign(rec, { lat: g.lat, lng: g.lng, address: g.address || rec.address, source: g.source, confidence: g.confidence, osm: g.osm || '', verified: false, updatedAt: now() });
        if (!rec.image) rec.image = await resolveVenueImage(rec.name, rec.city);  // keeps an uploaded photo
        return res.status(200).json(await putOne(K.venues, b.key, rec));
      }

      case 'mergeVenue':
        await merge(K.venueAlias, K.venues, b.from, b.into);
        return res.status(200).json({ ok: true });

      case 'unmergeVenue':
        await redis(['HDEL', K.venueAlias, b.alias]);
        return res.status(200).json({ ok: true });

      case 'saveArtist': {
        const rec = await getOne(K.artists, b.slug);
        if (!rec) return res.status(404).json({ error: 'No such artist' });
        const before = rec.image;
        applyPatch(rec, b.patch, ARTIST_FIELDS);
        if (rec.image !== before) { await dropPhoto('artist', b.slug, before, rec.image); if (!isUpload(rec.image)) rec.imageSource = rec.image ? 'url' : ''; }
        return res.status(200).json(await putOne(K.artists, b.slug, rec));
      }

      case 'refreshArtist': {
        const rec = await getOne(K.artists, b.slug);
        if (!rec) return res.status(404).json({ error: 'No such artist' });
        const r = await resolveArtist(rec.name, rec.festival);
        await dropPhoto('artist', b.slug, rec.image, r.image);
        Object.assign(rec, { image: r.image, imageSource: r.imageSource || '', wiki: r.wiki || '', mbid: r.mbid || rec.mbid || '', wikidata: r.wikidata || rec.wikidata || '', updatedAt: now() });
        return res.status(200).json(await putOne(K.artists, b.slug, rec));
      }

      case 'saveShow': {
        // Favourite flag + one-line note, keyed by date|artist-slug (created on first save)
        if (!/^\d{4}-\d{2}-\d{2}\|[a-z0-9-]+$/.test(str(b.key))) return res.status(400).json({ error: 'Bad show key' });
        const rec = (await getOne(K.shows, b.key)) || { fav: false, note: '' };
        // fav is a rank (1st/2nd/3rd of the year), or true for an older unranked favourite
        if ('fav' in (b.patch || {})) {
          const f = b.patch.fav;
          rec.fav = [1, 2, 3].includes(f) ? f : !!f;
        }
        if ('note' in (b.patch || {})) rec.note = str(b.patch.note).slice(0, 200);
        // Festival lives in the sheet; comedy (which the sheet can't hold) lives here
        if ('kind' in (b.patch || {})) rec.kind = b.patch.kind === 'comedy' ? 'comedy' : '';
        if (!rec.kind) delete rec.kind;
        rec.updatedAt = now();
        if (!rec.fav && !rec.note && !rec.kind) { await redis(['HDEL', K.shows, b.key]); return res.status(200).json({ ...rec, key: b.key }); }
        return res.status(200).json(await putOne(K.shows, b.key, rec));
      }

      case 'uploadPhoto': {
        const { kind, hash } = photoTarget(b.kind);
        const id = str(b.id);
        if (!PHOTO_ID.test(`${kind}:${id}`)) return res.status(400).json({ error: 'Bad id' });
        const rec = await getOne(hash, id);
        if (!rec) return res.status(404).json({ error: `No such ${kind}` });
        const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(str(b.data));
        if (!m) return res.status(400).json({ error: 'Send the photo as a JPEG' });
        const bytes = Buffer.from(m[1], 'base64');
        if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return res.status(400).json({ error: 'That is not a JPEG' });
        if (bytes.length > MAX_PHOTO) return res.status(413).json({ error: 'Photo is too large' });
        await redis(['HSET', K.photos, `${kind}:${id}`, m[1]]);
        rec.image = photoUrl(`${kind}:${id}`);
        rec.imageSource = 'upload';
        rec.imagePos = str(b.imagePos);
        rec.updatedAt = now();
        return res.status(200).json(await putOne(hash, id, rec));
      }

      case 'removePhoto': {
        // Back to the automatic image (Wikipedia / Deezer / etc.)
        const { kind, hash } = photoTarget(b.kind);
        const id = str(b.id);
        const rec = await getOne(hash, id);
        if (!rec) return res.status(404).json({ error: `No such ${kind}` });
        await redis(['HDEL', K.photos, `${kind}:${id}`]);
        if (kind === 'artist') {
          const r = await resolveArtist(rec.name, rec.festival);
          Object.assign(rec, { image: r.image || null, imageSource: r.imageSource || '', imagePos: '' });
        } else {
          Object.assign(rec, { image: (await resolveVenueImage(rec.name, rec.city)) || null, imageSource: '', imagePos: '' });
        }
        rec.updatedAt = now();
        return res.status(200).json(await putOne(hash, id, rec));
      }

      case 'homePhotoAdd': {
        const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(str(b.data));
        if (!m) return res.status(400).json({ error: 'Send the photo as a JPEG' });
        const bytes = Buffer.from(m[1], 'base64');
        if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return res.status(400).json({ error: 'That is not a JPEG' });
        if (bytes.length > MAX_PHOTO) return res.status(413).json({ error: 'Photo is too large' });
        const list = await homeList();
        if (list.length >= 60) return res.status(400).json({ error: 'That is plenty of photos. Remove some first.' });
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        await redis(['HSET', K.photos, `home:${id}`, m[1]]);
        list.unshift({ id, alt: str(b.alt).slice(0, 200), w: Number(b.w) || 0, h: Number(b.h) || 0, v: Date.now().toString(36) });
        await redis(['SET', K.home, JSON.stringify(list)]);
        return res.status(200).json(list.map(homeOut));
      }

      case 'homePhotoRemove': {
        const list = await homeList();
        const next = list.filter(p => p.id !== str(b.id));
        if (next.length === list.length) return res.status(404).json({ error: 'No such photo' });
        await redis(['HDEL', K.photos, `home:${str(b.id)}`]);
        await redis(['SET', K.home, JSON.stringify(next)]);
        return res.status(200).json(next.map(homeOut));
      }

      case 'homePhotoOrder': {
        // ids in the new order; also used to edit a caption: {ids, alt: {id: text}}
        const list = await homeList();
        const byId = new Map(list.map(p => [p.id, p]));
        const ids = Array.isArray(b.ids) ? b.ids.map(str) : [];
        const next = ids.map(id => byId.get(id)).filter(Boolean);
        for (const p of list) if (!next.includes(p)) next.push(p);
        if (b.alt && typeof b.alt === 'object') for (const p of next) if (p.id in b.alt) p.alt = str(b.alt[p.id]).slice(0, 200);
        await redis(['SET', K.home, JSON.stringify(next)]);
        return res.status(200).json(next.map(homeOut));
      }

      case 'mergeArtist':
        await merge(K.artistAlias, K.artists, b.from, b.into);
        return res.status(200).json({ ok: true });

      case 'unmergeArtist':
        await redis(['HDEL', K.artistAlias, b.alias]);
        return res.status(200).json({ ok: true });

      default:
        return res.status(400).json({ error: 'Unknown action' });
    }
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}

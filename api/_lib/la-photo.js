// Photos David uploads in the CMS for artists and venues, served by
//   GET /api/live-archive?action=photo&id=artist:<slug>&v=<version>   ->  image/jpeg
// (part of the live-archive function: the Hobby plan allows 12 functions). The URL carries
// a version, so the response can be cached forever.
import { K, redis } from './la-core.js';

export const PHOTO_ID = /^(artist|venue|home):[a-z0-9|-]{1,160}$/;
export const photoUrl = id => `/api/live-archive?action=photo&id=${encodeURIComponent(id)}&v=${Date.now().toString(36)}`;
export const isPhotoUrl = url => /^\/api\/live-archive\?action=photo&/.test(String(url || ''));

export async function servePhoto(req, res) {
  const id = String(req.query?.id || '');
  if (!PHOTO_ID.test(id)) return res.status(404).end();
  const b64 = await redis(['HGET', K.photos, id]);
  if (!b64) return res.status(404).end();
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  return res.status(200).end(Buffer.from(b64, 'base64'));
}

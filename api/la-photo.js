// Photos David uploads in the CMS for artists and venues.
//   GET /api/la-photo?id=artist:<slug>&v=<version>   ->  image/jpeg
// The URL carries a version, so the response can be cached forever.
import { K, hasStore, redis } from './_lib/la-core.js';

export const PHOTO_ID = /^(artist|venue):[a-z0-9|-]{1,160}$/;

export default async function handler(req, res) {
  const id = String(req.query?.id || '');
  if (!PHOTO_ID.test(id) || !hasStore()) return res.status(404).end();
  try {
    const b64 = await redis(['HGET', K.photos, id]);
    if (!b64) return res.status(404).end();
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.status(200).end(Buffer.from(b64, 'base64'));
  } catch {
    return res.status(500).end();
  }
}

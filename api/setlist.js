// A show's setlist: GET /api/setlist?key=2025-07-30|oasis
// Served from the la:setlists cache; on a miss (or a stale miss) it's looked up on setlist.fm
// and cached. The key must be a real show in the sheet, so this can't be used to make
// arbitrary setlist.fm calls.
import { hasStore, getOne, putOne } from './_lib/la-core.js';
import { loadData } from './_lib/la-share.js';
import { artistRecFrom } from '../js/live-archive/model.js';
import { SETLISTS, hasSetlistKey, lookupSetlist, isStale, findShows, sameBill } from './_lib/setlistfm.js';

// CMS only (it spends setlist.fm quota): look up shows to fill in the Add show form.
//   GET /api/setlist?action=find&url=<setlist.fm link>   or   &artist=<name>&date=<YYYY-MM-DD | YYYY>
//   GET /api/setlist?action=bill&venueId=<id>&date=<YYYY-MM-DD>&artist=<headliner>
async function isCms(req) {
  if (req.laDevBypass) return true; // set only by the local Vite dev middleware
  const m = (req.headers?.cookie || '').match(/(?:^|; )cms_token=([^;]*)/);
  const secret = process.env.CMS_SECRET;
  if (!m || !secret) return false;
  const { createHmac } = await import('crypto');
  return decodeURIComponent(m[1]) === createHmac('sha256', secret).update('cms:authenticated').digest('hex');
}
async function cmsAction(req, res) {
  if (!await isCms(req)) return res.status(401).json({ error: 'Unauthorized' });
  if (!hasSetlistKey()) return res.status(503).json({ error: 'The setlist.fm API key is not set' });
  res.setHeader('Cache-Control', 'private, no-store');
  const q = req.query;
  try {
    if (q.action === 'find') return res.status(200).json(await findShows({ url: String(q.url || ''), artist: String(q.artist || ''), date: String(q.date || '') }));
    if (q.action === 'bill') return res.status(200).json(await sameBill(String(q.venueId || ''), String(q.date || ''), String(q.artist || '')));
    return res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    return res.status(e.rateLimited ? 429 : 400).json({ error: e.rateLimited ? 'setlist.fm is busy. Try again in a moment.' : e.message });
  }
}

// What the page needs (drops bookkeeping fields)
export const publicRec = r => (r ? { status: r.status, url: r.url || '', tour: r.tour || '', songs: r.songs || 0, sets: r.sets || [] } : { status: 'none' });

export default async function handler(req, res) {
  if (req.query.action) return cmsAction(req, res);
  const key = String(req.query.key || '');
  if (!/^\d{4}-\d{2}-\d{2}\|[a-z0-9-]+$/.test(key)) return res.status(400).json({ error: 'Bad show key' });
  if (!hasStore()) return res.status(503).json({ error: 'Store not configured' });
  try {
    let rec = await getOne(SETLISTS, key);
    const date = key.slice(0, 10);
    if (isStale(rec, date) && hasSetlistKey() && date <= new Date().toISOString().slice(0, 10)) {
      const d = await loadData();
      const show = d.shows.find(s => s.key === key);
      if (!show) return res.status(404).json({ error: 'No such show' });
      try {
        rec = await lookupSetlist(show, artistRecFrom(d.db, show.artist)?.mbid);
        await putOne(SETLISTS, key, rec);
      } catch (e) {
        console.error('setlist lookup', key, e.message); // keep whatever we had; try again next visit
      }
    }
    res.setHeader('Cache-Control', rec?.status === 'found' || rec?.status === 'skip'
      ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
      : 'public, max-age=300, s-maxage=3600');
    if (!rec && !hasSetlistKey()) return res.status(200).json({ status: 'skip' }); // not set up yet: the page hides the section
    return res.status(200).json(publicRec(rec));
  } catch (e) {
    console.error('setlist', e);
    return res.status(500).json({ error: 'Could not load the setlist' });
  }
}

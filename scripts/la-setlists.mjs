#!/usr/bin/env node
// Backfill setlists from setlist.fm into Upstash (la:setlists), so show pages don't have
// to look them up on first visit.
//
//   node scripts/la-setlists.mjs             look up every show with no cached record (resumable)
//   node scripts/la-setlists.mjs --retry     also retry cached misses that are due (see isStale)
//   node scripts/la-setlists.mjs --dry       look up 10 shows and print, without writing
//
// Reads SETLISTFM_API_KEY and UPSTASH_REDIS_REST_URL / _TOKEN from the environment or .env.local.
// setlist.fm allows 2 requests a second and 1,440 a day on a standard key, so this goes
// slowly and stops at the daily limit; run it again the next day to carry on.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const f of ['.env.local', '.env.production.local']) {
  const p = path.join(ROOT, f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)="?([^"]*)"?$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const { pipeline, hasStore } = await import('../api/_lib/la-core.js');
const { loadData } = await import('../api/_lib/la-share.js');
const { artistRecFrom } = await import('../js/live-archive/model.js');
const { SETLISTS, hasSetlistKey, lookupSetlist, isStale } = await import('../api/_lib/setlistfm.js');

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry'), RETRY = args.has('--retry');
if (!hasSetlistKey()) { console.error('Set SETLISTFM_API_KEY (in .env.local) first.'); process.exit(1); }
if (!hasStore() && !DRY) { console.error('Upstash credentials missing.'); process.exit(1); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const d = await loadData();
const cached = {};
if (hasStore()) {
  const [raw] = await pipeline([['HGETALL', SETLISTS]]);
  for (let i = 0; i < (raw || []).length; i += 2) { try { cached[raw[i]] = JSON.parse(raw[i + 1]); } catch {} }
}

const today = new Date().toISOString().slice(0, 10);
const todo = d.shows.filter(s => s.date <= today && (RETRY ? isStale(cached[s.key], s.date) : !cached[s.key]));
console.log(`${d.shows.length} shows, ${Object.keys(cached).length} cached, ${todo.length} to look up`);

const tally = {};
let calls = 0;
for (const s of DRY ? todo.slice(0, 10) : todo) {
  if (calls >= 1300) { console.log('Stopping near the daily limit; run again tomorrow.'); break; }
  let rec;
  try {
    rec = await lookupSetlist(s, artistRecFrom(d.db, s.artist)?.mbid);
  } catch (e) {
    if (e.rateLimited) { console.log('Rate limited; waiting a minute'); await sleep(60000); continue; }
    console.log(`  ! ${s.date} ${s.artist}: ${e.message}`);
    continue;
  }
  calls += rec.status === 'skip' ? 0 : 2; // up to two searches per show
  tally[rec.status] = (tally[rec.status] || 0) + 1;
  console.log(`${rec.status.padEnd(5)} ${s.date} ${s.artist}${rec.songs ? ` (${rec.songs} songs)` : ''}`);
  if (!DRY) await pipeline([['HSET', SETLISTS, s.key, JSON.stringify(rec)]]);
  if (rec.status !== 'skip') await sleep(1100);
}
console.log(tally);

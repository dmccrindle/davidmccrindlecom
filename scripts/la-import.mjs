#!/usr/bin/env node
// Build the Live Archive venue + artist seed, then optionally push it to Upstash.
//
//   node scripts/la-import.mjs                 look up everything missing from scripts/la-seed.json (resumable)
//   node scripts/la-import.mjs --venues        venues only   (--artists for artists only)
//   node scripts/la-import.mjs --venues --redo-all   re-run every venue lookup
//   node scripts/la-import.mjs --push          write the seed to Upstash, keeping records already there
//   node scripts/la-import.mjs --push --force  overwrite records already in Upstash
//
// --push reads UPSTASH_REDIS_REST_URL / _TOKEN from the environment or .env.local
// (get it with: vercel env pull .env.local).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSheet, buildVenue, buildArtist, pipeline, hasStore, K } from '../api/_lib/la-core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEED = path.join(ROOT, 'scripts/la-seed.json');
const args = new Set(process.argv.slice(2));

// Theme picks that used to be hard-coded in js/live-archive/themes.js
const THEME_OVERRIDES = {
  'black-rebel-motorcycle-club': 'electric',
  'oasis': 'orange',
  'olivia-rodrigo': 'forest',
};

// Upstash keys are Production-only in Vercel, so also read .env.production.local
// (vercel env pull --environment=production .env.production.local).
function loadEnvLocal() {
  for (const name of ['.env.local', '.env.production.local']) {
    const f = path.join(ROOT, name);
    if (!fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const loadSeed = () => (fs.existsSync(SEED) ? JSON.parse(fs.readFileSync(SEED, 'utf8')) : { venues: {}, artists: {} });
const saveSeed = s => fs.writeFileSync(SEED, JSON.stringify(s, null, 1));

async function build() {
  let sheetText = null;
  try {
    const { SHEETS_CSV_URL } = await import('../api/_lib/la-core.js');
    const r = await fetch(SHEETS_CSV_URL);
    if (r.ok) sheetText = await r.text();
  } catch {}
  if (!sheetText) {
    console.log('Sheet unavailable, using public/data/concerts.csv');
    sheetText = fs.readFileSync(path.join(ROOT, 'public/data/concerts.csv'), 'utf8');
  }
  const { venues, acts } = await readSheet(sheetText);
  const seed = loadSeed();
  const doV = !args.has('--artists'), doA = !args.has('--venues');

  if (doV) {
    // --redo rebuilds venues that aren't high confidence (or all of them with --redo-all)
    // --redo-before=<ISO date> rebuilds venues looked up before that time
    const before = [...args].find(a => a.startsWith('--redo-before='))?.split('=')[1];
    const redo = v => args.has('--redo-all')
      || (args.has('--redo') && seed.venues[v.key]?.confidence !== 'high')
      || (before && (seed.venues[v.key]?.updatedAt || '') < before);
    const todo = venues.filter(v => !seed.venues[v.key] || redo(v)).sort((a, b) => b.count - a.count);
    console.log(`Venues: ${venues.length} total, ${todo.length} to look up`);
    for (const [i, v] of todo.entries()) {
      const rec = await buildVenue(v);
      seed.venues[v.key] = rec;
      saveSeed(seed);
      console.log(`  [${i + 1}/${todo.length}] ${rec.confidence.padEnd(6)} ${v.name}, ${v.city}  ${rec.address || ''}`);
    }
  }

  if (doA) {
    const todo = acts.filter(a => !seed.artists[a.slug]).sort((a, b) => b.count - a.count);
    console.log(`Artists: ${acts.length} total, ${todo.length} to look up`);
    for (const [i, a] of todo.entries()) {
      const rec = await buildArtist(a);
      if (THEME_OVERRIDES[a.slug]) rec.theme = THEME_OVERRIDES[a.slug];
      seed.artists[a.slug] = rec;
      saveSeed(seed);
      console.log(`  [${i + 1}/${todo.length}] ${(rec.imageSource || '---').padEnd(9)} ${a.name}  ${rec.wiki || ''}`);
    }
  }

  const vs = Object.values(seed.venues);
  const tally = vs.reduce((t, v) => ((t[v.confidence] = (t[v.confidence] || 0) + 1), t), {});
  const withImg = Object.values(seed.artists).filter(a => a.image).length;
  console.log(`\nSeed: ${vs.length} venues`, tally, `| ${Object.keys(seed.artists).length} artists, ${withImg} with images`);
}

async function push() {
  loadEnvLocal();
  if (!hasStore()) {
    console.error('Missing UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN. Run: vercel env pull .env.local');
    process.exit(1);
  }
  const seed = loadSeed();
  const op = args.has('--force') ? 'HSET' : 'HSETNX';
  const cmds = [
    ...Object.entries(seed.venues).map(([k, v]) => [op, K.venues, k, JSON.stringify(v)]),
    ...Object.entries(seed.artists).map(([k, a]) => [op, K.artists, k, JSON.stringify(a)]),
  ];
  let written = 0;
  for (let i = 0; i < cmds.length; i += 200) {
    const out = await pipeline(cmds.slice(i, i + 200));
    written += out.filter(x => x === 1).length;
  }
  console.log(`Pushed with ${op}: ${written} new of ${cmds.length} records`);
}

(args.has('--push') ? push() : build()).catch(e => { console.error(e); process.exit(1); });

// Artist and venue photos. Records from the Live Archive store win; anything the store
// doesn't know yet falls back to an exact-name Wikidata match (artist-match.js), cached in localStorage.

const LS_KEY = 'live-archive:img:v2';
const WIDTH = 1200;
const WAPI = 'https://en.wikipedia.org/w/api.php?format=json&origin=*&';

import { findArtistImage } from './artist-match.js';

let cache = null;

const slug = s => String(s || '').toLowerCase().replace(/['’]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const cityKey = c => slug(String(c || '').replace(/,?\s*[A-Z]{2}$/, ''));
const DBI = { artists: new Map(), venues: new Map() };

// Index store records by the keys the markup carries (name, plus city key for venues).
export function setImageDb(db) {
  DBI.artists.clear(); DBI.venues.clear();
  Object.entries(db.artists || {}).forEach(([k, a]) => { DBI.artists.set(k, a); DBI.artists.set(slug(a.name), a); });
  Object.entries(db.artistAliases || {}).forEach(([alias, k]) => { if (db.artists?.[k]) DBI.artists.set(alias, db.artists[k]); });
  Object.entries(db.venues || {}).forEach(([k, v]) => { DBI.venues.set(k, v); DBI.venues.set(`${slug(v.name)}|${cityKey(v.city)}`, v); });
}

function dbRecord(name, type, ctx) {
  return type === 'venue' ? DBI.venues.get(`${slug(name)}|${ctx}`) : DBI.artists.get(slug(name));
}
const inflight = {};

function load() {
  if (!cache) {
    try { cache = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { cache = {}; }
  }
  return cache;
}

function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(cache)); } catch {}
}

async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

function pickPage(pages) {
  if (!pages) return null;
  const list = Object.values(pages).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  for (const p of list) {
    if (p.pageprops && 'disambiguation' in p.pageprops) continue;
    if (p.thumbnail?.source) return p.thumbnail.source;
  }
  return null;
}

async function byTitle(title) {
  const d = await json(`${WAPI}action=query&redirects=1&prop=pageimages|pageprops&piprop=thumbnail&pithumbsize=${WIDTH}&titles=${encodeURIComponent(title)}`);
  return pickPage(d.query?.pages);
}

async function bySearch(q) {
  const d = await json(`${WAPI}action=query&generator=search&gsrlimit=3&gsrsearch=${encodeURIComponent(q)}&prop=pageimages|pageprops&piprop=thumbnail&pithumbsize=${WIDTH}`);
  return pickPage(d.query?.pages);
}

const safe = p => p.catch(() => null);

async function resolve(name, type, ctx) {
  // Only accept an exact-name performer match; a coloured name tile beats a wrong photo
  if (type === 'artist' || type === 'festival') {
    return (await safe(findArtistImage(name, { festival: type === 'festival' })))?.image || null;
  }
  return (await safe(byTitle(name))) || (await safe(bySearch(`${name} ${ctx} venue`)));
}

export function getImage(name, type, ctx = '') {
  const rec = dbRecord(name, type, ctx);
  if (rec && rec.image) return Promise.resolve(rec.image);
  if (rec && 'image' in rec && rec.verified) return Promise.resolve(null);
  const key = `${type}:${name}`;
  const c = load();
  if (key in c) return Promise.resolve(c[key]);
  if (inflight[key]) return inflight[key];
  inflight[key] = resolve(name, type, ctx).catch(() => null).then(url => {
    c[key] = url || null;
    save();
    delete inflight[key];
    return url || null;
  });
  return inflight[key];
}

// Fill every <img data-img-name> under root once its URL resolves.
// Load one <img data-img-name> (safe to call repeatedly).
export function loadImg(img) {
  if (img.dataset.imgState) return;
  img.dataset.imgState = 'loading';
  const { imgName, imgType, imgCtx = '' } = img.dataset;
  const pos = dbRecord(imgName, imgType, imgCtx)?.imagePos;
  if (pos) img.style.objectPosition = pos;
  getImage(imgName, imgType, imgCtx).then(url => {
    if (!img.isConnected) return;
    if (!url) { img.closest('[data-img-box]')?.classList.add('noimg'); return; }
    img.onload = () => img.classList.add('loaded');
    img.src = url;
  });
}

// Lazy images wait until they're near the viewport; hover images wait for loadImg().
const io = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  entries.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); loadImg(e.target); } });
}, { rootMargin: '200px' }) : null;

// Fill every <img data-img-name> under root once its URL resolves.
export function hydrateImages(root) {
  root.querySelectorAll('img[data-img-name]').forEach(img => {
    if ('imgHover' in img.dataset) return;
    if ('imgLazy' in img.dataset && io) io.observe(img);
    else loadImg(img);
  });
}

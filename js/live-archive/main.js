import '../analytics.js';
import '../../css/live-archive.css';
import { parseData, fetchShowsCsv, applyGeocodedCoords, esc } from '../concert-archive/data.js';
import { loadVenueCoords } from '../concert-archive/venue-geocode.js';
import { setOnBatchComplete } from '../concert-archive/venue-geocode.js';
import { themeFor, themeStyle, setThemeDb } from './themes.js';
import { hydrateImages, setImageDb, getImage, loadImg } from './images.js';
import { buildModel, byFavRank } from './model.js';
import { openRecap, closeRecap } from './recap.js';
import { openStats, closeStats, STAT_TABS } from './stats.js';
import * as MAP from './map.js';

const BASE = '/live-archive';
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAY = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

let SHOWS = [];
const BY_NUM = new Map();
const ARTISTS = new Map();
const VENUES = new Map();
const ART_BY_SLUG = new Map();
const VEN_BY_SLUG = new Map();

// Venue + artist records from Upstash (via /api/live-archive). Empty if unavailable.
const DB = { venues: {}, venueAliases: {}, artists: {}, artistAliases: {}, shows: {}, ok: false };

// Raw JSON text of the archive records, or null if unavailable
async function fetchDbText() {
  try {
    const r = await fetch('/api/live-archive');
    return r.ok ? await r.text() : null;
  } catch { return null; }
}
function setDb(text) {
  const fresh = { venues: {}, venueAliases: {}, artists: {}, artistAliases: {}, shows: {}, ok: false };
  try { if (text) Object.assign(fresh, JSON.parse(text), { ok: true }); } catch {}
  Object.keys(DB).forEach(k => delete DB[k]);
  Object.assign(DB, fresh);
}

// Last good copy of both sources, so repeat visits draw straight away
const CACHE_KEY = 'la-cache-v1';
function readCache() {
  try { const c = JSON.parse(localStorage.getItem(CACHE_KEY)); return c?.db && c?.csv ? c : null; } catch { return null; }
}
function writeCache(db, csv) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ db, csv, at: Date.now() })); } catch {}
}

function artistRec(name) {
  const slug = slugify(name);
  return DB.artists[DB.artistAliases[slug] || slug] || null;
}
const canonArtist = name => artistRec(name)?.name || name;

const ui = {
  datesQuery: '',
  artistsQuery: '',
  venuesQuery: '',
  artistsSort: 'most',
  venuesSort: 'most',
  view: null,
};

const $ = id => document.getElementById(id);

// ── Data ───────────────────────────────────────

function slugify(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function cityKey(city) {
  return slugify(String(city || '').replace(/,?\s*[A-Z]{2}$/, ''));
}

// "1st" for a ranked favourite, "Fav" for an older unranked one
const favLabel = s => (s.favRank < 9 ? ordinal(s.favRank) : 'Fav');

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function dateParts(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return { y, m: m - 1, d, day: DAY[dt.getDay()], mon: MON[m - 1] };
}

function buildIndex(shows) {
  SHOWS = shows;
  const m = buildModel(shows, DB);
  const fill = (dst, src) => { dst.clear(); src.forEach((v, k) => dst.set(k, v)); };
  fill(BY_NUM, m.byNum); fill(ARTISTS, m.artists); fill(VENUES, m.venues);
  fill(ART_BY_SLUG, m.artBySlug); fill(VEN_BY_SLUG, m.venBySlug);
}

const venueOf = s => VENUES.get(s.vkey);
const artistUrl = name => `${BASE}/artists/${slugify(name)}`;
const venueUrl = s => `${BASE}/venues/${venueOf(s)?.slug || slugify(s.venue)}`;
const showUrl = s => `${BASE}/dates/${s.num}`;
const todayIso = () => new Date().toISOString().slice(0, 10);

// ── Left column: counts, collage, timeline ─────

function renderCounts() {
  $('la-count-dates').textContent = SHOWS.length;
  $('la-count-artists').textContent = ARTISTS.size;
  $('la-count-venues').textContent = VENUES.size;
}

// The collage follows the timeline year.
// Most recent year: the last 3 shows and the latest show's venue.
// Past years: that year's favourites in ranked order (topped up with other headliners if there are
// fewer than 3) and the venue visited most that year.
function collageFor(y) {
  const today = todayIso();
  const latest = y === timelineYears()[0];
  let shows = SHOWS.filter(s => s.date.startsWith(String(y)) && s.date <= today); // newest first
  if (!shows.length) shows = SHOWS.filter(s => s.date <= today);
  const picks = latest ? [] : shows.filter(s => s.fav).sort(byFavRank).slice(0, 3); // 1st, 2nd, 3rd
  for (const s of shows) {
    if (picks.length >= 3) break;
    if (s.festival || picks.some(p => p.artist === s.artist)) continue;
    picks.push(s);
  }
  const visits = new Map();
  shows.forEach(s => { if (s.venue) visits.set(s.vkey, (visits.get(s.vkey) || 0) + 1); });
  let top = null;
  if (latest) {
    const last = shows.find(s => s.venue);
    if (last) top = { k: last.vkey, n: visits.get(last.vkey) };
  } else {
    visits.forEach((n, k) => { if (!top || n > top.n) top = { k, n }; }); // ties go to the most recent
  }
  return { picks, venue: top && VENUES.get(top.k), visits: top?.n || 0 };
}

const tileFace = (name, type, ctx, caption, num) => `<span class="la-tile-face" style="${themeStyle(themeFor(name))}">
    <span class="la-tile-name">${esc(name)}</span>
    <img alt="" data-img-name="${esc(name)}" data-img-type="${type}" data-img-ctx="${esc(ctx)}">
    <span class="la-tile-num" aria-hidden="true">${num}</span>
    <span class="la-tile-cap">${esc(caption)}</span>
  </span>`;

function collageTiles(y) {
  const { picks, venue, visits } = collageFor(y);
  const tiles = picks.map(s => ({
    href: showUrl(s),
    label: `${s.fav ? `${favLabel(s)} favourite: ` : ''}${s.artist}, show ${s.num}`,
    face: tileFace(s.artist, s.festival ? 'festival' : 'artist', '', s.artist, s.fav ? `★ ${favLabel(s)} · #${s.num}` : `#${s.num}`),
  }));
  if (venue) tiles.push({
    href: `${BASE}/venues/${venue.slug}`,
    label: `${venue.name}, ${visits} ${visits === 1 ? 'show' : 'shows'} in ${y}`,
    face: tileFace(venue.name, 'venue', cityKey(venue.city), venue.name, `${visits}× in ${y}`),
  });
  return tiles;
}

// Resolves once the face's photo has loaded (or failed, or taken too long)
function faceReady(face, ms = 500) {
  const img = face.querySelector('img');
  if (!img || img.classList.contains('loaded')) return Promise.resolve();
  return new Promise(done => {
    const t = setTimeout(done, ms);
    const fin = () => { clearTimeout(t); done(); };
    img.addEventListener('load', fin, { once: true });
    img.addEventListener('error', fin, { once: true });
  });
}

let collageSeq = 0;
async function renderCollage(dir = 0) {
  const el = $('la-collage');
  const tiles = collageTiles(ui.tlYear);
  const slots = [...el.querySelectorAll('.la-tile')];
  if (!dir || slots.length !== tiles.length || noMotion()) {
    const html = tiles.map((t, i) => `<a class="la-tile la-tile-${'abcd'[i]}" href="${t.href}" aria-label="${esc(t.label)}">${t.face}</a>`).join('');
    if (el.dataset.sig === html) return; // same tiles (e.g. a background refresh): leave them be
    el.dataset.sig = html;
    // Tiles wait, hidden, for their photos (briefly), then pop in with the picture in place
    const seq = ++collageSeq;
    el.classList.add('la-collage-wait');
    el.innerHTML = html;
    hydrateImages(el);
    await Promise.all([...el.querySelectorAll('.la-tile-face')].map(f => faceReady(f, 900)));
    if (seq === collageSeq) el.classList.remove('la-collage-wait');
    return;
  }
  el.dataset.sig = '';
  el.classList.remove('la-collage-wait');
  // Push: each tile's new picture slides in and shoves the old one out, staggered
  const seq = ++collageSeq;
  const faces = slots.map((tile, i) => {
    const stale = [...tile.querySelectorAll('.la-tile-face')];
    stale.slice(0, -1).forEach(f => f.remove()); // drop leftovers from a quick double-click
    tile.insertAdjacentHTML('beforeend', tiles[i].face);
    const face = tile.lastElementChild;
    face.style.transform = `translateX(${dir * 100}%)`;
    hydrateImages(face);
    return face;
  });
  await Promise.all(faces.map(f => faceReady(f)));
  if (seq !== collageSeq) return;
  slots.forEach((tile, i) => {
    const face = faces[i];
    const old = tile.querySelector('.la-tile-face');
    tile.href = tiles[i].href;
    tile.setAttribute('aria-label', tiles[i].label);
    const o = { duration: 750, delay: i * 70, easing: EASE, fill: 'both' };
    face.style.transform = '';
    face.animate([{ transform: `translateX(${dir * 100}%)` }, { transform: 'none' }], o);
    if (old && old !== face) {
      old.animate([{ transform: 'none' }, { transform: `translateX(${-dir * 100}%)` }], o)
        .finished.then(() => old.remove(), () => {});
    }
  });
}

const CHEV = d => `<svg viewBox="0 0 14 14" aria-hidden="true"><path d="${d}"/></svg>`;

function timelineYears() {
  return [...new Set(SHOWS.map(s => Number(s.date.slice(0, 4))))].sort((a, b) => b - a);
}

// Dot timeline for one calendar year, with year stepping + picker.
function renderTimeline(dir = 0) {
  const years = timelineYears();
  if (!ui.tlYear) {
    const now = new Date().getFullYear();
    ui.tlYear = years.includes(now) ? now : years[0];
  }
  const y = ui.tlYear;
  const months = Array.from({ length: 12 }, (_, m) => ({ m, shows: [] }));
  SHOWS.forEach(s => {
    if (Number(s.date.slice(0, 4)) === y) months[Number(s.date.slice(5, 7)) - 1].shows.unshift(s);
  });
  const total = months.reduce((n, c) => n + c.shows.length, 0);
  const max = Math.max(4, ...months.map(c => c.shows.length));
  const cols = months.map(c => {
    const dots = c.shows.map(s => {
      const p = dateParts(s.date);
      return `<a class="la-dot" href="${showUrl(s)}" data-num="${s.num}" style="${themeStyle(themeFor(s.artist))}" aria-label="${esc(s.artist)}, ${esc(s.venue)}, ${p.d} ${p.mon} ${p.y}"></a>`;
    }).join('');
    return `<div class="la-tl-col">
      <div class="la-tl-dots">${dots}</div>
      <div class="la-tl-month">${MON[c.m]}</div>
    </div>`;
  }).join('');
  const i = years.indexOf(y);
  const el = $('la-tl');
  el.style.setProperty('--n', max);
  el.innerHTML = `<div class="la-tl-grid${dir ? ` swap-${dir > 0 ? 'next' : 'prev'}` : ''}">${cols}</div>
    <div class="la-tl-nav">
      <button class="la-tl-step" data-tl-step="-1" aria-label="Previous year"${i >= years.length - 1 ? ' disabled' : ''}>${CHEV('M9 2 4 7l5 5')}</button>
      <label class="la-tl-yearwrap">
        <span class="sr-only">Year</span>
        <select class="la-tl-select" id="la-tl-year" aria-label="Choose a year">${years.map(v => `<option value="${v}"${v === y ? ' selected' : ''}>${v}</option>`).join('')}</select>
        ${CHEV('M2 5l5 5 5-5')}
      </label>
      <button class="la-tl-step" data-tl-step="1" aria-label="Next year"${i <= 0 ? ' disabled' : ''}>${CHEV('M5 2l5 5-5 5')}</button>
      <span class="la-tl-count">${total} ${total === 1 ? 'show' : 'shows'}</span>
      ${total && recapReady(y) ? `<a class="la-tl-recap" href="${recapUrl(y)}">${y} Recap</a>` : ''}
    </div>`;
}

function setTimelineYear(y) {
  if (!y || y === ui.tlYear) return;
  const dir = y > ui.tlYear ? 1 : -1;
  ui.tlYear = y;
  hideTip();
  renderTimeline(dir);
  renderCollage(dir);
}

function bindTimelineNav() {
  const tl = $('la-tl');
  tl.addEventListener('click', e => {
    const b = e.target.closest('[data-tl-step]');
    if (!b || b.disabled) return;
    const years = timelineYears();
    // Years are newest first, so "previous year" moves further along the list
    const next = years[years.indexOf(ui.tlYear) - Number(b.dataset.tlStep)];
    setTimelineYear(next);
    tl.querySelector(`[data-tl-step="${b.dataset.tlStep}"]`)?.focus();
  });
  tl.addEventListener('change', e => {
    if (e.target.id === 'la-tl-year') setTimelineYear(Number(e.target.value));
  });
}

// ── Recap ──────────────────────────────────────

// A year's recap opens on 1 December of that year (2027's appears in December 2027)
function recapReady(y) {
  const now = new Date();
  return y < now.getFullYear() || (y === now.getFullYear() && now.getMonth() === 11);
}

// Newest year with a recap
function recapYear() {
  return timelineYears().find(recapReady) || null;
}

// The map-strip button is seasonal: December and January only
const recapSeason = () => [11, 0].includes(new Date().getMonth());

const recapUrl = y => `${BASE}/recap/${y}`;

function recapCtx() {
  return {
    shows: SHOWS, artists: ARTISTS, venues: VENUES, themeFor, getImage, cityKey,
    hasImage: name => !!artistRec(name)?.image,
    showUrl, artistUrl,
    venueUrl: v => `${BASE}/venues/${v.slug}`,
    datesUrl: `${BASE}/dates`,
    onClose: () => (history.state?.depth > 0 ? history.back() : go(`${BASE}/`)),
  };
}

function statsCtx() {
  return {
    ...recapCtx(),
    // Tab changes swap the URL in place so Back still leaves Stats in one step
    onTab: tab => {
      history.replaceState(history.state, '', `${BASE}/stats${tab === 'overview' ? '' : `/${tab}`}`);
      ui.lastPath = location.pathname;
      document.title = `${STAT_TABS.find(t => t.id === tab).label} | Stats | Live Archive | David McCrindle`;
    },
  };
}

// ── On this day ────────────────────────────────

// Past shows on today's month/day; failing that, anniversaries in the next week.
function renderOnThisDay() {
  const el = $('la-otd');
  const now = new Date();
  const md = d => `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const past = SHOWS.filter(s => Number(s.date.slice(0, 4)) < now.getFullYear());
  let label = 'On this day';
  let hits = past.filter(s => s.date.slice(5) === md(now));
  let when = `${now.getDate()} ${MON[now.getMonth()]}`;
  if (!hits.length) {
    for (let i = 1; i <= 7 && !hits.length; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      hits = past.filter(s => s.date.slice(5) === md(d));
      if (hits.length) { label = i === 1 ? 'Tomorrow' : 'Coming up'; when = `${d.getDate()} ${MON[d.getMonth()]}`; }
    }
  }
  const ry = recapSeason() ? recapYear() : null;
  const recap = ry ? `<a class="la-otd-recap" href="${recapUrl(ry)}"><small>David's year in shows</small><b>${ry} Recap</b>
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg></a>` : '';
  if (!hits.length && !recap) { el.hidden = true; document.querySelector('.la-map-col').classList.remove('has-otd'); return; }
  document.querySelector('.la-map-col').classList.add('has-otd');
  el.hidden = false;
  if (!hits.length) { otdChips = null; el.innerHTML = `<div class="la-otd-viewport"></div>${recap}`; return; }
  const chips = hits.map(s => {
    const ago = now.getFullYear() - Number(s.date.slice(0, 4));
    return `<a class="la-otd-chip" href="${showUrl(s)}" style="${themeStyle(themeFor(s.artist))}" aria-label="${esc(s.artist)} at ${esc(s.venue)}, ${s.date.slice(0, 4)}">
      <span class="la-otd-face" data-img-box><img alt="" data-img-name="${esc(s.artist)}" data-img-type="${s.festival ? 'festival' : 'artist'}"></span>
      <span class="la-otd-year">${s.date.slice(0, 4)}<small>${ago} ${ago === 1 ? 'yr' : 'yrs'} ago</small></span>
      <span class="la-otd-name">${esc(s.artist)}</span>
      <span class="la-otd-venue">${esc(s.venue)}</span>
    </a>`;
  }).join('');
  el.innerHTML = `<div class="la-otd-label"><b>${label}</b><span>${when}</span></div>
    <div class="la-otd-viewport"><div class="la-otd-track">${chips}</div></div>${recap}`;
  otdChips = { html: chips, n: hits.length };
  fitOnThisDay();
}

// Scroll as a marquee only when several chips overflow; re-checked as the map column resizes.
let otdChips = null;
function fitOnThisDay() {
  const el = $('la-otd');
  if (!otdChips || el.hidden) return;
  const vp = el.querySelector('.la-otd-viewport'), tr = el.querySelector('.la-otd-track');
  tr.classList.remove('is-marquee');
  tr.innerHTML = otdChips.html;
  hydrateImages(tr);
  const overflow = otdChips.n > 1 && tr.scrollWidth > vp.clientWidth;
  if (!overflow) return;
  tr.insertAdjacentHTML('beforeend', otdChips.html.replace(/<a /g, '<a tabindex="-1" aria-hidden="true" '));
  tr.style.setProperty('--otd-dur', `${Math.max(20, otdChips.n * 7)}s`);
  tr.classList.add('is-marquee');
  hydrateImages(tr);
}

// ── Tooltip ────────────────────────────────────

const tip = () => $('la-tip');

function showTip(target, html, theme) {
  const t = tip();
  t.innerHTML = html;
  t.style.cssText = theme ? themeStyle(theme) : '';
  const r = target.getBoundingClientRect();
  t.style.left = `${Math.round(r.left + r.width / 2)}px`;
  t.style.top = `${Math.round(r.top)}px`;
  t.classList.add('show');
}

function hideTip() {
  tip().classList.remove('show');
}

function bindTimelineTips() {
  const tl = $('la-tl');
  const enter = e => {
    const dot = e.target.closest('.la-dot');
    if (!dot) return;
    const s = BY_NUM.get(Number(dot.dataset.num));
    const p = dateParts(s.date);
    showTip(dot, `<span class="la-tip-img"><img alt=""></span><b>${esc(s.artist)}</b>${esc(s.venue)}<br>${p.day} ${p.d} ${p.mon} ${p.y}`, themeFor(s.artist));
    const t = tip();
    t.dataset.num = dot.dataset.num;
    getImage(s.artist, s.festival ? 'festival' : 'artist').then(url => {
      const img = t.querySelector('.la-tip-img img');
      if (!url || !img || t.dataset.num !== dot.dataset.num) { t.querySelector('.la-tip-img')?.remove(); return; }
      img.onload = () => img.classList.add('loaded');
      img.src = url;
    });
  };
  tl.addEventListener('mouseover', enter);
  tl.addEventListener('focusin', enter);
  tl.addEventListener('mouseout', hideTip);
  tl.addEventListener('focusout', hideTip);
}

// ── Panel views ────────────────────────────────

// Artist photo that slides in behind a list row on hover (fetched on first hover)
const rowPhoto = (name, type = 'artist') =>
  `<span class="la-row-photo" data-img-box aria-hidden="true"><img alt="" data-img-name="${esc(name)}" data-img-type="${type}" data-img-hover></span>`;

function dateBlock(s) {
  const p = dateParts(s.date);
  return `<span class="la-row-date"><b>${p.d}</b><small>${p.mon}</small></span>`;
}

function dateBlockYear(s) {
  const p = dateParts(s.date);
  return `<span class="la-row-date"><b>${p.d}</b><small>${p.mon} ${p.y}</small></span>`;
}

function searchBox(id, placeholder, value) {
  return `<label class="la-search-wrap">
    <span class="sr-only">${placeholder}</span>
    <input class="la-search" id="${id}" type="search" placeholder="${placeholder}" value="${esc(value)}" autocomplete="off" spellcheck="false">
  </label>`;
}

function matches(q, ...fields) {
  if (!q) return true;
  const hay = fields.join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).every(w => hay.includes(w));
}

function datesRows() {
  const q = ui.datesQuery.trim();
  const list = SHOWS.filter(s => matches(q, s.artist, s.support, s.venue, s.city, s.tour, s.date.slice(0, 4)));
  if (!list.length) return `<p class="la-empty">No shows match “${esc(q)}”.</p>`;
  let year = null;
  let html = '';
  list.forEach(s => {
    const y = s.date.slice(0, 4);
    if (y !== year) {
      if (year) html += '</section>';
      year = y;
      html += `<section class="la-year-group" aria-label="${y}"><h2 class="la-year">${y}</h2>`;
    }
    html += `<a class="la-row" href="${showUrl(s)}" data-vkey="${esc(s.vkey)}" style="${themeStyle(themeFor(s.artist))}">
      ${rowPhoto(s.artist, s.festival ? 'festival' : 'artist')}
      <span class="la-row-text"><span class="la-row-name">${esc(s.artist)}</span></span>
      ${dateBlock(s)}
    </a>`;
  });
  return html + '</section>';
}

function viewDates() {
  return `<div class="la-list la-enter">
    <div class="la-list-head">${searchBox('la-q-dates', 'Search shows', ui.datesQuery)}</div>
    <div class="la-list-scroll" id="la-rows">${datesRows()}</div>
  </div>`;
}

function sortedEntries(map, sort) {
  const list = [...map.values()];
  return sort === 'az'
    ? list.sort((a, b) => a.name.localeCompare(b.name))
    : list.sort((a, b) => b.shows.length - a.shows.length || a.name.localeCompare(b.name));
}

function countBlock(n, unit) {
  return `<span class="la-row-date"><b>${n}</b><small>${n === 1 ? unit : unit + 'S'}</small></span>`;
}

function artistsRows() {
  const q = ui.artistsQuery.trim();
  const list = sortedEntries(ARTISTS, ui.artistsSort).filter(a => matches(q, a.name));
  if (!list.length) return `<p class="la-empty">No artists match “${esc(q)}”.</p>`;
  return list.map(a => `<a class="la-row" href="${BASE}/artists/${a.slug}" style="${themeStyle(themeFor(a.name))}">
      ${rowPhoto(a.name)}
      <span class="la-row-text"><span class="la-row-name">${esc(a.name)}</span></span>
      ${countBlock(a.shows.length, 'TIME')}
    </a>`).join('');
}

function venuesRows() {
  const q = ui.venuesQuery.trim();
  const list = sortedEntries(VENUES, ui.venuesSort).filter(v => matches(q, v.name, v.city));
  if (!list.length) return `<p class="la-empty">No venues match “${esc(q)}”.</p>`;
  return list.map(v => `<a class="la-row" href="${BASE}/venues/${v.slug}" data-vkey="${esc(v.key)}" style="${themeStyle(themeFor(v.name))}">
      <span class="la-row-text"><span class="la-row-name">${esc(v.name)}</span><span class="la-row-meta">${esc(v.city)}</span></span>
      ${countBlock(v.shows.length, 'VISIT')}
    </a>`).join('');
}

function sortToggle(kind, current) {
  const btn = (val, label) => `<button type="button" data-sort="${kind}:${val}" aria-pressed="${current === val}" class="${current === val ? 'on' : ''}">${label}</button>`;
  return `<div class="la-toggle" role="group" aria-label="Sort">${btn('most', 'Most')}${btn('az', 'A–Z')}</div>`;
}

function viewArtists() {
  return `<div class="la-list la-enter">
    <div class="la-list-head">${searchBox('la-q-artists', 'Search artists', ui.artistsQuery)}${sortToggle('artists', ui.artistsSort)}</div>
    <div class="la-list-scroll" id="la-rows">${artistsRows()}</div>
  </div>`;
}

function viewVenues() {
  return `<div class="la-list la-enter">
    <div class="la-list-head">${searchBox('la-q-venues', 'Search venues', ui.venuesQuery)}${sortToggle('venues', ui.venuesSort)}</div>
    <div class="la-list-scroll" id="la-rows">${venuesRows()}</div>
  </div>`;
}

function titleSize(name) {
  const n = name.length;
  return n > 34 ? 'xs' : n > 22 ? 's' : n > 12 ? 'm' : 'l';
}

function hero({ name, imgName, imgType, imgCtx, back, extra = '' }) {
  return `<header class="la-hero">
    <div class="la-hero-photo"><img alt="" data-img-name="${esc(imgName)}" data-img-type="${imgType}" data-img-ctx="${esc(imgCtx || '')}"></div>
    <a class="la-back" href="${back}" data-back>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>Back
    </a>
    ${extra}
    <h1 class="la-hero-title t-${titleSize(name)}">${esc(name)}</h1>
  </header>`;
}

// The shows either side of this one, at the foot of a show page
function showPager(s) {
  const card = (t, dir, label) => {
    if (!t) return `<span class="la-pn-a la-pn-${dir} is-empty"></span>`;
    const q = dateParts(t.date);
    return `<a class="la-pn-a la-pn-${dir}" href="${showUrl(t)}" style="${themeStyle(themeFor(t.artist))}">
      <small>${dir === 'prev' ? '← ' : ''}${label}${dir === 'next' ? ' →' : ''}</small>
      <b>${esc(t.artist)}</b>
      <span>${q.d} ${q.mon} ${t.date.slice(0, 4)} · ${esc(t.venue)}</span>
    </a>`;
  };
  return `<nav class="la-pn" aria-label="Previous and next show">
    ${card(BY_NUM.get(s.num - 1), 'prev', 'Previous show')}${card(BY_NUM.get(s.num + 1), 'next', 'Next show')}
  </nav>`;
}

function viewShow(s) {
  const p = dateParts(s.date);
  const v = venueOf(s);
  const supports = s.supports.map((name, i) => `<li>
      <a class="la-support" href="${artistUrl(name)}">
        <span class="la-thumb">${i < 6 ? `<img alt="" data-img-name="${esc(name)}" data-img-type="artist">` : ''}</span>
        <span class="la-link">${esc(name)}</span>
      </a>
    </li>`).join('');
  const extra = `<div class="la-hero-date"><small>${p.day}</small><b>${p.d}</b><small>${p.mon} ${p.y}</small></div>
    <div class="la-hero-num" aria-label="Show number ${s.num}">#${s.num}</div>`;
  const tour = (s.kind === 'comedy' ? '<p class="la-kind">Comedy</p>' : '') + (s.tour ? `<p class="la-tour">${esc(s.tour)}</p>` : '');
  const note = s.fav || s.note ? `<div class="la-fav">${s.fav ? `<span class="la-fav-star">★ ${s.favRank < 9 ? `${favLabel(s)} favourite of ${s.date.slice(0, 4)}` : 'Favourite'}</span>` : ''}${s.note ? `<p class="la-fav-note">“${esc(s.note)}”</p>` : ''}</div>` : '';
  const total = ARTISTS.get(s.artist)?.shows.length || 0;
  const seen = !s.festival && total ? `<a class="la-count la-count-link" href="${artistUrl(s.artist)}">
      ${total === 1 ? 'First and only time' : `${ordinal(s.artistNth)} time`}
      <span>${total === 1 ? `seeing ${esc(s.artist)}` : `of ${total} seeing ${esc(s.artist)}`}</span>
    </a>` : '';
  return `<article class="la-detail la-enter" style="${themeStyle(themeFor(s.artist))}">
    ${hero({ name: s.artist, imgName: s.artist, imgType: s.festival ? 'festival' : 'artist', imgCtx: s.city, back: `${BASE}/dates`, extra })}
    <div class="la-body la-show-body">
      ${note}
      ${seen}
      <div class="la-show-left">
        <div>
          ${tour}
          ${supports ? `<p class="la-label">${s.festival ? 'Line-up' : 'With'}</p><ul class="la-supports">${supports}</ul>` : ''}
        </div>
        ${s.venue ? `<a class="la-venue-block" href="${venueUrl(s)}">
          <span class="la-thumb la-thumb-lg"><img alt="" data-img-name="${esc(s.venue)}" data-img-type="venue" data-img-ctx="${esc(cityKey(s.city))}"></span>
          <span class="la-venue-text">${ordinal(s.venueNth)} time at<br><span class="la-link">${esc(v?.name || s.venue)}</span><small>${esc(v?.address || s.city)}</small></span>
        </a>` : ''}
      </div>
      ${s.kind === 'band' && s.date <= todayIso() ? `<section class="la-setlist" data-setlist="${esc(s.key)}" aria-label="Setlist" aria-busy="true">
        <p class="la-label">Setlist</p>
        <div class="la-setlist-body"><span class="la-setlist-wait"></span></div>
      </section>` : ''}
      ${showPager(s)}
    </div>
  </article>`;
}

// ── Setlists (setlist.fm, cached by /api/setlist) ──
// On desktop a found setlist takes over the map column (the map shrinks to a square in
// the corner), so the whole set fits without scrolling. On phones it stays in the panel.
const SETLISTS = new Map();
const wideSetlist = () => matchMedia('(min-width: 821px)').matches;

function songsHtml(sl) {
  let n = 0, i = 0;
  return sl.sets.map((set, si) => {
    const name = set.encore ? (sl.sets.filter(x => x.encore).length > 1 ? `Encore ${set.encore}` : 'Encore') : set.name || (si ? `Set ${si + 1}` : '');
    const songs = set.songs.map(song => {
      const extra = [song.cover && `${esc(song.cover)} cover`, song.with && `with ${esc(song.with)}`, song.info && esc(song.info)].filter(Boolean).join(' · ');
      return `<li class="${song.tape ? 'tape' : ''}" style="--i:${Math.min(i++, 30)}"><span class="la-song-n">${song.tape ? '' : ++n}</span><span class="la-song-t">${esc(song.name || 'Tape')}${song.tape ? ' <small>(tape)</small>' : ''}${extra ? `<small>${extra}</small>` : ''}</span></li>`;
    }).join('');
    return `${name ? `<li class="la-set-name" style="--i:${Math.min(i, 30)}">${esc(name)}</li>` : ''}${songs}`;
  }).join('');
}

function showSetlistCol(s, sl) {
  const col = $('la-slcol');
  col.style.cssText = themeStyle(themeFor(s.artist));
  col.innerHTML = `<div class="la-slcol-head">
      <p class="la-slcol-k">Setlist</p>
      <p class="la-slcol-meta"><b>${sl.songs}</b> ${sl.songs === 1 ? 'song' : 'songs'}${sl.tour && sl.tour !== s.tour ? ` · ${esc(sl.tour)}` : ''}</p>
    </div>
    <ol class="la-slcol-songs">${songsHtml(sl)}</ol>
    <a class="la-setlist-src" href="${esc(sl.url)}" target="_blank" rel="noopener">Setlist from setlist.fm ↗</a>`;
  col.hidden = false;
  document.body.classList.add('has-setlist');
  fitSongs(col);
  setTimeout(() => fitSongs(col), 850); // again once the column has finished resizing
  settleMap(() => MAP.focusMax(s.lat, s.lng));
}

// Biggest type that fits the whole set on screen: try 2 columns, then 3, stepping down.
// (Columns fill top to bottom, so anything that doesn't fit spills sideways past the edge.)
function fitSongs(col) {
  const list = col.querySelector('.la-slcol-songs');
  if (!list || !col.isConnected) return;
  for (let fs = 24; fs >= 11; fs--) {
    for (const cols of [2, 3]) {
      if (cols === 2 && fs < 15) continue; // small type reads better spread over three
      list.style.setProperty('--fs', `${fs}px`);
      list.style.columns = String(cols);
      if (list.scrollWidth <= list.clientWidth + 1) return;
    }
  }
}

function hideSetlistCol() {
  if (!document.body.classList.contains('has-setlist')) return;
  document.body.classList.remove('has-setlist');
  const col = $('la-slcol');
  setTimeout(() => { if (!document.body.classList.contains('has-setlist')) { col.hidden = true; col.innerHTML = ''; } }, 600);
  settleMap();
}

// Leaflet needs telling while its box animates between full column and corner square
function settleMap(done) {
  const start = performance.now();
  const tick = now => {
    MAP.resize();
    if (now - start < 750) requestAnimationFrame(tick);
    else done?.();
  };
  requestAnimationFrame(tick);
}

function hydrateSetlist(root) {
  const box = root.querySelector('[data-setlist]');
  if (!box) return;
  const key = box.dataset.setlist;
  if (!SETLISTS.has(key)) SETLISTS.set(key, fetch(`/api/setlist?key=${encodeURIComponent(key)}`).then(r => (r.ok ? r.json() : null)).catch(() => null));
  SETLISTS.get(key).then(sl => {
    if (!box.isConnected) return;
    box.removeAttribute('aria-busy');
    const body = box.querySelector('.la-setlist-body');
    if (!sl || sl.status === 'skip') { box.remove(); return; }
    const s = SHOWS.find(x => x.key === key);
    const search = s ? `https://www.setlist.fm/search?query=${encodeURIComponent(`${s.artist} ${s.venue || ''}`.trim())}` : 'https://www.setlist.fm';
    if (sl.status !== 'found') {
      body.innerHTML = `<p class="la-setlist-none">${sl.status === 'empty' ? 'The show’s on setlist.fm, but nobody’s added the songs yet.' : 'No setlist on setlist.fm yet.'}
        <a class="la-link" href="${esc(sl.url || search)}" target="_blank" rel="noopener">${sl.url ? 'Add it' : 'Look on setlist.fm'} ↗</a></p>`;
      return;
    }
    if (s && wideSetlist()) { box.remove(); showSetlistCol(s, sl); return; }
    box.querySelector('.la-label').innerHTML = `Setlist <span class="la-setlist-n">${sl.songs} ${sl.songs === 1 ? 'song' : 'songs'}</span>`;
    body.innerHTML = `<ol class="la-songs">${songsHtml(sl)}</ol><a class="la-setlist-src" href="${esc(sl.url)}" target="_blank" rel="noopener">Setlist from setlist.fm ↗</a>`;
  });
}

function detailRows(shows, primary) {
  return shows.map(s => {
    const name = primary === 'venue' ? s.venue : s.artist;
    const meta = primary === 'venue'
      ? (!s.festival && s.artist !== ui.currentArtist ? `with ${s.artist}` : s.city)
      : (s.supports.length ? `with ${s.supports.slice(0, 2).join(', ')}${s.supports.length > 2 ? ` +${s.supports.length - 2}` : ''}` : '');
    const thumb = primary === 'artist'
      ? `<span class="la-thumb la-drow-thumb" data-img-box><img alt="" data-img-name="${esc(s.artist)}" data-img-type="${s.festival ? 'festival' : 'artist'}" data-img-lazy></span>` : '';
    return `<a class="la-drow" href="${showUrl(s)}" data-vkey="${esc(s.vkey)}">
      ${thumb}
      <span class="la-row-text"><span class="la-drow-name">${esc(name)}</span><span class="la-row-meta">${esc(meta)}</span></span>
      ${dateBlockYear(s)}
    </a>`;
  }).join('');
}

function viewArtist(a) {
  ui.currentArtist = a.name;
  const first = a.shows[a.shows.length - 1].date.slice(0, 4);
  const n = a.shows.length;
  return `<article class="la-detail la-enter" style="${themeStyle(themeFor(a.name))}">
    ${hero({ name: a.name, imgName: a.name, imgType: 'artist', back: `${BASE}/artists` })}
    <div class="la-body">
      <p class="la-count">${n} ${n === 1 ? 'time' : 'times'}<span>since ${first}</span></p>
      <div class="la-drows">${detailRows(a.shows, 'venue')}</div>
    </div>
  </article>`;
}

function viewVenue(v) {
  const n = v.shows.length;
  const first = v.shows[n - 1].date.slice(0, 4);
  return `<article class="la-detail la-enter" style="${themeStyle(themeFor(v.name))}">
    ${hero({ name: v.name, imgName: v.name, imgType: 'venue', imgCtx: cityKey(v.city), back: `${BASE}/venues`, extra: `<p class="la-hero-city">${esc(v.address || v.city)}</p>` })}
    <div class="la-body">
      <p class="la-count">${n} ${n === 1 ? 'visit' : 'visits'}<span>since ${first}</span></p>
      <div class="la-drows">${detailRows(v.shows, 'artist')}</div>
    </div>
  </article>`;
}

// ── Router ─────────────────────────────────────

function parseRoute() {
  let p = location.pathname.replace(/\/+$/, '');
  if (p.startsWith(BASE)) p = p.slice(BASE.length);
  const [sec, id] = p.split('/').filter(Boolean);
  return { sec: sec || 'home', id: id ? decodeURIComponent(id) : null };
}

const isMobile = () => matchMedia('(max-width: 820px)').matches;

function go(href, replace = false) {
  setMapFull(false);
  setMenu(false);
  // On mobile the page itself scrolls, so each new page starts at the top
  if (isMobile() && !replace) window.scrollTo({ top: 0, behavior: 'instant' });
  const depth = (history.state?.depth || 0) + (replace ? 0 : 1);
  history[replace ? 'replaceState' : 'pushState']({ la: true, depth }, '', href);
  render();
}

// ── Fullscreen map ──
let mapFull = false;
function setMapFull(on) {
  if (mapFull === on) return;
  mapFull = on;
  const el = $('la-map'), btn = $('la-map-full');
  // Where the map sits when not fullscreen: the whole column, or (on a show with a
  // setlist) the square in the column's corner. Open from it and close back into it.
  const colBox = document.querySelector('.la-map-col').getBoundingClientRect();
  const mini = document.body.classList.contains('has-setlist') && matchMedia('(min-width: 821px)').matches;
  const col = mini
    ? (on ? el.getBoundingClientRect() : { left: colBox.right - 40 - 210, top: colBox.top + 34, right: colBox.right - 40, bottom: colBox.top + 34 + 210, width: 210, height: 210 })
    : colBox;
  const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const opts = { duration: on ? 650 : 520, easing: 'cubic-bezier(0.77,0,0.18,1)' };
  const pt = { x: col.left + col.width / 2, y: col.top + col.height / 2 };
  // Clip the fullscreen box down to the column's footprint
  const toCol = f => `inset(${col.top - f.top}px ${f.right - col.right}px ${f.bottom - col.bottom}px ${col.left - f.left}px)`;
  const open = 'inset(0px 0px 0px 0px)';

  el.getAnimations().forEach(x => x.cancel());
  btn.setAttribute('aria-pressed', String(on));
  btn.setAttribute('aria-label', on ? 'Exit fullscreen map' : 'Fullscreen map');
  btn.title = on ? 'Exit fullscreen (Esc)' : 'Fullscreen map';

  if (on) {
    document.body.classList.add('la-map-is-full');
    el.classList.add('is-full');
    const f = el.getBoundingClientRect();
    MAP.resizeAnchored(pt, { x: col.left, y: col.top }, { x: f.left, y: f.top });
    if (animate) el.animate([{ clipPath: toCol(f) }, { clipPath: open }], opts);
  } else {
    const f = el.getBoundingClientRect();
    const done = () => {
      el.classList.add('no-move'); // drop straight into place; the clip already did the motion
      el.classList.remove('is-full');
      void el.offsetWidth;
      el.classList.remove('no-move');
      MAP.resizeAnchored(pt, { x: f.left, y: f.top }, { x: col.left, y: col.top });
    };
    document.body.classList.remove('la-map-is-full');
    if (!animate) { done(); return; }
    const x = el.animate([{ clipPath: open }, { clipPath: toCol(f) }], { ...opts, fill: 'forwards' });
    x.finished.then(() => { if (!mapFull) done(); x.cancel(); }, () => {});
  }
}

let glideRaf = 0;
function glideMap() {
  if (mapFull) return;
  const col = document.querySelector('.la-map-col');
  let prev = col.getBoundingClientRect();
  const start = performance.now();
  cancelAnimationFrame(glideRaf);
  const tick = now => {
    const r = col.getBoundingClientRect();
    if (r.left !== prev.left || r.width !== prev.width) {
      MAP.resizeAnchored(
        { x: prev.left + prev.width / 2, y: prev.top + prev.height / 2 },
        { x: prev.left, y: prev.top }, { x: r.left, y: r.top },
      );
      prev = r;
    }
    if (now - start < 700) glideRaf = requestAnimationFrame(tick);
  };
  glideRaf = requestAnimationFrame(tick);
}

function setLayout(view) {
  const body = document.body;
  const changed = ui.view !== view;
  body.classList.remove('view-home', 'view-list', 'view-show', 'view-detail');
  body.classList.add(`view-${view}`);
  ui.view = view;
  return changed;
}

// Keep Leaflet's size in sync while the grid columns animate.
function afterLayout(changed, fn) {
  if (!changed) { fn(); return; }
  const start = performance.now();
  const tick = now => {
    MAP.resize();
    if (now - start < 760) requestAnimationFrame(tick);
    else { MAP.resize(); fn(); }
  };
  requestAnimationFrame(tick);
}

function setActiveSection(sec) {
  document.querySelectorAll('.la-sec').forEach(a => {
    const on = a.dataset.sec === sec;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const sel = $('la-msel');
  if (sel) { sel.value = ['dates', 'artists', 'venues', 'stats'].includes(sec) ? sec : ''; sel.dataset.sec = sel.value; }
}

function render() {
  const { sec, id } = parseRoute();
  const inner = $('la-panel-inner');
  hideTip();
  MAP.highlight(null);

  let view = 'home';
  let html = '';
  let title = 'Live Archive';
  let mapFn = () => { MAP.setShows('all', SHOWS); MAP.focusWorld(); };
  let recap = null;
  let stats = null;

  if (sec === 'dates' && id) {
    const s = BY_NUM.get(Number(id));
    if (!s) return go(`${BASE}/dates`, true);
    view = 'detail';
    html = viewShow(s);
    title = `${s.artist}, ${dateParts(s.date).d} ${dateParts(s.date).mon} ${s.date.slice(0, 4)}`;
    mapFn = () => { MAP.setShows(`show:${s.num}`, [s]); MAP.highlight(s.vkey); MAP.focusMax(s.lat, s.lng); };
  } else if (sec === 'dates') {
    view = 'list'; html = viewDates(); title = 'Dates';
    mapFn = () => { MAP.setShows('all', SHOWS); MAP.focusWorld(); };
  } else if (sec === 'artists' && id) {
    const a = ART_BY_SLUG.get(id);
    if (!a) return go(`${BASE}/artists`, true);
    view = 'detail'; html = viewArtist(a); title = a.name;
    mapFn = () => { MAP.setShows(`artist:${a.slug}`, a.shows); MAP.focusShows(a.shows); };
  } else if (sec === 'artists') {
    view = 'list'; html = viewArtists(); title = 'Artists';
    mapFn = () => { MAP.setShows('all', SHOWS); MAP.focusWorld(); };
  } else if (sec === 'venues' && id) {
    const v = VEN_BY_SLUG.get(id);
    if (!v) return go(`${BASE}/venues`, true);
    view = 'detail'; html = viewVenue(v); title = v.name;
    mapFn = () => { MAP.setShows('all', SHOWS); MAP.highlight(v.key); MAP.focusPoint(v.lat, v.lng, 14); };
  } else if (sec === 'venues') {
    view = 'list'; html = viewVenues(); title = 'Venues';
    mapFn = () => { MAP.setShows('all', SHOWS); MAP.focusWorld(); };
  } else if (sec === 'recap') {
    recap = Number(id) || recapYear();
    if (!recap || !timelineYears().includes(recap) || !recapReady(recap)) return go(`${BASE}/`, true);
    title = `${recap} Recap`;
  } else if (sec === 'stats') {
    stats = STAT_TABS.some(t => t.id === id) ? id : 'overview';
    if (id && id !== stats) return go(`${BASE}/stats`, true);
    title = `${STAT_TABS.find(t => t.id === stats).label} | Stats`;
  } else if (sec !== 'home') {
    return go(`${BASE}/`, true);
  }

  // Close before opening, so moving between Recap and Stats keeps the page lifted
  if (!recap) closeRecap();
  if (!stats) closeStats();
  if (recap) openRecap(recap, recapCtx());
  if (stats) openStats(stats, statsCtx());
  setActiveSection(sec === 'home' || sec === 'recap' ? null : sec);
  document.body.classList.toggle('is-show', sec === 'dates' && !!id);
  const from = ui.lastPath;
  ui.lastPath = location.pathname;
  hideSetlistCol();
  inner.innerHTML = html;
  hydrateImages(inner);
  hydrateSetlist(inner);
  const prev = from && from.startsWith(BASE) ? from.slice(BASE.length).split('/').filter(Boolean) : [];
  if (view === 'list' && prev[0] === sec && prev[1]) collapseTo(from);
  document.title = `${title} | Live Archive | David McCrindle`;
  ui.mapFn = mapFn;
  afterLayout(setLayout(view), mapFn);
}

// ── Expand transition ──────────────────────────

const EXPANDABLE = '.la-row, .la-drow, .la-support, .la-venue-block, .la-tile, .la-dot';

function destination(path) {
  const [sec, id] = path.slice(BASE.length).split('/').filter(Boolean);
  if (!id) return null;
  if (sec === 'dates') { const s = BY_NUM.get(Number(id)); return s && { name: s.artist, frac: 0.45 }; }
  if (sec === 'artists') { const a = ART_BY_SLUG.get(id); return a && { name: a.name, frac: 0.45 }; }
  if (sec === 'venues') { const v = VEN_BY_SLUG.get(id); return v && { name: v.name, frac: 0.45 }; }
  return null;
}

const EASE = 'cubic-bezier(0.77, 0, 0.18, 1)';
const noMotion = () => matchMedia('(max-width: 820px), (prefers-reduced-motion: reduce)').matches;

// Slide everything in a list away from (dir 'out') or back towards (dir 'in') one row:
// items above travel off the top of the screen, items below off the bottom.
function splitList(list, row, dir) {
  const H = innerHeight;
  const pivot = row.getBoundingClientRect();
  // Read every position first, then animate: interleaving the two forces a relayout per row
  const items = [...list.querySelectorAll('.la-list-head, .la-year, .la-row, .la-empty')]
    .filter(item => item !== row)
    .map(item => [item, item.getBoundingClientRect()])
    .filter(([, r]) => r.height && r.bottom >= 0 && r.top <= H);
  const anims = [];
  items.forEach(([item, r]) => {
    const up = r.top < pivot.top;
    const off = `translateY(${up ? -(r.bottom + 40) : H - r.top + 40}px)`;
    const frames = dir === 'out' ? [{ transform: 'none' }, { transform: off }] : [{ transform: off }, { transform: 'none' }];
    anims.push(item.animate(frames, { duration: 720, easing: EASE, fill: 'both' }));
  });
  return anims;
}

// Copy of the list pinned where it was, so its rows can leave while the detail renders behind.
function ghostList(row) {
  const list = row.closest('.la-list');
  const scroller = list.querySelector('.la-list-scroll');
  const box = list.getBoundingClientRect();
  const ghost = document.createElement('div');
  ghost.className = 'la-ghost';
  ghost.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
  const clone = list.cloneNode(true);
  clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  ghost.appendChild(clone);
  document.body.appendChild(ghost);
  const cs = clone.querySelector('.la-list-scroll');
  cs.scrollTop = scroller.scrollTop;
  const idx = [...list.querySelectorAll('.la-row')].indexOf(row);
  const twin = clone.querySelectorAll('.la-row')[idx];
  twin.style.visibility = 'hidden';
  return { ghost, list: clone, row: twin };
}

function expandFrom(el, path) {
  if (noMotion()) return;
  const dest = destination(path);
  if (!dest) return;
  const g = el.matches('.la-row') && el.closest('.la-list') ? ghostList(el) : null;
  if (g) splitList(g.list, g.row, 'out');
  const r = el.getBoundingClientRect();
  const W = innerWidth;
  const H = innerHeight;
  const ov = document.createElement('div');
  ov.className = 'la-expand';
  ov.style.cssText = themeStyle(themeFor(dest.name));
  ov.innerHTML = `<span>${esc(dest.name)}</span>`;
  document.body.appendChild(ov);
  document.body.classList.add('la-xd');

  const easing = 'cubic-bezier(0.77, 0, 0.18, 1)';
  ov.querySelector('span').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
  ov.animate([
    { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` },
    { left: `${W * (1 - dest.frac)}px`, top: '0px', width: `${W * dest.frac}px`, height: `${H}px` },
  ], { duration: 780, easing, fill: 'forwards' }).finished
    .then(() => {
      document.body.classList.remove('la-xd');
      return ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'ease-out', fill: 'forwards' }).finished;
    })
    .finally(() => { ov.remove(); g?.ghost.remove(); document.body.classList.remove('la-xd'); });
}

// Reverse of expandFrom: the detail panel shrinks back into its row as the other rows return.
function collapseTo(path) {
  if (noMotion()) return;
  const list = $('la-panel-inner').querySelector('.la-list');
  const row = list?.querySelector(`.la-row[href="${CSS.escape(path)}"]`);
  if (!row) return;
  list.classList.add('la-list-static');
  const scroller = list.querySelector('.la-list-scroll');
  const rr = row.getBoundingClientRect(), sr = scroller.getBoundingClientRect();
  scroller.scrollTop += rr.top - sr.top - (scroller.clientHeight - rr.height) / 2;

  const r = row.getBoundingClientRect();
  const W = innerWidth, H = innerHeight, frac = 0.45;
  const ov = document.createElement('div');
  ov.className = 'la-expand';
  ov.setAttribute('style', row.getAttribute('style') || '');
  ov.innerHTML = `<span>${esc(row.querySelector('.la-row-name')?.textContent || '')}</span>`;
  document.body.appendChild(ov);
  row.style.visibility = 'hidden';
  splitList(list, row, 'in');

  const label = ov.querySelector('span');
  label.style.opacity = '0';
  ov.animate([
    { left: `${W * (1 - frac)}px`, top: '0px', width: `${W * frac}px`, height: `${H}px` },
    { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` },
  ], { duration: 720, easing: EASE, fill: 'forwards' }).finished
    .then(() => label.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, fill: 'forwards' }).finished)
    .finally(() => {
      row.style.visibility = '';
      ov.remove();
      list.querySelectorAll('*').forEach(n => n.getAnimations().forEach(a => a.cancel()));
    });
}

// ── Events ─────────────────────────────────────

function setMenu(open) {
  const menu = $('la-menu'), btn = $('la-burger');
  if (!menu || menu.hidden === !open) return;
  menu.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  btn.setAttribute('aria-label', open ? 'Close menu' : 'Menu');
  document.body.classList.toggle('la-menu-open', open);
}

function bindEvents() {
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith(BASE)) return;
    e.preventDefault();
    if (a.hasAttribute('data-back') && history.state?.depth > 0) { history.back(); return; }
    if (a.matches('.la-sec.active')) { go(BASE); return; }
    if (a.dataset.wrYear) ui.datesQuery = a.dataset.wrYear;
    if (a.matches(EXPANDABLE)) expandFrom(a, url.pathname);
    go(url.pathname);
  });

  window.addEventListener('popstate', () => { setMapFull(false); setMenu(false); render(); });

  // Mobile header: section picker + menu
  $('la-msel').addEventListener('change', e => go(`${BASE}/${e.target.value}`));
  $('la-burger').addEventListener('click', () => setMenu($('la-menu').hidden));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
  document.addEventListener('click', e => { if (!e.target.closest('.la-menu, .la-burger')) setMenu(false); });

  // On mobile, On this day sits under the photo grid rather than over the map
  const otd = $('la-otd'), mapCol = document.querySelector('.la-map-col'), shell = document.querySelector('.la-shell');
  const placeOtd = () => { const want = isMobile() ? shell : mapCol; if (otd.parentElement !== want) want.append(otd); };
  matchMedia('(max-width: 820px)').addEventListener('change', placeOtd);
  placeOtd();

  $('la-map-full').addEventListener('click', () => setMapFull(!mapFull));
  // Back to this page's starting view (the US, an artist's shows, a venue...)
  $('la-map-reset').addEventListener('click', () => ui.mapFn?.());
  const col = document.querySelector('.la-map-col');
  let otdW = 0;
  new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width / 40);
    if (w !== otdW) { otdW = w; fitOnThisDay(); }
  }).observe(col);
  col.addEventListener('mouseenter', glideMap);
  col.addEventListener('mouseleave', glideMap);
  $('la-panel').addEventListener('mouseenter', () => { if (ui.view === 'list') glideMap(); });
  $('la-panel').addEventListener('mouseleave', () => { if (ui.view === 'list') glideMap(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && mapFull) setMapFull(false);
  });

  const panel = $('la-panel-inner');
  panel.addEventListener('input', e => {
    const rows = $('la-rows');
    if (!rows) return;
    if (e.target.id === 'la-q-dates') { ui.datesQuery = e.target.value; rows.innerHTML = datesRows(); }
    if (e.target.id === 'la-q-artists') { ui.artistsQuery = e.target.value; rows.innerHTML = artistsRows(); }
    if (e.target.id === 'la-q-venues') { ui.venuesQuery = e.target.value; rows.innerHTML = venuesRows(); }
    rows.scrollTop = 0;
  });

  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    const [kind, val] = b.dataset.sort.split(':');
    ui[`${kind}Sort`] = val;
    b.parentElement.querySelectorAll('button').forEach(x => {
      const on = x === b;
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', on);
    });
    $('la-rows').innerHTML = kind === 'artists' ? artistsRows() : venuesRows();
  });

  const hoverRow = e => {
    const img = e.target.closest('.la-row')?.querySelector('img[data-img-hover]');
    if (img) loadImg(img);
    const row = e.target.closest('[data-vkey]');
    if (row) MAP.highlight(row.dataset.vkey);
  };
  panel.addEventListener('mouseover', hoverRow);
  panel.addEventListener('focusin', hoverRow);
  panel.addEventListener('mouseleave', () => {
    const { sec, id } = parseRoute();
    if (sec === 'dates' && id) MAP.highlight(BY_NUM.get(Number(id))?.vkey);
    else if (sec === 'venues' && id) MAP.highlight(VEN_BY_SLUG.get(id)?.key);
    else MAP.highlight(null);
  });

  window.addEventListener('resize', () => MAP.resize());
}

// ── Boot ───────────────────────────────────────

async function boot() {
  history.replaceState({ la: true, depth: 0 }, '', location.pathname + location.search);

  MAP.initMap($('la-map'), {
    onVenue: key => {
      const v = VENUES.get(key);
      if (v) go(`${BASE}/venues/${v.slug}`);
    },
    onHover: (el, label, count) => showTip(el, `<b>${esc(label)}</b>${count} ${count === 1 ? 'show' : 'shows'}`),
    onHoverEnd: hideTip,
  });

  // All three sources at once (the HTML preloads the records request too)
  loadVenueCoords();
  const freshDb = fetchDbText();
  const freshCsv = fetchShowsCsv().catch(() => null);

  let bound = false;
  const apply = async (dbText, csvText) => {
    setDb(dbText);
    setImageDb(DB);
    setThemeDb(DB);
    const shows = await parseData({ geocode: !DB.ok, csvText });
    buildIndex(shows);
    renderCounts();
    renderTimeline();
    renderCollage();
    renderOnThisDay();
    if (!bound) { bindTimelineTips(); bindTimelineNav(); bindEvents(); bound = true; }
    document.body.classList.add('la-no-anim');
    render();
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('la-no-anim')));
  };

  // Draw from the cached copy straight away, then refresh quietly if anything changed
  const cached = readCache();
  if (cached) { await apply(cached.db, cached.csv); intro(); }
  const [dbText, csvText] = await Promise.all([freshDb, freshCsv]);
  if (dbText && csvText) writeCache(dbText, csvText);
  if (!cached) { await apply(dbText, csvText ?? undefined); intro(); }
  else if (dbText && csvText && (dbText !== cached.db || csvText !== cached.csv)) await apply(dbText, csvText);

  setOnBatchComplete(() => {
    if (!applyGeocodedCoords()) return;
    VENUES.forEach(v => {
      const located = v.shows.find(s => s.lat);
      v.lat = located?.lat;
      v.lng = located?.lng;
    });
    MAP.refreshShows(parseRoute().sec === 'artists' && parseRoute().id ? ART_BY_SLUG.get(parseRoute().id)?.shows || SHOWS : SHOWS);
  });
}

// Data's in: swap the loading hold for the build-in sequence
function intro() {
  const b = document.body;
  if (!b.classList.contains('la-boot')) return;
  b.classList.remove('la-boot');
  b.classList.add('la-intro');
  setTimeout(() => b.classList.remove('la-intro'), 2000);
}
// The structure (section words, map) builds in on arrival without waiting for data
setTimeout(() => document.body.classList.remove('la-first'), 2000);

boot().catch(e => { console.error(e); intro(); });

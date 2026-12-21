// Live Archive Recap: a tap-through, story-style recap of one year of shows.
// main.js owns the data and routing; this module only computes stats and drives the cards.

import { THEMES } from './themes.js';
import { byFavRank } from './model.js';

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CARD_MS = 7000;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const cityName = c => String(c || '').replace(/,\s*[A-Z]{2}$/, '');
const theme = name => THEMES.find(t => t.name === name);
const style = t => `--bg:${t.bg};--fg:${t.fg};--photo:${t.photo}`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Home base for the "furthest from home" stat
const HOME = { name: 'Minneapolis', lat: 44.9778, lng: -93.265 };
function miles(a, b) {
  const R = 3958.8, rad = x => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ── Stats ──────────────────────────────────────

function tally(list, key) {
  const m = new Map();
  list.forEach(x => { const k = key(x); if (k != null && k !== '') m.set(k, (m.get(k) || 0) + 1); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

export function yearStats(year, ctx) {
  const y = String(year);
  const shows = ctx.shows.filter(s => s.date.startsWith(y)).reverse(); // oldest first
  if (!shows.length) return null;

  const months = Array.from({ length: 12 }, () => []);
  shows.forEach(s => months[Number(s.date.slice(5, 7)) - 1].push(s));
  const busiest = months.reduce((b, m, i) => (m.length > months[b].length ? i : b), 0);

  const days = Array(7).fill(0);
  shows.forEach(s => { days[new Date(`${s.date}T12:00:00`).getDay()]++; });
  const topDay = days.indexOf(Math.max(...days));

  const venues = tally(shows.filter(s => s.venue), s => s.vkey).map(([k, n]) => ({ v: ctx.venues.get(k), n })).filter(x => x.v);
  const cities = tally(shows.filter(s => s.city), s => cityName(s.city));
  const countries = new Set(shows.map(s => s.country).filter(Boolean));

  // Every act on every bill, once per show
  const actShows = new Map();
  shows.forEach(s => s.acts.forEach(a => {
    if (!actShows.has(a)) actShows.set(a, []);
    actShows.get(a).push(s);
  }));
  const firstYear = a => ctx.artists.get(a)?.shows.at(-1)?.date.slice(0, 4);
  const fresh = [...actShows.keys()].filter(a => firstYear(a) === y);
  const friends = [...actShows.entries()]
    .filter(([a]) => firstYear(a) < y)
    .map(([a, list]) => {
      const all = ctx.artists.get(a).shows;
      const last = list.at(-1);
      return { name: a, thisYear: list.length, upTo: all.filter(s => s.date <= last.date).length, since: all.at(-1).date.slice(0, 4) };
    })
    .sort((a, b) => b.upTo - a.upTo || ctx.hasImage(b.name) - ctx.hasImage(a.name) || b.thisYear - a.thisYear); // biggest milestone first; ties go to someone with a photo

  const favs = shows.filter(s => s.fav).sort(byFavRank); // 1st, 2nd, 3rd
  const hero = favs[0] || null;

  const perYear = tally(ctx.shows, s => s.date.slice(0, 4));
  const rank = perYear.findIndex(([k]) => k === y) + 1;
  const prev = perYear.find(([k]) => k === String(year - 1))?.[1] || 0;

  // Furthest show from home. Home is Minneapolis, unless the year never went there
  // (the Scotland years), in which case it's that year's busiest city.
  const located = shows.filter(s => s.lat && s.lng);
  let home = located.some(s => cityName(s.city) === HOME.name) ? HOME : null;
  if (!home && cities[0]) {
    const inTop = located.filter(s => cityName(s.city) === cities[0][0]);
    if (inTop.length) home = { name: cities[0][0], lat: inTop.reduce((t, s) => t + s.lat, 0) / inTop.length, lng: inTop.reduce((t, s) => t + s.lng, 0) / inTop.length };
  }
  let far = null;
  if (home) {
    located.forEach(s => {
      const d = miles(home, s);
      if (!far || d > far.d) far = { s, d };
    });
    if (far && far.d < 25) far = null; // a local year: nothing worth calling "far"
  }

  const headliners = [...new Set(shows.filter(s => !s.festival).map(s => s.artist))];
  const faces = [...new Set([...headliners, ...actShows.keys()])];

  return {
    year, shows, months, busiest, days, topDay, venues, cities, countries,
    acts: actShows.size, fresh, friends, favs, hero, perYear, rank, prev, faces, home, far,
  };
}

// ── Cards ──────────────────────────────────────
// Elements with .wr-a animate in when their card becomes active; --i staggers them.

const a = (i, html, cls = '') => `<div class="wr-a ${cls}" style="--i:${i}">${html}</div>`;
const count = (n, cls = '') => `<b class="wr-count ${cls}" data-to="${n}">${n}</b>`;
const photo = (name, type, ctx = '') => `<img alt="" data-wr-img="${esc(name)}" data-wr-type="${type}" data-wr-ctx="${esc(ctx)}">`;

function cards(st, ctx) {
  const out = [];
  const y = st.year;
  const n = st.shows.length;

  // 1. Opener: one dot per show, in each artist's colour
  const dots = st.shows.map((s, i) => `<i style="${style(ctx.themeFor(s.artist))};--j:${Math.min(i, 80)}"></i>`).join('');
  const withPhotos = st.faces.filter(nm => ctx.hasImage(nm));
  const mosaic = withPhotos.slice(0, 12).map((nm, i) => `<span class="wr-mo" style="${style(ctx.themeFor(nm))};--i:${i}">${photo(nm, 'artist')}</span>`).join('');
  out.push({
    id: 'intro',
    theme: theme('lime'),
    html: `<div class="wr-pad wr-intro">
      ${a(0, `<p class="wr-kicker">Live Archive</p>`)}
      ${a(1, `<h2 class="wr-year">${y}</h2>`)}
      ${a(2, `<p class="wr-kicker">Recap</p>`)}
      <div class="wr-dots" aria-hidden="true">${dots}</div>
      ${mosaic ? `<div class="wr-mosaic" aria-hidden="true">${mosaic}</div>` : ''}
      ${a(4, `<p class="wr-big">${count(n)} ${n === 1 ? 'show' : 'shows'}</p><p class="wr-sub">${plural(st.acts, 'act')} on stage</p>`)}
    </div>`,
  });

  // 2. Months
  const max = Math.max(...st.months.map(m => m.length), 1);
  const cols = st.months.map((m, i) => `<div class="wr-mcol${i === st.busiest ? ' top' : ''}" style="--i:${i}">
      <div class="wr-mdots">${m.map((s, j) => `<i style="--j:${j}"></i>`).join('')}</div>
      <span>${MON[i]}</span>
    </div>`).join('');
  out.push({
    id: 'months',
    theme: theme('electric'),
    html: `<div class="wr-pad">
      ${a(0, `<p class="wr-kicker">David's year in months</p>`)}
      <div class="wr-months" style="--max:${max}">${cols}</div>
      ${a(6, `<h3 class="wr-head"><span class="wr-hl">${MONTH[st.busiest]}</span> was David's busiest month</h3>`)}
      <div class="wr-mfaces">${st.months[st.busiest].slice(0, 7).map((s, i) => `<a class="wr-mface" href="${ctx.showUrl(s)}" style="${style(ctx.themeFor(s.artist))};--i:${i}" title="${esc(s.artist)}, ${Number(s.date.slice(8, 10))} ${MON[st.busiest]}">
        <span class="wr-mface-img">${photo(s.artist, s.festival ? 'festival' : 'artist')}</span><small>${esc(s.artist)}</small></a>`).join('')}</div>
      ${a(7, `<p class="wr-sub">${plural(st.months[st.busiest].length, 'show')}${st.months.filter(m => !m.length).length ? ` · ${plural(st.months.filter(m => !m.length).length, 'quiet month')}` : ''}</p>`)}
    </div>`,
  });

  // 3. Top venue
  const tv = st.venues[0];
  if (tv) {
    const t = ctx.themeFor(tv.v.name);
    const allTime = tv.v.shows.length;
    const since = tv.v.shows.at(-1).date.slice(0, 4);
    const others = st.venues.slice(1, 3).map(x => `<li><a href="${ctx.venueUrl(x.v)}">${esc(x.v.name)}</a><span>${x.n}</span></li>`).join('');
    out.push({
      id: 'venue',
      theme: t,
      html: `<div class="wr-photo">${photo(tv.v.name, 'venue', ctx.cityKey(tv.v.city))}</div>
      <div class="wr-pad wr-bottom">
        ${a(0, `<p class="wr-kicker">David's #1 venue</p>`)}
        ${a(1, `<h3 class="wr-title"><a href="${ctx.venueUrl(tv.v)}">${esc(tv.v.name)}</a></h3>`)}
        ${a(2, `<p class="wr-big">${count(tv.n)} ${tv.n === 1 ? 'night' : 'nights'}</p>`)}
        ${a(3, `<p class="wr-sub">${allTime > tv.n ? `${allTime} all-time, since ${since}` : 'All of them this year'}</p>`)}
        ${others ? a(4, `<ul class="wr-mini">${others}</ul>`) : ''}
      </div>`,
    });
  }

  // 4. Map: the year's route, drawn show by show
  const located = st.shows.filter(s => s.lat && s.lng);
  if (located.length) {
    const [topCity, topCityN] = st.cities[0] || ['', 0];
    out.push({
      id: 'map',
      theme: theme('plum'),
      map: located,
      home: st.home,
      far: st.far,
      ms: st.far ? 11500 : Math.min(12000, CARD_MS + located.length * 120),
      html: `<div class="wr-map" aria-hidden="true"></div>
      <div class="wr-pad wr-bottom wr-over">
        ${a(0, `<p class="wr-kicker">On the map</p>`)}
        ${topCity ? a(1, `<h3 class="wr-head">${count(topCityN)} in ${esc(topCity)}</h3>`) : ''}
        ${a(2, `<p class="wr-sub">${plural(st.cities.length, 'city', 'cities')} · ${plural(st.countries.size, 'country', 'countries')}</p>`)}
        ${st.far ? `<div class="wr-late"><p class="wr-kicker">Furthest from ${st.home === HOME ? 'home' : esc(st.home.name)}</p>
          <p class="wr-far"><b>${Math.round(st.far.d).toLocaleString('en-US')} miles</b> to <a href="${ctx.showUrl(st.far.s)}">${esc(st.far.s.artist)}</a> in ${esc(cityName(st.far.s.city))}</p></div>` : ''}
      </div>`,
    });
  }

  // 5. New to you
  if (st.fresh.length) {
    const names = st.fresh.slice(0, 60);
    const rows = [0, 1, 2].map(r => names.filter((_, i) => i % 3 === r)).filter(r => r.length);
    const faces = st.fresh.filter(nm => ctx.hasImage(nm)).concat(st.fresh.filter(nm => !ctx.hasImage(nm))).slice(0, 8).map((nm, i) => `<span class="wr-face" style="${style(ctx.themeFor(nm))};--i:${i + 3}">${photo(nm, 'artist')}</span>`).join('');
    out.push({
      id: 'fresh',
      theme: theme('pink'),
      html: `<div class="wr-pad">
        ${a(0, `<p class="wr-kicker">First-timers</p>`)}
        ${a(1, `<p class="wr-huge">${count(st.fresh.length)}</p>`)}
        ${a(2, `<h3 class="wr-head">${st.fresh.length === 1 ? 'artist' : 'artists'} David had never seen before</h3>`)}
        <div class="wr-faces">${faces}</div>
        <div class="wr-marquee" aria-hidden="true">${rows.map((r, i) => `<div class="wr-mrow${i % 2 ? ' rev' : ''}"><span>${r.map(esc).join(' · ')} · </span><span>${r.map(esc).join(' · ')} · </span></div>`).join('')}</div>
      </div>`,
    });
  }

  // 6. Old friends
  if (st.friends.length) {
    const top = st.friends[0];
    const rest = st.friends.slice(1, 4).map(f => `<li><a href="${ctx.artistUrl(f.name)}">${esc(f.name)}</a><span>${ordinal(f.upTo)} time</span></li>`).join('');
    out.push({
      id: 'friends',
      theme: ctx.themeFor(top.name),
      html: `<div class="wr-photo">${photo(top.name, 'artist')}</div>
      <div class="wr-pad wr-bottom">
        ${a(0, `<p class="wr-kicker">Old friends</p>`)}
        ${a(1, `<p class="wr-big">David's ${count(top.upTo)}<sup>${ordinal(top.upTo).slice(-2)}</sup></p>`)}
        ${a(2, `<h3 class="wr-title"><a href="${ctx.artistUrl(top.name)}">${esc(top.name)}</a> show</h3>`)}
        ${a(3, `<p class="wr-sub">${top.thisYear > 1 ? `${top.thisYear} this year · ` : ''}first seen ${top.since}</p>`)}
        ${rest ? a(4, `<ul class="wr-mini">${rest}</ul>`) : ''}
      </div>`,
    });
  }

  // 7. Gig night
  const dmax = Math.max(...st.days, 1);
  const order = [1, 2, 3, 4, 5, 6, 0];
  out.push({
    id: 'night',
    theme: theme('orange'),
    html: `<div class="wr-pad">
      ${a(0, `<p class="wr-kicker">Gig night</p>`)}
      ${a(1, `<h3 class="wr-head"><span class="wr-hl">${DAYS[st.topDay]}</span> is gig night</h3>`)}
      <div class="wr-days">${order.map((d, i) => `<div class="wr-day${d === st.topDay ? ' top' : ''}" style="--i:${i};--w:${st.days[d] / dmax}">
        <span>${DAYS[d].slice(0, 3)}</span><i></i><b>${st.days[d]}</b></div>`).join('')}</div>
      ${a(9, `<p class="wr-sub">${st.days[st.topDay]} of ${n} shows</p>`)}
    </div>`,
  });

  // 8. Favourite shows: 1st, 2nd and 3rd from the CMS, one full-height column each
  if (st.favs.length) {
    const top = st.favs.slice(0, 3);
    const cols = top.map((s, i) => {
      const d = new Date(`${s.date}T12:00:00`);
      const rank = s.favRank < 9 ? `<b>${ordinal(s.favRank)}</b>` : ''; // unranked favourites just get the label
      return `<a class="wr-fav" href="${ctx.showUrl(s)}" style="${style(ctx.themeFor(s.artist))};--i:${i}">
        <span class="wr-fav-photo">${photo(s.artist, s.festival ? 'festival' : 'artist')}</span>
        <span class="wr-fav-rank${rank ? '' : ' plain'}">${rank}<small>Favourite</small></span>
        <span class="wr-fav-text">
          <b class="wr-fav-name">${esc(s.artist)}</b>
          <small>${d.getDate()} ${MONTH[d.getMonth()]} · ${esc(s.venue)}</small>
          ${s.note ? `<q>${esc(s.note)}</q>` : ''}
        </span>
      </a>`;
    }).join('');
    out.push({
      id: 'favs',
      theme: ctx.themeFor(top[0].artist),
      html: `<p class="wr-kicker sr-only">David's favourite shows of ${y}</p>
      <div class="wr-favs n${top.length}">${cols}</div>`,
    });
  }

  // 9. This year against every year
  if (st.perYear.length > 1) {
    const chrono = [...st.perYear].sort((p, q) => p[0].localeCompare(q[0]));
    const ymax = Math.max(...chrono.map(([, c]) => c));
    const line = st.rank === 1 ? "David's biggest year ever" : `David's ${ordinal(st.rank)} biggest year of ${st.perYear.length}`;
    const diff = n - st.prev;
    out.push({
      id: 'years',
      theme: theme('sky'),
      html: `<div class="wr-pad">
        ${a(0, `<p class="wr-kicker">${y} vs every year</p>`)}
        ${a(1, `<h3 class="wr-head">${line}</h3>`)}
        ${st.prev ? a(2, `<p class="wr-sub">${diff === 0 ? `Same as ${y - 1}` : `${diff > 0 ? '+' : '−'}${Math.abs(diff)} on ${y - 1}`}</p>`) : ''}
        <div class="wr-years">${chrono.map(([k, c], i) => `<div class="wr-ybar${k === String(y) ? ' top' : ''}" style="--h:${c / ymax};--i:${i}" title="${k}: ${c}"><i></i>${k === String(y) || k === chrono[0][0] || k === chrono.at(-1)[0] ? `<span>${k}</span>` : ''}</div>`).join('')}</div>
      </div>`,
    });
  }

  // 10. Closer: every face from the year
  const tiles = st.faces.slice(0, 40).map((nm, i) => `<span class="wr-tile" style="${style(ctx.themeFor(nm))};--i:${i}">${photo(nm, 'artist')}<em>${esc(nm)}</em></span>`).join('');
  out.push({
    id: 'end',
    theme: { bg: '#000', fg: '#fff', photo: 1 },
    last: true,
    html: `<div class="wr-collage" aria-hidden="true">${tiles}</div>
    <div class="wr-pad wr-bottom wr-over wr-end">
      ${a(0, `<h3 class="wr-title">That was ${y}.</h3>`)}
      ${a(1, `<p class="wr-head">See you in ${y + 1}.</p>`)}
      ${a(2, `<div class="wr-btns">
        <button type="button" class="wr-btn" data-wr="share">Share</button>
        <button type="button" class="wr-btn" data-wr="save">Save for Instagram</button>
        <a class="wr-btn" href="${ctx.datesUrl}" data-wr-year="${y}">See all ${n} shows</a>
        <button type="button" class="wr-btn ghost" data-wr="replay">Replay</button>
      </div>`)}
    </div>`,
  });

  return out;
}

// ── Player ─────────────────────────────────────

let P = null; // current player state

function root() {
  let el = document.getElementById('la-recap');
  if (!el) {
    el = document.createElement('div');
    el.id = 'la-recap';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    document.body.appendChild(el);
  }
  return el;
}

export function isRecapOpen() { return !!P; }

export function openRecap(year, ctx) {
  if (P?.year === year) return;
  const st = yearStats(year, ctx);
  if (!st) return false;
  closeRecap(true);

  const list = cards(st, ctx);
  const el = root();
  el.setAttribute('aria-label', `${year} Recap`);
  el.innerHTML = `
    <div class="wr-bars">${list.map(() => '<span><i></i></span>').join('')}</div>
    <div class="wr-top">
      <span class="wr-brand">${year} Recap</span>
      <button type="button" class="wr-icon wr-save" data-wr="save" aria-label="Save this card as an image for Instagram" title="Save for Instagram"><svg viewBox="0 0 16 16"><path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13h10"/></svg></button>
      <button type="button" class="wr-icon" data-wr="pause" aria-label="Pause"><svg viewBox="0 0 16 16"><path class="p" d="M5 3v10M11 3v10"/><path class="r" d="M5 3l8 5-8 5z"/></svg></button>
      <button type="button" class="wr-icon" data-wr="close" aria-label="Close recap"><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3 3 13"/></svg></button>
    </div>
    <div class="wr-stage">${list.map((c, i) => `<section class="wr-card" style="${style(c.theme)}" aria-roledescription="slide" aria-label="${i + 1} of ${list.length}" hidden>${c.html}</section>`).join('')}</div>
    <button type="button" class="wr-nav prev" data-wr="prev" aria-label="Previous"><svg viewBox="0 0 16 16"><path d="M10 3 5 8l5 5"/></svg></button>
    <button type="button" class="wr-nav next" data-wr="next" aria-label="Next"><svg viewBox="0 0 16 16"><path d="M6 3l5 5-5 5"/></svg></button>
    <p class="wr-live sr-only" aria-live="polite"></p>`;

  P = { year, ctx, st, list, el, i: -1, paused: false, held: false, map: null, timers: [], stories: new Map() };
  clearTimeout(closeRecap.t);
  document.body.classList.remove('la-wr-leaving');
  document.body.classList.add('la-wr-open');
  el.classList.remove('closing');
  el.classList.add('show');
  hydrate(el, ctx);
  bind(el);
  go(0);
  el.querySelector('[data-wr="close"]').focus({ preventScroll: true });
  return true;
}

export function closeRecap(instant = false) {
  if (!P) return;
  const { el } = P;
  stopCard();
  document.removeEventListener('keydown', P.onKey);
  document.removeEventListener('visibilitychange', P.onVis);
  P = null;
  const body = document.body;
  if (instant || reduced()) { body.classList.remove('la-wr-open'); el.classList.remove('show'); el.innerHTML = ''; return; }
  // The page settles back in (a beat behind) as the recap drops away
  body.classList.add('la-wr-leaving');
  body.classList.remove('la-wr-open');
  el.classList.add('closing');
  clearTimeout(closeRecap.t);
  closeRecap.t = setTimeout(() => {
    body.classList.remove('la-wr-leaving');
    if (!P) { el.classList.remove('show', 'closing'); el.innerHTML = ''; }
  }, 1300);
}

function hydrate(el, ctx) {
  el.querySelectorAll('img[data-wr-img]').forEach(img => {
    ctx.getImage(img.dataset.wrImg, img.dataset.wrType, img.dataset.wrCtx).then(url => {
      if (!url) {
        img.closest('.wr-face, .wr-tile, .wr-fav')?.classList.add('noimg');
        if (img.closest('.wr-photo')) img.closest('.wr-card').classList.add('nophoto'); // let the text take the full card
        return;
      }
      img.onload = () => img.classList.add('loaded');
      img.src = url;
    });
  });
}

function bind(el) {
  let downAt = 0, holdT = 0;
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-wr]');
    if (b) {
      const act = b.dataset.wr;
      if (act === 'close') P.ctx.onClose();
      else if (act === 'next') go(P.i + 1);
      else if (act === 'prev') go(P.i - 1);
      else if (act === 'pause') setPaused(!P.paused);
      else if (act === 'replay') go(0);
      else if (act === 'share') share(b);
      else if (act === 'save') saveStory(b);
      return;
    }
    if (e.target.closest('a, button')) return;
    if (P.held) { P.held = false; return; } // end of a press-and-hold, not a tap
    // Tap left third to go back, anywhere else to go on
    const r = el.getBoundingClientRect();
    go(e.clientX - r.left < r.width / 3 ? P.i - 1 : P.i + 1);
  });

  // Press and hold pauses, like a story
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('a, button')) return;
    downAt = Date.now();
    holdT = setTimeout(() => { P.held = true; el.classList.add('held'); }, 220);
  });
  const release = () => {
    clearTimeout(holdT);
    el.classList.remove('held');
    if (P && !P.held) return;
    if (P && Date.now() - downAt < 220) P.held = false;
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);

  P.onKey = e => {
    if (!P) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(P.i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(P.i - 1); }
    else if (e.key === ' ' && !e.target.closest('button, a')) { e.preventDefault(); setPaused(!P.paused); }
    else if (e.key === 'Escape') P.ctx.onClose();
  };
  P.onVis = () => { if (P) el.classList.toggle('hidden-tab', document.hidden); };
  document.addEventListener('keydown', P.onKey);
  document.addEventListener('visibilitychange', P.onVis);
}

function setPaused(on) {
  P.paused = on;
  P.el.classList.toggle('paused', on);
  const b = P.el.querySelector('[data-wr="pause"]');
  b.setAttribute('aria-label', on ? 'Play' : 'Pause');
}

function go(i) {
  if (!P) return;
  const { list, el } = P;
  i = Math.max(0, Math.min(list.length - 1, i));
  if (i === P.i) return;
  const dir = i > P.i ? 1 : -1;
  stopCard();
  const cardsEl = el.querySelectorAll('.wr-card');
  const prev = cardsEl[P.i];
  if (prev) {
    prev.classList.remove('on');
    prev.classList.add(dir > 0 ? 'out-l' : 'out-r');
    setTimeout(() => { prev.hidden = true; prev.classList.remove('out-l', 'out-r'); }, 500);
  }
  P.i = i;
  const card = cardsEl[i];
  card.hidden = false;
  card.classList.remove('out-l', 'out-r', 'phase2');
  card.style.setProperty('--dir', dir);
  void card.offsetWidth; // restart the entrance animations
  card.classList.add('on');
  el.style.cssText = style(list[i].theme);

  el.querySelectorAll('.wr-bars > span').forEach((b, j) => {
    b.className = j < i ? 'done' : j === i ? 'now' : '';
    b.style.setProperty('--ms', `${list[j].ms || CARD_MS}ms`);
  });
  el.querySelector('.prev').disabled = i === 0;
  el.querySelector('.next').disabled = i === list.length - 1;
  el.querySelector('.wr-live').textContent = card.querySelector('.wr-kicker, .wr-title')?.textContent || '';

  countUp(card);
  if (list[i].map) drawMap(card, list[i]);
  // Advance when this card's progress bar fills (it pauses with the player)
  const bar = el.querySelector('.wr-bars > .now i');
  const onEnd = () => { if (P && P.i === i && !list[i].last) go(i + 1); };
  bar.addEventListener('animationend', onEnd, { once: true });
  P.timers.push(() => bar.removeEventListener('animationend', onEnd));
}

function stopCard() {
  if (!P) return;
  P.timers.forEach(f => f());
  P.timers = [];
  if (P.map) { P.map.remove(); P.map = null; }
}

function countUp(card) {
  card.querySelectorAll('.wr-count').forEach(b => {
    const to = Number(b.dataset.to);
    if (reduced() || to < 2) { b.textContent = to; return; }
    const t0 = performance.now() + 250, dur = Math.min(1400, 500 + to * 25);
    let raf;
    const tick = now => {
      const p = Math.min(1, Math.max(0, (now - t0) / dur));
      b.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    b.textContent = '0';
    raf = requestAnimationFrame(tick);
    P.timers.push(() => cancelAnimationFrame(raf));
  });
}

// Start on home and drop every pin in date order (joined by the year's route),
// then pull back to reveal the furthest show and draw the line out to it.
function drawMap(card, c) {
  const box = card.querySelector('.wr-map');
  if (!box || !window.L) return;
  const L = window.L;
  const shows = c.map;
  const map = L.map(box, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, zoomSnap: 0.25 });
  P.map = map;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { subdomains: 'abc', maxZoom: 19 }).addTo(map);
  const padBR = [0, innerHeight * 0.22];
  const all = L.latLngBounds(shows.map(s => [s.lat, s.lng]));
  const near = c.home ? shows.filter(s => miles(c.home, s) < 40) : [];
  const start = near.length > 1 ? L.latLngBounds(near.map(s => [s.lat, s.lng])) : all;
  map.fitBounds(start.pad(0.3), { maxZoom: 13, animate: false, paddingBottomRight: padBR });

  const seen = new Map();
  const route = L.polyline([], { color: '#46f0ff', weight: 2, opacity: 0.7, dashArray: '4 6' }).addTo(map);
  const step = Math.max(70, Math.min(260, 2600 / shows.length));
  let k = 0;
  const later = (fn, ms) => { const t = setTimeout(fn, ms); P.timers.push(() => clearTimeout(t)); };
  const id = setInterval(() => {
    if (k >= shows.length) { clearInterval(id); later(reveal, 450); return; }
    const s = shows[k++];
    const key = `${s.lat},${s.lng}`;
    route.addLatLng([s.lat, s.lng]);
    const n = (seen.get(key)?.n || 0) + 1;
    if (seen.has(key)) { const m = seen.get(key); m.n = n; m.marker.setIcon(pin(n, m.far)); }
    else seen.set(key, { n, far: false, marker: L.marker([s.lat, s.lng], { icon: pin(n), interactive: false }).addTo(map) });
  }, reduced() ? 0 : step);
  P.timers.push(() => clearInterval(id));

  function reveal() {
    if (!c.far) return;
    const f = c.far.s;
    const fm = seen.get(`${f.lat},${f.lng}`);
    if (fm) { fm.far = true; fm.marker.setIcon(pin(fm.n, true)); }
    map.flyToBounds(all.extend([c.home.lat, c.home.lng]).pad(0.25), { duration: reduced() ? 0 : 1.8, paddingBottomRight: padBR, maxZoom: 12 });
    map.once('moveend', () => {
      L.polyline([[c.home.lat, c.home.lng], [f.lat, f.lng]], { className: 'wr-far-line', color: '#ff3d9a', weight: 3, opacity: 1 }).addTo(map);
      L.marker([f.lat, f.lng], { interactive: false, icon: L.divIcon({ className: '', html: `<span class="wr-far-tag">${esc(cityName(f.city))}</span>`, iconSize: [0, 0] }) }).addTo(map);
      card.classList.add('phase2');
    });
  }

  function pin(n, isFar = false) {
    const sz = n >= 10 ? 40 : n >= 3 ? 32 : 24;
    return L.divIcon({ className: '', html: `<div class="la-pin wr-pin${isFar ? ' hi' : ''}" style="width:${sz}px;height:${sz}px">${n > 1 ? n : ''}</div>`, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] });
  }
}

async function share(btn) {
  const url = location.href;
  const title = `${P.year} Recap | Live Archive`;
  try {
    if (navigator.share) { await navigator.share({ title, url }); return; }
    await navigator.clipboard.writeText(url);
    btn.textContent = 'Link copied';
    setTimeout(() => { btn.textContent = 'Share'; }, 2000);
  } catch {}
}

// Save the current card as a 1080×1350 Instagram post image (drawn by /api/story).
// Phones get the share sheet (Save Image / Instagram); desktops get a download.
// Safari only allows the share sheet straight after a tap, so if fetching the image took
// too long, the button says the image is ready and the next tap opens the sheet at once.
async function saveStory(btn) {
  if (!P || btn.classList.contains('busy')) return;
  const { year, list, i, el } = P;
  const id = list[i].id;
  const name = `live-archive-${year}-${id}.png`;
  const live = el.querySelector('.wr-live');
  const label = btn.classList.contains('wr-btn') ? btn.textContent : '';
  setPaused(true);
  let blob = P.stories.get(id);
  if (!blob) {
    btn.classList.add('busy');
    if (label) btn.textContent = 'Making image…';
    try {
      const r = await fetch(`/api/story?y=${year}&c=${id}`);
      if (!r.ok) throw new Error(r.status);
      blob = await r.blob();
      if (P) P.stories.set(id, blob);
    } catch {
      btn.classList.remove('busy');
      if (label) btn.textContent = 'Couldn’t make the image';
      live.textContent = 'Sorry, the image couldn’t be made.';
      setTimeout(() => { if (label) btn.textContent = label; }, 2500);
      return;
    }
    btn.classList.remove('busy');
    if (label) btn.textContent = label;
  }
  const file = new File([blob], name, { type: 'image/png' });
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      btn.classList.remove('ready');
    } catch (e) {
      if (e.name === 'NotAllowedError') {
        btn.classList.add('ready');
        if (label) btn.textContent = 'Image ready: tap to save';
        live.textContent = 'Image ready. Tap save again.';
      }
    }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  live.textContent = 'Image saved.';
}

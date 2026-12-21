// Live Archive Stats: all-time numbers, in the Recap's style but as four scrollable tabs
// (Overview, Artists, Places, Time) rather than a timed story.
// main.js owns the data and routing; this module computes the numbers and drives the overlay.

import { THEMES } from './themes.js';
import { byFavRank } from './model.js';

export const STAT_TABS = [
  { id: 'overview', label: 'Overview', theme: 'lime' },
  { id: 'artists', label: 'Artists', theme: 'electric' },
  { id: 'places', label: 'Places', theme: 'plum' },
  { id: 'time', label: 'Time', theme: 'orange' },
];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const COUNTRY = { US: 'United States', UK: 'United Kingdom', IE: 'Ireland', DE: 'Germany' };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const cityName = c => String(c || '').replace(/,\s*[A-Z]{2}$/, '');
const theme = name => THEMES.find(t => t.name === name);
const style = t => `--bg:${t.bg};--fg:${t.fg};--photo:${t.photo}`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = iso => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
const dow = iso => new Date(`${iso}T12:00:00`).getDay();

const HOME = { name: 'Minneapolis', lat: 44.9778, lng: -93.265 };
function miles(a, b) {
  const R = 3958.8, rad = x => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function tally(list, key) {
  const m = new Map();
  list.forEach(x => { const k = key(x); if (k != null && k !== '') m.set(k, (m.get(k) || 0) + 1); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

// ── Numbers ────────────────────────────────────

export function allTimeStats(ctx) {
  const today = new Date().toISOString().slice(0, 10);
  const past = ctx.shows.filter(s => s.date <= today); // newest first
  const next = ctx.shows.filter(s => s.date > today).at(-1) || null;
  if (!past.length) return null;
  const isPast = s => s.date <= today;

  const artists = [...ctx.artists.values()]
    .map(a => ({ a, shows: a.shows.filter(isPast) })).filter(x => x.shows.length)
    .map(x => ({ ...x, n: x.shows.length, first: x.shows.at(-1), last: x.shows[0] }))
    .sort((p, q) => q.n - p.n || ctx.hasImage(q.a.name) - ctx.hasImage(p.a.name) || p.first.date.localeCompare(q.first.date));
  const venues = [...ctx.venues.values()]
    .map(v => ({ v, shows: v.shows.filter(isPast) })).filter(x => x.shows.length)
    .map(x => ({ ...x, n: x.shows.length }))
    .sort((p, q) => q.n - p.n || q.shows[0].date.localeCompare(p.shows[0].date));
  const cities = tally(past, s => cityName(s.city));
  const countries = tally(past, s => s.country);
  const years = tally(past, s => s.date.slice(0, 4)).sort((a, b) => a[0].localeCompare(b[0]));
  const biggest = [...years].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0];
  const days = Array(7).fill(0);
  past.forEach(s => days[dow(s.date)]++);
  const topDay = days.indexOf(Math.max(...days));
  const months = Array(12).fill(0);
  past.forEach(s => months[Number(s.date.slice(5, 7)) - 1]++);
  const topMonth = months.indexOf(Math.max(...months));
  const busyMonth = tally(past, s => s.date.slice(0, 7))[0];

  // Most nights in a row
  const dates = [...new Set(past.map(s => s.date))].sort();
  let run = { n: 1, end: dates[0] }, cur = 1;
  for (let i = 1; i < dates.length; i++) {
    const gap = (new Date(dates[i]) - new Date(dates[i - 1])) / 864e5;
    cur = gap === 1 ? cur + 1 : 1;
    if (cur > run.n) run = { n: cur, end: dates[i] };
  }
  const runShows = run.n > 1 ? past.filter(s => s.date <= run.end && (new Date(run.end) - new Date(s.date)) / 864e5 < run.n).reverse() : [];

  // Longest relationship: first and last time seeing an act, furthest apart
  const spans = artists.filter(x => x.n > 1)
    .map(x => ({ ...x, yrs: Number(x.last.date.slice(0, 4)) - Number(x.first.date.slice(0, 4)) }))
    .sort((p, q) => q.yrs - p.yrs || q.n - p.n);

  // Opened for someone, then came back to headline
  const graduates = artists.map(x => {
    const asc = [...x.shows].reverse();
    const firstSupport = asc[0].artist !== x.a.name && !asc[0].festival ? asc[0] : null;
    const headline = firstSupport && asc.find(s => s.artist === x.a.name && s.date > firstSupport.date);
    return headline ? { name: x.a.name, support: firstSupport, headline } : null;
  }).filter(Boolean).sort((p, q) => q.headline.date.localeCompare(p.headline.date));

  // David's top pick of every year (1st favourite, else his best-ranked)
  const favByYear = years.map(([y]) => past.filter(s => s.fav && s.date.startsWith(y)).sort(byFavRank)[0]).filter(Boolean).reverse();

  const located = past.filter(s => s.lat && s.lng);
  const far = located.reduce((best, s) => { const d = miles(HOME, s); return !best || d > best.d ? { s, d } : best; }, null);
  const abroad = past.filter(s => s.country && s.country !== 'US').length;

  return {
    past, next, total: past.length, first: past.at(-1), latest: past[0],
    artists, venues, cities, countries, years, biggest, days, topDay, months, topMonth, busyMonth,
    run, runShows, spans, graduates, favByYear, located, far, abroad,
    oneAndDone: artists.filter(x => x.n === 1).length,
    regulars: artists.filter(x => x.n >= 5).length,
    span: Number(past[0].date.slice(0, 4)) - Number(past.at(-1).date.slice(0, 4)) + 1,
  };
}

// ── Building blocks ────────────────────────────
// .st-a fades up when its section scrolls into view; --i staggers. .st-count counts up.

const a = (i, html, cls = '') => `<div class="st-a ${cls}" style="--i:${i}">${html}</div>`;
const count = n => `<b class="st-count" data-to="${n}">${n.toLocaleString('en-US')}</b>`;
const img = (name, type, c = '') => `<img alt="" data-st-img="${esc(name)}" data-st-type="${type}" data-st-ctx="${esc(c)}">`;
const face = (ctx, name, type = 'artist', c = '') => `<span class="st-face" style="${style(ctx.themeFor(name))}">${img(name, type, c)}</span>`;
const sec = (cls, html) => `<section class="st-sec ${cls}">${html}</section>`;

// Horizontal bar list: [{ name, href, n, faceHtml, sub }]
function bars(rows, { unit = 'show' } = {}) {
  const max = Math.max(...rows.map(r => r.n), 1);
  return `<ol class="st-bars">${rows.map((r, i) => `<li style="--i:${i};--w:${r.n / max}">
    <span class="st-rank">${i + 1}</span>${r.face || ''}
    <span class="st-bar-body"><span class="st-bar-name">${r.href ? `<a href="${r.href}">${esc(r.name)}</a>` : esc(r.name)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span><i></i></span>
    <b title="${plural(r.n, unit)}">${r.n}</b></li>`).join('')}</ol>`;
}

// ── Tabs ───────────────────────────────────────

function overview(st, ctx) {
  const dots = st.past.slice().reverse().map((s, i) => `<i style="${style(ctx.themeFor(s.artist))};--j:${Math.min(i, 120)}"></i>`).join('');
  const topA = st.artists[0], topV = st.venues[0];
  const tile = (tab, t, kicker, big, sub, imgHtml = '') => `<button type="button" class="st-tile" data-st-tab="${tab}" style="${style(t)}">
    ${imgHtml ? `<span class="st-tile-photo">${imgHtml}</span>` : ''}<span class="st-tile-k">${kicker}</span><b>${big}</b><small>${sub}</small><span class="st-tile-go" aria-hidden="true">→</span></button>`;
  return `
  ${sec('st-hero', `
    ${a(0, `<p class="wr-kicker">Live Archive · ${st.first.date.slice(0, 4)} to now</p>`)}
    ${a(1, `<p class="st-huge">${count(st.total)}</p>`)}
    ${a(2, `<h2 class="wr-head">shows in ${st.span} years</h2>`)}
    ${a(3, `<p class="wr-sub">${plural(st.artists.length, 'act')} · ${plural(st.venues.length, 'venue')} · ${plural(st.cities.length, 'city', 'cities')} · ${plural(st.countries.length, 'country', 'countries')}</p>`)}
    <div class="st-dots" aria-hidden="true">${dots}</div>`)}
  ${sec('st-tiles', `
    ${a(0, `<p class="wr-kicker">The headlines</p>`)}
    <div class="st-grid4">
      ${tile('artists', ctx.themeFor(topA.a.name), 'Most seen', esc(topA.a.name), `${topA.n} shows since ${topA.first.date.slice(0, 4)}`, img(topA.a.name, 'artist'))}
      ${topV ? tile('places', ctx.themeFor(topV.v.name), 'Second home', esc(topV.v.name), `${topV.n} nights`, img(topV.v.name, 'venue', ctx.cityKey(topV.v.city))) : ''}
      ${tile('time', theme('orange'), 'Biggest year', st.biggest[0], `${st.biggest[1]} shows`)}
      ${tile('time', theme('sky'), 'Gig night', DAYS[st.topDay], `${st.days[st.topDay]} of ${st.total} shows`)}
    </div>`)}
  ${sec('st-bookends', `
    <div class="st-split">
      ${a(0, `<div class="st-end"><p class="wr-kicker">Show #1</p><p class="st-end-name"><a href="${ctx.showUrl(st.first)}">${esc(st.first.artist)}</a></p><p class="wr-sub">${fmt(st.first.date)} · ${esc(st.first.venue)}, ${esc(cityName(st.first.city))}</p></div>`)}
      ${a(1, `<div class="st-end"><p class="wr-kicker">Latest · #${st.latest.num}</p><p class="st-end-name"><a href="${ctx.showUrl(st.latest)}">${esc(st.latest.artist)}</a></p><p class="wr-sub">${fmt(st.latest.date)} · ${esc(st.latest.venue)}, ${esc(cityName(st.latest.city))}</p></div>`)}
      ${st.next ? a(2, `<div class="st-end"><p class="wr-kicker">Next up</p><p class="st-end-name"><a href="${ctx.showUrl(st.next)}">${esc(st.next.artist)}</a></p><p class="wr-sub">${fmt(st.next.date)} · ${esc(st.next.venue)}</p></div>`) : ''}
    </div>`)}
  ${st.favByYear.length ? sec('st-favs', `
    ${a(0, `<p class="wr-kicker">David's favourite show of every year</p>`)}
    <div class="st-favrow">${st.favByYear.map((s, i) => `<a class="st-fav st-a" href="${ctx.showUrl(s)}" style="${style(ctx.themeFor(s.artist))};--i:${Math.min(i, 10)}">
      <span class="st-fav-photo">${img(s.artist, s.festival ? 'festival' : 'artist')}</span>
      <span class="st-fav-year">${s.date.slice(0, 4)}</span><span class="st-fav-name">${esc(s.artist)}</span></a>`).join('')}</div>`) : ''}`;
}

function artistsTab(st, ctx) {
  const top = st.artists[0];
  const span = st.spans[0];
  const rest = st.artists.slice(0, 15).map(x => ({ name: x.a.name, href: ctx.artistUrl(x.a.name), n: x.n, face: face(ctx, x.a.name), sub: `since ${x.first.date.slice(0, 4)}` }));
  return `
  ${sec('st-photo-hero', `
    <div class="st-photo" style="${style(ctx.themeFor(top.a.name))}">${img(top.a.name, 'artist')}</div>
    <div class="st-photo-text" style="${style(ctx.themeFor(top.a.name))}">
      ${a(0, `<p class="wr-kicker">David's most seen act</p>`)}
      ${a(1, `<h2 class="wr-title"><a href="${ctx.artistUrl(top.a.name)}">${esc(top.a.name)}</a></h2>`)}
      ${a(2, `<p class="wr-big">${count(top.n)} shows</p>`)}
      ${a(3, `<p class="wr-sub">First ${fmt(top.first.date)} · latest ${fmt(top.last.date)}</p>`)}
    </div>`)}
  ${sec('st-trio', `<div class="st-grid3">
    ${a(0, `<div class="st-stat"><b>${count(st.artists.length)}</b><span>different acts on stage</span></div>`)}
    ${a(1, `<div class="st-stat"><b>${count(st.oneAndDone)}</b><span>seen just once (${Math.round((st.oneAndDone / st.artists.length) * 100)}%)</span></div>`)}
    ${a(2, `<div class="st-stat"><b>${count(st.regulars)}</b><span>seen five times or more</span></div>`)}
  </div>`)}
  ${sec('', `${a(0, `<p class="wr-kicker">Top 15</p>`)}${bars(rest)}`)}
  ${span && span.yrs > 1 ? sec('st-callout', `
    ${a(0, `<p class="wr-kicker">The long haul</p>`)}
    ${a(1, `<h3 class="wr-head"><span class="wr-hl">${span.yrs} years</span> between David's first and latest <a href="${ctx.artistUrl(span.a.name)}">${esc(span.a.name)}</a> show</h3>`)}
    ${a(2, `<p class="wr-sub">${span.first.date.slice(0, 4)} → ${span.last.date.slice(0, 4)} · ${plural(span.n, 'show')}</p>`)}
    ${st.spans.slice(1, 5).length ? a(3, `<ul class="wr-mini">${st.spans.slice(1, 5).map(x => `<li><a href="${ctx.artistUrl(x.a.name)}">${esc(x.a.name)}</a><span>${x.first.date.slice(0, 4)} → ${x.last.date.slice(0, 4)}</span></li>`).join('')}</ul>`) : ''}`) : ''}
  ${st.graduates.length ? sec('st-grads', `
    ${a(0, `<p class="wr-kicker">Moved up the bill</p>`)}
    ${a(1, `<h3 class="wr-head">${plural(st.graduates.length, 'act')} David saw open for someone, then came back to headline</h3>`)}
    <div class="st-gradlist">${st.graduates.slice(0, 8).map((g, i) => `<a class="st-grad st-a" style="--i:${i + 2}" href="${ctx.artistUrl(g.name)}">${face(ctx, g.name)}
      <span><b>${esc(g.name)}</b><small>Opened for ${esc(g.support.artist)}, ${g.support.date.slice(0, 4)} → headlined ${g.headline.date.slice(0, 4)}</small></span></a>`).join('')}</div>`) : ''}`;
}

function placesTab(st, ctx) {
  const top = st.venues[0];
  const vrows = st.venues.slice(0, 12).map(x => ({ name: x.v.name, href: ctx.venueUrl(x.v), n: x.n, sub: cityName(x.v.city), face: face(ctx, x.v.name, 'venue', ctx.cityKey(x.v.city)) }));
  const crows = st.cities.slice(0, 8).map(([c, n]) => ({ name: c, n }));
  return `
  ${sec('st-mapsec', `
    <div class="st-map" aria-hidden="true"></div>
    <div class="st-map-text">
      ${a(0, `<p class="wr-kicker">Everywhere David's been to a show</p>`)}
      ${a(1, `<h2 class="wr-head">${count(st.venues.length)} venues in ${plural(st.cities.length, 'city', 'cities')}</h2>`)}
      ${st.far ? a(2, `<p class="wr-sub">Furthest from Minneapolis: <b>${Math.round(st.far.d).toLocaleString('en-US')} miles</b> to <a href="${ctx.showUrl(st.far.s)}">${esc(st.far.s.artist)}</a> in ${esc(cityName(st.far.s.city))}</p>`) : ''}
    </div>`)}
  ${top ? sec('st-photo-hero', `
    <div class="st-photo" style="${style(ctx.themeFor(top.v.name))}">${img(top.v.name, 'venue', ctx.cityKey(top.v.city))}</div>
    <div class="st-photo-text" style="${style(ctx.themeFor(top.v.name))}">
      ${a(0, `<p class="wr-kicker">Second home</p>`)}
      ${a(1, `<h2 class="wr-title"><a href="${ctx.venueUrl(top.v)}">${esc(top.v.name)}</a></h2>`)}
      ${a(2, `<p class="wr-big">${count(top.n)} nights</p>`)}
      ${a(3, `<p class="wr-sub">${Math.round((top.n / st.total) * 100)}% of every show David's been to · since ${top.shows.at(-1).date.slice(0, 4)}</p>`)}
    </div>`) : ''}
  ${sec('st-cols', `<div class="st-split st-split-wide">
    <div>${a(0, `<p class="wr-kicker">Top venues</p>`)}${bars(vrows)}</div>
    <div>${a(0, `<p class="wr-kicker">Top cities</p>`)}${bars(crows)}
      ${a(1, `<p class="wr-kicker" style="margin-top:34px">Countries</p>`)}
      <ul class="st-countries">${st.countries.map(([c, n], i) => `<li class="st-a" style="--i:${i + 2}"><b>${esc(COUNTRY[c] || c)}</b><span>${n}</span></li>`).join('')}</ul>
      ${st.abroad ? a(3, `<p class="wr-sub" style="margin-top:12px">${plural(st.abroad, 'show')} outside the US</p>`) : ''}
    </div></div>`)}`;
}

function timeTab(st) {
  const ymax = Math.max(...st.years.map(([, n]) => n));
  const dmax = Math.max(...st.days, 1);
  const mmax = Math.max(...st.months, 1);
  const order = [1, 2, 3, 4, 5, 6, 0];
  const [bm, bmN] = st.busyMonth;
  const avg = st.total / st.span;
  return `
  ${sec('st-yearsec', `
    ${a(0, `<p class="wr-kicker">Shows by year</p>`)}
    ${a(1, `<h2 class="wr-head"><span class="wr-hl">${st.biggest[0]}</span> was the biggest year: ${st.biggest[1]} shows</h2>`)}
    ${a(2, `<p class="wr-sub">About ${avg >= 10 ? Math.round(avg) : avg.toFixed(1)} a year since ${st.first.date.slice(0, 4)}</p>`)}
    <div class="st-years">${st.years.map(([y, n], i) => `<div class="st-ybar${y === st.biggest[0] ? ' top' : ''}" style="--h:${n / ymax};--i:${i}" title="${y}: ${n}"><em>${n}</em><i></i><span>${(i % 2 === 0 || y === st.biggest[0]) ? `’${y.slice(2)}` : ''}</span></div>`).join('')}</div>`)}
  ${sec('st-cols', `<div class="st-split st-split-wide">
    <div>
      ${a(0, `<p class="wr-kicker">Gig night</p>`)}
      ${a(1, `<h3 class="wr-head"><span class="wr-hl">${DAYS[st.topDay]}</span></h3>`)}
      <div class="st-days">${order.map((d, i) => `<div class="st-day${d === st.topDay ? ' top' : ''}" style="--i:${i};--w:${st.days[d] / dmax}"><span>${DAYS[d].slice(0, 3)}</span><i></i><b>${st.days[d]}</b></div>`).join('')}</div>
    </div>
    <div>
      ${a(0, `<p class="wr-kicker">Time of year</p>`)}
      ${a(1, `<h3 class="wr-head"><span class="wr-hl">${MONTH[st.topMonth]}</span></h3>`)}
      <div class="st-months">${st.months.map((n, i) => `<div class="st-mbar${i === st.topMonth ? ' top' : ''}" style="--h:${n / mmax};--i:${i}" title="${MONTH[i]}: ${n}"><i></i><span>${MON[i][0]}</span></div>`).join('')}</div>
    </div></div>`)}
  ${sec('st-trio', `<div class="st-grid3">
    ${a(0, `<div class="st-stat"><b>${count(bmN)}</b><span>shows in ${MONTH[Number(bm.slice(5)) - 1]} ${bm.slice(0, 4)}, the busiest month ever</span></div>`)}
    ${st.run.n > 1 ? a(1, `<div class="st-stat"><b>${count(st.run.n)}</b><span>${runText(st)}</span></div>`) : ''}
    ${a(2, `<div class="st-stat"><b>${count(st.span)}</b><span>years of shows, ${st.first.date.slice(0, 4)} to ${st.latest.date.slice(0, 4)}</span></div>`)}
  </div>`)}`;
}

// "nights in a row following X" when it was one tour, else the first few acts
function runText(st) {
  const names = [...new Set(st.runShows.map(s => s.artist))];
  const yr = st.run.end.slice(0, 4);
  if (names.length === 1) return `nights in a row following ${esc(names[0])} in ${yr}`;
  const shown = names.slice(0, 3).map(esc).join(', ');
  return `nights in a row in ${yr}: ${shown}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
}

const RENDER = { overview, artists: artistsTab, places: placesTab, time: (st) => timeTab(st) };

// ── Overlay ────────────────────────────────────

let S = null;

function root() {
  let el = document.getElementById('la-stats');
  if (!el) {
    el = document.createElement('div');
    el.id = 'la-stats';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'All-time stats');
    document.body.appendChild(el);
  }
  return el;
}

export const isStatsOpen = () => !!S;

export function openStats(tab, ctx) {
  const id = STAT_TABS.some(t => t.id === tab) ? tab : 'overview';
  if (S) { showTab(id); return true; }
  const st = allTimeStats(ctx);
  if (!st) return false;
  const el = root();
  el.innerHTML = `
    <div class="st-top">
      <span class="st-brand">All-time stats</span>
      <div class="st-tabs" role="tablist" aria-label="Stats">${STAT_TABS.map(t => `<button type="button" role="tab" id="st-tab-${t.id}" aria-controls="st-panel-${t.id}" aria-selected="false" tabindex="-1" data-st-tab="${t.id}">${t.label}</button>`).join('')}</div>
      <button type="button" class="wr-icon" data-st="close" aria-label="Close stats"><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3 3 13"/></svg></button>
    </div>
    <div class="st-stage">${STAT_TABS.map(t => `<div class="st-panel" role="tabpanel" id="st-panel-${t.id}" aria-labelledby="st-tab-${t.id}" style="${style(theme(t.theme))}" hidden></div>`).join('')}</div>`;
  S = { ctx, st, el, tab: null, io: null, map: null, timers: [] };
  clearTimeout(closeStats.t);
  document.body.classList.remove('la-wr-leaving');
  document.body.classList.add('la-wr-open', 'la-st-open');
  el.classList.remove('closing');
  el.classList.add('show');
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-st-tab]');
    if (t) { showTab(t.dataset.stTab, true); return; }
    if (e.target.closest('[data-st="close"]')) ctx.onClose();
  });
  S.onKey = e => {
    if (!S) return;
    if (e.key === 'Escape') ctx.onClose();
    const i = STAT_TABS.findIndex(t => t.id === S.tab);
    if (e.target.closest?.('[role=tab]') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      const n = STAT_TABS[(i + (e.key === 'ArrowRight' ? 1 : STAT_TABS.length - 1)) % STAT_TABS.length].id;
      showTab(n, true);
      el.querySelector(`#st-tab-${n}`).focus();
    }
  };
  document.addEventListener('keydown', S.onKey);
  showTab(id);
  el.querySelector(`#st-tab-${id}`).focus({ preventScroll: true });
  return true;
}

export function closeStats(instant = false) {
  if (!S) return;
  const { el } = S;
  stopTab();
  document.removeEventListener('keydown', S.onKey);
  S = null;
  const body = document.body;
  body.classList.remove('la-st-open');
  if (instant || reduced()) { body.classList.remove('la-wr-open'); el.classList.remove('show'); el.innerHTML = ''; return; }
  body.classList.add('la-wr-leaving');
  body.classList.remove('la-wr-open');
  el.classList.add('closing');
  clearTimeout(closeStats.t);
  closeStats.t = setTimeout(() => {
    body.classList.remove('la-wr-leaving');
    if (!S) { el.classList.remove('show', 'closing'); el.innerHTML = ''; }
  }, 1300);
}

function stopTab() {
  if (!S) return;
  S.timers.forEach(f => f());
  S.timers = [];
  S.io?.disconnect();
  S.io = null;
  if (S.map) { S.map.remove(); S.map = null; }
}

function showTab(id, fromClick = false) {
  if (!S || S.tab === id) return;
  const { el, st, ctx } = S;
  const order = STAT_TABS.map(t => t.id);
  const dir = S.tab ? (order.indexOf(id) > order.indexOf(S.tab) ? 1 : -1) : 0;
  stopTab();
  const prev = S.tab && el.querySelector(`#st-panel-${S.tab}`);
  if (prev) {
    prev.classList.remove('on');
    prev.classList.add(dir > 0 ? 'out-l' : 'out-r');
    setTimeout(() => { if (S?.tab !== prev.id.slice(9)) { prev.hidden = true; prev.innerHTML = ''; } prev.classList.remove('out-l', 'out-r'); }, 500);
  }
  S.tab = id;
  el.querySelectorAll('[role=tab]').forEach(b => {
    const on = b.dataset.stTab === id;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  const t = STAT_TABS.find(x => x.id === id);
  el.style.cssText = style(theme(t.theme));
  const panel = el.querySelector(`#st-panel-${id}`);
  panel.innerHTML = `<div class="st-page">${RENDER[id](st, ctx)}</div>`;
  panel.hidden = false;
  panel.scrollTop = 0;
  panel.classList.remove('out-l', 'out-r');
  panel.style.setProperty('--dir', dir || 1);
  void panel.offsetWidth;
  panel.classList.add('on');
  if (!dir) panel.classList.add('first');
  hydrate(panel);
  // Sections animate as they scroll into view
  S.io = new IntersectionObserver(entries => entries.forEach(en => {
    if (!en.isIntersecting) return;
    en.target.classList.add('in');
    countUp(en.target);
    S?.io?.unobserve(en.target);
  }), { root: panel, threshold: 0.18 });
  panel.querySelectorAll('.st-sec').forEach(s => S.io.observe(s));
  if (id === 'places') drawMap(panel);
  if (fromClick) ctx.onTab(id);
}

function hydrate(panel) {
  panel.querySelectorAll('img[data-st-img]').forEach(im => {
    S.ctx.getImage(im.dataset.stImg, im.dataset.stType, im.dataset.stCtx).then(url => {
      if (!url) { im.closest('.st-face, .st-fav, .st-tile-photo, .st-photo')?.classList.add('noimg'); return; }
      im.onload = () => im.classList.add('loaded');
      im.src = url;
    });
  });
}

function countUp(sec) {
  sec.querySelectorAll('.st-count').forEach(b => {
    const to = Number(b.dataset.to);
    if (reduced() || to < 2) return;
    const t0 = performance.now() + 200, dur = Math.min(1600, 500 + to * 3);
    let raf;
    const tick = now => {
      const p = Math.min(1, Math.max(0, (now - t0) / dur));
      b.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString('en-US');
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    b.textContent = '0';
    raf = requestAnimationFrame(tick);
    S?.timers.push(() => cancelAnimationFrame(raf));
  });
}

// Every venue as a pin sized by visits, fitted to where most shows happened,
// then a slow pull back to take in everywhere else.
function drawMap(panel) {
  const box = panel.querySelector('.st-map');
  if (!box || !window.L) return;
  const L = window.L;
  const map = L.map(box, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, zoomSnap: 0.25 });
  S.map = map;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { subdomains: 'abc', maxZoom: 19 }).addTo(map);
  const vs = S.st.venues.filter(x => x.v.lat != null);
  const home = vs.filter(x => miles(HOME, x.v) < 40);
  const all = L.latLngBounds(vs.map(x => [x.v.lat, x.v.lng]));
  const pad = matchMedia('(min-width: 900px)').matches ? { paddingTopLeft: [innerWidth * 0.36, 40], paddingBottomRight: [40, 40] } : { paddingBottomRight: [0, 160] };
  map.fitBounds((home.length > 2 ? L.latLngBounds(home.map(x => [x.v.lat, x.v.lng])) : all).pad(0.2), { animate: false, maxZoom: 13, ...pad });
  const step = reduced() ? 0 : Math.max(8, Math.min(40, 1600 / vs.length));
  [...vs].reverse().forEach((x, i) => {
    const sz = x.n >= 20 ? 44 : x.n >= 8 ? 34 : x.n >= 3 ? 26 : 18;
    const t = setTimeout(() => {
      if (!S?.map) return;
      L.marker([x.v.lat, x.v.lng], { interactive: false, icon: L.divIcon({ className: '', html: `<div class="la-pin wr-pin" style="width:${sz}px;height:${sz}px">${x.n > 2 ? x.n : ''}</div>`, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] }) }).addTo(map);
    }, 300 + i * step);
    S.timers.push(() => clearTimeout(t));
  });
  if (home.length > 2 && !reduced()) {
    const t = setTimeout(() => S?.map?.flyToBounds(all.pad(0.15), { duration: 2.4, ...pad }), 2200);
    S.timers.push(() => clearTimeout(t));
  }
}

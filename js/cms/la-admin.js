// CMS: Live Archive venues + artists (Upstash via /api/live-archive).
import { THEMES } from '../live-archive/themes.js';
import { showKey } from '../live-archive/keys.js';
import { parseData } from '../concert-archive/data.js';

const API = '/api/live-archive';
const S = { shows: null, sYear: '', sFilter: 'all', sq: '', data: null, venueSel: null, artistSel: null, vFilter: 'review', aFilter: 'all', vq: '', aq: '' };
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CONF = {
  high: ['High', '#4ade80'],
  medium: ['Medium', '#facc15'],
  low: ['Low', '#fb923c'],
  city: ['City only', '#f87171'],
};

// ── Styles ──────────────────────────────────────
const css = `
.la-ad-bar { display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-bottom:18px; }
.la-ad-bar input[type=search], .la-ad-bar select { background:#1a1a1a; border:1px solid #333; border-radius:8px; color:#fff; font:inherit; font-size:13px; padding:8px 12px; }
.la-ad-bar input[type=search] { flex:1; min-width:180px; width:auto; }
.la-ad-bar select { width:auto; }
.la-ad-btn { font:inherit; font-size:12px; font-weight:600; padding:8px 14px; border-radius:7px; background:#222; border:1px solid #444; color:#ddd; cursor:pointer; white-space:nowrap; }
.la-ad-btn:hover { background:#2c2c2c; }
.la-ad-btn.primary { background:#fff; color:#111; border-color:#fff; }
.la-ad-btn.danger { background:#2a0a0a; border-color:#5a1a1a; color:#f88; }
.la-ad-btn:disabled { opacity:.5; cursor:default; }
.la-ad-stats { font-size:12px; color:#777; margin-bottom:14px; }
.la-ad-stats b { color:#ccc; }
.la-ad-msg { font-size:13px; margin:0 0 14px; min-height:18px; }
.la-ad-list { border-top:1px solid #222; }
.la-ad-row { display:grid; grid-template-columns:44px 1fr auto; gap:14px; align-items:center; padding:10px 6px; border-bottom:1px solid #1d1d1d; cursor:pointer; }
.la-ad-row:hover, .la-ad-row.sel { background:#161616; }
.la-ad-row .t { font-size:14px; font-weight:600; color:#eee; }
.la-ad-row .s { font-size:12px; color:#777; margin-top:2px; }
.la-ad-thumb { width:44px; height:44px; border-radius:6px; background:#222 center/cover no-repeat; }
.la-ad-badge { font-size:11px; font-weight:700; padding:3px 8px; border-radius:20px; background:#1d1d1d; white-space:nowrap; }
.la-ad-ed { background:#141414; border:1px solid #2a2a2a; border-radius:12px; padding:20px; margin-bottom:22px; }
.la-ad-ed h3 { font-size:18px; margin-bottom:4px; }
.la-ad-ed .sub { font-size:12px; color:#777; margin-bottom:16px; }
.la-ad-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
.la-ad-grid .full { grid-column:1 / -1; }
.la-ad-f label { display:block; font-size:11px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:#888; margin-bottom:6px; }
.la-ad-f input, .la-ad-f select { width:100%; background:#1c1c1c; border:1px solid #383838; border-radius:7px; color:#fff; font:inherit; font-size:13px; padding:8px 10px; }
.la-ad-map { height:300px; border-radius:10px; margin:14px 0; background:#222; }
.la-ad-map .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(.85) saturate(.2); }
.la-ad-cands { display:flex; flex-direction:column; gap:6px; margin-top:8px; }
.la-ad-cand { text-align:left; font:inherit; font-size:12px; color:#ddd; background:#1c1c1c; border:1px solid #333; border-radius:7px; padding:8px 10px; cursor:pointer; }
.la-ad-cand:hover { border-color:#d8ff3a; }
.la-ad-cand small { color:#777; display:block; margin-top:2px; }
.la-ad-actions { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:16px; }
.la-ad-merge { display:flex; gap:8px; align-items:center; margin-top:14px; padding-top:14px; border-top:1px solid #262626; font-size:12px; color:#888; }
.la-ad-merge input { flex:1; background:#1c1c1c; border:1px solid #383838; border-radius:7px; color:#fff; font:inherit; font-size:13px; padding:7px 10px; }
.la-ad-alias { font-size:12px; color:#888; margin-top:10px; }
.la-ad-alias button { background:none; border:0; color:#f88; cursor:pointer; font:inherit; font-size:12px; text-decoration:underline; }
.la-ad-preview { position:relative; height:180px; border-radius:10px; overflow:hidden; background:#222; margin-bottom:14px; }
.la-ad-preview img { width:100%; height:100%; object-fit:cover; filter:grayscale(1); mix-blend-mode:multiply; }
.la-ad-swatches { display:flex; flex-wrap:wrap; gap:6px; }
.la-ad-sw { width:34px; height:34px; border-radius:7px; border:2px solid transparent; cursor:pointer; font-weight:800; font-size:13px; display:grid; place-items:center; }
.la-ad-sw.on { border-color:#fff; box-shadow:0 0 0 2px #000 inset; }
.la-ad-sw.auto { background:#222; color:#aaa; font-size:10px; width:auto; padding:0 8px; }
@media (max-width:700px){ .la-ad-grid { grid-template-columns:1fr; } }
.la-ad-show { display:grid; grid-template-columns:118px 70px 1fr minmax(180px, 40%); gap:12px; align-items:center; padding:8px 6px; border-bottom:1px solid #1d1d1d; }
.la-ad-show .t { font-size:14px; font-weight:600; color:#eee; }
.la-ad-show .s { font-size:12px; color:#777; margin-top:2px; }
.la-ad-sdate { font-size:12px; color:#999; font-weight:600; }
.la-ad-rank { display:flex; gap:3px; }
.la-ad-rank button { width:36px; height:32px; border:1px solid #333; background:#1a1a1a; color:#777; font-size:12px; font-weight:700; cursor:pointer; transition:color .15s, background-color .15s, border-color .15s; }
.la-ad-rank button:hover { color:#ffd60a; border-color:#ffd60a; }
.la-ad-rank button.on { background:#ffd60a; border-color:#ffd60a; color:#111; }
.la-ad-rank.legacy button { border-color:#6b5a10; }
.la-ad-note { background:#161616; border:1px solid #2c2c2c; border-radius:7px; color:#fff; font:inherit; font-size:13px; padding:7px 10px; width:100%; }
.la-ad-note:focus { outline:none; border-color:#d8ff3a; }
@media (max-width:700px){ .la-ad-show { grid-template-columns:118px 1fr; } .la-ad-sdate { display:none; } .la-ad-note { grid-column:1 / -1; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));

// ── API ─────────────────────────────────────────
async function load(force) {
  if (S.data && !force) return S.data;
  const r = await fetch(API + (force ? `?t=${Date.now()}` : ''), { cache: 'no-store' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
  S.data = await r.json();
  return S.data;
}

async function post(action, body = {}) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

function msg(id, text, ok = true) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.style.color = ok ? '#6f6' : '#f87171';
}

// ── Leaflet (loaded on demand) ─────────────────
let leafletReady;
function leaflet() {
  if (window.L) return Promise.resolve();
  if (leafletReady) return leafletReady;
  leafletReady = new Promise((res, rej) => {
    document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css' }));
    const s = Object.assign(document.createElement('script'), { src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', onload: res, onerror: rej });
    document.head.appendChild(s);
  });
  return leafletReady;
}

// ── Sync ────────────────────────────────────────
async function runSync(msgId) {
  const btns = document.querySelectorAll('[data-la-sync]');
  btns.forEach(b => (b.disabled = true));
  let total = { venues: 0, artists: 0 };
  try {
    for (let i = 0; i < 30; i++) {
      msg(msgId, `Syncing with the sheet... added ${total.venues} venues, ${total.artists} artists`);
      const r = await post('sync');
      total.venues += r.added.venues.length;
      total.artists += r.added.artists.length;
      if (!r.remaining.venues && !r.remaining.artists) break;
    }
    msg(msgId, `Sync done: ${total.venues} new venues, ${total.artists} new artists.`);
    await load(true);
    renderVenues(); renderArtists();
  } catch (e) {
    msg(msgId, `Sync failed: ${e.message}`, false);
  } finally {
    btns.forEach(b => (b.disabled = false));
  }
}

// ── Venues ──────────────────────────────────────
function venueList() {
  const all = Object.values(S.data.venues).sort((a, b) => a.name.localeCompare(b.name));
  const q = S.vq.toLowerCase();
  return all.filter(v => {
    if (q && !`${v.name} ${v.city} ${v.address}`.toLowerCase().includes(q)) return false;
    if (S.vFilter === 'review') return !v.verified && v.confidence !== 'high';
    if (S.vFilter === 'city') return v.confidence === 'city';
    if (S.vFilter === 'verified') return v.verified;
    return true;
  });
}

export async function loadVenuesTab() {
  const root = $('tab-la-venues');
  if (!root.dataset.ready) {
    root.dataset.ready = '1';
    root.innerHTML = `
      <div class="la-ad-bar">
        <input type="search" id="la-v-q" placeholder="Search venues, cities, addresses">
        <select id="la-v-f">
          <option value="review">Needs review</option>
          <option value="city">City only</option>
          <option value="verified">Verified</option>
          <option value="all">All</option>
        </select>
        <button class="la-ad-btn" data-la-sync>Sync new from sheet</button>
      </div>
      <p class="la-ad-msg" id="la-v-msg"></p>
      <div id="la-v-ed"></div>
      <div class="la-ad-stats" id="la-v-stats"></div>
      <div class="la-ad-list" id="la-v-list"></div>`;
    $('la-v-q').addEventListener('input', e => { S.vq = e.target.value; renderVenues(); });
    $('la-v-f').addEventListener('change', e => { S.vFilter = e.target.value; renderVenues(); });
    root.querySelector('[data-la-sync]').addEventListener('click', () => runSync('la-v-msg'));
    $('la-v-list').addEventListener('click', e => {
      const row = e.target.closest('[data-key]');
      if (row) openVenue(row.dataset.key);
    });
  }
  $('la-v-f').value = S.vFilter;
  try {
    await load();
    if (S.data.seed) msg('la-v-msg', 'Showing the local seed file (read-only). Pull Upstash credentials to edit.', false);
    renderVenues();
  } catch (e) { msg('la-v-msg', `Could not load venues: ${e.message}`, false); }
}

function renderVenues() {
  if (!S.data || !$('la-v-list')) return;
  const all = Object.values(S.data.venues);
  const tally = k => all.filter(v => v.confidence === k).length;
  $('la-v-stats').innerHTML = `<b>${all.length}</b> venues · ${tally('high')} high · ${tally('medium')} medium · ${tally('low')} low · ${tally('city')} city only · ${all.filter(v => v.verified).length} verified`;
  const list = venueList();
  $('la-v-list').innerHTML = list.length ? list.map(v => {
    const [label, color] = v.verified ? ['Verified', '#60a5fa'] : CONF[v.confidence] || ['?', '#888'];
    return `<div class="la-ad-row${S.venueSel === v.key ? ' sel' : ''}" data-key="${esc(v.key)}">
      <div class="la-ad-thumb" style="${v.image ? `background-image:url('${esc(v.image)}')` : ''}"></div>
      <div><div class="t">${esc(v.name)}</div><div class="s">${esc(v.address || v.city)}</div></div>
      <span class="la-ad-badge" style="color:${color}">${label}</span>
    </div>`;
  }).join('') : '<p style="color:#666;font-size:13px;padding:16px 0">Nothing here.</p>';
}

let vMap, vMarker;
async function openVenue(key) {
  S.venueSel = key;
  const v = S.data.venues[key];
  const aliases = Object.entries(S.data.venueAliases || {}).filter(([, k]) => k === key).map(([a]) => a);
  const ed = $('la-v-ed');
  ed.innerHTML = `<div class="la-ad-ed">
    <h3>${esc(v.name)}</h3>
    <div class="sub">${esc(v.key)} · source: ${esc(v.source)}${v.osm ? ` · <a href="https://www.openstreetmap.org/${esc(v.osm)}" target="_blank" rel="noopener" style="color:#888">${esc(v.osm)}</a>` : ''}</div>
    <div class="la-ad-grid">
      <div class="la-ad-f"><label>Name</label><input id="lv-name" value="${esc(v.name)}"></div>
      <div class="la-ad-f"><label>City</label><input id="lv-city" value="${esc(v.city)}"></div>
      <div class="la-ad-f full"><label>Address</label><input id="lv-address" value="${esc(v.address)}" placeholder="Street, city, postcode"></div>
      <div class="la-ad-f"><label>Latitude</label><input id="lv-lat" value="${v.lat ?? ''}"></div>
      <div class="la-ad-f"><label>Longitude</label><input id="lv-lng" value="${v.lng ?? ''}"></div>
      <div class="la-ad-f"><label>Country</label><input id="lv-country" value="${esc(v.country)}"></div>
      <div class="la-ad-f"><label>Image URL</label><input id="lv-image" value="${esc(v.image || '')}"></div>
    </div>
    <div class="la-ad-map" id="lv-map"></div>
    <div style="font-size:12px;color:#777;margin-top:-6px">Drag the pin or click the map to set the exact spot.</div>
    <div class="la-ad-bar" style="margin:14px 0 0">
      <input type="search" id="lv-q" value="${esc(`${v.name}, ${v.city}`)}" placeholder="Search OpenStreetMap">
      <button class="la-ad-btn" id="lv-search">Search</button>
      <button class="la-ad-btn" id="lv-regeo">Re-run auto lookup</button>
    </div>
    <div class="la-ad-cands" id="lv-cands"></div>
    <div class="la-ad-actions">
      <button class="la-ad-btn primary" id="lv-save">Save and mark verified</button>
      <button class="la-ad-btn" id="lv-close">Close</button>
      <span class="la-ad-msg" id="lv-msg" style="margin:0"></span>
    </div>
    <div class="la-ad-merge">Duplicate of
      <input id="lv-into" list="lv-into-list" placeholder="Type a venue name">
      <datalist id="lv-into-list">${Object.values(S.data.venues).filter(x => x.key !== key).map(x => `<option value="${esc(x.key)}">${esc(x.name)}, ${esc(x.city)}</option>`).join('')}</datalist>
      <button class="la-ad-btn danger" id="lv-merge">Merge</button>
    </div>
    ${aliases.length ? `<div class="la-ad-alias">Also listed as: ${aliases.map(a => `${esc(a)} <button data-unmerge="${esc(a)}">unmerge</button>`).join(', ')}</div>` : ''}
  </div>`;
  renderVenues();
  ed.scrollIntoView({ behavior: 'smooth', block: 'start' });

  await leaflet();
  const L = window.L;
  const pt = v.lat != null ? [v.lat, v.lng] : [44.97, -93.26];
  vMap?.remove();
  vMap = L.map('lv-map', { zoomControl: true }).setView(pt, v.lat != null ? 17 : 4);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(vMap);
  vMarker = L.marker(pt, { draggable: true }).addTo(vMap);
  const setPt = ll => {
    vMarker.setLatLng(ll);
    $('lv-lat').value = ll.lat.toFixed(6);
    $('lv-lng').value = ll.lng.toFixed(6);
  };
  vMarker.on('dragend', () => setPt(vMarker.getLatLng()));
  vMap.on('click', e => setPt(e.latlng));
  ['lv-lat', 'lv-lng'].forEach(id => $(id).addEventListener('change', () => {
    const la = parseFloat($('lv-lat').value), lo = parseFloat($('lv-lng').value);
    if (!Number.isNaN(la) && !Number.isNaN(lo)) { vMarker.setLatLng([la, lo]); vMap.panTo([la, lo]); }
  }));

  $('lv-close').onclick = () => { S.venueSel = null; ed.innerHTML = ''; vMap?.remove(); vMap = null; renderVenues(); };
  $('lv-search').onclick = async () => {
    $('lv-cands').innerHTML = '<span style="font-size:12px;color:#777">Searching...</span>';
    try {
      const c = await post('search', { q: $('lv-q').value });
      $('lv-cands').innerHTML = c.length ? c.map((x, i) => `<button class="la-ad-cand" data-i="${i}">${esc(x.label)} <small>${esc(x.address || '')} · ${esc(x.type || '')}</small></button>`).join('') : '<span style="font-size:12px;color:#777">No matches.</span>';
      $('lv-cands').querySelectorAll('[data-i]').forEach(b => (b.onclick = () => {
        const x = c[b.dataset.i];
        setPt(L.latLng(x.lat, x.lng));
        vMap.setView([x.lat, x.lng], 17);
        if (x.address) $('lv-address').value = x.address;
      }));
    } catch (e) { $('lv-cands').innerHTML = `<span style="font-size:12px;color:#f87171">${esc(e.message)}</span>`; }
  };
  $('lv-regeo').onclick = async () => {
    msg('lv-msg', 'Looking up...');
    try {
      S.data.venues[key] = await post('regeocodeVenue', { key });
      openVenue(key);
    } catch (e) { msg('lv-msg', e.message, false); }
  };
  $('lv-save').onclick = async () => {
    const patch = {
      name: $('lv-name').value, city: $('lv-city').value, country: $('lv-country').value,
      address: $('lv-address').value, lat: $('lv-lat').value, lng: $('lv-lng').value,
      image: $('lv-image').value, verified: true,
    };
    try {
      S.data.venues[key] = await post('saveVenue', { key, patch });
      msg('lv-msg', 'Saved.');
      renderVenues();
    } catch (e) { msg('lv-msg', e.message, false); }
  };
  $('lv-merge').onclick = async () => {
    const into = $('lv-into').value.trim();
    if (!S.data.venues[into]) return msg('lv-msg', 'Pick a venue from the list.', false);
    if (!confirm(`Merge "${v.name}" into "${S.data.venues[into].name}"? Shows at both will be grouped together.`)) return;
    try {
      await post('mergeVenue', { from: key, into });
      await load(true);
      openVenue(into);
    } catch (e) { msg('lv-msg', e.message, false); }
  };
  ed.querySelectorAll('[data-unmerge]').forEach(b => (b.onclick = async () => {
    try {
      await post('unmergeVenue', { alias: b.dataset.unmerge });
      msg('lv-msg', 'Unmerged. Run "Sync new from sheet" to look it up again.');
      await load(true);
      openVenue(key);
    } catch (e) { msg('lv-msg', e.message, false); }
  }));
}

// ── Artists ─────────────────────────────────────
function artistList() {
  const q = S.aq.toLowerCase();
  return Object.values(S.data.artists).sort((a, b) => a.name.localeCompare(b.name)).filter(a => {
    if (q && !a.name.toLowerCase().includes(q)) return false;
    if (S.aFilter === 'noimg') return !a.image;
    if (S.aFilter === 'theme') return !!a.theme;
    if (S.aFilter === 'festival') return a.festival;
    return true;
  });
}

export async function loadArtistsTab() {
  const root = $('tab-la-artists');
  if (!root.dataset.ready) {
    root.dataset.ready = '1';
    root.innerHTML = `
      <div class="la-ad-bar">
        <input type="search" id="la-a-q" placeholder="Search artists">
        <select id="la-a-f">
          <option value="all">All</option>
          <option value="noimg">No image</option>
          <option value="theme">Has theme</option>
          <option value="festival">Festivals</option>
        </select>
        <button class="la-ad-btn" data-la-sync>Sync new from sheet</button>
      </div>
      <p class="la-ad-msg" id="la-a-msg"></p>
      <div id="la-a-ed"></div>
      <div class="la-ad-stats" id="la-a-stats"></div>
      <div class="la-ad-list" id="la-a-list"></div>`;
    $('la-a-q').addEventListener('input', e => { S.aq = e.target.value; renderArtists(); });
    $('la-a-f').addEventListener('change', e => { S.aFilter = e.target.value; renderArtists(); });
    root.querySelector('[data-la-sync]').addEventListener('click', () => runSync('la-a-msg'));
    $('la-a-list').addEventListener('click', e => {
      const row = e.target.closest('[data-slug]');
      if (row) openArtist(row.dataset.slug);
    });
  }
  try {
    await load();
    if (S.data.seed) msg('la-a-msg', 'Showing the local seed file (read-only). Pull Upstash credentials to edit.', false);
    renderArtists();
  } catch (e) { msg('la-a-msg', `Could not load artists: ${e.message}`, false); }
}

function renderArtists() {
  if (!S.data || !$('la-a-list')) return;
  const all = Object.values(S.data.artists);
  $('la-a-stats').innerHTML = `<b>${all.length}</b> artists · ${all.filter(a => a.image).length} with images · ${all.filter(a => a.theme).length} with a theme`;
  const list = artistList();
  const shown = list.slice(0, 300);
  $('la-a-list').innerHTML = shown.map(a => {
    const t = THEMES.find(x => x.name === a.theme);
    return `<div class="la-ad-row${S.artistSel === a.slug ? ' sel' : ''}" data-slug="${esc(a.slug)}">
      <div class="la-ad-thumb" style="${a.image ? `background-image:url('${esc(a.image)}')` : ''}"></div>
      <div><div class="t">${esc(a.name)}</div><div class="s">${a.festival ? 'Festival · ' : ''}${a.image ? esc(a.imageSource || 'image') : 'No image'}</div></div>
      ${t ? `<span class="la-ad-badge" style="background:${t.bg};color:${t.fg}">${t.name}</span>` : '<span></span>'}
    </div>`;
  }).join('') + (list.length > shown.length ? `<p style="color:#666;font-size:12px;padding:12px 0">Showing ${shown.length} of ${list.length}. Search to narrow down.</p>` : '');
}

function openArtist(slug) {
  S.artistSel = slug;
  const a = S.data.artists[slug];
  const aliases = Object.entries(S.data.artistAliases || {}).filter(([, k]) => k === slug).map(([x]) => x);
  const theme = THEMES.find(x => x.name === a.theme) || THEMES[0];
  const ed = $('la-a-ed');
  ed.innerHTML = `<div class="la-ad-ed">
    <h3>${esc(a.name)}</h3>
    <div class="sub">${esc(a.slug)}${a.mbid ? ` · <a href="https://musicbrainz.org/artist/${esc(a.mbid)}" target="_blank" rel="noopener" style="color:#888">MusicBrainz</a>` : ''}${a.wiki ? ` · <a href="https://en.wikipedia.org/wiki/${encodeURIComponent(a.wiki)}" target="_blank" rel="noopener" style="color:#888">Wikipedia</a>` : ''}</div>
    <div class="la-ad-preview" id="la-prev" style="background:${theme.bg}"><img id="la-prev-img" alt="" src="${esc(a.image || '')}" style="object-position:${esc(a.imagePos || '50% 50%')}"></div>
    <div class="la-ad-grid">
      <div class="la-ad-f"><label>Name</label><input id="la-name" value="${esc(a.name)}"></div>
      <div class="la-ad-f"><label>Image focus (x% y%)</label><input id="la-pos" value="${esc(a.imagePos || '')}" placeholder="50% 30%"></div>
      <div class="la-ad-f full"><label>Image URL</label><input id="la-img" value="${esc(a.image || '')}"></div>
      <div class="la-ad-f full"><label>Theme</label>
        <div class="la-ad-swatches" id="la-sw">
          <button class="la-ad-sw auto${a.theme ? '' : ' on'}" data-theme="">Auto</button>
          ${THEMES.map(t => `<button class="la-ad-sw${a.theme === t.name ? ' on' : ''}" data-theme="${t.name}" title="${t.name}" style="background:${t.bg};color:${t.fg}">A</button>`).join('')}
        </div>
      </div>
      <div class="la-ad-f"><label>MusicBrainz ID</label><input id="la-mbid" value="${esc(a.mbid || '')}"></div>
    </div>
    <div class="la-ad-actions">
      <button class="la-ad-btn primary" id="la-save">Save</button>
      <button class="la-ad-btn" id="la-refresh">Re-fetch image</button>
      <button class="la-ad-btn" id="la-close">Close</button>
      <span class="la-ad-msg" id="la-msg" style="margin:0"></span>
    </div>
    <div class="la-ad-merge">Same artist as
      <input id="la-into" list="la-into-list" placeholder="Type an artist name">
      <datalist id="la-into-list">${Object.values(S.data.artists).filter(x => x.slug !== slug).map(x => `<option value="${esc(x.slug)}">${esc(x.name)}</option>`).join('')}</datalist>
      <button class="la-ad-btn danger" id="la-merge">Merge</button>
    </div>
    ${aliases.length ? `<div class="la-ad-alias">Also listed as: ${aliases.map(x => `${esc(x)} <button data-unmerge="${esc(x)}">unmerge</button>`).join(', ')}</div>` : ''}
  </div>`;
  renderArtists();
  ed.scrollIntoView({ behavior: 'smooth', block: 'start' });

  let picked = a.theme || '';
  const prev = $('la-prev'), img = $('la-prev-img');
  $('la-sw').querySelectorAll('[data-theme]').forEach(b => (b.onclick = () => {
    picked = b.dataset.theme;
    $('la-sw').querySelectorAll('.on').forEach(x => x.classList.remove('on'));
    b.classList.add('on');
    prev.style.background = (THEMES.find(x => x.name === picked) || THEMES[0]).bg;
  }));
  $('la-img').addEventListener('input', e => { img.src = e.target.value; });
  $('la-pos').addEventListener('input', e => { img.style.objectPosition = e.target.value || '50% 50%'; });
  // Click the preview to set the focal point
  prev.addEventListener('click', e => {
    const r = prev.getBoundingClientRect();
    const v = `${Math.round(((e.clientX - r.left) / r.width) * 100)}% ${Math.round(((e.clientY - r.top) / r.height) * 100)}%`;
    $('la-pos').value = v;
    img.style.objectPosition = v;
  });

  $('la-close').onclick = () => { S.artistSel = null; ed.innerHTML = ''; renderArtists(); };
  $('la-save').onclick = async () => {
    const patch = { name: $('la-name').value, image: $('la-img').value, imagePos: $('la-pos').value, theme: picked, mbid: $('la-mbid').value, verified: true };
    try {
      S.data.artists[slug] = await post('saveArtist', { slug, patch });
      msg('la-msg', 'Saved.');
      renderArtists();
    } catch (e) { msg('la-msg', e.message, false); }
  };
  $('la-refresh').onclick = async () => {
    msg('la-msg', 'Looking up...');
    try {
      S.data.artists[slug] = await post('refreshArtist', { slug });
      openArtist(slug);
    } catch (e) { msg('la-msg', e.message, false); }
  };
  $('la-merge').onclick = async () => {
    const into = $('la-into').value.trim();
    if (!S.data.artists[into]) return msg('la-msg', 'Pick an artist from the list.', false);
    if (!confirm(`Merge "${a.name}" into "${S.data.artists[into].name}"?`)) return;
    try {
      await post('mergeArtist', { from: slug, into });
      await load(true);
      openArtist(into);
    } catch (e) { msg('la-msg', e.message, false); }
  };
  ed.querySelectorAll('[data-unmerge]').forEach(b => (b.onclick = async () => {
    try {
      await post('unmergeArtist', { alias: b.dataset.unmerge });
      msg('la-msg', 'Unmerged. Run "Sync new from sheet" to look it up again.');
      await load(true);
      openArtist(slug);
    } catch (e) { msg('la-msg', e.message, false); }
  }));
}

// ── Shows: favourites + notes for the Recap ──────
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function loadShowsTab() {
  const el = $('tab-la-shows');
  el.innerHTML = '<p style="color:#777;font-size:13px">Loading shows…</p>';
  try {
    const [data, shows] = await Promise.all([load(), S.shows || parseData({ geocode: false })]);
    data.shows = data.shows || {};
    S.shows = shows;
  } catch (e) {
    el.innerHTML = `<p class="la-ad-msg" style="color:#f87171">Couldn't load: ${esc(e.message)}</p>`;
    return;
  }
  const years = [...new Set(S.shows.map(s => s.date.slice(0, 4)))];
  if (!S.sYear) S.sYear = years[0];
  el.innerHTML = `
    <p style="font-size:13px;color:#888;margin-bottom:16px">Pick your 1st, 2nd and 3rd favourite shows of each year and add a one-line note. They lead the home collage for past years and the Recap’s favourites card; notes also appear on the show page.</p>
    <div class="la-ad-bar">
      <input type="search" id="la-s-q" placeholder="Search artist or venue" value="${esc(S.sq)}">
      <select id="la-s-year"><option value="">All years</option>${years.map(y => `<option${y === S.sYear ? ' selected' : ''}>${y}</option>`).join('')}</select>
      <select id="la-s-filter">
        <option value="all">All shows</option><option value="fav">Favourites</option><option value="note">With a note</option>
      </select>
      <a class="la-ad-btn" id="la-s-recap" target="_blank" rel="noopener">Preview Recap ↗</a>
    </div>
    <div class="la-ad-stats" id="la-s-stats"></div>
    <p class="la-ad-msg" id="la-s-msg"></p>
    <div class="la-ad-list" id="la-s-list"></div>`;
  $('la-s-filter').value = S.sFilter;
  $('la-s-q').addEventListener('input', e => { S.sq = e.target.value; renderShows(); });
  $('la-s-year').addEventListener('change', e => { S.sYear = e.target.value; renderShows(); });
  $('la-s-filter').addEventListener('change', e => { S.sFilter = e.target.value; renderShows(); });

  const list = $('la-s-list');
  // 1st / 2nd / 3rd favourite of the year. Clicking the current rank clears it; giving a
  // rank to a show takes it away from whichever show in that year had it before.
  list.addEventListener('click', async e => {
    const b = e.target.closest('[data-rank]');
    if (!b) return;
    const key = b.closest('[data-key]').dataset.key;
    const rank = Number(b.dataset.rank);
    const cur = S.data.shows[key]?.fav;
    if (cur === rank) { await saveShow(key, { fav: false }); renderShows(); return; }
    const year = key.slice(0, 4);
    const holder = Object.keys(S.data.shows).find(k => k !== key && k.startsWith(year) && S.data.shows[k].fav === rank);
    if (holder) await saveShow(holder, { fav: false });
    await saveShow(key, { fav: rank });
    renderShows();
  });
  list.addEventListener('change', e => {
    const inp = e.target.closest('[data-note]');
    if (inp) saveShow(inp.dataset.note, { note: inp.value });
  });
  list.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('[data-note]')) e.target.blur();
  });
  renderShows();
}

async function saveShow(key, patch) {
  try {
    const rec = await post('saveShow', { key, patch });
    if (rec.fav || rec.note || rec.kind) S.data.shows[key] = rec; else delete S.data.shows[key];
    msg('la-s-msg', 'Saved. The live site picks it up within a couple of minutes.');
    renderShowStats();
  } catch (e) {
    msg('la-s-msg', `Save failed: ${e.message}`, false);
  }
}

function showList() {
  const q = S.sq.trim().toLowerCase();
  return S.shows.filter(s => {
    const meta = S.data.shows[showKey(s)];
    if (S.sYear && !s.date.startsWith(S.sYear)) return false;
    if (S.sFilter === 'fav' && !meta?.fav) return false;
    if (S.sFilter === 'note' && !meta?.note) return false;
    return !q || `${s.artist} ${s.support} ${s.venue} ${s.city}`.toLowerCase().includes(q);
  });
}

function renderShowStats() {
  const inYear = S.shows.filter(s => !S.sYear || s.date.startsWith(S.sYear));
  const favs = inYear.filter(s => S.data.shows[showKey(s)]?.fav).length;
  $('la-s-stats').innerHTML = `<b>${inYear.length}</b> shows${S.sYear ? ` in ${S.sYear}` : ''} · <b>${favs}</b> ranked favourite${favs === 1 ? '' : 's'}`;
  const w = $('la-s-recap');
  w.href = `/live-archive/recap/${S.sYear || new Date().getFullYear()}`;
  w.style.display = S.sYear ? '' : 'none';
}

function renderShows() {
  renderShowStats();
  const rows = showList();
  $('la-s-list').innerHTML = rows.length ? rows.map(s => {
    const key = showKey(s);
    const meta = S.data.shows[key] || {};
    const [y, m, d] = s.date.split('-');
    return `<div class="la-ad-show">
      <div class="la-ad-rank${meta.fav === true ? ' legacy' : ''}" data-key="${esc(key)}" role="group" aria-label="Favourite rank for ${esc(s.artist)}"${meta.fav === true ? ' title="Favourite without a rank: pick 1st, 2nd or 3rd"' : ''}>
        ${[1, 2, 3].map(r => `<button type="button" data-rank="${r}" class="${meta.fav === r ? 'on' : ''}" aria-pressed="${meta.fav === r}">${['1st', '2nd', '3rd'][r - 1]}</button>`).join('')}
      </div>
      <div class="la-ad-sdate">${Number(d)} ${MON[Number(m) - 1]}${S.sYear ? '' : ` ${y}`}</div>
      <div><div class="t">${esc(s.artist)}</div><div class="s">${esc(s.venue)}${s.city ? `, ${esc(s.city)}` : ''}</div></div>
      <input class="la-ad-note" data-note="${esc(key)}" maxlength="200" placeholder="Add a note…" value="${esc(meta.note || '')}" aria-label="Note for ${esc(s.artist)}">
    </div>`;
  }).join('') : '<p style="color:#777;font-size:13px;padding:14px 6px">No shows match.</p>';
}

// Show type (band / festival / comedy) for the Add and Edit forms. Festival is the sheet's
// own column; comedy is stored with the show's favourite/note record.
async function showKinds() {
  const d = await load(true).catch(() => null);
  const out = {};
  Object.entries(d?.shows || {}).forEach(([k, v]) => { if (v.kind) out[k] = v.kind; });
  return out;
}
const setShowKind = (date, artist, kind) => post('saveShow', { key: showKey({ date, artist }), patch: { kind } });

window.laAdmin = { loadVenuesTab, loadArtistsTab, loadShowsTab, showKinds, setShowKind, showKey };

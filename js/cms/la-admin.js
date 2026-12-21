// CMS: Live Archive artists, venues and favourites (Upstash via /api/live-archive).
import { $, $$, esc, plural, toast, confirmDialog, busy, drawer, prepPhoto, photoDropTarget, focalPicker, fmtDay, MONTHS, ICON } from './ui.js';
import { THEMES, themeFor } from '../live-archive/themes.js';
import { showKey, slugify } from '../live-archive/keys.js';
import { cityKey } from '../live-archive/model.js';
import { parseData } from '../concert-archive/data.js';

const API = '/api/live-archive';
const S = {
  data: null, shows: null, counts: null,
  aq: '', aFilter: 'all', aSort: 'name', aLimit: 120,
  vq: '', vFilter: 'review',
  sq: '', sYear: '', sFilter: 'all',
};

// ── API ─────────────────────────────────────────
async function load(force) {
  if (S.data && !force) return S.data;
  const r = await fetch(API + (force ? `?t=${Date.now()}` : ''), { cache: 'no-store' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
  S.data = await r.json();
  S.data.shows ||= {};
  S.counts = null;
  return S.data;
}
async function post(action, body = {}) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { sessionExpired(); throw new Error('Your session has expired'); }
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
export function sessionExpired() {
  toast('Your CMS session has expired.', { type: 'err', action: 'Log in', onAction: () => (location.href = `/login/?redirect=${encodeURIComponent('/cms/' + location.hash)}`), timeout: 20000 });
}
async function loadShows() {
  if (!S.shows) S.shows = await parseData({ geocode: false });
  return S.shows;
}
// Shows per artist (headliner or support) and per venue, through the merge aliases.
function counts() {
  if (S.counts || !S.shows || !S.data) return S.counts;
  const a = {}, v = {};
  const aKey = n => { const s = slugify(n); return S.data.artistAliases?.[s] || s; };
  for (const s of S.shows) {
    [s.artist, ...String(s.support || '').split(';')].map(x => x.trim()).filter(Boolean).forEach(n => { const k = aKey(n); a[k] = (a[k] || 0) + 1; });
    const raw = `${slugify(s.venue)}|${cityKey(s.city)}`;
    const vk = S.data.venueAliases?.[raw] || raw;
    v[vk] = (v[vk] || 0) + 1;
  }
  return (S.counts = { a, v });
}
const lastPlayed = (kind, rec) => {
  if (!S.shows) return '';
  const hit = kind === 'artist'
    ? S.shows.find(s => [s.artist, ...String(s.support || '').split(';')].some(n => { const k = slugify(n.trim()); return (S.data.artistAliases?.[k] || k) === rec.slug; }))
    : S.shows.find(s => { const raw = `${slugify(s.venue)}|${cityKey(s.city)}`; return (S.data.venueAliases?.[raw] || raw) === rec.key; });
  return hit ? `${fmtDay(hit.date)} ${hit.date.slice(0, 4)}` : '';
};

function readOnlyBanner(page) {
  if (S.data?.seed && !$('.banner', page)) page.querySelector('.page-head').insertAdjacentHTML('afterend', '<div class="banner info">Showing the local seed file (read-only). Pull the Upstash credentials to edit.</div>');
}
function loadError(page, e) {
  const box = page.querySelector('[data-list]');
  if (box) box.innerHTML = `<div class="banner">Couldn't load: ${esc(e.message)}</div>`;
}

// ── Sync ────────────────────────────────────────
async function runSync(btn) {
  await busy(btn, async () => {
    const total = { venues: 0, artists: 0 };
    try {
      for (let i = 0; i < 30; i++) {
        const r = await post('sync');
        total.venues += r.added.venues.length;
        total.artists += r.added.artists.length;
        if (!r.remaining.venues && !r.remaining.artists) break;
      }
      await load(true);
      toast(total.venues || total.artists ? `Added ${plural(total.artists, 'artist')} and ${plural(total.venues, 'venue')} from the sheet` : 'Everything in the sheet is already here');
      redraw();
    } catch (e) { toast(`Sync failed: ${e.message}`, { type: 'err' }); }
  });
}
let redraw = () => {};

// ── Photo section (artists + venues) ────────────
const photoSrc = rec => rec.image || '';
function photoSection(kind, rec, theme) {
  const src = photoSrc(rec);
  const label = rec.imageSource === 'upload' ? '<span class="tag upload">Your photo</span>' : src ? `<span class="tag">${esc(rec.imageSource || 'Automatic')}</span>` : '<span class="tag warn">No image</span>';
  return `<div class="section">
    <div class="section-title">Photo ${label}</div>
    <div class="photo" id="ph" style="background:${theme.bg}">
      ${src ? `<img alt="" src="${esc(src)}" style="opacity:${theme.photo}">` : '<div class="ph-empty">No image yet</div>'}
      <span class="focus" hidden></span>
      <span class="ph-name" style="color:${theme.fg}">${esc(rec.name)}</span>
    </div>
    <div class="photo-tools"><span class="kbd-hint" style="margin-left:0">Shown as it appears on the site. Click the photo to set its focal point.</span></div>
    <div class="drop" id="drop">${ICON.upload}<div><b>Use your own photo</b><br>Drop it here, paste it, or choose a file. It's resized before it uploads.</div>
      <label class="btn">Choose file<input type="file" accept="image/*,.heic,.heif" hidden data-nodirty></label></div>
    <div class="photo-tools">
      <button class="btn sm" type="button" id="ph-auto">${ICON.wand} ${kind === 'artist' ? 'Find automatically' : 'Look up again'}</button>
      ${rec.imageSource === 'upload' ? `<button class="btn sm danger" type="button" id="ph-remove">Remove your photo</button>` : ''}
    </div>
    <div class="grid-2" style="margin-top:14px">
      <div class="field span-2"><label for="f-image">Image URL</label><input id="f-image" value="${rec.imageSource === 'upload' ? '' : esc(src)}" placeholder="${rec.imageSource === 'upload' ? 'Using your uploaded photo. Paste a link to replace it.' : 'https://…'}"><span class="hint">Or link to an image on the web</span></div>
      <div class="field"><label for="f-pos">Focal point</label><input id="f-pos" value="${esc(rec.imagePos || '')}" placeholder="50% 30%"></div>
    </div>
  </div>`;
}
function wirePhoto(kind, id, getRec, reopen) {
  const box = $('#ph'), input = $('#f-pos'), url = $('#f-image');
  focalPicker(box, input);
  url.addEventListener('input', () => {
    let img = box.querySelector('img');
    if (!img) { box.querySelector('.ph-empty')?.remove(); img = Object.assign(document.createElement('img'), { alt: '' }); box.prepend(img); }
    img.src = url.value || imageOf(getRec(), '');
  });
  const upload = async file => {
    const drop = $('#drop');
    const old = drop.innerHTML;
    drop.innerHTML = `${ICON.upload}<div><b>Uploading…</b><br>${esc(file.name || 'Pasted image')}</div>`;
    try {
      const p = await prepPhoto(file);
      const rec = await post('uploadPhoto', { kind, id, data: p.data, imagePos: input.value.trim() });
      Object.assign(getRec(), rec);
      toast(`Photo saved (${Math.round(p.bytes / 1024)} KB). It's live on the site within a couple of minutes.`);
      redraw();
      reopen();
    } catch (e) {
      drop.innerHTML = old;
      toast(e.message, { type: 'err' });
    }
  };
  $('#drop input[type=file]').addEventListener('change', e => { const f = e.target.files[0]; if (f) upload(f); });
  photoDropTarget(drawer.body, upload, $('#drop'));
  $('#ph-auto').onclick = async e => {
    const rec = getRec();
    if (rec.imageSource === 'upload' && !(await confirmDialog({ title: 'Replace your photo?', body: 'This deletes your uploaded photo and looks for one automatically.', ok: 'Replace' }))) return;
    await busy(e.currentTarget, async () => {
      try {
        const next = kind === 'artist'
          ? await post('refreshArtist', { slug: id })
          : rec.imageSource === 'upload' ? await post('removePhoto', { kind, id }) : await post('regeocodeVenue', { key: id });
        Object.assign(rec, next);
        toast(next.image ? 'Found an image' : 'No image found automatically', { type: next.image ? 'ok' : 'info' });
        redraw(); reopen();
      } catch (err) { toast(err.message, { type: 'err' }); }
    });
  };
  $('#ph-remove') && ($('#ph-remove').onclick = async e => {
    if (!(await confirmDialog({ title: 'Remove your photo?', body: 'The automatic image comes back in its place.', ok: 'Remove' }))) return;
    await busy(e.currentTarget, async () => {
      try { Object.assign(getRec(), await post('removePhoto', { kind, id })); toast('Photo removed'); redraw(); reopen(); }
      catch (err) { toast(err.message, { type: 'err' }); }
    });
  });
}
// Re-render the open drawer after a photo change, keeping it open without a dirty prompt.
// The URL field is left empty while an uploaded photo is in use; empty then means "keep it".
const imageOf = (rec, typed) => typed.trim() || (rec.imageSource === 'upload' ? rec.image : '');
const reopenWith = fn => () => { drawer.setDirty(false); fn(); };

// ── Merge (artists + venues) ────────────────────
function mergeSection(kind, id, aliases) {
  return `<details class="adv"><summary>Merge, aliases and IDs</summary><div>
    <div class="field"><label for="f-into">${kind === 'artist' ? 'Same artist as…' : 'Duplicate of…'}</label>
      <div class="inline"><input id="f-into" list="f-into-list" placeholder="Start typing a name" data-nodirty><datalist id="f-into-list"></datalist>
      <button class="btn danger" type="button" id="f-merge">Merge</button></div>
      <span class="hint">Shows listed under this name are grouped with the other one. You can undo it below.</span></div>
    ${aliases.length ? `<div class="field"><span class="field-label">Also listed as</span><div class="aliases">${aliases.map(a => `<span class="alias">${esc(a)}<button type="button" data-unmerge="${esc(a)}" aria-label="Unmerge ${esc(a)}" title="Unmerge">×</button></span>`).join('')}</div></div>` : ''}
    <div class="kbd-hint">ID: ${esc(id)}</div>
  </div></details>`;
}
function wireMerge(kind, id, name, reopenOther, reopenSelf) {
  const all = kind === 'artist' ? S.data.artists : S.data.venues;
  const opts = Object.values(all).filter(x => (x.slug || x.key) !== id);
  $('#f-into-list').innerHTML = opts.map(x => `<option value="${esc(x.name)}${kind === 'venue' ? `, ${esc(x.city)}` : ''}"></option>`).join('');
  const find = text => opts.find(x => (kind === 'venue' ? `${x.name}, ${x.city}` : x.name).toLowerCase() === text.trim().toLowerCase() || (x.slug || x.key) === text.trim());
  $('#f-merge').onclick = async e => {
    const into = find($('#f-into').value);
    if (!into) return toast('Pick a name from the list', { type: 'err' });
    const intoId = into.slug || into.key;
    if (!(await confirmDialog({ title: `Merge into ${into.name}?`, body: `"${name}" will be grouped with "${into.name}" across the site.`, ok: 'Merge' }))) return;
    await busy(e.currentTarget, async () => {
      try {
        await post(kind === 'artist' ? 'mergeArtist' : 'mergeVenue', { from: id, into: intoId });
        await load(true);
        toast(`Merged into ${into.name}`);
        redraw();
        drawer.setDirty(false);
        reopenOther(intoId);
      } catch (err) { toast(err.message, { type: 'err' }); }
    });
  };
  $$('[data-unmerge]').forEach(b => (b.onclick = async () => {
    try {
      await post(kind === 'artist' ? 'unmergeArtist' : 'unmergeVenue', { alias: b.dataset.unmerge });
      await load(true);
      toast('Unmerged. Run “Sync from sheet” to look it up again.');
      redraw();
      drawer.setDirty(false);
      reopenSelf();
    } catch (err) { toast(err.message, { type: 'err' }); }
  }));
}

// ── Artists ─────────────────────────────────────
const A_FILTERS = [
  ['all', 'All', () => true],
  ['noimg', 'No image', a => !a.image],
  ['upload', 'Your photos', a => a.imageSource === 'upload'],
  ['theme', 'Themed', a => !!a.theme],
  ['festival', 'Festivals', a => a.festival],
];
export async function renderArtists(page) {
  page.innerHTML = `
    <div class="page-head"><div><h1>Artists</h1><p>Photos, colours and duplicates for every act in the archive. Click one to edit it.</p></div>
      <div class="page-actions"><button class="btn" data-sync>${ICON.sync} Sync from sheet</button></div></div>
    <div class="toolbar">
      <div class="search">${ICON.search}<input type="search" id="a-q" placeholder="Search artists" aria-label="Search artists" value="${esc(S.aq)}"></div>
      <select id="a-sort" aria-label="Sort"><option value="name">A to Z</option><option value="shows">Most seen</option><option value="recent">Recently edited</option></select>
      <div class="chips" id="a-chips" role="group" aria-label="Filter"></div>
    </div>
    <div class="meta-line" id="a-meta"></div>
    <div data-list id="a-list">${'<div class="skeleton"></div>'.repeat(4)}</div>`;
  $('[data-sync]', page).onclick = e => runSync(e.currentTarget);
  $('#a-sort', page).value = S.aSort;
  $('#a-q', page).addEventListener('input', e => { S.aq = e.target.value; S.aLimit = 120; draw(); });
  $('#a-sort', page).addEventListener('change', e => { S.aSort = e.target.value; draw(); });
  $('#a-chips', page).addEventListener('click', e => { const c = e.target.closest('[data-f]'); if (c) { S.aFilter = c.dataset.f; S.aLimit = 120; draw(); } });
  $('#a-list', page).addEventListener('click', e => {
    if (e.target.closest('[data-more]')) { S.aLimit += 240; return draw(); }
    const c = e.target.closest('[data-slug]');
    if (c) openArtist(c.dataset.slug);
  });
  function draw() {
    if (!S.data || !page.isConnected || !$('#a-list', page)) return;
    const all = Object.values(S.data.artists);
    const n = counts()?.a || {};
    const q = S.aq.trim().toLowerCase();
    const searched = all.filter(a => !q || a.name.toLowerCase().includes(q));
    $('#a-chips', page).innerHTML = A_FILTERS.map(([k, l, fn]) => `<button class="chip" data-f="${k}" aria-pressed="${S.aFilter === k}">${l} <span class="n">${searched.filter(fn).length}</span></button>`).join('');
    const fn = A_FILTERS.find(f => f[0] === S.aFilter)[2];
    const list = searched.filter(fn).sort(
      S.aSort === 'shows' ? (a, b) => (n[b.slug] || 0) - (n[a.slug] || 0) || a.name.localeCompare(b.name)
        : S.aSort === 'recent' ? (a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
          : (a, b) => a.name.localeCompare(b.name));
    $('#a-meta', page).innerHTML = `<b>${plural(list.length, 'artist')}</b> · ${all.filter(a => a.image).length} with images · ${all.filter(a => a.imageSource === 'upload').length} of your own photos`;
    const shown = list.slice(0, S.aLimit);
    $('#a-list', page).innerHTML = list.length ? `<div class="agrid">${shown.map(a => {
      const t = THEMES.find(x => x.name === a.theme) || themeFor(a.name);
      const c = n[a.slug] || 0;
      return `<button class="acard${drawer.isOpen && S.openArtist === a.slug ? ' is-open' : ''}" data-slug="${esc(a.slug)}">
        <span class="thumb${a.image ? "" : " noimg"}" style="background:${t.bg};--fg:${t.fg}">${a.imageSource === 'upload' ? '<span class="tag upload badge">Yours</span>' : ''}${a.image ? `<img loading="lazy" alt="" src="${esc(a.image)}" style="opacity:${t.photo};object-position:${esc(a.imagePos || '50% 50%')}">` : ''}</span>
        <span><span class="t" style="display:block">${esc(a.name)}</span><span class="s">${c ? plural(c, 'show') : 'Not in sheet'}${a.festival ? ' · Festival' : ''}</span></span>
      </button>`;
    }).join('')}</div>${list.length > shown.length ? `<div class="more"><button class="btn" data-more>Show more (${(list.length - shown.length).toLocaleString()} left)</button></div>` : ''}`
      : '<div class="list"><div class="empty"><b>No artists match</b>Try another search or filter.</div></div>';
  }
  redraw = draw;
  try {
    await load();
    readOnlyBanner(page);
    draw();
    loadShows().then(() => { S.counts = null; draw(); }).catch(() => {});
  } catch (e) { loadError(page, e); }
}

export async function openArtist(slug) {
  if (!S.data) await load();
  const a = S.data.artists[slug];
  if (!a) return toast('That artist is not in the archive yet', { type: 'err' });
  S.openArtist = slug;
  const aliases = Object.entries(S.data.artistAliases || {}).filter(([, k]) => k === slug).map(([x]) => x);
  const theme = THEMES.find(x => x.name === a.theme) || themeFor(a.name);
  const c = counts()?.a?.[slug] || 0;
  const last = lastPlayed('artist', a);
  const links = [
    `<a href="/live-archive/artists/${esc(slug)}" target="_blank" rel="noopener">View on site ↗</a>`,
    a.mbid && `<a href="https://musicbrainz.org/artist/${esc(a.mbid)}" target="_blank" rel="noopener">MusicBrainz ↗</a>`,
    a.wiki && `<a href="https://en.wikipedia.org/wiki/${encodeURIComponent(a.wiki)}" target="_blank" rel="noopener">Wikipedia ↗</a>`,
  ].filter(Boolean).join('');
  const body = await drawer.open({
    title: a.name,
    sub: `<span>${c ? plural(c, 'show') : 'Not in the sheet'}${last ? ` · last ${esc(last)}` : ''}</span>${links}`,
    body: `
      ${photoSection('artist', a, theme)}
      <div class="section"><div class="section-title">Details</div>
        <div class="grid-2">
          <div class="field"><label for="f-name">Display name</label><input id="f-name" value="${esc(a.name)}"></div>
          <div class="field"><label for="f-mbid">MusicBrainz ID</label><input id="f-mbid" value="${esc(a.mbid || '')}" placeholder="Used to match setlists"></div>
        </div></div>
      <div class="section"><div class="section-title">Colour theme</div>
        <div class="swatches" id="f-sw" role="radiogroup" aria-label="Theme">
          <button type="button" class="sw auto" data-theme="" aria-pressed="${!a.theme}">Auto</button>
          ${THEMES.map(t => `<button type="button" class="sw" data-theme="${t.name}" title="${t.name}" aria-pressed="${a.theme === t.name}" style="background:${t.bg};color:${t.fg}">A</button>`).join('')}
        </div></div>
      ${mergeSection('artist', slug, aliases)}`,
    foot: `<span class="dirty-dot">Unsaved</span><span class="spacer"></span><button class="btn ghost" data-drawer-cancel>Cancel</button><button class="btn primary" id="f-save">Save</button>`,
    onSave: () => $('#f-save')?.click(),
    onClose: () => { S.openArtist = null; redraw(); },
  });
  if (!body) return;
  redraw();
  let picked = a.theme || '';
  const paint = () => {
    const t = THEMES.find(x => x.name === picked) || themeFor(a.name);
    const ph = $('#ph');
    ph.style.background = t.bg;
    const img = ph.querySelector('img'); if (img) img.style.opacity = t.photo;
    ph.querySelector('.ph-name').style.color = t.fg;
  };
  $('#f-sw').addEventListener('click', e => {
    const b = e.target.closest('[data-theme]');
    if (!b) return;
    picked = b.dataset.theme;
    $$('#f-sw .sw').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    drawer.setDirty(true);
    paint();
  });
  $('#f-name').addEventListener('input', e => { $('#ph .ph-name').textContent = e.target.value; });
  wirePhoto('artist', slug, () => S.data.artists[slug], reopenWith(() => openArtist(slug)));
  wireMerge('artist', slug, a.name, into => openArtist(into), () => openArtist(slug));
  $('#f-save').onclick = e => busy(e.currentTarget, async () => {
    const patch = { name: $('#f-name').value, image: imageOf(S.data.artists[slug], $('#f-image').value), imagePos: $('#f-pos').value, theme: picked, mbid: $('#f-mbid').value, verified: true };
    try {
      S.data.artists[slug] = await post('saveArtist', { slug, patch });
      toast(`Saved ${patch.name}`);
      drawer.setDirty(false);
      drawer.setTitle(patch.name);
      redraw();
    } catch (err) { toast(err.message, { type: 'err' }); }
  });
}

// ── Venues ──────────────────────────────────────
const CONF = { high: ['High', 'ok'], medium: ['Medium', 'warn'], low: ['Low', 'warn'], city: ['City only', 'bad'] };
const V_FILTERS = [
  ['review', 'Needs review', v => !v.verified && v.confidence !== 'high'],
  ['city', 'City only', v => v.confidence === 'city'],
  ['noimg', 'No image', v => !v.image],
  ['verified', 'Verified', v => v.verified],
  ['all', 'All', () => true],
];
export async function renderVenues(page) {
  page.innerHTML = `
    <div class="page-head"><div><h1>Venues</h1><p>Map pins, addresses and photos. “Needs review” lists venues whose location was guessed.</p></div>
      <div class="page-actions"><button class="btn" data-sync>${ICON.sync} Sync from sheet</button></div></div>
    <div class="toolbar">
      <div class="search">${ICON.search}<input type="search" id="v-q" placeholder="Search venues, cities, addresses" aria-label="Search venues" value="${esc(S.vq)}"></div>
      <div class="chips" id="v-chips" role="group" aria-label="Filter"></div>
    </div>
    <div class="meta-line" id="v-meta"></div>
    <div data-list id="v-list">${'<div class="skeleton"></div>'.repeat(4)}</div>`;
  $('[data-sync]', page).onclick = e => runSync(e.currentTarget);
  $('#v-q', page).addEventListener('input', e => { S.vq = e.target.value; draw(); });
  $('#v-chips', page).addEventListener('click', e => { const c = e.target.closest('[data-f]'); if (c) { S.vFilter = c.dataset.f; draw(); } });
  $('#v-list', page).addEventListener('click', e => { const r = e.target.closest('[data-key]'); if (r) openVenue(r.dataset.key); });
  function draw() {
    if (!S.data || !page.isConnected || !$('#v-list', page)) return;
    const all = Object.values(S.data.venues);
    const n = counts()?.v || {};
    const q = S.vq.trim().toLowerCase();
    const searched = all.filter(v => !q || `${v.name} ${v.city} ${v.address}`.toLowerCase().includes(q));
    $('#v-chips', page).innerHTML = V_FILTERS.map(([k, l, fn]) => `<button class="chip" data-f="${k}" aria-pressed="${S.vFilter === k}">${l} <span class="n">${searched.filter(fn).length}</span></button>`).join('');
    const list = searched.filter(V_FILTERS.find(f => f[0] === S.vFilter)[2]).sort((a, b) => a.name.localeCompare(b.name));
    $('#v-meta', page).innerHTML = `<b>${plural(list.length, 'venue')}</b> · ${all.filter(v => v.verified).length} of ${all.length} verified`;
    $('#v-list', page).innerHTML = list.length ? `<div class="list">${list.map(v => {
      const [label, cls] = v.verified ? ['Verified', 'blue'] : CONF[v.confidence] || ['?', ''];
      const t = themeFor(v.name);
      return `<button class="row${S.openVenue === v.key ? ' is-open' : ''}" style="grid-template-columns:44px minmax(0,1fr) 80px 96px" data-key="${esc(v.key)}">
        <span class="thumb" style="background:${t.bg}">${v.image ? `<img loading="lazy" alt="" src="${esc(v.image)}" style="opacity:${t.photo}">` : ''}</span>
        <span style="min-width:0"><span class="t" style="display:block">${esc(v.name)}</span><span class="s" style="display:block">${esc(v.address || v.city)}</span></span>
        <span class="d">${n[v.key] ? plural(n[v.key], 'show') : ''}</span>
        <span class="tag ${cls}">${label}</span>
      </button>`;
    }).join('')}</div>` : '<div class="list"><div class="empty"><b>Nothing here</b>No venues match this filter.</div></div>';
  }
  redraw = draw;
  try {
    await load();
    readOnlyBanner(page);
    draw();
    loadShows().then(() => { S.counts = null; draw(); }).catch(() => {});
  } catch (e) { loadError(page, e); }
}

let leafletReady;
function leaflet() {
  if (window.L) return Promise.resolve();
  return (leafletReady ||= new Promise((res, rej) => {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css' }));
    document.head.append(Object.assign(document.createElement('script'), { src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', onload: res, onerror: rej }));
  }));
}

let vMap;
export async function openVenue(key) {
  if (!S.data) await load();
  const v = S.data.venues[key];
  if (!v) return;
  S.openVenue = key;
  const aliases = Object.entries(S.data.venueAliases || {}).filter(([, k]) => k === key).map(([a]) => a);
  const [label, cls] = v.verified ? ['Verified', 'blue'] : CONF[v.confidence] || ['?', ''];
  const c = counts()?.v?.[key] || 0;
  const last = lastPlayed('venue', v);
  const body = await drawer.open({
    title: v.name,
    sub: `<span class="tag ${cls}">${label}</span><span>${c ? plural(c, 'show') : 'Not in the sheet'}${last ? ` · last ${esc(last)}` : ''}</span>${v.osm ? `<a href="https://www.openstreetmap.org/${esc(v.osm)}" target="_blank" rel="noopener">OpenStreetMap ↗</a>` : ''}`,
    body: `
      <div class="section"><div class="section-title">Location</div>
        <div class="map" id="v-map"></div>
        <p class="kbd-hint" style="margin-top:8px">Drag the pin or click the map to set the exact spot.</p>
        <div class="inline" style="margin-top:12px"><input type="search" id="v-search" value="${esc(`${v.name}, ${v.city}`)}" placeholder="Search OpenStreetMap" data-nodirty aria-label="Search OpenStreetMap">
          <button class="btn" type="button" id="v-search-go">Search</button></div>
        <div class="cands" id="v-cands"></div>
        <div class="grid-2" style="margin-top:14px">
          <div class="field"><label for="v-name">Name</label><input id="v-name" value="${esc(v.name)}"></div>
          <div class="field"><label for="v-city">City</label><input id="v-city" value="${esc(v.city)}"></div>
          <div class="field span-2"><label for="v-address">Address</label><input id="v-address" value="${esc(v.address)}" placeholder="Street, city, postcode"></div>
          <div class="field"><label for="v-lat">Latitude</label><input id="v-lat" value="${v.lat ?? ''}" inputmode="decimal"></div>
          <div class="field"><label for="v-lng">Longitude</label><input id="v-lng" value="${v.lng ?? ''}" inputmode="decimal"></div>
          <div class="field"><label for="v-country">Country</label><input id="v-country" value="${esc(v.country)}"></div>
        </div></div>
      ${photoSection('venue', v, themeFor(v.name))}
      ${mergeSection('venue', key, aliases)}`,
    foot: `<button class="btn" id="v-regeo" type="button">Re-run auto lookup</button><span class="spacer"></span><span class="dirty-dot">Unsaved</span><button class="btn ghost" data-drawer-cancel>Cancel</button><button class="btn primary" id="v-save">Save and verify</button>`,
    onSave: () => $('#v-save')?.click(),
    onClose: () => { S.openVenue = null; vMap?.remove(); vMap = null; redraw(); },
  });
  if (!body) return;
  redraw();
  wirePhoto('venue', key, () => S.data.venues[key], reopenWith(() => openVenue(key)));
  wireMerge('venue', key, v.name, into => openVenue(into), () => openVenue(key));

  $('#v-save').onclick = e => busy(e.currentTarget, async () => {
    const patch = {
      name: $('#v-name').value, city: $('#v-city').value, country: $('#v-country').value, address: $('#v-address').value,
      lat: $('#v-lat').value, lng: $('#v-lng').value, image: imageOf(S.data.venues[key], $('#f-image').value), imagePos: $('#f-pos').value, verified: true,
    };
    try {
      S.data.venues[key] = await post('saveVenue', { key, patch });
      toast(`Saved ${patch.name}`);
      drawer.setDirty(false);
      drawer.setTitle(patch.name);
      redraw();
    } catch (err) { toast(err.message, { type: 'err' }); }
  });
  $('#v-regeo').onclick = e => busy(e.currentTarget, async () => {
    try { S.data.venues[key] = await post('regeocodeVenue', { key }); toast('Looked it up again'); redraw(); drawer.setDirty(false); openVenue(key); }
    catch (err) { toast(err.message, { type: 'err' }); }
  });

  try { await leaflet(); } catch { $('#v-map').innerHTML = '<div class="empty">The map could not load.</div>'; return; }
  if (!document.getElementById('v-map')) return;
  const L = window.L;
  const pt = v.lat != null ? [v.lat, v.lng] : [44.97, -93.26];
  vMap?.remove();
  vMap = L.map('v-map').setView(pt, v.lat != null ? 17 : 4);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(vMap);
  setTimeout(() => vMap?.invalidateSize(), 350);
  const marker = L.marker(pt, { draggable: true }).addTo(vMap);
  const setPt = ll => { marker.setLatLng(ll); $('#v-lat').value = ll.lat.toFixed(6); $('#v-lng').value = ll.lng.toFixed(6); drawer.setDirty(true); };
  marker.on('dragend', () => setPt(marker.getLatLng()));
  vMap.on('click', e => setPt(e.latlng));
  ['#v-lat', '#v-lng'].forEach(id => $(id).addEventListener('change', () => {
    const la = parseFloat($('#v-lat').value), lo = parseFloat($('#v-lng').value);
    if (!Number.isNaN(la) && !Number.isNaN(lo)) { marker.setLatLng([la, lo]); vMap.panTo([la, lo]); }
  }));
  const search = async () => {
    $('#v-cands').innerHTML = '<span class="kbd-hint">Searching…</span>';
    try {
      const found = await post('search', { q: $('#v-search').value });
      $('#v-cands').innerHTML = found.length ? found.map((x, i) => `<button type="button" class="cand" data-i="${i}">${esc(x.label)}<small>${esc(x.address || '')}${x.type ? ` · ${esc(x.type)}` : ''}</small></button>`).join('') : '<span class="kbd-hint">No matches. Try fewer words.</span>';
      $$('#v-cands [data-i]').forEach(b => (b.onclick = () => {
        const x = found[b.dataset.i];
        setPt(L.latLng(x.lat, x.lng));
        vMap.setView([x.lat, x.lng], 17);
        if (x.address) $('#v-address').value = x.address;
      }));
    } catch (err) { $('#v-cands').innerHTML = `<span class="kbd-hint" style="color:var(--danger)">${esc(err.message)}</span>`; }
  };
  $('#v-search-go').onclick = search;
  $('#v-search').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
}

// ── Favourites ──────────────────────────────────
export async function renderFavourites(page) {
  page.innerHTML = `
    <div class="page-head"><div><h1>Favourites</h1><p>Rank your 1st, 2nd and 3rd show of each year and add one-line notes. They lead the home collage for past years and the Recap's favourites card; notes also appear on show pages.</p></div>
      <div class="page-actions"><a class="btn" id="s-recap" target="_blank" rel="noopener">Preview Recap ${ICON.ext}</a></div></div>
    <div class="toolbar">
      <div class="year-nav"><button class="btn icon" id="s-prev" aria-label="Previous year">${ICON.left}</button><select id="s-year" aria-label="Year"></select><button class="btn icon" id="s-next" aria-label="Next year">${ICON.right}</button></div>
      <div class="search">${ICON.search}<input type="search" id="s-q" placeholder="Search artist or venue" aria-label="Search" value="${esc(S.sq)}"></div>
      <div class="chips" id="s-chips" role="group" aria-label="Filter"></div>
    </div>
    <div id="s-podium"></div>
    <div data-list id="s-list">${'<div class="skeleton"></div>'.repeat(4)}</div>`;
  try { await Promise.all([load(), loadShows()]); }
  catch (e) { return loadError(page, e); }
  readOnlyBanner(page);
  const years = [...new Set(S.shows.map(s => s.date.slice(0, 4)))];
  if (!S.sYear) S.sYear = years[0];
  $('#s-year', page).innerHTML = `<option value="">All years</option>${years.map(y => `<option${y === S.sYear ? ' selected' : ''}>${y}</option>`).join('')}`;
  const step = d => { const i = years.indexOf(S.sYear); const y = years[Math.min(years.length - 1, Math.max(0, (i < 0 ? 0 : i) + d))]; S.sYear = y; $('#s-year', page).value = y; draw(); };
  $('#s-prev', page).onclick = () => step(1);
  $('#s-next', page).onclick = () => step(-1);
  $('#s-year', page).addEventListener('change', e => { S.sYear = e.target.value; draw(); });
  $('#s-q', page).addEventListener('input', e => { S.sq = e.target.value; draw(); });
  $('#s-chips', page).addEventListener('click', e => { const c = e.target.closest('[data-f]'); if (c) { S.sFilter = c.dataset.f; draw(); } });

  const list = $('#s-list', page);
  // Clicking the current rank clears it; giving a rank takes it from whichever show in that year had it.
  list.addEventListener('click', async e => {
    const b = e.target.closest('[data-rank]');
    if (!b) return;
    const key = b.closest('[data-key]').dataset.key;
    const rank = Number(b.dataset.rank);
    const cur = S.data.shows[key]?.fav;
    b.closest('.rank').style.opacity = '.5';
    if (cur === rank) await saveShow(key, { fav: false });
    else {
      const holder = Object.keys(S.data.shows).find(k => k !== key && k.startsWith(key.slice(0, 4)) && S.data.shows[k].fav === rank);
      if (holder) await saveShow(holder, { fav: false });
      await saveShow(key, { fav: rank });
    }
    draw();
  });
  list.addEventListener('change', async e => {
    const inp = e.target.closest('[data-note]');
    if (!inp) return;
    if (await saveShow(inp.dataset.note, { note: inp.value })) {
      const w = inp.closest('.note-wrap'); w.classList.add('saved'); setTimeout(() => w.classList.remove('saved'), 1600);
    }
  });
  list.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-note]')) e.target.blur(); });

  function draw() {
    if (!page.isConnected) return;
    const meta = s => S.data.shows[showKey(s)] || {};
    const inYear = S.shows.filter(s => !S.sYear || s.date.startsWith(S.sYear));
    const q = S.sq.trim().toLowerCase();
    const searched = inYear.filter(s => !q || `${s.artist} ${s.support} ${s.venue} ${s.city}`.toLowerCase().includes(q));
    const F = [['all', 'All', () => true], ['fav', 'Ranked', s => meta(s).fav], ['note', 'With a note', s => meta(s).note], ['none', 'No note', s => !meta(s).note]];
    $('#s-chips', page).innerHTML = F.map(([k, l, fn]) => `<button class="chip" data-f="${k}" aria-pressed="${S.sFilter === k}">${l} <span class="n">${searched.filter(fn).length}</span></button>`).join('');
    const recap = $('#s-recap', page);
    recap.href = `/live-archive/recap/${S.sYear}`;
    recap.hidden = !S.sYear;
    $('#s-prev', page).disabled = !S.sYear || S.sYear === years[years.length - 1];
    $('#s-next', page).disabled = !S.sYear || S.sYear === years[0];
    // Podium for the chosen year
    if (S.sYear) {
      const ranked = [1, 2, 3].map(r => inYear.find(s => meta(s).fav === r));
      const legacy = inYear.filter(s => meta(s).fav === true).length;
      $('#s-podium', page).innerHTML = `<div class="podium">${ranked.map((s, i) => `<div class="pod${s ? ' filled' : ''}"><span class="rk">${['1st', '2nd', '3rd'][i]}</span><div>${s ? `<div class="t">${esc(s.artist)}</div><div class="s">${esc(fmtDay(s.date))} · ${esc(s.venue)}</div>` : `<div class="t" style="color:var(--dim)">Not picked</div><div class="s">Choose below</div>`}</div></div>`).join('')}</div>${legacy ? `<div class="banner info">${plural(legacy, 'favourite')} from before ranking existed (outlined in gold). Give them a 1st, 2nd or 3rd.</div>` : ''}`;
    } else $('#s-podium', page).innerHTML = '';
    const rows = searched.filter(F.find(f => f[0] === S.sFilter)[2]);
    list.innerHTML = rows.length ? `<div class="list">${rows.map(s => {
      const key = showKey(s), m = meta(s);
      const [y, mo, d] = s.date.split('-');
      return `<div class="row fav-row">
        <div class="rank${m.fav === true ? ' legacy' : ''}" data-key="${esc(key)}" role="group" aria-label="Favourite rank for ${esc(s.artist)}">
          ${[1, 2, 3].map(r => `<button type="button" data-rank="${r}" aria-pressed="${m.fav === r}">${['1st', '2nd', '3rd'][r - 1]}</button>`).join('')}
        </div>
        <span class="d"><b>${Number(d)} ${MONTHS[Number(mo) - 1]}</b>${S.sYear ? '' : y}</span>
        <span style="min-width:0"><span class="t" style="display:block">${esc(s.artist)}</span><span class="s" style="display:block">${esc(s.venue)}${s.city ? `, ${esc(s.city)}` : ''}</span></span>
        <span class="note-wrap"><input data-note="${esc(key)}" maxlength="200" placeholder="Add a note…" value="${esc(m.note || '')}" aria-label="Note for ${esc(s.artist)}"><span class="ok">✓</span></span>
      </div>`;
    }).join('')}</div>` : '<div class="list"><div class="empty"><b>No shows match</b>Try another year or filter.</div></div>';
  }
  redraw = draw;
  draw();
}

async function saveShow(key, patch) {
  try {
    const rec = await post('saveShow', { key, patch });
    if (rec.fav || rec.note || rec.kind) S.data.shows[key] = rec; else delete S.data.shows[key];
    toast('Saved. The live site picks it up within a couple of minutes.');
    return true;
  } catch (e) {
    toast(`Save failed: ${e.message}`, { type: 'err' });
    return false;
  }
}

// Show type for the sheet forms. Festival is the sheet's own column; comedy (which the sheet
// can't hold) is stored with the show's favourite/note record.
export async function showKinds() {
  const d = await load(true).catch(() => null);
  const out = {};
  Object.entries(d?.shows || {}).forEach(([k, v]) => { if (v.kind) out[k] = v.kind; });
  return out;
}
export const setShowKind = (date, artist, kind) => post('saveShow', { key: showKey({ date, artist }), patch: { kind } });
export const archiveStats = async () => { const d = await load(); return { artists: Object.keys(d.artists).length, venues: Object.keys(d.venues).length, review: Object.values(d.venues).filter(V_FILTERS[0][2]).length }; };

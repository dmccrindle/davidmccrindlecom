// CMS: the Google Sheet of shows — Add show + Shows (browse / edit / delete).
// Writes go through the Apps Script (no-cors, so we confirm by re-reading the CSV).
import { $, $$, esc, plural, toast, confirmDialog, busy, drawer, attachAutocomplete, rankMatches, fmtDay, fmtDow, fmtLong, ICON, modKey } from './ui.js';
import { showKinds, setShowKind } from './la-admin.js';
import { showKey, slugify } from '../live-archive/keys.js';

const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbysXxlSN04_8dQsLqZNKRF4R6mN8m03M1SpcNgJ61uv6dQsCzd8xv5y_yjjiu8_aOq9hw/exec';
const SHEETS_CSV = 'https://docs.google.com/spreadsheets/d/1gxpotmHLzFGaP7GhPWzcEqILO8cB_U0H6YubtvwJ4R4/export?format=csv&gid=1073946958';

const ST = { rows: [], loaded: null, kinds: {}, venues: {}, names: [], q: '', year: '', type: 'all', openIdx: null, listeners: new Set() };
export const onSheetChange = fn => ST.listeners.add(fn);
export const sheetRows = () => ST.rows;

export const COUNTRIES = [
  ['US', '🇺🇸 United States'], ['Scotland', '🏴󠁧󠁢󠁳󠁣󠁴󠁿 Scotland'], ['England', '🏴󠁧󠁢󠁥󠁮󠁧󠁿 England'], ['Wales', '🏴󠁧󠁢󠁷󠁬󠁳󠁿 Wales'],
  ['Northern Ireland', '🇬🇧 Northern Ireland'], ['UK', '🇬🇧 United Kingdom (auto-mapped by city)'], ['Ireland', '🇮🇪 Ireland'],
  ['Canada', '🇨🇦 Canada'], ['Germany', '🇩🇪 Germany'], ['Sweden', '🇸🇪 Sweden'], ['Norway', '🇳🇴 Norway'],
];
const toCsvDate = iso => { const [y, m, d] = iso.split('-'); return `${+m}/${+d}/${y}`; };
const toIso = d => { const m = String(d).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : d; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function parseCSV(line) {
  const r = []; let c = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { c += '"'; i++; } else q = !q; }
    else if (ch === ',' && !q) { r.push(c); c = ''; }
    else c += ch;
  }
  r.push(c);
  return r;
}

// ── Load ─────────────────────────────────────
export async function loadSheet({ kinds = false } = {}) {
  const res = await fetch(SHEETS_CSV + '&t=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not read the sheet (HTTP ${res.status})`);
  const lines = (await res.text()).split('\n').map(l => l.trim()).filter(Boolean).slice(1);
  const names = new Set();
  ST.venues = {};
  ST.rows = lines.map((line, idx) => {
    const c = parseCSV(line);
    const r = { idx, date: c[0] || '', artist: c[1] || '', support: c[2] || '', festival: (c[3] || '').toLowerCase() === 'yes', tour: c[4] || '', venue: c[5] || '', city: c[6] || '', country: c[7] || '', friends: c[8] || '', notes: c[9] || '' };
    r.iso = toIso(r.date);
    if (r.venue) ST.venues[r.venue] = { city: r.city, country: r.country };
    if (r.artist) names.add(r.artist);
    r.support.split(';').map(s => s.trim()).filter(Boolean).forEach(s => names.add(s));
    return r;
  });
  ST.names = [...names].sort((a, b) => a.localeCompare(b));
  if (kinds || !ST.loaded) ST.kinds = await showKinds().catch(() => ST.kinds);
  ST.loaded = Date.now();
  ST.listeners.forEach(fn => fn());
  return ST.rows;
}
const kindOf = r => (r.festival ? 'festival' : ST.kinds[showKey({ date: r.iso, artist: r.artist })] === 'comedy' ? 'comedy' : 'band');
const same = (a, b) => a.date === b.date && a.artist === b.artist && a.venue === b.venue;
const FIELDS = ['date', 'artist', 'support', 'festival', 'tour', 'venue', 'city', 'country', 'friends', 'notes'];
const identical = (a, b) => FIELDS.every(k => (k === 'festival' ? !!a[k] === !!b[k] : String(a[k] ?? '').trim() === String(b[k] ?? '').trim()));

// The Apps Script answers opaquely, so re-read the sheet until the change shows up.
async function writeSheet(payload, confirmed) {
  await fetch(SCRIPT_URL, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  for (const wait of [1200, 1800, 3000]) {
    await sleep(wait);
    await loadSheet();
    if (confirmed()) return true;
  }
  return false;
}
// Row numbers shift when rows are added elsewhere: find the row again by its contents.
async function currentIdx(orig) {
  await loadSheet();
  const hit = ST.rows.find(r => same(r, orig));
  if (!hit) throw new Error('That show changed in the sheet since you opened it. Close it and open it again.');
  return hit.idx;
}
async function saveKind(iso, artist, kind, prev) {
  if (prev && (prev.iso !== iso || prev.artist !== artist) && prev.kind === 'comedy') await setShowKind(prev.iso, prev.artist, '');
  const key = showKey({ date: iso, artist });
  if (kind === 'comedy' || ST.kinds[key] === 'comedy') await setShowKind(iso, artist, kind === 'comedy' ? 'comedy' : '');
  ST.kinds = await showKinds().catch(() => ST.kinds);
}

// ── Shared form ──────────────────────────────
function formHtml(v = {}, id = 'f') {
  const kind = v.kind || 'band';
  const country = v.country || 'US';
  const known = COUNTRIES.some(([c]) => c === country);
  return `<div class="grid-2">
    <div class="field"><label class="req" for="${id}-date">Date</label><input type="date" id="${id}-date" data-f="date" value="${esc(v.iso || '')}" required ${v.autofocus ? 'autofocus' : ''}><div class="note" data-dup hidden></div></div>
    <div class="field"><span class="field-label">Type</span><div class="seg" role="radiogroup" aria-label="Show type">${[['band', 'Band'], ['festival', 'Festival'], ['comedy', 'Comedy']].map(([k, l]) => `<label><input type="radio" name="${id}-kind" value="${k}"${k === kind ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
    <div class="field span-2"><label class="req" for="${id}-artist" data-artist-label>${kind === 'festival' ? 'Festival' : kind === 'comedy' ? 'Comedian' : 'Artist'}</label><div class="ac"><input id="${id}-artist" data-f="artist" value="${esc(v.artist || '')}" placeholder="e.g. Radiohead" required></div></div>
    <div class="field span-2"><label for="${id}-support">Support acts</label><div class="ac"><input id="${id}-support" data-f="support" value="${esc(v.support || '')}" placeholder="e.g. Pixies; Weezer"></div><span class="hint">Separate acts with a semicolon</span></div>
    <div class="field"><label class="req" for="${id}-venue">Venue</label><div class="ac"><input id="${id}-venue" data-f="venue" value="${esc(v.venue || '')}" placeholder="e.g. First Avenue" required></div></div>
    <div class="field"><label class="req" for="${id}-city">City</label><input id="${id}-city" data-f="city" value="${esc(v.city || '')}" placeholder="e.g. Minneapolis, MN" required></div>
    <div class="field"><label for="${id}-country">Country</label><select id="${id}-country" data-f="country">${known ? '' : `<option selected>${esc(country)}</option>`}${COUNTRIES.map(([c, l]) => `<option value="${c}"${c === country ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="field"><label for="${id}-tour">Tour</label><input id="${id}-tour" data-f="tour" value="${esc(v.tour || '')}" placeholder="e.g. OK Computer Tour"></div>
    <div class="field span-2"><label for="${id}-friends">Friends</label><input id="${id}-friends" data-f="friends" value="${esc(v.friends || '')}" placeholder="e.g. Andy, Kirsty"><span class="hint">Private. Kept in the sheet, never shown on the site.</span></div>
    <div class="field full"><label for="${id}-notes">Notes</label><textarea id="${id}-notes" data-f="notes" placeholder="Anything worth remembering…">${esc(v.notes || '')}</textarea></div>
  </div>`;
}
function readForm(root) {
  const f = k => $(`[data-f="${k}"]`, root).value.trim();
  const kind = $('input[type=radio]:checked', root).value;
  const iso = $('[data-f="date"]', root).value;
  return { iso, kind, payload: { date: iso ? toCsvDate(iso) : '', artist: f('artist'), support: f('support'), festival: kind === 'festival', tour: f('tour'), venue: f('venue'), city: f('city'), country: f('country'), friends: f('friends'), notes: f('notes') } };
}
function validate(root) {
  const bad = $$('[required]', root).find(el => !el.value.trim());
  if (bad) { bad.focus(); toast(`${bad.closest('.field').querySelector('label').textContent} is required`, { type: 'err' }); return false; }
  return true;
}
function wireForm(root, { selfIdx = null } = {}) {
  const q = k => $(`[data-f="${k}"]`, root);
  attachAutocomplete(q('artist'), s => rankMatches(ST.names, s).map(n => ({ label: n })), (m, input) => { input.value = m.label; });
  attachAutocomplete(q('support'), s => {
    const last = s.split(';').pop().trim();
    return last ? rankMatches(ST.names, last).map(n => ({ label: n })) : [];
  }, (m, input) => {
    const parts = input.value.split(';').map(x => x.trim());
    parts[parts.length - 1] = m.label;
    input.value = parts.filter(Boolean).join('; ');
  });
  attachAutocomplete(q('venue'), s => rankMatches(Object.keys(ST.venues), s).map(n => ({ label: n, sub: ST.venues[n].city })), m => {
    q('venue').value = m.label;
    const v = ST.venues[m.label];
    q('city').value = v.city;
    const sel = q('country');
    if (![...sel.options].some(o => o.value === v.country)) sel.add(new Option(v.country, v.country));
    sel.value = v.country;
    q('city').classList.add('autofilled'); sel.classList.add('autofilled');
    q('tour').focus();
  });
  q('city').addEventListener('input', () => q('city').classList.remove('autofilled'));
  q('country').addEventListener('change', () => q('country').classList.remove('autofilled'));
  // Label follows the type
  $$('input[type=radio]', root).forEach(r => r.addEventListener('change', () => {
    $('[data-artist-label]', root).textContent = { band: 'Artist', festival: 'Festival', comedy: 'Comedian' }[r.value];
  }));
  // Warn about other shows on the same date
  const dup = $('[data-dup]', root);
  const check = () => {
    const iso = q('date').value;
    const others = iso ? ST.rows.filter(r => r.iso === iso && r.idx !== selfIdx) : [];
    dup.hidden = !others.length;
    if (others.length) dup.textContent = `Already in the sheet on this date: ${others.map(r => `${r.artist} (${r.venue})`).join(', ')}`;
  };
  q('date').addEventListener('change', check);
  check();
}

// ── Add show page ────────────────────────────
export function renderAdd(page) {
  page.innerHTML = `
    <div class="page-head"><div><h1>Add a show</h1><p>Adds a row to the Google Sheet. The Live Archive picks it up within a few minutes.</p></div></div>
    <div class="split">
      <div>
      <div class="card sl-card">
        <h2>Fill in from setlist.fm</h2>
        <p class="card-sub">Paste a setlist.fm link, or search for an artist (add a date to narrow it down).</p>
        <form class="sl-bar" id="sl-form">
          <div class="search">${ICON.search}<input id="sl-q" placeholder="setlist.fm link or artist name" aria-label="setlist.fm link or artist name" autocomplete="off"></div>
          <input type="date" id="sl-date" aria-label="Date (optional)">
          <button class="btn" type="submit">Find</button>
        </form>
        <div id="sl-out"></div>
      </div>
      <form class="card" id="add-form" novalidate>
        ${formHtml({ autofocus: true }, 'add')}
        <div class="form-foot">
          <button class="btn primary" type="submit">${ICON.plus} Add show</button>
          <button class="btn ghost" type="reset">Clear</button>
          <span class="kbd-hint"><kbd>${modKey}</kbd> <kbd>Enter</kbd> to add</span>
        </div>
      </form>
      </div>
      <aside class="card">
        <h2>Latest rows</h2>
        <p class="card-sub">The bottom of the sheet. Click one to edit it.</p>
        <div class="list" id="add-recent"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>
      </aside>
    </div>`;
  const form = $('#add-form', page);
  wireForm(form);
  form.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('reset', () => setTimeout(() => { $$('.autofilled', form).forEach(el => el.classList.remove('autofilled')); $('[data-dup]', form).hidden = true; if (!form.dataset.filling) $('#sl-out', page).innerHTML = ''; $('[data-f="date"]', form).focus(); }));
  wireSetlistFm(page, form);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!validate(form)) return;
    const { iso, kind, payload } = readForm(form);
    await busy($('button[type=submit]', form), async () => {
      try {
        const had = ST.rows.filter(r => same(r, payload)).length;
        const ok = await writeSheet({ action: 'add', ...payload }, () => ST.rows.filter(r => same(r, payload)).length > had);
        if (!ok) throw new Error('The sheet did not confirm the new row. Check the sheet before trying again.');
        if (kind === 'comedy') await saveKind(iso, payload.artist, 'comedy');
        const row = ST.rows.filter(r => same(r, payload)).pop();
        toast(`Added ${payload.artist} · ${fmtLong(iso)}`, { action: 'Edit', onAction: () => row && openShow(row.idx) });
        form.reset();
      } catch (err) { toast(err.message, { type: 'err' }); }
    });
  });
  const drawRecent = () => {
    const el = $('#add-recent', page);
    if (!el) return;
    const recent = ST.rows.slice(-8).reverse();
    el.innerHTML = recent.length ? recent.map(r => `<button class="row recent-row" data-idx="${r.idx}"><span class="d"><b>${esc(fmtDay(r.iso))}</b>${esc(r.iso.slice(0, 4))}</span><span><span class="t" style="display:block">${esc(r.artist)}</span><span class="s" style="display:block">${esc(r.venue)}${r.city ? `, ${esc(r.city)}` : ''}</span></span></button>`).join('') : '<div class="empty">No rows yet.</div>';
  };
  $('#add-recent', page).addEventListener('click', e => { const b = e.target.closest('[data-idx]'); if (b) openShow(+b.dataset.idx); });
  onSheetChange(drawRecent);
  if (ST.loaded) drawRecent();
}

// ── Fill the form from setlist.fm ─────────────
const nm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/\bsaint\b/g, 'st').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
const cityPart = c => nm(String(c || '').replace(/,\s*[A-Z]{2}$/, ''));
// Use the sheet's own spelling for artists and venues so the archive doesn't split them in two.
const snapArtist = n => ST.names.find(x => nm(x) === nm(n)) || n;
function snapVenue(name, city) {
  const c = cityPart(city);
  const strip = v => ` ${nm(v)} `.replace(` ${c} `, ' ').trim();
  const here = Object.entries(ST.venues).filter(([, v]) => cityPart(v.city) === c);
  const a0 = strip(name);
  const hit = here.find(([v]) => nm(v) === nm(name)) || here.find(([v]) => strip(v) === a0)
    || here.find(([v]) => { const b = strip(v); return a0.length > 3 && b.length > 3 && (` ${a0} `.includes(` ${b} `) || ` ${b} `.includes(` ${a0} `)); });
  return hit ? { venue: hit[0], city: hit[1].city, country: hit[1].country } : null;
}
// The sheet's spelling of a city ("St Paul, MN" rather than "St. Paul, MN")
const snapCity = city => ST.rows.find(r => nm(r.city) === nm(city))?.city || city;

async function slApi(params) {
  const r = await fetch('/api/setlist?' + new URLSearchParams(params));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `setlist.fm lookup failed (${r.status})`);
  return j;
}
function wireSetlistFm(page, form) {
  const out = $('#sl-out', page), q = $('#sl-q', page), dt = $('#sl-date', page);
  const f = k => $(`[data-f="${k}"]`, form);
  const find = () => busy($('#sl-form button', page), async () => {
    const text = q.value.trim();
    if (!text) return q.focus();
    const isUrl = /setlist\.fm|^[0-9a-f]{7,8}$/i.test(text);
    out.innerHTML = '';
    try {
      const list = await slApi(isUrl ? { action: 'find', url: text } : { action: 'find', artist: text, date: dt.value });
      if (!list.length) {
        out.innerHTML = `<p class="kbd-hint sl-msg">Nothing on setlist.fm for ${esc(text)}${dt.value ? ` on ${esc(fmtLong(dt.value))}. Try without the date.` : '. Check the spelling.'}</p>`;
        return;
      }
      out.innerHTML = `<div class="cands">${list.map((c, i) => {
        const have = ST.rows.some(r => r.iso === c.date && nm(r.artist) === nm(c.artist));
        return `<button type="button" class="cand sl-cand" data-i="${i}"><span><b>${esc(c.artist)}</b> · ${esc(fmtLong(c.date))}${have ? ' <span class="tag warn">Already in the sheet</span>' : ''}</span>
          <small>${esc(c.venue)}, ${esc(c.city)}${c.country !== 'US' ? ` · ${esc(c.country)}` : ''}${c.tour ? ` · ${esc(c.tour)}` : ''}${c.songs ? ` · ${c.songs} songs` : ''}</small></button>`;
      }).join('')}</div>${list.length === 20 ? '<p class="kbd-hint sl-msg">Showing the 20 most recent. Add a date to find older shows.</p>' : ''}`;
      $$('[data-i]', out).forEach(b => (b.onclick = () => fill(list[b.dataset.i])));
      if (list.length === 1 && isUrl) fill(list[0]);
    } catch (e) { toast(e.message, { type: 'err' }); }
  });
  $('#sl-form', page).addEventListener('submit', e => { e.preventDefault(); find(); });
  q.addEventListener('paste', () => setTimeout(() => { if (/setlist\.fm\/setlist\//.test(q.value)) find(); }));

  async function fill(c) {
    const snap = snapVenue(c.venue, c.city);
    const set = (k, v) => { const el = f(k); el.value = v; el.classList.toggle('autofilled', !!v); };
    form.dataset.filling = '1';
    form.reset();
    await new Promise(r => setTimeout(r)); // let the reset handler run first
    delete form.dataset.filling;
    set('date', c.date);
    set('artist', snapArtist(c.artist));
    $('input[type=radio][value=band]', form).checked = true;
    set('venue', snap?.venue || c.venue);
    set('city', snap?.city || snapCity(c.city));
    // Older rows say "UK"; the sheet should name the nation (Scotland, England…)
    const country = snap?.country && !(snap.country === 'UK' && c.country !== 'UK') ? snap.country : c.country;
    const sel = f('country');
    if (![...sel.options].some(o => o.value === country)) sel.add(new Option(country, country));
    sel.value = country;
    sel.classList.add('autofilled');
    set('tour', c.tour);
    f('date').dispatchEvent(new Event('change'));
    $('input[type=radio][value=band]', form).dispatchEvent(new Event('change'));
    out.innerHTML = `<div class="sl-done">
      <div><b>Filled in from setlist.fm.</b> Check it, add friends or notes, then press Add show.<a href="${esc(c.url)}" target="_blank" rel="noopener">View on setlist.fm ↗</a></div>
      ${snap && snap.venue !== c.venue ? `<div class="kbd-hint">Matched to your venue “${esc(snap.venue)}” (setlist.fm calls it “${esc(c.venue)}”).</div>` : ''}
      <div class="sl-bill" id="sl-bill"><span class="kbd-hint">Looking for support acts…</span></div></div>`;
    try {
      const bill = c.venueId ? await slApi({ action: 'bill', venueId: c.venueId, date: c.date, artist: c.artist }) : [];
      const box = $('#sl-bill', out);
      if (!box) return;
      if (!bill.length) { box.innerHTML = '<span class="kbd-hint">No other acts listed on setlist.fm for this night.</span>'; return; }
      const names = bill.map(snapArtist);
      // A long list is probably a festival bill: let David pick who he saw
      const picked = new Set(names.length <= 4 ? names : []);
      const apply = () => { f('support').value = names.filter(n => picked.has(n)).join('; '); f('support').classList.toggle('autofilled', picked.size > 0); };
      box.innerHTML = `<span class="field-label">${names.length > 4 ? `Also on the bill: ${names.length} acts, probably a festival. Tap the ones you saw.` : 'Support acts (tap to leave one out)'}</span>
        <div class="chips">${names.map((n, i) => `<button type="button" class="chip" data-b="${i}" aria-pressed="${picked.has(n)}">${esc(n)}</button>`).join('')}</div>`;
      $$('[data-b]', box).forEach(b => (b.onclick = () => {
        const n = names[b.dataset.b];
        if (picked.has(n)) picked.delete(n); else picked.add(n);
        b.setAttribute('aria-pressed', String(picked.has(n)));
        apply();
      }));
      apply();
    } catch (e) {
      const box = $('#sl-bill', out);
      if (box) box.innerHTML = `<span class="kbd-hint">Couldn't load support acts: ${esc(e.message)}</span>`;
    }
  }
}

// ── Shows page ───────────────────────────────
export function renderShows(page, { onAdd }) {
  page.innerHTML = `
    <div class="page-head"><div><h1>Shows</h1><p>Every row in the Google Sheet. Click a show to edit or delete it.</p></div>
      <div class="page-actions"><button class="btn primary" id="sh-add">${ICON.plus} Add show</button></div></div>
    <div class="toolbar">
      <div class="search">${ICON.search}<input type="search" id="sh-q" placeholder="Search artist, support, venue, city, friends…" aria-label="Search shows"></div>
      <select id="sh-year" aria-label="Year"></select>
      <div class="chips" id="sh-type" role="group" aria-label="Type"></div>
    </div>
    <div class="meta-line" id="sh-meta"></div>
    <div id="sh-list"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
  $('#sh-add', page).onclick = onAdd;
  $('#sh-q', page).addEventListener('input', e => { ST.q = e.target.value; draw(); });
  $('#sh-year', page).addEventListener('change', e => { ST.year = e.target.value; draw(); });
  $('#sh-type', page).addEventListener('click', e => { const c = e.target.closest('[data-type]'); if (c) { ST.type = c.dataset.type; draw(); } });
  $('#sh-list', page).addEventListener('click', e => { const r = e.target.closest('[data-idx]'); if (r) openShow(+r.dataset.idx); });

  function draw() {
    if (!ST.loaded || !page.isConnected) return;
    const years = [...new Set(ST.rows.map(r => r.iso.slice(0, 4)))].sort().reverse();
    const ysel = $('#sh-year', page);
    ysel.innerHTML = `<option value="">All years</option>${years.map(y => `<option${y === ST.year ? ' selected' : ''}>${y}</option>`).join('')}`;
    const q = ST.q.trim().toLowerCase();
    const base = ST.rows.filter(r => (!ST.year || r.iso.startsWith(ST.year)) && (!q || `${r.artist} ${r.support} ${r.venue} ${r.city} ${r.tour} ${r.friends} ${r.iso} ${r.date}`.toLowerCase().includes(q)));
    const counts = { all: base.length, band: 0, festival: 0, comedy: 0 };
    base.forEach(r => counts[kindOf(r)]++);
    $('#sh-type', page).innerHTML = [['all', 'All'], ['band', 'Bands'], ['festival', 'Festivals'], ['comedy', 'Comedy']].map(([k, l]) => `<button class="chip" data-type="${k}" aria-pressed="${ST.type === k}">${l} <span class="n">${counts[k]}</span></button>`).join('');
    const rows = base.filter(r => ST.type === 'all' || kindOf(r) === ST.type).sort((a, b) => b.iso.localeCompare(a.iso) || b.idx - a.idx);
    $('#sh-meta', page).innerHTML = `<b>${plural(rows.length, 'show')}</b>${rows.length !== ST.rows.length ? ` of ${ST.rows.length.toLocaleString()}` : ''}`;
    if (!rows.length) { $('#sh-list', page).innerHTML = `<div class="list"><div class="empty"><b>No shows match</b>Try a different search or year.</div></div>`; return; }
    const byYear = new Map();
    rows.forEach(r => { const y = r.iso.slice(0, 4); if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(r); });
    $('#sh-list', page).innerHTML = `<div class="list">${[...byYear].map(([y, rs]) => `<div class="list-group">${esc(y)} <span>${plural(rs.length, 'show')}</span></div>${rs.map(rowHtml).join('')}`).join('')}</div>`;
  }
  const rowHtml = r => {
    const k = kindOf(r);
    const sup = r.support.split(';').map(s => s.trim()).filter(Boolean);
    return `<button class="row show-row${ST.openIdx === r.idx ? ' is-open' : ''}" data-idx="${r.idx}">
      <span class="d"><b>${esc(fmtDay(r.iso))}</b>${esc(fmtDow(r.iso))}</span>
      <span style="min-width:0"><span class="t" style="display:block">${esc(r.artist)}</span>${sup.length ? `<span class="s" style="display:block">with ${esc(sup.join(', '))}</span>` : ''}</span>
      <span style="min-width:0"><span class="t" style="display:block;font-weight:500">${esc(r.venue)}</span><span class="s" style="display:block">${esc(r.city)}</span></span>
      <span>${k !== 'band' ? `<span class="tag ${k}">${k === 'festival' ? 'Festival' : 'Comedy'}</span>` : ''}</span>
    </button>`;
  };
  onSheetChange(draw);
  draw();
}

// ── Edit drawer ──────────────────────────────
export async function openShow(idx) {
  const r = ST.rows[idx];
  if (!r) return;
  const orig = { ...r, kind: kindOf(r) };
  const body = await drawer.open({
    title: r.artist,
    sub: `<span>${esc(fmtLong(r.iso))}</span><span>${esc(r.venue)}</span><a href="/live-archive/artists/${esc(slugify(r.artist))}" target="_blank" rel="noopener">Artist page ↗</a>`,
    body: `<form id="ed-form" novalidate>${formHtml({ ...r, kind: orig.kind }, 'ed')}</form>`,
    foot: `<button class="btn danger" id="ed-del">${ICON.trash} Delete</button><span class="spacer"></span><span class="dirty-dot">Unsaved</span><button class="btn ghost" data-drawer-cancel>Cancel</button><button class="btn primary" id="ed-save">Save</button>`,
    onSave: () => $('#ed-save')?.click(),
    onClose: () => { ST.openIdx = null; $$('.show-row.is-open').forEach(x => x.classList.remove('is-open')); },
  });
  if (!body) return;
  ST.openIdx = idx;
  $$('.show-row').forEach(x => x.classList.toggle('is-open', +x.dataset.idx === idx));
  const form = $('#ed-form', body);
  wireForm(form, { selfIdx: idx });
  form.addEventListener('submit', e => { e.preventDefault(); $('#ed-save').click(); });

  $('#ed-save').onclick = () => {
    if (!validate(form)) return;
    const { iso, kind, payload } = readForm(form);
    return busy($('#ed-save'), async () => {
      try {
        const rowIndex = await currentIdx(orig);
        const ok = await writeSheet({ action: 'edit', rowIndex, ...payload }, () => identical(ST.rows[rowIndex] || {}, payload));
        if (!ok) throw new Error('The sheet did not confirm the change. Check the sheet before trying again.');
        await saveKind(iso, payload.artist, kind, orig);
        ST.listeners.forEach(fn => fn());
        toast(`Saved ${payload.artist}`);
        drawer.setDirty(false);
        drawer.close(true);
      } catch (err) { toast(err.message, { type: 'err' }); }
    });
  };
  $('#ed-del').onclick = async () => {
    if (!(await confirmDialog({ title: `Delete ${r.artist}?`, body: `${fmtLong(r.iso)} at ${r.venue}. This removes the row from the Google Sheet.` }))) return;
    await busy($('#ed-del'), async () => {
      try {
        const rowIndex = await currentIdx(orig);
        const before = ST.rows.length;
        const ok = await writeSheet({ action: 'delete', rowIndex }, () => ST.rows.length === before - 1);
        if (!ok) throw new Error('The sheet did not confirm the delete. Check the sheet.');
        if (orig.kind === 'comedy') await setShowKind(orig.iso, orig.artist, '').catch(() => {});
        toast(`Deleted ${r.artist}`);
        drawer.close(true);
      } catch (err) { toast(err.message, { type: 'err' }); }
    });
  };
}

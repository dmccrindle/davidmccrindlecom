// CMS: Portfolio — audiences (incl. the default view), project card overrides, visitor tracker.
import { $, $$, esc, plural, toast, confirmDialog, busy, ICON, modKey } from './ui.js';
import { sessionExpired } from './la-admin.js';

// Kept in sync with portfolio-data.js
export const ALL_PROJECTS = [
  ['scorecard', 'Scaling UX (Scorecard)'], ['ux-site', 'UX at Cargill'], ['sprout', 'Sprout Design System'], ['chekt', 'Chekt Food Lockers'],
  ['kitchen-blueprint', 'Kitchen Blueprint'], ['cargill', 'Cargill.com'], ['thrivent', 'Thrivent / brightpeak'], ['popquiz', 'Pop Quiz Music'],
  ['nosherie', 'Nosherie'], ['digital-ordering', 'Digital Ordering'], ['morsel', 'Morsel'], ['sleep-number', 'Sleep Number'],
  ['samsung-smartthings', 'Samsung SmartThings'], ['unisys', 'Unisys'], ['transmission', 'Transmission Music'], ['thymes', 'Thymes'],
  ['risk-trade', 'Risk Trade'], ['3m-hearing', '3M Hearing Solutions'], ['ieee', 'IEEE'], ['eventis', 'Eventis'],
  ['cwt', 'Carlson Wagonlit Travel'], ['unisys-vantagepoint', 'Unisys Vantagepoint'], ['shinebox', 'Shinebox'], ['concert-archive', 'Concert Archive'],
  ['music-photography', 'Music Photography'], ['assetrac', 'AsseTrac'], ['nc4', 'NC4 Risk Center'],
].map(([slug, title]) => ({ slug, title }));
const titleOf = slug => ALL_PROJECTS.find(p => p.slug === slug)?.title || slug;
const HL_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#f97316'];

async function api(url, opts = {}) {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
  if (r.status === 401) { sessionExpired(); throw new Error('Your session has expired'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
  if (!(r.headers.get('content-type') || '').includes('json')) throw new Error('this API only runs on the live site');
  return r.json();
}

// ── Audiences ────────────────────────────────
// "default" is the view for visitors without an audience; it's edited like any group but can't be renamed or deleted.
const A = { list: [], def: null, sel: null, dirty: false };
export async function renderAudiences(page, { select } = {}) {
  page.innerHTML = `
    <div class="page-head"><div><h1>Audiences</h1><p>Tailor the portfolio for a group of visitors: greeting, intro, project order and highlight cards. “Everyone” is the default view.</p></div>
      <div class="page-actions"><button class="btn" id="au-new">${ICON.plus} New audience</button></div></div>
    <div class="two-pane"><nav class="pick-list" id="au-list" aria-label="Audiences"><div class="skeleton"></div><div class="skeleton"></div></nav><div id="au-ed"></div></div>`;
  $('#au-new', page).onclick = () => choose({ name: '', greeting: '', intro: '', projects: [], highlights: [], isNew: true });
  $('#au-list', page).addEventListener('click', e => {
    const b = e.target.closest('[data-name]');
    if (!b) return;
    choose(b.dataset.name === 'default' ? A.def : A.list.find(a => a.name === b.dataset.name));
  });
  try {
    const [list, def] = await Promise.all([api('/api/audiences'), api('/api/audiences?viewer=default').catch(() => null)]);
    A.list = (list || []).filter(a => a.name !== 'default').sort((a, b) => a.name.localeCompare(b.name));
    A.def = { name: 'default', greeting: '', intro: '', projects: [], highlights: [], ...(def || {}), isDefault: true };
  } catch (e) {
    $('#au-list', page).innerHTML = `<div class="banner">Couldn't load audiences: ${esc(e.message)}</div>`;
    return;
  }
  A.dirty = false;
  A.sel = null;
  await choose(select === 'default' ? A.def : A.sel || A.def, true);

  function drawList() {
    const cur = A.sel?.isDefault ? 'default' : A.sel?.name;
    const item = (a, label) => `<button class="pick" data-name="${esc(a.name)}" aria-current="${cur === a.name}"><span class="t">${esc(label || a.name)}</span><span class="s">${plural((a.projects || []).length, 'project')}${a.highlights?.length ? ` · ${plural(a.highlights.length, 'card')}` : ''}</span></button>`;
    $('#au-list', page).innerHTML = item(A.def, 'Everyone (default)') + '<div class="pick-sep"></div>' + (A.list.length ? A.list.map(a => item(a)).join('') : '<p class="kbd-hint" style="padding:8px 12px">No audiences yet.</p>');
  }

  async function choose(a, force = false) {
    if (!force && A.dirty && !(await confirmDialog({ title: 'Discard your changes?', body: `Unsaved edits to “${A.sel?.isDefault ? 'Everyone' : A.sel?.name || 'new audience'}” will be lost.`, ok: 'Discard' }))) return;
    A.sel = a;
    A.dirty = false;
    drawList();
    drawEditor();
  }

  function drawEditor() {
    const a = A.sel;
    const ed = $('#au-ed', page);
    ed.innerHTML = `<div class="card">
      ${a.isDefault ? `<h2>Everyone (default)</h2><p class="card-sub">Applies to every visitor who isn't in an audience.</p>`
        : a.isNew ? `<div class="field" style="margin-bottom:18px"><label for="au-name">Audience name</label><input id="au-name" value="" placeholder="e.g. thrivent" autofocus><span class="hint">Lowercase letters, numbers and underscores. It becomes part of the portfolio link and can't be changed later.</span></div>`
        : `<h2>${esc(a.name)}</h2><p class="card-sub">Audience ID: ${esc(a.name)}</p>`}
      <div class="grid-2">
        <div class="field span-2"><label for="au-greeting">Greeting</label><input id="au-greeting" value="${esc(a.greeting || '')}" placeholder="e.g. Thrivent"><span class="hint">Shown as “Hello, <span id="au-greet-prev">${esc(a.greeting || 'there')}</span>”</span></div>
        <div class="field full"><label for="au-intro">Intro</label><textarea id="au-intro" rows="4" placeholder="Design leader with 20+ years shipping…">${esc(a.intro || '')}</textarea><span class="hint">Supports **bold** and [links](https://…)</span></div>
      </div>
    </div>
    <div class="card"><h2>Project order</h2><p class="card-sub">Drag to reorder, or use the arrows. Turn on Large for a big card.</p><div class="drag-list" id="au-projects"></div></div>
    <div class="card"><h2>Highlight cards</h2><p class="card-sub">Short facts sprinkled into the project grid. No link.</p><div id="au-hl" style="display:flex;flex-direction:column;gap:8px"></div>
      <button class="btn sm" id="au-hl-add" style="margin-top:10px">${ICON.plus} Add card</button></div>
    <div class="savebar" id="au-bar"><span class="msg" id="au-msg">All changes saved</span>
      ${a.isDefault || a.isNew ? '' : `<button class="btn danger" id="au-del">${ICON.trash} Delete</button>`}
      <button class="btn primary" id="au-save">${a.isNew ? 'Create audience' : 'Save'}</button></div>`;
    projectList($('#au-projects', ed), a.projects);
    drawHighlights(a.highlights || []);
    const markDirty = () => { A.dirty = true; $('#au-bar', ed).classList.add('is-dirty'); $('#au-msg', ed).textContent = `Unsaved changes · ${modKey}S to save`; };
    ed.addEventListener('input', markDirty);
    ed.addEventListener('change', markDirty);
    ed.addEventListener('reordered', markDirty);
    $('#au-greeting', ed).addEventListener('input', e => { $('#au-greet-prev', ed).textContent = e.target.value || 'there'; });
    $('#au-hl-add', ed).onclick = () => { const rows = readHighlights(); rows.push({ text: '', color: HL_COLORS[rows.length % HL_COLORS.length] }); drawHighlights(rows); markDirty(); $$('#au-hl .hl-text', ed).pop()?.focus(); };
    $('#au-save', ed).onclick = e => save(e.currentTarget);
    $('#au-del', ed) && ($('#au-del', ed).onclick = async e => {
      if (!(await confirmDialog({ title: `Delete “${a.name}”?`, body: 'Visitors with this audience link will see the default portfolio.' }))) return;
      await busy(e.currentTarget, async () => {
        try {
          await api('/api/audiences', { method: 'DELETE', body: JSON.stringify({ name: a.name }) });
          A.list = A.list.filter(x => x.name !== a.name);
          toast(`Deleted ${a.name}`);
          choose(A.def, true);
        } catch (err) { toast(err.message, { type: 'err' }); }
      });
    });
  }
  function drawHighlights(rows) {
    $('#au-hl', page).innerHTML = rows.length ? rows.map((h, i) => `<div class="hl-row"><input class="hl-text" value="${esc(h.text || '')}" placeholder="e.g. Lead a team of 10 designers" aria-label="Card text"><input type="color" class="hl-color" value="${esc(h.color || '#6366f1')}" aria-label="Card colour"><button class="btn ghost icon" data-rm="${i}" aria-label="Remove card">${ICON.trash}</button></div>`).join('') : '<p class="kbd-hint">No cards yet.</p>';
    $$('#au-hl [data-rm]', page).forEach(b => (b.onclick = () => { const r = readHighlights(); r.splice(+b.dataset.rm, 1); drawHighlights(r); $('#au-ed', page).dispatchEvent(new Event('change')); }));
  }
  const readHighlights = () => $$('#au-hl .hl-row', page).map(r => ({ text: $('.hl-text', r).value.trim(), color: $('.hl-color', r).value }));

  async function save(btn) {
    const a = A.sel;
    const name = a.isNew ? $('#au-name', page).value.trim() : a.name;
    if (!name) { $('#au-name', page).focus(); return toast('Give the audience a name', { type: 'err' }); }
    if (a.isNew && (name.toLowerCase() === 'default' || A.list.some(x => x.name === name.toLowerCase().replace(/[^a-z0-9_]/g, '_')))) return toast('An audience with that name already exists', { type: 'err' });
    const body = { name, greeting: $('#au-greeting', page).value.trim(), intro: $('#au-intro', page).value.trim(), projects: readProjects($('#au-projects', page)), highlights: readHighlights().filter(h => h.text) };
    await busy(btn, async () => {
      try {
        const r = await api('/api/audiences', { method: 'POST', body: JSON.stringify(body) });
        const saved = r.audience || body;
        if (a.isDefault) A.def = { ...saved, isDefault: true };
        else A.list = [...A.list.filter(x => x.name !== a.name && x.name !== saved.name), saved].sort((x, y) => x.name.localeCompare(y.name));
        toast(`Saved ${a.isDefault ? 'the default view' : saved.name}`);
        choose(a.isDefault ? A.def : saved, true);
      } catch (err) { toast(`Save failed: ${err.message}`, { type: 'err' }); }
    });
  }
  page.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && page.isConnected && !page.hidden) { e.preventDefault(); $('#au-save', page)?.click(); } });
}
export const audiencesDirty = () => A.dirty;

// Draggable project order with Large toggles and keyboard-friendly arrows
function projectList(el, saved) {
  const items = (saved || []).map(i => (typeof i === 'string' ? { slug: i, large: false } : i)).filter(i => ALL_PROJECTS.some(p => p.slug === i.slug));
  const rest = ALL_PROJECTS.filter(p => !items.some(i => i.slug === p.slug)).map(p => ({ slug: p.slug, large: false }));
  el.innerHTML = [...items, ...rest].map(i => `<div class="drag-item" draggable="true" data-slug="${esc(i.slug)}">
    <span class="drag-handle" aria-hidden="true">${ICON.grip}</span><span class="pos"></span><span class="ttl">${esc(titleOf(i.slug))}</span>
    <label class="toggle"><input type="checkbox" class="lg"${i.large ? ' checked' : ''}> Large</label>
    <span class="mv"><button type="button" data-mv="-1" aria-label="Move up">${ICON.up}</button><button type="button" data-mv="1" aria-label="Move down">${ICON.down}</button></span></div>`).join('');
  const number = () => $$('.drag-item', el).forEach((x, i) => { $('.pos', x).textContent = i + 1; });
  const moved = () => { number(); el.dispatchEvent(new Event('reordered', { bubbles: true })); };
  number();
  let src = null;
  el.addEventListener('dragstart', e => { src = e.target.closest('.drag-item'); src?.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
  el.addEventListener('dragend', () => { src?.classList.remove('dragging'); $$('.over', el).forEach(x => x.classList.remove('over')); src = null; });
  el.addEventListener('dragover', e => {
    const t = e.target.closest('.drag-item');
    if (!src || !t || t === src) return;
    e.preventDefault();
    const r = t.getBoundingClientRect();
    (e.clientY < r.top + r.height / 2 ? t.before(src) : t.after(src));
  });
  el.addEventListener('drop', e => { if (src) { e.preventDefault(); moved(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-mv]');
    if (!b) return;
    const it = b.closest('.drag-item');
    if (b.dataset.mv === '-1' && it.previousElementSibling) it.previousElementSibling.before(it);
    else if (b.dataset.mv === '1' && it.nextElementSibling) it.nextElementSibling.after(it);
    else return;
    moved();
    b.focus();
  });
}
const readProjects = el => $$('.drag-item', el).map(x => ({ slug: x.dataset.slug, large: $('.lg', x).checked }));

// ── Projects ─────────────────────────────────
export async function renderProjects(page) {
  page.innerHTML = `
    <div class="page-head"><div><h1>Projects</h1><p>Override each project card's hover description and background colour. Leave blank to use the defaults in the code.</p></div>
      <div class="page-actions"><button class="btn primary" id="pr-all" disabled>Save changes</button></div></div>
    <div class="list" id="pr-list"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
  let ov = {};
  try { (await api('/api/projects') || []).forEach(p => { if (p.slug) ov[p.slug] = p; }); }
  catch (e) { $('#pr-list', page).innerHTML = `<div class="banner">Couldn't load projects: ${esc(e.message)}</div>`; return; }
  const list = $('#pr-list', page);
  list.innerHTML = ALL_PROJECTS.map(p => {
    const o = ov[p.slug] || {};
    return `<div class="proj-row" data-slug="${p.slug}">
      <div><div class="t">${esc(p.title)}</div><div class="s">${p.slug}</div></div>
      <input class="pr-desc" value="${esc(o.description || '')}" placeholder="Short hover description…" aria-label="Description for ${esc(p.title)}">
      <span class="colorpick"><input type="color" class="color-in pr-bg" value="${esc(o.bgColor || '#1a1a1a')}" aria-label="Background for ${esc(p.title)}"><span class="pr-hex">${esc(o.bgColor || 'Default')}</span></span>
      <button class="btn sm pr-save" disabled>Save</button>
    </div>`;
  }).join('');
  const dirtyRows = () => $$('.proj-row.is-dirty', list);
  const refresh = () => { const n = dirtyRows().length; $('#pr-all', page).disabled = !n; $('#pr-all', page).textContent = n ? `Save ${plural(n, 'change')}` : 'Save changes'; };
  list.addEventListener('input', e => {
    const row = e.target.closest('.proj-row');
    row.classList.add('is-dirty');
    $('.pr-save', row).disabled = false;
    if (e.target.matches('.pr-bg')) $('.pr-hex', row).textContent = e.target.value;
    refresh();
  });
  const saveRow = async row => {
    const slug = row.dataset.slug;
    const body = { slug, description: $('.pr-desc', row).value.trim(), bgColor: $('.pr-bg', row).value };
    await api('/api/projects', { method: 'POST', body: JSON.stringify(body) });
    row.classList.remove('is-dirty');
    $('.pr-save', row).disabled = true;
  };
  list.addEventListener('click', e => {
    const b = e.target.closest('.pr-save');
    if (!b) return;
    busy(b, async () => {
      try { await saveRow(b.closest('.proj-row')); toast(`Saved ${titleOf(b.closest('.proj-row').dataset.slug)}`); }
      catch (err) { toast(err.message, { type: 'err' }); }
      refresh();
    });
  });
  $('#pr-all', page).onclick = e => busy(e.currentTarget, async () => {
    const rows = dirtyRows();
    try { for (const r of rows) await saveRow(r); toast(`Saved ${plural(rows.length, 'project')}`); }
    catch (err) { toast(err.message, { type: 'err' }); }
    refresh();
  });
}
export const projectsDirty = page => !!page?.querySelector('.proj-row.is-dirty');

// ── Tracker ──────────────────────────────────
export async function renderTracker(page) {
  page.innerHTML = `
    <div class="page-head"><div><h1>Tracker</h1><p>What portfolio visitors clicked and viewed, grouped by audience.</p></div>
      <div class="page-actions"><button class="btn" id="tr-refresh">${ICON.sync} Refresh</button><button class="btn danger" id="tr-clear">Clear log</button></div></div>
    <div id="tr-body"><div class="skeleton"></div><div class="skeleton"></div></div>`;
  const body = $('#tr-body', page);
  const draw = async () => {
    try {
      const events = await api('/api/tracker-view', { signal: AbortSignal.timeout(8000) });
      if (!events.length) { body.innerHTML = '<div class="list"><div class="empty"><b>No events yet</b>Visits show up here as people browse the portfolio.</div></div>'; return; }
      const by = {};
      events.forEach(e => { (by[e.viewer || 'unknown'] ||= []).push(e); });
      const groups = Object.entries(by).map(([name, ev]) => [name, ev.sort((a, b) => String(b.ts).localeCompare(String(a.ts)))]).sort((a, b) => String(b[1][0].ts).localeCompare(String(a[1][0].ts)));
      const latest = groups[0][1][0].ts;
      const fmt = ts => { const d = new Date(ts); return Number.isNaN(+d) ? String(ts || '') : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
      const projects = {};
      events.forEach(e => { if (e.project) projects[e.project] = (projects[e.project] || 0) + 1; });
      const top = Object.entries(projects).sort((a, b) => b[1] - a[1])[0];
      body.innerHTML = `<div class="stats">
          <div class="stat"><b>${events.length.toLocaleString()}</b><span>events</span></div>
          <div class="stat"><b>${groups.length}</b><span>audiences</span></div>
          <div class="stat"><b>${esc(fmt(latest))}</b><span>latest activity</span></div>
          ${top ? `<div class="stat"><b style="font-size:17px;line-height:1.7">${esc(titleOf(top[0]))}</b><span>most viewed project (${top[1]})</span></div>` : ''}
        </div>
        ${groups.map(([name, ev], i) => `<details class="viewer"${i === 0 ? ' open' : ''}><summary><span class="t">${esc(name)}</span><span class="tag">${plural(ev.length, 'event')}</span><span class="s">Last seen ${esc(fmt(ev[0].ts))}</span></summary>
          <table class="tbl"><thead><tr><th>Time</th><th>Event</th><th>Project</th></tr></thead><tbody>
          ${ev.map(e => `<tr><td class="time">${esc(fmt(e.ts))}</td><td>${esc(e.event)}</td><td>${e.project ? esc(titleOf(e.project)) : '<span style="color:var(--dim)">—</span>'}</td></tr>`).join('')}
          </tbody></table></details>`).join('')}`;
    } catch (e) {
      body.innerHTML = `<div class="banner">Couldn't load the tracker: ${esc(e.name === 'TimeoutError' ? 'the request timed out' : e.message)}</div>`;
    }
  };
  $('#tr-refresh', page).onclick = e => busy(e.currentTarget, draw);
  $('#tr-clear', page).onclick = async e => {
    if (!(await confirmDialog({ title: 'Clear the tracker log?', body: 'Every recorded event is deleted. This cannot be undone.', ok: 'Clear log' }))) return;
    await busy(e.currentTarget, async () => {
      try { await api('/api/tracker-view', { method: 'DELETE' }); toast('Tracker log cleared'); draw(); }
      catch (err) { toast(err.message, { type: 'err' }); }
    });
  };
  await draw();
}

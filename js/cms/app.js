// CMS shell: sidebar navigation (hash routes), page caching and guards for unsaved work.
import { $, $$, drawer, confirmDialog, toast } from './ui.js';
import { loadSheet, renderAdd, renderShows, onSheetChange, sheetRows } from './sheet.js';
import { renderArtists, renderVenues, renderFavourites, archiveStats } from './la-admin.js';
import { renderHomePhotos } from './home-photos.js';
import { renderAudiences, renderProjects, renderTracker, audiencesDirty, projectsDirty } from './portfolio.js';

// Hash names are kept from the old CMS so bookmarks still work.
const ROUTES = {
  add: { title: 'Add show', render: p => renderAdd(p) },
  edit: { title: 'Shows', render: p => renderShows(p, { onAdd: () => go('add') }) },
  'la-shows': { title: 'Favourites', render: renderFavourites, fresh: true },
  'la-artists': { title: 'Artists', render: renderArtists, fresh: true },
  'la-venues': { title: 'Venues', render: renderVenues, fresh: true },
  audiences: { title: 'Audiences', render: p => renderAudiences(p) },
  projects: { title: 'Projects', render: renderProjects },
  tracker: { title: 'Tracker', render: renderTracker, fresh: true },
  'home-photos': { title: 'Homepage photos', render: renderHomePhotos, fresh: true },
};
const ALIASES = { default: 'audiences' };
const pages = {};
let current = null;

const unsaved = () => (current === 'audiences' && audiencesDirty()) || (current === 'projects' && projectsDirty(pages.projects));

async function show(name, { select } = {}) {
  if (drawer.isOpen && !(await drawer.close())) return false;
  if (current && name !== current && unsaved() && !(await confirmDialog({ title: 'Leave without saving?', body: 'You have unsaved changes on this page.', ok: 'Leave' }))) return false;
  const r = ROUTES[name];
  $$('.page').forEach(p => (p.hidden = true));
  let page = pages[name];
  // Live Archive + tracker pages redraw on each visit; the others keep their state (e.g. a half-filled form).
  if (!page || r.fresh || select) {
    if (!page) {
      page = pages[name] = Object.assign(document.createElement('section'), { className: 'page' });
      page.dataset.page = name;
      $('#main').append(page);
    }
    const p = name === 'audiences' ? renderAudiences(page, { select }) : r.render(page);
    p?.catch?.(e => toast(e.message, { type: 'err' }));
  }
  page.hidden = false;
  page.style.animation = 'none';
  void page.offsetWidth;
  page.style.animation = '';
  current = name;
  document.title = `${r.title} · CMS`;
  $$('.side-link[data-route]').forEach(a => (a.dataset.route === name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  window.scrollTo(0, 0);
  return true;
}
function parse() {
  const h = location.hash.slice(1);
  if (ALIASES[h]) return { name: ALIASES[h], select: h };
  return { name: ROUTES[h] ? h : 'add' };
}
export function go(name) { if (location.hash.slice(1) !== name) location.hash = name; else show(name); }

let lastHash = location.hash;
window.addEventListener('hashchange', async () => {
  const { name, select } = parse();
  if (!(await show(name, { select }))) { history.replaceState(null, '', lastHash || '#add'); return; }
  lastHash = location.hash;
});

// Sidebar counts
const setCount = (route, n) => { const el = $(`.side-link[data-route="${route}"] .count`); if (el) el.textContent = n ? n.toLocaleString() : ''; };
onSheetChange(() => setCount('edit', sheetRows().length));
archiveStats().then(s => setCount('la-venues', s.review)).catch(() => {});

$('#logout').onclick = async () => {
  try { await fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope: 'cms' }) }); } catch {}
  location.href = '/login/?redirect=/cms/';
};

const start = parse();
show(start.name, { select: start.select });
loadSheet({ kinds: true }).catch(e => toast(`Couldn't read the Google Sheet: ${e.message}`, { type: 'err' }));

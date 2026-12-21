// CMS building blocks: DOM helpers, toasts, confirm dialog, side drawer, autocomplete, photo prep.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const modKey = isMac ? '⌘' : 'Ctrl';

const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  search: I('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  close: I('<path d="M18 6 6 18M6 6l12 12"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  upload: I('<path d="M12 16V4m0 0-4 4m4-4 4 4"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>'),
  ext: I('<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  sync: I('<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8"/><path d="M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16"/><path d="M20 20v-4h-4"/>'),
  grip: I('<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>'),
  up: I('<path d="m18 15-6-6-6 6"/>'),
  down: I('<path d="m6 9 6 6 6-6"/>'),
  left: I('<path d="m15 18-6-6 6-6"/>'),
  right: I('<path d="m9 18 6-6-6-6"/>'),
  trash: I('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/>'),
  wand: I('<path d="m15 4 5 5L9 20H4v-5z"/><path d="m13 6 5 5"/>'),
};

// ── Toasts ───────────────────────────────────
export function toast(text, { type = 'ok', action, onAction, timeout = type === 'err' ? 7000 : 3800 } = {}) {
  let box = $('.toasts');
  if (!box) { box = Object.assign(document.createElement('div'), { className: 'toasts' }); box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.append(box); }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  const kill = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  if (action) el.querySelector('button').onclick = () => { kill(); onAction?.(); };
  box.append(el);
  setTimeout(kill, timeout);
}

// ── Confirm dialog ───────────────────────────
export function confirmDialog({ title, body = '', ok = 'Delete', cancel = 'Cancel', danger = true }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'dlg';
    d.innerHTML = `<h3>${esc(title)}</h3>${body ? `<p>${esc(body)}</p>` : ''}
      <div class="acts"><button class="btn ghost" value="no">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" value="yes">${esc(ok)}</button></div>`;
    document.body.append(d);
    const done = v => { d.close(); d.remove(); resolve(v); };
    d.querySelectorAll('button').forEach(b => (b.onclick = () => done(b.value === 'yes')));
    d.addEventListener('cancel', e => { e.preventDefault(); done(false); });
    d.showModal();
    d.querySelector('[value="yes"]').focus();
  });
}

// ── Button busy state ────────────────────────
export async function busy(btn, fn) {
  if (!btn) return fn();
  btn.classList.add('is-busy');
  btn.disabled = true;
  try { return await fn(); } finally { btn.classList.remove('is-busy'); btn.disabled = false; }
}

// ── Drawer (one at a time) ───────────────────
// open({ title, sub, body, foot, onSave, onClose, onOpen }) -> drawer body element.
// Any input inside marks it dirty; closing a dirty drawer asks first. ⌘S runs onSave, Esc closes.
const D = { el: null, scrim: null, cfg: null, dirty: false };
function ensureDrawer() {
  if (D.el) return;
  D.scrim = Object.assign(document.createElement('div'), { className: 'scrim' });
  D.el = Object.assign(document.createElement('aside'), { className: 'drawer' });
  D.el.setAttribute('role', 'dialog');
  D.el.setAttribute('aria-modal', 'true');
  D.el.setAttribute('aria-labelledby', 'drawer-title');
  document.body.append(D.scrim, D.el);
  D.scrim.onclick = () => drawer.close();
  D.el.addEventListener('input', e => { if (!e.target.closest('[data-nodirty]')) drawer.setDirty(true); });
  D.el.addEventListener('change', e => { if (!e.target.closest('[data-nodirty]')) drawer.setDirty(true); });
  document.addEventListener('keydown', e => {
    if (!D.el.classList.contains('on')) return;
    if (e.key === 'Escape' && !document.querySelector('dialog[open]') && !e.target.closest('.ac')) { e.preventDefault(); drawer.close(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); D.cfg?.onSave?.(); }
  });
}
export const drawer = {
  get isOpen() { return !!D.el?.classList.contains('on'); },
  get body() { return D.el?.querySelector('.drawer-body'); },
  get root() { return D.el; },
  async open(cfg) {
    ensureDrawer();
    if (this.isOpen && !(await this.close())) return null;
    D.cfg = cfg;
    D.el.innerHTML = `
      <header class="drawer-head"><div><h2 id="drawer-title">${esc(cfg.title)}</h2>${cfg.sub ? `<div class="sub">${cfg.sub}</div>` : ''}</div>
        <button class="btn ghost icon" data-close aria-label="Close">${ICON.close}</button></header>
      <div class="drawer-body">${cfg.body}</div>
      ${cfg.foot ? `<footer class="drawer-foot">${cfg.foot}</footer>` : ''}`;
    D.el.querySelector('[data-close]').onclick = () => drawer.close();
    D.el.querySelectorAll('[data-drawer-cancel]').forEach(b => (b.onclick = () => drawer.close()));
    this.setDirty(false);
    D.el.classList.add('on');
    D.scrim.classList.add('on');
    document.body.style.overflow = 'hidden';
    cfg.onOpen?.(this.body);
    requestAnimationFrame(() => (D.el.querySelector('[autofocus]') || D.el.querySelector('[data-close]')).focus({ preventScroll: true }));
    return this.body;
  },
  setDirty(v) { D.dirty = v; D.el?.classList.toggle('is-dirty', v); },
  setTitle(t) { const h = D.el?.querySelector('#drawer-title'); if (h) h.textContent = t; },
  async close(force = false) {
    if (!this.isOpen) return true;
    if (D.dirty && !force && !(await confirmDialog({ title: 'Discard your changes?', body: 'You have edits that have not been saved.', ok: 'Discard' }))) return false;
    D.el.classList.remove('on');
    D.scrim.classList.remove('on');
    document.body.style.overflow = '';
    const cfg = D.cfg;
    D.cfg = null;
    D.dirty = false;
    cfg?.onClose?.();
    return true;
  },
};
window.addEventListener('beforeunload', e => { if (D.dirty || document.querySelector('.savebar.is-dirty')) { e.preventDefault(); e.returnValue = ''; } });

// ── Autocomplete ─────────────────────────────
// attachAutocomplete(input, q => [{label, sub, value, data}], (item, input) => {})
export function attachAutocomplete(input, getMatches, onPick) {
  const wrap = input.closest('.ac') || input.parentElement;
  const list = document.createElement('div');
  list.className = 'ac-list';
  list.hidden = true;
  list.setAttribute('role', 'listbox');
  wrap.append(list);
  let items = [], idx = -1;
  const close = () => { list.hidden = true; idx = -1; };
  const hi = () => { $$('.ac-item', list).forEach((el, i) => el.classList.toggle('on', i === idx)); list.children[idx]?.scrollIntoView({ block: 'nearest' }); };
  const pick = i => { onPick(items[i], input); close(); input.dispatchEvent(new Event('change', { bubbles: true })); };
  input.setAttribute('autocomplete', 'off');
  input.addEventListener('input', () => {
    items = input.value.trim() ? getMatches(input.value.trim().toLowerCase()) : [];
    idx = -1;
    if (!items.length) return close();
    list.innerHTML = items.map((m, i) => `<div class="ac-item" role="option" data-i="${i}"><b>${esc(m.label)}</b>${m.sub ? `<small>${esc(m.sub)}</small>` : ''}</div>`).join('');
    list.hidden = false;
  });
  list.addEventListener('mousedown', e => { const it = e.target.closest('[data-i]'); if (it) { e.preventDefault(); pick(+it.dataset.i); } });
  input.addEventListener('keydown', e => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(idx + 1, items.length - 1); hi(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(idx - 1, 0); hi(); }
    else if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); pick(idx); }
    else if (e.key === 'Escape') { e.stopPropagation(); close(); }
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
}
export function rankMatches(list, q, n = 10) {
  return list.filter(v => v.toLowerCase().includes(q))
    .sort((a, b) => (b.toLowerCase().startsWith(q) - a.toLowerCase().startsWith(q)) || a.localeCompare(b))
    .slice(0, n);
}

// ── Photos ───────────────────────────────────
// Resize in the browser and re-encode as JPEG so uploads stay small (well under the 650 KB limit).
export async function prepPhoto(file, maxSide = 1600) {
  if (!file || !/^image\//.test(file.type || '') && !/\.(heic|heif|jpe?g|png|webp|gif|avif)$/i.test(file.name || '')) throw new Error('That file is not an image');
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('This browser cannot read that image. Try a JPEG or PNG.')); im.src = URL.createObjectURL(file); });
  }
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
  for (const side of [maxSide, 1200, 900]) {
    const k = Math.min(1, side / Math.max(w0, h0));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(w0 * k), height: Math.round(h0 * k) });
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, c.width, c.height);
    for (const q of [0.86, 0.78, 0.68]) {
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= 560 * 1024) {
        const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
        return { data, width: c.width, height: c.height, bytes: blob.size };
      }
    }
  }
  throw new Error('That photo is too large even after resizing');
}

// Accept a dropped or pasted image anywhere inside `zone`.
export function photoDropTarget(zone, onFile, highlight = zone) {
  let depth = 0;
  zone.addEventListener('dragenter', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { depth++; highlight.classList.add('over'); } });
  zone.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; highlight.classList.remove('over'); } });
  zone.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  zone.addEventListener('drop', e => {
    const f = [...(e.dataTransfer?.files || [])].find(x => /^image\//.test(x.type) || /\.(heic|heif)$/i.test(x.name));
    depth = 0; highlight.classList.remove('over');
    if (f) { e.preventDefault(); onFile(f); }
  });
  zone.addEventListener('paste', e => {
    const f = [...(e.clipboardData?.files || [])].find(x => /^image\//.test(x.type));
    if (f) { e.preventDefault(); onFile(f); }
  });
}

// Click-to-set focal point on a .photo preview. Returns a setter.
export function focalPicker(box, input) {
  const img = box.querySelector('img');
  const dot = box.querySelector('.focus');
  const set = v => {
    const m = String(v || '').match(/(-?\d+(?:\.\d+)?)%\s+(-?\d+(?:\.\d+)?)%/);
    const [x, y] = m ? [+m[1], +m[2]] : [50, 50];
    if (img) img.style.objectPosition = `${x}% ${y}%`;
    if (dot) { dot.style.left = `${x}%`; dot.style.top = `${y}%`; dot.hidden = !m; }
  };
  box.addEventListener('click', e => {
    const r = box.getBoundingClientRect();
    const v = `${Math.round(((e.clientX - r.left) / r.width) * 100)}% ${Math.round(((e.clientY - r.top) / r.height) * 100)}%`;
    input.value = v;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    set(v);
  });
  input.addEventListener('input', () => set(input.value));
  set(input.value);
  return set;
}

// ── Dates ────────────────────────────────────
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const fmtDay = iso => { const [y, m, d] = iso.split('-').map(Number); if (!y) return iso; return `${d} ${MON[m - 1]}`; };
export const fmtDow = iso => { const [y, m, d] = iso.split('-').map(Number); return y ? DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] : ''; };
export const fmtLong = iso => { const [y, m, d] = iso.split('-').map(Number); return y ? `${fmtDow(iso)} ${d} ${MON[m - 1]} ${y}` : iso; };
export const MONTHS = MON;

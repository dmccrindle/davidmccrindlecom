// CMS: photos for the homepage "Focused on good times" carousel.
// Stored by /api/live-archive (homePhotoAdd / homePhotoRemove / homePhotoOrder); the homepage
// reads ?action=homePhotos and falls back to its built-in photos when the list is empty.
import { $, esc, toast, confirmDialog, prepPhoto, photoDropTarget, ICON } from './ui.js';
import { sessionExpired } from './la-admin.js';

const API = '/api/live-archive';
let photos = [];

async function post(action, body = {}) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { sessionExpired(); throw new Error('Your session has expired'); }
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

export async function renderHomePhotos(page) {
  page.innerHTML = `
    <div class="page-head"><div><h1>Homepage photos</h1><p>The "Focused on good times" carousel on the homepage. Newest first; the order here is the order on the site. Photos run in sets of three: small, large, small.</p></div>
      <div class="page-actions"><a class="btn" href="/#photography" target="_blank" rel="noopener">View homepage ${ICON.ext}</a></div></div>
    <div class="drop" id="hp-drop" tabindex="0">${ICON.upload}<div><b>Add photos</b><br>Drop them here, paste, or choose files. They're resized before they upload.</div>
      <label class="btn">Choose files<input type="file" accept="image/*,.heic,.heif" multiple hidden></label></div>
    <div class="hp-grid" id="hp-grid">${'<div class="skeleton"></div>'.repeat(3)}</div>`;

  const grid = $('#hp-grid', page), drop = $('#hp-drop', page);

  const draw = () => {
    if (!photos.length) { grid.innerHTML = '<div class="empty">No photos yet. The homepage shows its built-in photos until you add some.</div>'; return; }
    grid.innerHTML = photos.map((p, i) => `
      <figure class="hp-card" data-id="${esc(p.id)}">
        <div class="hp-img"><img src="${esc(p.url)}" alt="" loading="lazy"><span class="hp-slot">${i + 1} · ${['Small', 'Large', 'Small'][i % 3]}</span></div>
        <input class="input" data-alt value="${esc(p.alt)}" placeholder="Describe the photo (for screen readers)" aria-label="Description for photo ${i + 1}">
        <div class="hp-acts">
          <button class="btn icon sm" data-move="-1" aria-label="Move earlier" ${i ? '' : 'disabled'}>${ICON.left}</button>
          <button class="btn icon sm" data-move="1" aria-label="Move later" ${i < photos.length - 1 ? '' : 'disabled'}>${ICON.right}</button>
          <button class="btn icon sm danger" data-del aria-label="Remove photo" style="margin-left:auto">${ICON.trash}</button>
        </div>
      </figure>`).join('');
  };

  const upload = async files => {
    const list = [...files].filter(f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name));
    if (!list.length) return;
    drop.classList.add('busy');
    let done = 0;
    try {
      for (const f of list) {
        $('b', drop).textContent = list.length > 1 ? `Uploading ${done + 1} of ${list.length}…` : 'Uploading…';
        const { data, width, height } = await prepPhoto(f, 2000);
        photos = await post('homePhotoAdd', { data, w: width, h: height, alt: '' });
        done++;
        draw();
      }
      toast(done === 1 ? 'Photo added to the homepage' : `${done} photos added to the homepage`);
    } catch (e) {
      toast(e.message, { type: 'err' });
    } finally {
      drop.classList.remove('busy');
      $('b', drop).textContent = 'Add photos';
    }
  };

  const input = $('input[type=file]', drop);
  input.addEventListener('change', () => { upload(input.files); input.value = ''; });
  photoDropTarget(drop, f => upload([f]));
  // Several files dropped at once: photoDropTarget hands over only the first, so take them all here.
  drop.addEventListener('drop', e => { const fs = [...(e.dataTransfer?.files || [])]; if (fs.length > 1) { e.preventDefault(); e.stopImmediatePropagation(); upload(fs); } }, true);

  grid.addEventListener('click', async e => {
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const id = card.dataset.id, i = photos.findIndex(p => p.id === id);
    const mv = e.target.closest('[data-move]');
    if (mv) {
      const j = i + Number(mv.dataset.move);
      if (j < 0 || j >= photos.length) return;
      const prev = photos.slice();
      [photos[i], photos[j]] = [photos[j], photos[i]];
      draw();
      try { photos = await post('homePhotoOrder', { ids: photos.map(p => p.id) }); }
      catch (err) { photos = prev; draw(); toast(err.message, { type: 'err' }); }
      return;
    }
    if (e.target.closest('[data-del]')) {
      if (!await confirmDialog({ title: 'Remove this photo?', body: 'It comes off the homepage carousel straight away.', ok: 'Remove' })) return;
      try { photos = await post('homePhotoRemove', { id }); draw(); toast('Photo removed'); }
      catch (err) { toast(err.message, { type: 'err' }); }
    }
  });

  grid.addEventListener('change', async e => {
    if (!e.target.matches('[data-alt]')) return;
    const id = e.target.closest('[data-id]').dataset.id;
    try { photos = await post('homePhotoOrder', { ids: photos.map(p => p.id), alt: { [id]: e.target.value } }); toast('Description saved'); }
    catch (err) { toast(err.message, { type: 'err' }); }
  });

  try {
    const r = await fetch(`${API}?action=homePhotos&t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
    photos = await r.json();
    draw();
  } catch (e) {
    grid.innerHTML = `<div class="empty">Couldn't load the photos: ${esc(e.message)}</div>`;
  }
}

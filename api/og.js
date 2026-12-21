// Share-card images (1200×630) for Live Archive pages: /api/og?p=recap/2026, artists/travis, ...
// Content comes from the data, never the query string, so the endpoint can't be used to draw arbitrary text.
import { ImageResponse } from '@vercel/og';
import { loadData, describe } from './_lib/la-share.js';

const W = 1200, H = 630;
const LOGO = 'M56.5 0C25.2862 0 0 25.2862 0 56.5C0 87.7138 25.2862 113 56.5 113C87.7138 113 113 87.7138 113 56.5C113 25.2862 87.7138 0 56.5 0ZM88.9143 88.9143H67.4173L88.8018 67.5299V88.9143H88.9143ZM88.9143 64.3972L64.3972 88.9143H45.9203L88.9143 45.9203V64.3972ZM88.9143 42.7877L42.7877 88.9143H24.0857L88.8018 24.0857V42.7689H88.9143V42.7877Z';
const logoSrc = fill => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 113 113"><path d="${LOGO}" fill="${fill}"/></svg>`)}`;

let fonts = null;
async function getFonts() {
  if (fonts) return fonts;
  const get = w => fetch(`https://cdn.jsdelivr.net/fontsource/fonts/inter@latest/latin-${w}-normal.woff`).then(r => r.arrayBuffer());
  const [b, m] = await Promise.all([get(800), get(500)]);
  fonts = [{ name: 'Inter', data: b, weight: 800, style: 'normal' }, { name: 'Inter', data: m, weight: 500, style: 'normal' }];
  return fonts;
}

// Fetch photos ourselves (Wikimedia wants a User-Agent) and inline them; skip anything odd.
async function inline(url, width) {
  try {
    const u = new URL(url, 'https://www.davidmccrindle.com'); // site-relative photos (e.g. venue shots David uploaded)
    if (u.hostname === 'commons.wikimedia.org' && u.searchParams.has('width')) u.searchParams.set('width', String(width));
    const r = await fetch(u, { headers: { 'User-Agent': 'davidmccrindle.com share cards' }, signal: AbortSignal.timeout(4000) });
    const type = (r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !/^image\/(jpeg|png)$/.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 6e6) return null;
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch { return null; }
}

// Tiny hyperscript so this file needs no JSX build step
const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children: children.flat().filter(c => c != null && c !== false) } });
const img = (src, style) => ({ type: 'img', props: { src, style } });

function headSize(text, max, box) {
  // Rough fit: shrink long names so they stay on two lines inside the text column
  const len = String(text).length;
  return Math.max(54, Math.min(max, Math.floor((box * 1.9) / Math.max(len, 4))));
}

function card(c, photos) {
  const { bg, fg } = c.theme;
  const hasPhoto = photos.length > 0;
  const textW = hasPhoto ? (c.kind === 'recap' || c.kind === 'home' ? 600 : 640) : 1000;
  const stats = (c.stats || []).map(([n, label]) => h('div', { flexDirection: 'column', marginRight: 44 },
    h('div', { fontSize: 56, fontWeight: 800, lineHeight: 1 }, String(n)),
    h('div', { fontSize: 18, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase', marginTop: 6, opacity: 0.85 }, label)));

  const isYear = c.kind === 'recap';
  const headFs = isYear ? 176 : headSize(c.head, c.kind === 'home' ? 116 : 104, textW);

  const left = h('div', { flexDirection: 'column', width: textW, height: H, padding: '48px 0 48px 56px', flexShrink: 0 },
    h('div', { alignItems: 'center' },
      img(logoSrc(fg), { width: 52, height: 52 }),
      h('div', { marginLeft: 18, fontSize: 22, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase' }, c.brand || 'Live Archive')),
    h('div', { flexDirection: 'column', flexGrow: 1, justifyContent: 'center' },
      h('div', { fontSize: 24, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase', opacity: 0.9 }, c.kicker),
      h('div', { fontSize: headFs, fontWeight: 800, lineHeight: 0.92, letterSpacing: isYear ? -7 : -2, textTransform: 'uppercase', marginTop: 12, maxWidth: textW - 80 }, c.head),
      c.sub ? h('div', { fontSize: isYear ? 40 : 30, fontWeight: isYear ? 800 : 500, letterSpacing: isYear ? 6 : 0, textTransform: isYear ? 'uppercase' : 'none', marginTop: 12 }, c.sub) : null),
    stats.length ? h('div', {}, stats) : null);

  let right = null;
  if (photos.length > 1) {
    // Mosaic: three staggered columns of square tiles, like the recap opener
    const size = 160, gap = 12;
    const cols = [0, 1, 2].map(ci => h('div', { flexDirection: 'column', marginLeft: ci ? gap : 0, marginTop: ci === 1 ? 36 : 0 },
      photos.filter((_, i) => i % 3 === ci).map((p, k) => img(p, { width: size, height: size, objectFit: 'cover', marginTop: k ? gap : 0 }))));
    right = h('div', { flexGrow: 1, height: H, alignItems: 'center', justifyContent: 'center' }, cols);
  } else if (photos.length === 1) {
    // Hard-cut photo, full height on the right
    right = img(photos[0], { width: W - textW, height: H, objectFit: 'cover' });
  }

  return h('div', { width: W, height: H, background: bg, color: fg, fontFamily: 'Inter' }, left, right);
}

export default async function handler(req, res) {
  const path = String(req.query.p || '').slice(0, 200);
  try {
    const [data, f] = await Promise.all([loadData(), getFonts()]);
    const m = describe(data, path);
    const many = m.card.images.length > 1;
    const photos = (await Promise.all(m.card.images.slice(0, 6).map(u => inline(u, many ? 400 : 900)))).filter(Boolean);
    const out = new ImageResponse(card(m.card, many ? photos.slice(0, 6) : photos.slice(0, 1)), { width: W, height: H, fonts: f });
    const buf = Buffer.from(await out.arrayBuffer());
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).send(buf);
  } catch (e) {
    console.error('og', e);
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, '/img/portfolio/david-mccrindle.jpg');
  }
}

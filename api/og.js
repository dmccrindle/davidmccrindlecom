// Share-card images (1200×630) for Live Archive pages: /api/og?p=recap/2026, artists/travis, ...
// Content comes from the data, never the query string, so the endpoint can't be used to draw arbitrary text.
import { ImageResponse } from '@vercel/og';
import { loadData, describe } from './_lib/la-share.js';
import { logoSrc, getFonts, inline, h, img } from './_lib/og-kit.js';

const W = 1200, H = 630;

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

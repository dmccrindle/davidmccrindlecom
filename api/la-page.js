// Serves /live-archive/* deep links: the normal app page, with title, description
// and share-card tags for that exact page, so links unfurl with real context.
import { loadData, describe, SITE } from './_lib/la-share.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let shell = null;
async function getShell(req) {
  if (shell && Date.now() - shell.at < 5 * 60 * 1000) return shell.html;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  // Forward auth so preview deployments behind Vercel Authentication still work
  const headers = { cookie: req.headers.cookie || '' };
  const bypass = req.headers['x-vercel-protection-bypass'];
  if (bypass) headers['x-vercel-protection-bypass'] = bypass;
  const r = await fetch(`https://${host}/live-archive/index.html`, { headers });
  if (!r.ok) throw new Error(`shell ${r.status}`);
  const html = await r.text();
  // Only ever decorate the real app page (never a login or error page)
  if (!html.includes('id="la-panel-inner"')) throw new Error('shell is not the app page');
  shell = { at: Date.now(), html };
  return html;
}

function setMeta(html, m) {
  const url = SITE + m.path;
  const img = `${SITE}/api/og?p=${encodeURIComponent(m.path.replace(/^\/live-archive\/?/, ''))}`;
  const tags = {
    'name="description"': m.desc,
    'property="og:title"': m.title,
    'property="og:description"': m.desc,
    'property="og:image"': img,
    'property="og:url"': url,
  };
  for (const [attr, val] of Object.entries(tags)) {
    html = html.replace(new RegExp(`<meta ${attr} content="[^"]*">`), `<meta ${attr} content="${esc(val)}">`);
  }
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(m.title)}</title>`)
    .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${esc(url)}">`)
    .replace('<meta name="twitter:card" content="summary_large_image">', `<meta name="twitter:card" content="summary_large_image">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${esc(m.title)}">
  <meta property="og:site_name" content="David McCrindle">
  <meta name="twitter:title" content="${esc(m.title)}">
  <meta name="twitter:description" content="${esc(m.desc)}">
  <meta name="twitter:image" content="${esc(img)}">`);
}

export default async function handler(req, res) {
  const path = String(req.query.path || '').slice(0, 200);
  let html;
  try {
    html = await getShell(req);
  } catch {
    // Without the shell there is nothing to decorate: hand over to the static app page
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, '/live-archive/');
  }
  try {
    html = setMeta(html, describe(await loadData(), path));
  } catch (e) {
    console.error('la-page meta', e);
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
  res.status(200).send(html);
}

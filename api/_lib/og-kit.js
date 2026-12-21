// Shared pieces for the image endpoints (api/og.js share cards, api/story.js recap stories).

export const LOGO = 'M56.5 0C25.2862 0 0 25.2862 0 56.5C0 87.7138 25.2862 113 56.5 113C87.7138 113 113 87.7138 113 56.5C113 25.2862 87.7138 0 56.5 0ZM88.9143 88.9143H67.4173L88.8018 67.5299V88.9143H88.9143ZM88.9143 64.3972L64.3972 88.9143H45.9203L88.9143 45.9203V64.3972ZM88.9143 42.7877L42.7877 88.9143H24.0857L88.8018 24.0857V42.7689H88.9143V42.7877Z';
export const logoSrc = fill => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 113 113"><path d="${LOGO}" fill="${fill}"/></svg>`)}`;

let fonts = null;
export async function getFonts() {
  if (fonts) return fonts;
  const get = w => fetch(`https://cdn.jsdelivr.net/fontsource/fonts/inter@latest/latin-${w}-normal.woff`).then(r => r.arrayBuffer());
  const [b, m, l] = await Promise.all([get(800), get(500), get(300)]);
  fonts = [
    { name: 'Inter', data: b, weight: 800, style: 'normal' },
    { name: 'Inter', data: m, weight: 500, style: 'normal' },
    { name: 'Inter', data: l, weight: 300, style: 'normal' },
  ];
  return fonts;
}

// Fetch photos ourselves (Wikimedia wants a User-Agent) and inline them; skip anything odd.
export async function inline(url, width) {
  if (!url) return null;
  try {
    const u = new URL(url, 'https://www.davidmccrindle.com'); // site-relative photos (e.g. venue shots David uploaded)
    if (u.hostname === 'commons.wikimedia.org' && u.searchParams.has('width')) u.searchParams.set('width', String(width));
    const r = await fetch(u, { headers: { 'User-Agent': 'davidmccrindle.com share cards' }, signal: AbortSignal.timeout(4500) });
    const type = (r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !/^image\/(jpeg|png)$/.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 6e6) return null;
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch { return null; }
}

// Tiny hyperscript so these files need no JSX build step
export const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children: children.flat().filter(c => c != null && c !== false) } });
export const img = (src, style) => ({ type: 'img', props: { src, style } });

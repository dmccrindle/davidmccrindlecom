// Stable ids shared by the site and the CMS.
export function slugify(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// Favourites are keyed by date + headliner as written in the sheet, so they survive
// rows being added or reordered (show numbers shift; this doesn't).
export const showKey = s => `${s.date}|${slugify(s.artist)}`;

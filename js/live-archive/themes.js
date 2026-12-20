// Every pair is WCAG AA (4.5:1 or better). `photo` is the opacity of the
// multiplied artist photo: light backgrounds need a softer photo so dark text stays legible.
export const THEMES = [
  { name: 'electric', bg: '#1438ff', fg: '#ffd60a', photo: 1 },
  { name: 'orange',   bg: '#ff5a1f', fg: '#1c0700', photo: 0.55 },
  { name: 'forest',   bg: '#0b6b2a', fg: '#b6ff6b', photo: 1 },
  { name: 'pink',     bg: '#ff3d9a', fg: '#1f0012', photo: 0.55 },
  { name: 'violet',   bg: '#5b21d6', fg: '#f1ff5e', photo: 1 },
  { name: 'red',      bg: '#d7142a', fg: '#ffffff', photo: 1 },
  { name: 'teal',     bg: '#00b8a9', fg: '#00201d', photo: 0.5 },
  { name: 'yellow',   bg: '#ffd60a', fg: '#141400', photo: 0.5 },
  { name: 'sky',      bg: '#8ec5ff', fg: '#061a40', photo: 0.5 },
  { name: 'plum',     bg: '#3a0b52', fg: '#46f0ff', photo: 1 },
  { name: 'cream',    bg: '#f3ece0', fg: '#b3122a', photo: 0.45 },
  { name: 'lime',     bg: '#c6ff3d', fg: '#0b2a00', photo: 0.5 },
];

const OVERRIDES = {
  'black rebel motorcycle club': 'electric',
  'oasis': 'orange',
  'olivia rodrigo': 'forest',
};

// Per-artist theme picks from the Live Archive store (slug -> theme name).
const DB_THEMES = new Map();
const slug = s => String(s || '').toLowerCase().replace(/['’]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export function setThemeDb(db) {
  DB_THEMES.clear();
  Object.values(db.artists || {}).forEach(a => { if (a.theme) DB_THEMES.set(slug(a.name), a.theme); });
}

export function themeFor(name) {
  const picked = DB_THEMES.get(slug(name));
  if (picked) { const t = THEMES.find(x => x.name === picked); if (t) return t; }
  const key = String(name || '').toLowerCase().trim();
  if (OVERRIDES[key]) return THEMES.find(t => t.name === OVERRIDES[key]);
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return THEMES[(h >>> 0) % THEMES.length];
}

export function themeStyle(t) {
  return `--bg:${t.bg};--fg:${t.fg};--photo:${t.photo}`;
}

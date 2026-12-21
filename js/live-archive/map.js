let map = null;
let cluster = null;
let markers = [];
let currentSet = null;
let highlighted = null;
let handlers = {};
// Contiguous US: where most of the shows are
const US = [[25, -124], [49, -67]];

function pinIcon(n) {
  const s = n >= 50 ? 54 : n >= 20 ? 46 : n >= 10 ? 40 : n >= 3 ? 34 : 30;
  return L.divIcon({
    className: '',
    html: `<div class="la-pin" style="width:${s}px;height:${s}px">${n}</div>`,
    iconSize: [s, s],
    iconAnchor: [s / 2, s / 2],
  });
}

export function initMap(el, opts) {
  handlers = opts;
  map = L.map(el, {
    zoomControl: false,
    minZoom: 2,
    maxZoom: 16,
    worldCopyJump: true,
    zoomSnap: 0.25,
  });
  map.fitBounds(US, { animate: false });
  map.attributionControl.setPrefix(false);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    subdomains: 'abc',
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap',
  }).addTo(map);

  cluster = L.markerClusterGroup({
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: false,
    zoomToBoundsOnClick: false,
    maxClusterRadius: 44,
    iconCreateFunction: c => pinIcon(c.getChildCount()),
  });

  cluster.on('clusterclick', e => {
    const ms = e.layer.getAllChildMarkers();
    const keys = new Set(ms.map(m => m._key));
    if (keys.size === 1 || map.getZoom() >= map.getMaxZoom()) handlers.onVenue(ms[0]._key);
    else map.fitBounds(e.layer.getBounds().pad(0.3));
  });
  cluster.on('click', e => handlers.onVenue(e.layer._key));

  cluster.on('clustermouseover', e => {
    const ms = e.layer.getAllChildMarkers();
    const venues = [...new Set(ms.map(m => m._label))];
    const el = e.layer.getElement();
    if (el) handlers.onHover(el, venues.length === 1 ? venues[0] : `${venues.length} venues`, ms.length);
  });
  cluster.on('mouseover', e => {
    const el = e.layer.getElement();
    if (el) handlers.onHover(el, e.layer._label, 1);
  });
  cluster.on('clustermouseout mouseout', () => handlers.onHoverEnd());

  cluster.on('animationend', applyHighlight);
  map.on('zoomend moveend', applyHighlight);
  map.addLayer(cluster);
}

export function setShows(setId, shows) {
  if (setId === currentSet) return;
  currentSet = setId;
  cluster.clearLayers();
  markers = shows.filter(s => s.lat).map(s => {
    const m = L.marker([s.lat, s.lng], { icon: pinIcon(1), keyboard: false });
    m._key = s.vkey;
    m._label = s.venue;
    return m;
  });
  cluster.addLayers(markers);
}

export function refreshShows(shows) {
  const id = currentSet;
  currentSet = null;
  setShows(id, shows);
}

export function highlight(key) {
  highlighted = key;
  applyHighlight();
}

function applyHighlight() {
  document.querySelectorAll('#la-map .la-pin.hi').forEach(el => el.classList.remove('hi'));
  if (!highlighted) return;
  const seen = new Set();
  markers.forEach(m => {
    if (m._key !== highlighted) return;
    const parent = cluster.getVisibleParent(m);
    if (!parent || seen.has(parent)) return;
    seen.add(parent);
    parent.getElement()?.querySelector('.la-pin')?.classList.add('hi');
  });
}

export function focusWorld() {
  map.flyToBounds(US, { duration: 1.1, padding: [20, 20] });
}

// One venue, as close as the map goes
export function focusMax(lat, lng) {
  if (!lat) return;
  map.flyTo([lat, lng], map.getMaxZoom(), { duration: 1.2 });
}

export function focusPoint(lat, lng, zoom) {
  if (!lat) return;
  map.flyTo([lat, lng], zoom, { duration: 1.1 });
}

export function focusShows(shows) {
  const pts = shows.filter(s => s.lat).map(s => [s.lat, s.lng]);
  if (!pts.length) return;
  if (pts.length === 1) return focusPoint(pts[0][0], pts[0][1], 12);
  map.flyToBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 12, duration: 1.1 });
}

export function resize() {
  map?.invalidateSize({ pan: false });
}

// Resize after the container moved/changed size, keeping whatever was under
// screen point `pt` in the same place. Origins are the container's top-left before and after.
export function resizeAnchored(pt, oldOrigin, newOrigin) {
  if (!map) return;
  const ll = map.containerPointToLatLng([pt.x - oldOrigin.x, pt.y - oldOrigin.y]);
  map.invalidateSize({ pan: false, animate: false });
  const cur = map.latLngToContainerPoint(ll);
  map.panBy([cur.x - (pt.x - newOrigin.x), cur.y - (pt.y - newOrigin.y)], { animate: false });
}

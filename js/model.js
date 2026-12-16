/* ═══════════════════════════════════════════════════════════════
   Modelo de datos: categorías, estados, normalización y filtros
═══════════════════════════════════════════════════════════════ */

export const SCHEMA_VERSION = 2;

export const CATEGORIES = [
  { id: 'restaurantes',    label: 'Restaurantes',      icon: 'utensils',       color: '#E08A6D' },
  { id: 'cafeterias',      label: 'Cafeterías',        icon: 'coffee',         color: '#C9A47E' },
  { id: 'bares',           label: 'Bares',             icon: 'wine',           color: '#B996C8' },
  { id: 'postres',         label: 'Postres',           icon: 'ice-cream-cone', color: '#E6A3B9' },
  { id: 'actividades',     label: 'Actividades',       icon: 'ticket',         color: '#82A8F0' },
  { id: 'turisticos',      label: 'Lugares turísticos',icon: 'landmark',       color: '#E2BC62' },
  { id: 'naturaleza',      label: 'Naturaleza',        icon: 'trees',          color: '#86BC8C' },
  { id: 'compras',         label: 'Compras',           icon: 'shopping-bag',   color: '#6FC3C0' },
  { id: 'recomendaciones', label: 'Recomendaciones',   icon: 'sparkles',       color: '#A9A6F2' },
  { id: 'otro',            label: 'Otro',              icon: 'map-pin',        color: '#9BA1AA' },
];

/** Colecciones inteligentes: se calculan a partir del estado, no se guardan. */
export const SMART_COLLECTIONS = [
  { id: 'favoritos',  label: 'Lugares favoritos',      icon: 'heart', test: p => p.favorite },
  { id: 'pendientes', label: 'Pendientes por visitar', icon: 'clock', test: p => p.status === 'por_visitar' },
];

export const STATUSES = [
  { id: 'por_visitar',   label: 'Por visitar',   icon: 'clock' },
  { id: 'visitado',      label: 'Visitado',      icon: 'circle-check' },
  { id: 'recomendado',   label: 'Recomendado',   icon: 'sparkles' },
  { id: 'quiero_volver', label: 'Quiero volver', icon: 'repeat' },
];

const CAT_BY_ID = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));
const STATUS_BY_ID = Object.fromEntries(STATUSES.map(s => [s.id, s]));

export const category = id => CAT_BY_ID[id] || CAT_BY_ID.otro;
export const status = id => STATUS_BY_ID[id] || STATUS_BY_ID.visitado;

/* Tipos de la versión 1 (solo comida) → categoría nueva.
   El campo original `type` se conserva y se muestra como subtipo. */
const LEGACY_TYPE = {
  tacos: 'restaurantes', desayunos: 'restaurantes', hamburguesa: 'restaurantes',
  tortas: 'restaurantes', mariscos: 'restaurantes',
  postres: 'postres', bebidas: 'cafeterias', otro: 'otro',
};
export const LEGACY_LABEL = {
  tacos: 'Tacos', desayunos: 'Desayunos', hamburguesa: 'Hamburguesas', tortas: 'Tortas',
  mariscos: 'Mariscos', postres: 'Postres', bebidas: 'Bebidas',
};

/**
 * Lleva cualquier registro (v1, importado o nuevo) al esquema actual
 * sin borrar campos existentes. Es idempotente.
 */
export function normalizePlace(raw) {
  const p = { ...raw };
  p.lat = Number(p.lat);
  p.lng = Number(p.lng);
  p.name = String(p.name || 'Sin nombre');
  if (!p.category || !CAT_BY_ID[p.category]) p.category = LEGACY_TYPE[p.type] || 'otro';
  if (!p.status || !STATUS_BY_ID[p.status]) {
    // En v1 sólo se guardaban lugares conocidos: con calificación → visitado.
    p.status = (p.rating || 0) > 0 ? 'visitado' : 'recomendado';
  }
  p.favorite = Boolean(p.favorite || (Array.isArray(p.tags) && p.tags.some(t => /^favorit/i.test(t))));
  p.rating = Math.max(0, Math.min(5, parseInt(p.rating, 10) || 0));
  p.tags = Array.isArray(p.tags) ? p.tags.filter(Boolean).map(String) : [];
  for (const k of ['description', 'notes', 'address', 'city', 'schedule', 'price', 'url', 'photo', 'thumb']) {
    if (p[k] == null) p[k] = '';
  }
  p.createdAt = Number(p.createdAt) || Date.now();
  p.updatedAt = Number(p.updatedAt) || p.createdAt;
  p.schemaVersion = SCHEMA_VERSION;
  return p;
}

export function subtitle(p) {
  const parts = [category(p.category).label];
  if (LEGACY_LABEL[p.type] && LEGACY_LABEL[p.type] !== category(p.category).label) parts.push(LEGACY_LABEL[p.type]);
  return parts.join(' · ');
}

/* ── Búsqueda y filtros ─────────────────────────────────────── */

const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function searchText(p) {
  return fold([
    p.name, p.address, p.city, category(p.category).label, LEGACY_LABEL[p.type],
    status(p.status).label, p.description, p.notes, (p.tags || []).join(' '),
  ].join(' '));
}

export const emptyFilters = () => ({ q: '', categories: new Set(), statuses: new Set(), favorite: false, minRating: 0 });

export function activeFilterCount(f) {
  return f.categories.size + f.statuses.size + (f.favorite ? 1 : 0) + (f.minRating ? 1 : 0);
}

export function applyFilters(list, f) {
  const terms = fold(f.q).split(/\s+/).filter(Boolean);
  return list.filter(p => {
    if (f.categories.size && !f.categories.has(p.category)) return false;
    if (f.statuses.size && !f.statuses.has(p.status)) return false;
    if (f.favorite && !p.favorite) return false;
    if (f.minRating && (p.rating || 0) < f.minRating) return false;
    if (terms.length) {
      const hay = searchText(p);
      if (!terms.every(t => hay.includes(t))) return false;
    }
    return true;
  });
}

export function distanceKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function sortPlaces(list, order, origin) {
  const arr = [...list];
  if (order === 'rating') arr.sort((a, b) => (b.rating - a.rating) || (b.updatedAt - a.updatedAt));
  else if (order === 'name') arr.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  else if (order === 'distance' && origin) arr.sort((a, b) => distanceKm(origin, a) - distanceKm(origin, b));
  else arr.sort((a, b) => b.createdAt - a.createdAt);
  return arr;
}

export function stats(list) {
  const byCat = {};
  for (const p of list) byCat[p.category] = (byCat[p.category] || 0) + 1;
  const top = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
  return {
    total: list.length,
    visited: list.filter(p => p.status === 'visitado' || p.status === 'quiero_volver').length,
    pending: list.filter(p => p.status === 'por_visitar').length,
    favorites: list.filter(p => p.favorite).length,
    topCategory: top ? category(top[0]) : null,
    topCount: top ? top[1] : 0,
    byCat,
  };
}

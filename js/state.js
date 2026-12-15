/* ═══════════════════════════════════════════════════════════════
   Estado de la app y acciones sobre los lugares.
   Toda escritura pasa por aquí: persiste, registra actividad y
   notifica a la interfaz.
═══════════════════════════════════════════════════════════════ */

import { db } from './store.js';
import { normalizePlace, emptyFilters, status as statusOf } from './model.js';

const listeners = new Set();

export const state = {
  places: [],
  activity: [],
  filters: emptyFilters(),
  selectedId: null,
  userPos: null,        // sólo en memoria, nunca se guarda
  loaded: false,
};

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emit(reason, payload) { for (const fn of listeners) fn(reason, payload); }

export const byId = id => state.places.find(p => p.id === id);

export async function loadAll() {
  state.places = await db.allPlaces();
  state.activity = await db.recentActivity(60);
  state.loaded = true;
  emit('load');
}

async function log(action, p, extra = {}) {
  const entry = { action, placeId: p.id, name: p.name, category: p.category, ...extra };
  try {
    await db.logActivity(entry);
    state.activity.unshift({ ...entry, at: Date.now() });
    state.activity.length = Math.min(state.activity.length, 60);
  } catch (e) { console.warn('activity', e); }
}

export async function savePlace(data, { silent = false } = {}) {
  const prev = data.id ? byId(data.id) : null;
  const place = normalizePlace({ ...(prev || {}), ...data, updatedAt: Date.now(), createdAt: prev?.createdAt || data.createdAt || Date.now() });
  await db.putPlace(place);
  const idx = state.places.findIndex(p => p.id === place.id);
  if (idx >= 0) state.places[idx] = place; else state.places.push(place);
  if (!silent) await log(prev ? 'edit' : 'add', place);
  emit('places', { id: place.id, created: !prev });
  return place;
}

export async function deletePlace(id) {
  const p = byId(id);
  if (!p) return null;
  await db.deletePlace(id);
  state.places = state.places.filter(x => x.id !== id);
  if (state.selectedId === id) state.selectedId = null;
  await log('delete', p);
  emit('places', { id, deleted: true });
  return p;
}

/** Restaura un lugar borrado (deshacer). */
export async function restorePlace(p) {
  await db.putPlace(p);
  state.places.push(p);
  await log('restore', p);
  emit('places', { id: p.id });
}

export async function toggleFavorite(id) {
  const p = byId(id);
  if (!p) return;
  const updated = { ...p, favorite: !p.favorite, updatedAt: Date.now() };
  await db.putPlace(updated);
  state.places[state.places.indexOf(p)] = updated;
  await log(updated.favorite ? 'favorite' : 'unfavorite', updated);
  emit('places', { id });
  return updated;
}

export async function setStatus(id, status) {
  const p = byId(id);
  if (!p || p.status === status) return p;
  const updated = { ...p, status, updatedAt: Date.now() };
  await db.putPlace(updated);
  state.places[state.places.indexOf(p)] = updated;
  await log('status', updated, { status, statusLabel: statusOf(status).label });
  emit('places', { id });
  return updated;
}

/** Actualiza campos sin registrar actividad (miniaturas, direcciones). */
export async function patchPlace(id, patch) {
  const p = byId(id);
  if (!p) return;
  const updated = { ...p, ...patch };
  await db.putPlace(updated);
  state.places[state.places.indexOf(p)] = updated;
  emit('places', { id, quiet: true });
  return updated;
}

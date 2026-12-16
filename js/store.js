/* ═══════════════════════════════════════════════════════════════
   Persistencia local (IndexedDB) — misma base "misLugares" de v1.
   v1 → v2: añade el almacén "activity" y migra cada lugar al nuevo
   esquema conservando todos sus campos originales.
═══════════════════════════════════════════════════════════════ */

import { normalizePlace } from './model.js';

const DB_NAME = 'misLugares';
const DB_VERSION = 2;
const PLACES = 'places';
const ACTIVITY = 'activity';
const ACTIVITY_LIMIT = 200;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains(PLACES)) db.createObjectStore(PLACES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(ACTIVITY)) {
        const s = db.createObjectStore(ACTIVITY, { keyPath: 'seq', autoIncrement: true });
        s.createIndex('at', 'at');
      }
      if (e.oldVersion < 2) {
        // Migración en sitio: cada registro conserva sus datos y gana los nuevos campos.
        const store = tx.objectStore(PLACES);
        store.openCursor().onsuccess = ev => {
          const cur = ev.target.result;
          if (!cur) return;
          cur.update(normalizePlace(cur.value));
          cur.continue();
        };
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('La base de datos está abierta en otra pestaña con una versión anterior. Ciérrala y recarga.'));
  });
  return dbPromise;
}

function run(storeName, mode, fn) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const result = fn(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacción cancelada'));
  }));
}

export const db = {
  async allPlaces() {
    const rows = await run(PLACES, 'readonly', s => s.getAll());
    return rows.map(normalizePlace);
  },
  putPlace: place => run(PLACES, 'readwrite', s => { s.put(place); }),
  deletePlace: id => run(PLACES, 'readwrite', s => { s.delete(id); }),
  clearPlaces: () => run(PLACES, 'readwrite', s => { s.clear(); }),

  async logActivity(entry) {
    await run(ACTIVITY, 'readwrite', s => { s.add({ ...entry, at: Date.now() }); });
    // Mantener el historial acotado
    const count = await run(ACTIVITY, 'readonly', s => s.count());
    if (count > ACTIVITY_LIMIT) {
      await run(ACTIVITY, 'readwrite', s => {
        let toDelete = count - ACTIVITY_LIMIT;
        s.openCursor().onsuccess = ev => {
          const cur = ev.target.result;
          if (!cur || toDelete-- <= 0) return;
          cur.delete();
          cur.continue();
        };
      });
    }
  },
  async recentActivity(limit = 30) {
    const rows = await run(ACTIVITY, 'readonly', s => s.getAll());
    return rows.sort((a, b) => b.at - a.at).slice(0, limit);
  },
};

/* ── Preferencias (no incluyen coordenadas personales) ─────── */
const PREFS_KEY = 'pp.prefs';
const DEFAULT_PREFS = {
  sidebarCollapsed: false,
  buildings3d: true,
  terrain: true,
  autoTilt: true,
  globe: true,
  baseLayer: 'map',          // 'map' | 'satellite'
  startAtLocation: false,    // si es true se pide la ubicación al abrir
  sort: 'newest',
  explorePanelOpen: true,
};

export const prefs = {
  ...DEFAULT_PREFS,
  ...(() => { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; } })(),
};

export function savePrefs(patch) {
  Object.assign(prefs, patch);
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* modo privado */ }
}

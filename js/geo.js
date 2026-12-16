/* ═══════════════════════════════════════════════════════════════
   Geocodificación (Photon / OpenStreetMap) y geolocalización
═══════════════════════════════════════════════════════════════ */

import { CONFIG } from './config.js';

let lastController = null;

function formatFeature(f) {
  const p = f.properties || {};
  const street = [p.street, p.housenumber].filter(Boolean).join(' ');
  const name = p.name || street || p.city || 'Ubicación';
  const city = p.city || p.town || p.village || p.county || '';
  const addressParts = [street && street !== name ? street : '', p.district || p.locality || '', city, p.state, p.country];
  const address = [...new Set(addressParts.filter(Boolean))].join(', ');
  const [lng, lat] = f.geometry.coordinates;
  return { name, address, city, lat, lng, kind: p.osm_value || p.type || '' };
}

/** Busca lugares o direcciones. Cancela la búsqueda anterior. */
export async function geocode(query, near) {
  if (lastController) lastController.abort();
  lastController = new AbortController();
  const params = new URLSearchParams({ q: query, limit: '6' });
  if (near) { params.set('lat', near.lat.toFixed(4)); params.set('lon', near.lng.toFixed(4)); }
  const res = await fetch(`${CONFIG.geocoder}/api/?${params}`, { signal: lastController.signal });
  if (!res.ok) throw new Error(`Geocodificador respondió ${res.status}`);
  const data = await res.json();
  return (data.features || []).map(formatFeature);
}

/** Dirección aproximada para unas coordenadas. Devuelve null si falla. */
export async function reverseGeocode(lat, lng) {
  try {
    const res = await fetch(`${CONFIG.geocoder}/reverse?lat=${lat}&lon=${lng}&limit=1`);
    if (!res.ok) return null;
    const data = await res.json();
    const f = data.features && data.features[0];
    return f ? formatFeature(f) : null;
  } catch { return null; }
}

/**
 * Pide la ubicación una sola vez (sin seguimiento continuo).
 * La posición sólo vive en memoria: nunca se guarda.
 */
export function locateOnce() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(Object.assign(new Error('Tu navegador no permite obtener la ubicación.'), { code: 'unsupported' }));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      err => {
        const msg = err.code === 1
          ? 'Permiso de ubicación denegado. Puedes activarlo en los ajustes del navegador o buscar una dirección.'
          : err.code === 3 ? 'La ubicación tardó demasiado. Inténtalo de nuevo.'
          : 'No se pudo obtener tu ubicación.';
        reject(Object.assign(new Error(msg), { code: err.code === 1 ? 'denied' : 'unavailable' }));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  });
}

export async function locationPermission() {
  try {
    const s = await navigator.permissions.query({ name: 'geolocation' });
    return s.state; // 'granted' | 'prompt' | 'denied'
  } catch { return 'unknown'; }
}

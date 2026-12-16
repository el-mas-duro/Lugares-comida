/* ═══════════════════════════════════════════════════════════════
   Service Worker — Personal Places
   · App shell: cache-first con actualización en segundo plano.
   · Teselas y relieve: red primero, caché como respaldo offline.
   · Búsquedas (geocodificación): siempre red, nunca se guardan.
═══════════════════════════════════════════════════════════════ */

const VERSION = 'pp-v4';
const SHELL_CACHE = `${VERSION}-shell`;
const TILE_CACHE = `${VERSION}-tiles`;
const TILE_LIMIT = 600;

const SHELL = [
  './', './index.html', './style.css', './manifest.json', './icon-192.png', './icon-512.png',
  './js/app.js', './js/config.js', './js/editor.js', './js/explore.js', './js/geo.js', './js/icons.js',
  './js/mapstyle.js', './js/mapview.js', './js/model.js', './js/state.js', './js/store.js', './js/ui.js',
  'https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl.js',
  'https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl.css',
];

const TILE_HOSTS = ['tiles.openfreemap.org', 'elevation-tiles-prod.s3.amazonaws.com', 's3.amazonaws.com', 'server.arcgisonline.com', 'api.maptiler.com'];
const NEVER_CACHE = ['photon.komoot.io', 'nominatim.openstreetmap.org'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => !k.startsWith(VERSION)).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (NEVER_CACHE.includes(url.hostname)) return;

  if (TILE_HOSTS.includes(url.hostname)) {
    event.respondWith(
      fetch(req).then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(TILE_CACHE).then(c => c.put(req, copy)).then(() => trimCache(TILE_CACHE, TILE_LIMIT));
        }
        return res;
      }).catch(() => caches.match(req)),
    );
    return;
  }

  // App shell y librerías: responder desde caché y refrescar en segundo plano
  event.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req).then(res => {
        if (res && res.ok && res.type !== 'opaque') {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    }),
  );
});

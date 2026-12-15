/* ═══════════════════════════════════════════════════════════════
   Personal Places — configuración pública
   ───────────────────────────────────────────────────────────────
   Esta app es 100 % estática (GitHub Pages), así que todo lo que
   aparece aquí es visible en el navegador. NO pongas aquí claves
   secretas. Los proveedores usados por defecto no necesitan clave.

   Si quieres usar un proveedor con token público (p. ej. MapTiler),
   restringe el token a tu dominio en el panel del proveedor.
   Ver README.md → "Configuración de mapas".
═══════════════════════════════════════════════════════════════ */

export const CONFIG = {
  // Centro inicial si no hay lugares guardados (CDMX)
  defaultCenter: [-99.1332, 19.4326],
  defaultZoom: 12,

  // Teselas vectoriales (esquema OpenMapTiles) — OpenFreeMap, sin clave.
  vectorTiles: 'https://tiles.openfreemap.org/planet',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',

  // Modelo de elevación para relieve 3D (AWS Terrain Tiles, Terrarium).
  terrainTiles: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',

  // Imágenes satelitales. Opcional: pon un token público de MapTiler
  // para usar su capa satelital; si está vacío se usa Esri World Imagery.
  maptilerKey: '',

  // Geocodificación (búsqueda de direcciones) — Photon (OSM), sin clave.
  geocoder: 'https://photon.komoot.io',
};

export function satelliteSource() {
  if (CONFIG.maptilerKey) {
    return {
      type: 'raster',
      tiles: [`https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${CONFIG.maptilerKey}`],
      tileSize: 512,
      maxzoom: 20,
      attribution: '© MapTiler © OpenStreetMap contributors',
    };
  }
  return {
    type: 'raster',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256,
    maxzoom: 19,
    attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics',
  };
}

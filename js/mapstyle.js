/* ═══════════════════════════════════════════════════════════════
   Estilo cartográfico propio: oscuro, minimalista, con edificios 3D.
   Esquema OpenMapTiles (OpenFreeMap). Un único estilo contiene las
   capas vectoriales y la satelital: cambiar de base sólo alterna la
   visibilidad, sin recargar el mapa ni los pines.
═══════════════════════════════════════════════════════════════ */

import { CONFIG, satelliteSource } from './config.js';

const C = {
  land: '#111214',
  water: '#0a0d12',
  waterLine: '#10151c',
  park: '#131915',
  wood: '#121814',
  sand: '#16150f',
  roadMinor: '#1c1e22',
  roadMid: '#25272c',
  roadMajor: '#2e3036',
  roadHwy: '#3a3934',
  rail: '#1f2125',
  building: '#18191c',
  label: '#8e929a',
  labelDim: '#686c74',
  halo: '#0c0d0f',
};

const FONT = ['Noto Sans Regular'];
const FONT_BOLD = ['Noto Sans Bold'];

const lineWidth = (base, stops) => ['interpolate', ['exponential', 1.6], ['zoom'], ...stops.flatMap(([z, w]) => [z, w * base])];

export const VECTOR_FILL_LAYERS = ['background', 'landcover-wood', 'landcover-grass', 'park', 'water', 'waterway', 'aeroway'];
export const ROAD_LAYERS = ['road-minor', 'road-mid', 'road-major', 'road-highway', 'rail', 'path'];
export const SATELLITE_LAYER = 'satellite';
export const BUILDINGS_2D = 'buildings-2d';
export const BUILDINGS_3D = 'buildings-3d';
export const HILLSHADE = 'hillshade';

export function buildStyle({ baseLayer = 'map', globe = true, buildings3d = true, terrain = true } = {}) {
  const sat = baseLayer === 'satellite';
  const vis = on => ({ visibility: on ? 'visible' : 'none' });

  return {
    version: 8,
    name: 'Personal Places Dark',
    glyphs: CONFIG.glyphs,
    projection: { type: globe ? 'globe' : 'mercator' },
    ...(terrain ? { terrain: { source: 'dem-terrain', exaggeration: 1.25 } } : {}),
    sky: {
      'sky-color': '#0b0c0f',
      'horizon-color': '#1a1c21',
      'fog-color': '#111214',
      'sky-horizon-blend': 0.7,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.35,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 6, 0.5, 9, 0],
    },
    light: { anchor: 'viewport', color: '#ffffff', intensity: 0.32, position: [1.4, 200, 35] },
    sources: {
      omt: { type: 'vector', url: CONFIG.vectorTiles },
      satellite: satelliteSource(),
      'dem-terrain': {
        // maxzoom ≤ maxzoom de las teselas vectoriales (14) para que los edificios
        // sobreescalados puedan calcular su elevación sobre el terreno.
        type: 'raster-dem', tiles: [CONFIG.terrainTiles], encoding: 'terrarium',
        tileSize: 256, maxzoom: 14, attribution: 'Relieve: Mapzen / AWS Terrain Tiles',
      },
      'dem-hillshade': {
        type: 'raster-dem', tiles: [CONFIG.terrainTiles], encoding: 'terrarium', tileSize: 256, maxzoom: 15,
      },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': C.land }, layout: vis(!sat) },
      { id: SATELLITE_LAYER, type: 'raster', source: 'satellite', layout: vis(sat),
        paint: { 'raster-saturation': -0.25, 'raster-brightness-max': 0.82, 'raster-contrast': 0.05, 'raster-fade-duration': 200 } },

      { id: 'landcover-wood', type: 'fill', source: 'omt', 'source-layer': 'landcover', layout: vis(!sat),
        filter: ['==', ['get', 'class'], 'wood'], paint: { 'fill-color': C.wood, 'fill-opacity': 0.9 } },
      { id: 'landcover-grass', type: 'fill', source: 'omt', 'source-layer': 'landcover', layout: vis(!sat),
        filter: ['in', ['get', 'class'], ['literal', ['grass', 'farmland', 'wetland']]], paint: { 'fill-color': C.park, 'fill-opacity': 0.7 } },
      { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', layout: vis(!sat),
        paint: { 'fill-color': C.park, 'fill-opacity': 0.95 } },

      { id: HILLSHADE, type: 'hillshade', source: 'dem-hillshade', maxzoom: 15, layout: vis(terrain && !sat),
        paint: { 'hillshade-exaggeration': 0.22, 'hillshade-shadow-color': '#000000', 'hillshade-highlight-color': '#2b2d33', 'hillshade-accent-color': '#000000' } },

      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', layout: vis(!sat),
        paint: { 'fill-color': C.water } },
      { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', layout: vis(!sat),
        paint: { 'line-color': C.waterLine, 'line-width': lineWidth(1, [[8, 0.5], [16, 3]]) } },
      { id: 'aeroway', type: 'fill', source: 'omt', 'source-layer': 'aeroway', minzoom: 11, layout: vis(!sat),
        filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#16171a' } },

      { id: 'path', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 15, layout: vis(!sat),
        filter: ['in', ['get', 'class'], ['literal', ['path', 'track']]],
        paint: { 'line-color': C.roadMinor, 'line-width': 1, 'line-dasharray': [2, 2] } },
      { id: 'road-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 12,
        filter: ['in', ['get', 'class'], ['literal', ['minor', 'service']]],
        layout: { 'line-cap': 'round', 'line-join': 'round', ...vis(true) },
        paint: { 'line-color': sat ? 'rgba(255,255,255,0.12)' : C.roadMinor, 'line-width': lineWidth(1, [[12, 0.5], [15, 2.5], [18, 12]]) } },
      { id: 'road-mid', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 9,
        filter: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary']]],
        layout: { 'line-cap': 'round', 'line-join': 'round', ...vis(true) },
        paint: { 'line-color': sat ? 'rgba(255,255,255,0.18)' : C.roadMid, 'line-width': lineWidth(1, [[9, 0.5], [14, 3], [18, 18]]) } },
      { id: 'road-major', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 6,
        filter: ['in', ['get', 'class'], ['literal', ['primary', 'trunk']]],
        layout: { 'line-cap': 'round', 'line-join': 'round', ...vis(true) },
        paint: { 'line-color': sat ? 'rgba(255,255,255,0.22)' : C.roadMajor, 'line-width': lineWidth(1, [[6, 0.4], [12, 2.2], [18, 22]]) } },
      { id: 'road-highway', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 5,
        filter: ['==', ['get', 'class'], 'motorway'],
        layout: { 'line-cap': 'round', 'line-join': 'round', ...vis(true) },
        paint: { 'line-color': sat ? 'rgba(255,214,170,0.28)' : C.roadHwy, 'line-width': lineWidth(1, [[5, 0.5], [12, 2.6], [18, 24]]) } },
      { id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 12, layout: vis(!sat),
        filter: ['==', ['get', 'class'], 'rail'], paint: { 'line-color': C.rail, 'line-width': 1, 'line-dasharray': [3, 3] } },

      { id: 'boundary-country', type: 'line', source: 'omt', 'source-layer': 'boundary', maxzoom: 9,
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': '#2a2c31', 'line-width': 0.8 } },

      { id: BUILDINGS_2D, type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 13.5,
        paint: { 'fill-color': C.building, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.5, sat ? 0 : 1] }, layout: vis(!buildings3d && !sat) },
      { id: BUILDINGS_3D, type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 14, layout: vis(buildings3d),
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': sat
            ? '#d9d6cf'
            : ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 0], 0, '#1b1c20', 40, '#24262b', 150, '#2e3036'],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15.2, ['coalesce', ['get', 'render_height'], 0]],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': sat ? 0.55 : 0.94,
          'fill-extrusion-vertical-gradient': true,
        } },

      { id: 'water-name', type: 'symbol', source: 'omt', 'source-layer': 'water_name', minzoom: 3,
        layout: { 'text-field': ['coalesce', ['get', 'name:es'], ['get', 'name']], 'text-font': ['Noto Sans Italic'], 'text-size': 11, 'text-letter-spacing': 0.1 },
        paint: { 'text-color': '#3f4b58', 'text-halo-color': C.halo, 'text-halo-width': 1 } },
      { id: 'road-name', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 15,
        filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk', 'minor']]],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 10.5, 'text-max-angle': 30, 'symbol-spacing': 420 },
        paint: { 'text-color': C.labelDim, 'text-halo-color': C.halo, 'text-halo-width': 1.2 } },
      { id: 'place-minor', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 11, maxzoom: 16,
        filter: ['in', ['get', 'class'], ['literal', ['suburb', 'neighbourhood', 'quarter']]],
        layout: { 'text-field': ['coalesce', ['get', 'name:es'], ['get', 'name']], 'text-font': FONT, 'text-size': 11, 'text-transform': 'uppercase', 'text-letter-spacing': 0.12, 'text-max-width': 8 },
        paint: { 'text-color': C.labelDim, 'text-halo-color': C.halo, 'text-halo-width': 1.2 } },
      { id: 'place-city', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 4, maxzoom: 14,
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
        layout: { 'text-field': ['coalesce', ['get', 'name:es'], ['get', 'name']], 'text-font': FONT_BOLD,
          'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11, 10, 15] },
        paint: { 'text-color': C.label, 'text-halo-color': C.halo, 'text-halo-width': 1.4 } },
      { id: 'place-country', type: 'symbol', source: 'omt', 'source-layer': 'place', maxzoom: 7,
        filter: ['==', ['get', 'class'], 'country'],
        layout: { 'text-field': ['coalesce', ['get', 'name:es'], ['get', 'name']], 'text-font': FONT_BOLD, 'text-size': 12, 'text-transform': 'uppercase', 'text-letter-spacing': 0.18 },
        paint: { 'text-color': '#6f737b', 'text-halo-color': C.halo, 'text-halo-width': 1.2 } },
    ],
  };
}

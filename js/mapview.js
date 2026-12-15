/* ═══════════════════════════════════════════════════════════════
   MapView — una sola instancia de MapLibre compartida por el
   dashboard (vista previa) y el modo exploración (pantalla completa).
═══════════════════════════════════════════════════════════════ */

import { buildStyle } from './mapstyle.js';
import { category } from './model.js';
import { icon } from './icons.js';
import { CONFIG } from './config.js';
import { prefs } from './store.js';

const ml = window.maplibregl;
const SRC = 'places';

const AUTO_TILT = { from: 13, to: 16.5, max: 62 };

export class MapView {
  constructor(container, handlers = {}) {
    this.container = container;
    this.h = handlers;           // { onSelect(id), onMapClick(lngLat), onError(msg), onCamera() }
    this.markers = new Map();    // id → { marker, el, place }
    this.places = new Map();     // id → place (visibles)
    this.selectedId = null;
    this.userMarker = null;
    this.ghost = null;
    this.manualPitch = false;
    this.ready = false;
    this._readyCbs = [];
    this._errorShown = false;
  }

  init(center, zoom) {
    try {
      this.map = new ml.Map({
        container: this.container,
        style: buildStyle(prefs),
        center, zoom,
        pitch: 0, bearing: 0,
        maxPitch: 78,
        attributionControl: { compact: true },
        cooperativeGestures: false,
        fadeDuration: 180,
        canvasContextAttributes: { antialias: true },
      });
    } catch (err) {
      this.h.onError?.('Tu dispositivo no soporta WebGL, necesario para el mapa 3D.', true);
      return false;
    }
    const map = this.map;

    map.on('load', () => {
      this._addPlaceLayers();
      this.ready = true;
      this._readyCbs.splice(0).forEach(cb => cb());
    });

    map.on('error', e => {
      const id = e.sourceId || e.source?.id || '';
      console.warn('[map]', id, e.error?.message || e.error);
      if (!this._errorShown && (id === 'omt' || /style|Failed to fetch|NetworkError/i.test(String(e.error?.message)))) {
        this._errorShown = true;
        this.h.onError?.('No se pudieron cargar algunas teselas del mapa. Revisa tu conexión; tus lugares siguen guardados.');
      }
    });

    // Pines: sincronizar marcadores DOM con los puntos no agrupados visibles
    const sync = () => this._syncMarkers();
    map.on('moveend', sync);
    map.on('sourcedata', e => { if (e.sourceId === SRC && e.isSourceLoaded) sync(); });

    map.on('click', e => {
      const t = e.originalEvent.target;
      if (t.closest('.pin, .ghost-pin, .user-dot')) return;
      const cluster = map.queryRenderedFeatures(e.point, { layers: ['clusters'] })[0];
      if (cluster) return this._expandCluster(cluster);
      this.h.onMapClick?.(e.lngLat);
    });
    map.on('mouseenter', 'clusters', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'clusters', () => { map.getCanvas().style.cursor = ''; });

    // Inclinación automática al acercarse (respeta la inclinación manual)
    map.on('pitchstart', e => { if (e.originalEvent && !this._autoPitching) this.manualPitch = true; });
    map.on('zoom', e => this._autoTilt(e));
    map.on('move', () => this.h.onCamera?.());
    return true;
  }

  whenReady(cb) { this.ready ? cb() : this._readyCbs.push(cb); }

  resize() { this.map?.resize(); }

  /* ── Estilo, capas y preferencias ───────────────────────── */

  _addPlaceLayers() {
    const map = this.map;
    if (!map.getSource(SRC)) {
      map.addSource(SRC, {
        type: 'geojson', data: { type: 'FeatureCollection', features: [] },
        cluster: true, clusterRadius: 48, clusterMaxZoom: 13,
      });
    }
    if (!map.getLayer('clusters')) {
      map.addLayer({
        id: 'clusters', type: 'circle', source: SRC, filter: ['has', 'point_count'],
        paint: {
          'circle-color': 'rgba(24,25,29,0.92)',
          'circle-radius': ['step', ['get', 'point_count'], 16, 10, 20, 50, 26],
          'circle-stroke-width': 1,
          'circle-stroke-color': 'rgba(255,255,255,0.22)',
          'circle-pitch-alignment': 'viewport',
        },
      });
      map.addLayer({
        id: 'cluster-count', type: 'symbol', source: SRC, filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-allow-overlap': true },
        paint: { 'text-color': '#ECECEE' },
      });
    }
  }

  /**
   * Aplica las preferencias (base, 3D, relieve, globo) sin recargar el estilo:
   * sólo cambian visibilidad y pintura de las capas existentes, así que los
   * pines, la cámara y las teselas en caché se conservan.
   */
  applyPrefs() {
    const map = this.map;
    if (!map) return;
    if (!this.ready) return this.whenReady(() => this.applyPrefs());
    const next = buildStyle(prefs);
    for (const layer of next.layers) {
      if (!map.getLayer(layer.id)) continue;
      map.setLayoutProperty(layer.id, 'visibility', layer.layout?.visibility || 'visible');
      for (const [k, v] of Object.entries(layer.paint || {})) {
        try { map.setPaintProperty(layer.id, k, v); } catch { /* propiedad no aplicable */ }
      }
    }
    try {
      map.setTerrain(prefs.terrain ? next.terrain : null);
      map.setProjection(next.projection);
    } catch (err) { console.warn('[map] prefs', err); }
  }

  /* ── Lugares ─────────────────────────────────────────────── */

  setPlaces(list) {
    this.places = new Map(list.map(p => [p.id, p]));
    const data = {
      type: 'FeatureCollection',
      features: list.map(p => ({
        type: 'Feature', id: undefined,
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
        properties: { id: p.id },
      })),
    };
    this.whenReady(() => {
      this.map.getSource(SRC)?.setData(data);
      // Refrescar marcadores existentes cuyos datos cambiaron
      for (const [id, m] of this.markers) {
        const p = this.places.get(id);
        if (!p) { m.marker.remove(); this.markers.delete(id); continue; }
        if (p !== m.place) { this._paintPin(m.el, p); m.place = p; m.marker.setLngLat([p.lng, p.lat]); }
      }
      requestAnimationFrame(() => this._syncMarkers());
    });
  }

  _syncMarkers() {
    if (!this.ready) return;
    const src = this.map.getSource(SRC);
    if (!src) return;
    const feats = this.map.querySourceFeatures(SRC, { filter: ['!', ['has', 'point_count']] });
    const visible = new Set();
    for (const f of feats) {
      const id = f.properties.id;
      if (visible.has(id)) continue;
      const p = this.places.get(id);
      if (!p) continue;
      visible.add(id);
      if (!this.markers.has(id)) this._createMarker(p);
    }
    // El lugar seleccionado se mantiene visible aunque esté agrupado
    if (this.selectedId && this.places.has(this.selectedId)) {
      visible.add(this.selectedId);
      if (!this.markers.has(this.selectedId)) this._createMarker(this.places.get(this.selectedId));
    }
    for (const [id, m] of this.markers) {
      if (!visible.has(id)) { m.marker.remove(); this.markers.delete(id); }
    }
  }

  _paintPin(el, p) {
    const c = category(p.category);
    el.style.setProperty('--c', c.color);
    el.dataset.status = p.status;
    el.classList.toggle('is-fav', !!p.favorite);
    el.setAttribute('aria-label', `${p.name} — ${c.label}`);
    el.querySelector('.pin-head').innerHTML = icon(c.icon, 15);
  }

  _createMarker(p) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'pin';
    el.innerHTML = '<span class="pin-head"></span><span class="pin-fav"></span><span class="pin-stem"></span>';
    this._paintPin(el, p);
    if (p.id === this.selectedId) el.classList.add('is-selected');
    el.addEventListener('click', ev => { ev.stopPropagation(); this.h.onSelect?.(p.id); });
    const marker = new ml.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(this.map);
    this.markers.set(p.id, { marker, el, place: p });
  }

  async _expandCluster(feature) {
    try {
      const zoom = await this.map.getSource(SRC).getClusterExpansionZoom(feature.properties.cluster_id);
      this.map.easeTo({ center: feature.geometry.coordinates, zoom: zoom + 0.3, duration: 700 });
    } catch { /* noop */ }
  }

  select(id) {
    const prev = this.selectedId;
    this.selectedId = id;
    if (prev && this.markers.has(prev)) this.markers.get(prev).el.classList.remove('is-selected');
    if (id) {
      this._syncMarkers();
      this.markers.get(id)?.el.classList.add('is-selected');
    }
  }

  /* ── Cámara ─────────────────────────────────────────────── */

  flyToPlace(p, opts = {}) {
    if (!this.map) return;
    const zoom = Math.max(this.map.getZoom(), opts.zoom ?? 16.8);
    const pitch = prefs.buildings3d ? 58 : 0;
    this._autoPitching = true;
    this.map.flyTo({
      center: [p.lng, p.lat], zoom, pitch,
      bearing: this.map.getBearing(),
      offset: opts.offset || [0, 0],
      speed: 1.1, curve: 1.5, essential: true,
    });
    this.map.once('moveend', () => { this._autoPitching = false; });
  }

  fitPlaces(list, padding = 80) {
    if (!this.map || !list.length) return;
    if (list.length === 1) return this.map.jumpTo({ center: [list[0].lng, list[0].lat], zoom: 14 });
    const b = new ml.LngLatBounds();
    list.forEach(p => b.extend([p.lng, p.lat]));
    this.map.fitBounds(b, { padding, maxZoom: 14.5, duration: 0 });
  }

  flyTo(lngLat, zoom = 16) {
    this.map?.flyTo({ center: lngLat, zoom, speed: 1.2, essential: true });
  }

  _autoTilt(e) {
    if (!prefs.autoTilt || !e.originalEvent || this._autoPitching) return;
    const z = this.map.getZoom();
    if (z < AUTO_TILT.from - 0.5) this.manualPitch = false; // al alejarse se reactiva
    if (this.manualPitch) return;
    const t = Math.max(0, Math.min(1, (z - AUTO_TILT.from) / (AUTO_TILT.to - AUTO_TILT.from)));
    const target = AUTO_TILT.max * (t * t * (3 - 2 * t)); // smoothstep
    if (Math.abs(this.map.getPitch() - target) > 0.5) this.map.setPitch(target);
  }

  zoomBy(d) { this.map?.easeTo({ zoom: this.map.getZoom() + d, duration: 320 }); }

  cycleTilt() {
    const p = this.map.getPitch();
    const next = p < 20 ? 45 : p < 55 ? 68 : 0;
    this.manualPitch = true;
    this.map.easeTo({ pitch: next, duration: 600 });
    return next;
  }

  rotate(deg) { this.map?.easeTo({ bearing: this.map.getBearing() + deg, duration: 500 }); }

  resetNorth() {
    this.manualPitch = false;
    this.map?.easeTo({ bearing: 0, pitch: 0, duration: 600 });
  }

  bearing() { return this.map ? this.map.getBearing() : 0; }
  pitch() { return this.map ? this.map.getPitch() : 0; }
  center() { const c = this.map.getCenter(); return { lat: c.lat, lng: c.lng }; }

  setInteractive(full) {
    if (!this.map) return;
    // En la vista previa del dashboard: Ctrl/⌘ + rueda para hacer zoom
    full ? this.map.cooperativeGestures.disable() : this.map.cooperativeGestures.enable();
  }

  /* ── Ubicación del usuario (sólo en memoria) ─────────────── */

  showUser(pos) {
    if (!this.map) return;
    if (!this.userMarker) {
      const el = document.createElement('div');
      el.className = 'user-dot';
      el.innerHTML = '<span class="user-dot-pulse"></span><span class="user-dot-core"></span>';
      el.title = 'Tu ubicación';
      this.userMarker = new ml.Marker({ element: el }).setLngLat([pos.lng, pos.lat]).addTo(this.map);
    } else {
      this.userMarker.setLngLat([pos.lng, pos.lat]);
    }
  }

  /* ── Pin provisional para agregar un lugar ──────────────── */

  showGhost(lngLat, onMove) {
    this.clearGhost();
    const el = document.createElement('div');
    el.className = 'ghost-pin';
    el.innerHTML = `<span class="ghost-pin-head">${icon('plus', 16)}</span><span class="ghost-pin-stem"></span><span class="ghost-pin-shadow"></span>`;
    this.ghost = new ml.Marker({ element: el, anchor: 'bottom', draggable: true }).setLngLat(lngLat).addTo(this.map);
    this.ghost.on('dragend', () => onMove?.(this.ghost.getLngLat()));
    return this.ghost;
  }

  clearGhost() {
    if (this.ghost) { this.ghost.remove(); this.ghost = null; }
  }
}

export const defaultView = () => ({ center: CONFIG.defaultCenter, zoom: CONFIG.defaultZoom });

/* ═══════════════════════════════════════════════════════════════
   Personal Places — arranque, navegación y vistas del dashboard
═══════════════════════════════════════════════════════════════ */

import { $, $$, esc, hydrateIcons, setIcon, toast, ask, timeAgo, fmtDay, greeting, stars, makeThumb, debounce, initTooltips } from './ui.js';
import { icon } from './icons.js';
import { CATEGORIES, SMART_COLLECTIONS, STATUSES, category, status as statusOf, subtitle, stats, sortPlaces, applyFilters, emptyFilters, normalizePlace } from './model.js';
import { state, subscribe, loadAll, byId, deletePlace, restorePlace, toggleFavorite, patchPlace, savePlace } from './state.js';
import { db, prefs, savePrefs } from './store.js';
import { MapView, defaultView } from './mapview.js';
import { initEditor, openEditor, resumeEditor, isEditorOpen } from './editor.js';
import * as ex from './explore.js';
import { reverseGeocode, locationPermission } from './geo.js';
import { CONFIG } from './config.js';

/* ── Rutas ─────────────────────────────────────────────── */

const NAV = [
  { group: 'General', items: [
    { route: 'overview', label: 'Overview', icon: 'layout-dashboard' },
    { route: 'map', label: 'Mi mapa', icon: 'map' },
  ] },
  { group: 'Colección', items: [
    { route: 'places', label: 'Lugares guardados', icon: 'bookmark', count: () => state.places.length },
    { route: 'pending', label: 'Por visitar', icon: 'clock', count: () => state.places.filter(p => p.status === 'por_visitar').length },
    { route: 'favorites', label: 'Favoritos', icon: 'heart', count: () => state.places.filter(p => p.favorite).length },
    { route: 'categories', label: 'Categorías', icon: 'shapes' },
  ] },
  { group: 'Historial', items: [
    { route: 'activity', label: 'Actividad reciente', icon: 'activity' },
  ] },
];
const TABS = [
  { route: 'overview', label: 'Inicio', icon: 'layout-dashboard' },
  { route: 'map', label: 'Mapa', icon: 'map' },
  { route: 'places', label: 'Lugares', icon: 'bookmark' },
  { route: 'activity', label: 'Actividad', icon: 'activity' },
  { route: 'settings', label: 'Ajustes', icon: 'settings' },
];

let route = { name: 'overview', params: new URLSearchParams() };

function parseHash() {
  const h = location.hash;
  if (h.startsWith('#place=')) return { name: 'shared', params: new URLSearchParams({ payload: h.slice(7) }) };
  const m = h.match(/^#\/([a-z]+)(?:\?(.*))?$/);
  return { name: m ? m[1] : 'overview', params: new URLSearchParams(m?.[2] || '') };
}

export function go(name, params = {}) {
  const qs = new URLSearchParams(params).toString();
  const target = `#/${name}${qs ? '?' + qs : ''}`;
  if (location.hash === target) onRoute(); else location.hash = target;
}

/* ── Mapa y escenario ─────────────────────────────────── */

const stage = $('#map-stage');
let mv;

function initMap() {
  mv = new MapView($('#map'), {
    onSelect: id => { if (document.body.dataset.mode !== 'explore') go('map', { place: id }); else ex.select(id); },
    onMapClick: ll => { if (document.body.dataset.mode === 'explore') ex.onMapClick(ll); else go('map'); },
    onError: (msg, fatal) => {
      if (fatal) {
        const fb = $('#map-fallback');
        fb.innerHTML = `${icon('map', 26)}<strong>Mapa no disponible</strong><span>${esc(msg)}</span>`;
        fb.classList.remove('hidden');
      } else toast(msg, { icon: 'info', tone: 'warn', timeout: 7000 });
    },
    onCamera: () => ex.onCamera(),
  });
  const start = state.places.length ? null : defaultView();
  mv.init(start ? start.center : CONFIG.defaultCenter, start ? start.zoom : CONFIG.defaultZoom);
  if (state.places.length) mv.whenReady(() => mv.fitPlaces(state.places, 60));
  ex.initExplore(mv, {
    go, edit: (id, seed) => openEditor(id, seed), resumeEdit: (d, loc) => resumeEditor(d, loc),
    remove: removeWithUndo, share: sharePlace, lightbox,
  });
}

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Coloca el mapa: dentro de la tarjeta del dashboard, a pantalla completa u oculto. */
function placeStage(mode) {
  const slot = $('#map-slot');
  const from = stage.getBoundingClientRect();
  const wasVisible = from.width > 0 && !stage.classList.contains('is-hidden');
  const animate = !reduceMotion() && wasVisible && !document.body.classList.contains('is-booting');

  if (mode === 'slot' && slot) {
    if (animate && stage.parentElement !== slot) {
      const to = slot.getBoundingClientRect();
      flip(from, to, () => { slot.appendChild(stage); stage.className = 'map-stage in-slot'; clearBox(); mv?.resize(); });
    } else {
      slot.appendChild(stage); stage.className = 'map-stage in-slot'; clearBox(); mv?.resize();
    }
    mv?.setInteractive(false);
  } else if (mode === 'full') {
    if (stage.parentElement !== document.body) document.body.insertBefore(stage, $('#explore'));
    if (animate && !stage.classList.contains('is-full')) {
      flip(from, { top: 0, left: 0, width: innerWidth, height: innerHeight }, () => { stage.className = 'map-stage is-full'; clearBox(); mv?.resize(); });
    } else { stage.className = 'map-stage is-full'; clearBox(); mv?.resize(); }
    mv?.setInteractive(true);
  } else {
    if (stage.parentElement !== document.body) document.body.insertBefore(stage, $('#explore'));
    stage.className = 'map-stage is-hidden';
    clearBox();
  }
}

function clearBox() { Object.assign(stage.style, { top: '', left: '', width: '', height: '', borderRadius: '', transition: '' }); }

function flip(from, to, done) {
  document.body.insertBefore(stage, $('#explore'));
  stage.className = 'map-stage is-flying';
  Object.assign(stage.style, { transition: 'none', top: from.top + 'px', left: from.left + 'px', width: from.width + 'px', height: from.height + 'px' });
  stage.getBoundingClientRect(); // reflow
  Object.assign(stage.style, {
    transition: '', top: to.top + 'px', left: to.left + 'px', width: to.width + 'px', height: to.height + 'px',
    borderRadius: to.top === 0 && to.left === 0 ? '0px' : '',
  });
  let finished = false;
  const end = () => { if (finished) return; finished = true; stage.removeEventListener('transitionend', onEnd); done(); };
  const onEnd = e => { if (e.target === stage && e.propertyName === 'width') end(); };
  stage.addEventListener('transitionend', onEnd);
  setTimeout(end, 700);
}

/* ── Enrutado ─────────────────────────────────────────── */

function onRoute() {
  route = parseHash();
  if (route.name === 'shared') return openShared(route.params.get('payload'));
  const explore = route.name === 'map';
  const leavingExplore = document.body.dataset.mode === 'explore' && !explore;
  document.body.dataset.mode = explore ? 'explore' : 'dashboard';
  $('#explore').setAttribute('aria-hidden', String(!explore));
  paintNav();

  if (explore) {
    // Parámetros: ?place=id  ?cat=id  ?status=id  ?fav=1  ?add=1
    const p = route.params;
    if (p.get('cat') || p.get('status') || p.get('fav')) {
      const f = emptyFilters();
      if (p.get('cat')) f.categories.add(p.get('cat'));
      if (p.get('status')) f.statuses.add(p.get('status'));
      if (p.get('fav')) f.favorite = true;
      ex.setFilters(f);
    } else ex.refresh();
    placeStage('full');
    if (p.get('place')) setTimeout(() => ex.select(p.get('place'), { fly: true }), 380);
    if (p.get('add')) setTimeout(() => ex.startPlacing(mv.center()), 420);
    document.title = 'Mi mapa · Personal Places';
    return;
  }

  if (leavingExplore) { ex.cancelPlacing(); ex.select(null); ex.closeDrawer(); }
  renderView();
}

function renderView() {
  const view = $('#view');
  const name = route.name;
  // Mantener el mapa fuera del contenido que se va a reemplazar
  if (stage.parentElement?.id === 'map-slot') { document.body.insertBefore(stage, $('#explore')); stage.className = 'map-stage is-hidden'; }
  const render = VIEWS[name] || VIEWS.overview;
  view.innerHTML = render();
  view.dataset.view = name;
  hydrateIcons(view);
  bindView(name);
  view.classList.remove('view-enter');
  void view.offsetWidth;
  view.classList.add('view-enter');
  placeStage(name === 'overview' || name === undefined ? 'slot' : 'hidden');
  if ((VIEWS[name] ? name : 'overview') === 'overview') mv?.setPlaces(state.places);
  document.title = `${TITLES[name] || 'Overview'} · Personal Places`;
}

const TITLES = { overview: 'Overview', places: 'Lugares guardados', pending: 'Por visitar', favorites: 'Favoritos', categories: 'Categorías', activity: 'Actividad reciente', settings: 'Configuración' };

/* ── Navegación lateral y móvil ───────────────────────── */

function paintNav() {
  const r = route.name === 'shared' ? 'map' : route.name;
  $('#sb-nav').innerHTML = NAV.map(g => `
    <div class="sb-group"><div class="sb-group-label">${g.group}</div>
      ${g.items.map(it => {
        const n = it.count?.();
        return `<a class="sb-link ${r === it.route ? 'active' : ''}" href="#/${it.route}" data-tip="${it.label}" ${r === it.route ? 'aria-current="page"' : ''}>
          <span class="sb-ico">${icon(it.icon, 17)}</span><span class="sb-label">${it.label}</span>${n ? `<span class="sb-count">${n}</span>` : ''}</a>`;
      }).join('')}
    </div>`).join('');
  $$('.sb-foot .sb-link').forEach(a => a.classList.toggle('active', a.dataset.route === r));
  $('#tabbar').innerHTML = TABS.map(t => {
    const active = t.route === r || (t.route === 'places' && ['pending', 'favorites', 'categories'].includes(r));
    return `<a href="#/${t.route}" class="${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>${icon(t.icon, 20)}<span>${t.label}</span></a>`;
  }).join('');
}

function initSidebar() {
  hydrateIcons($('#sidebar'));
  const sb = $('#sidebar');
  const apply = () => {
    sb.classList.toggle('collapsed', prefs.sidebarCollapsed);
    document.body.classList.toggle('sb-collapsed', prefs.sidebarCollapsed);
    setIcon($('#sb-collapse'), 'panel-left', 17);
    $('#sb-collapse').dataset.tip = prefs.sidebarCollapsed ? 'Expandir barra' : 'Contraer barra';
  };
  $('#sb-collapse').addEventListener('click', () => {
    savePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed });
    apply();
    // El mapa del dashboard cambia de tamaño con la barra
    setTimeout(() => mv?.resize(), 280);
  });
  apply();
}

/* ── Vistas ───────────────────────────────────────────── */

const VIEWS = {
  overview: viewOverview,
  places: () => viewPlaces('places'),
  pending: () => viewPlaces('pending'),
  favorites: () => viewPlaces('favorites'),
  categories: viewCategories,
  activity: viewActivity,
  settings: viewSettings,
};

function pageHead(title, sub, actions = '') {
  return `<header class="page-head"><div><h1>${title}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div><div class="page-actions">${actions}</div></header>`;
}

const addBtn = (label = 'Nuevo lugar') => `<button class="btn btn-primary" data-action="new">${icon('plus', 16)}<span>${label}</span></button>`;

function viewOverview() {
  const s = stats(state.places);
  const empty = !state.places.length;
  const today = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  const maxCat = Math.max(1, ...Object.values(s.byCat));
  const cats = CATEGORIES.filter(c => s.byCat[c.id]).sort((a, b) => s.byCat[b.id] - s.byCat[a.id]).slice(0, 6);
  const favs = sortPlaces(state.places.filter(p => p.favorite), 'rating').slice(0, 6);
  const pendings = sortPlaces(state.places.filter(p => p.status === 'por_visitar' || p.status === 'recomendado'), 'newest').slice(0, 6);
  const featured = [...favs.map(p => ({ p, tag: 'Favorito' })), ...pendings.filter(p => !p.favorite).map(p => ({ p, tag: statusOf(p.status).label }))].slice(0, 6);

  return `
    ${pageHead(`${greeting()}`, 'Tu mundo, tus lugares.', `
      <button class="btn btn-ghost search-trigger" data-action="search">${icon('search', 16)}<span>Buscar</span><kbd class="kbd">⌘K</kbd></button>
      ${addBtn()}`)}
    <p class="today">${esc(today)}</p>

    <div class="ov-grid">
      <section class="card card-map">
        <div class="map-slot" id="map-slot"></div>
        <div class="map-overlay">
          <div class="mo-top">
            <span class="pill glass">${icon('map', 14)} Mi mapa <span class="muted">· ${s.total} ${s.total === 1 ? 'lugar' : 'lugares'}</span></span>
          </div>
          ${empty ? `
            <div class="mo-empty glass">
              <span class="mo-empty-ico">${icon('map-pin', 22)}</span>
              <div><strong>Tu mapa está esperando su primer lugar</strong><span class="muted">Busca una dirección o marca un punto en el mapa.</span></div>
              <button class="btn btn-primary btn-sm" data-action="add-on-map">${icon('plus', 15)} Agregar</button>
            </div>` : ''}
          <div class="mo-bottom">
            ${cats.length ? `<div class="legend glass">${cats.slice(0, 4).map(c => `<span><span class="cdot" style="--c:${c.color}"></span>${c.label}</span>`).join('')}</div>` : '<span></span>'}
            <button class="btn btn-light" data-action="explore">${icon('maximize-2', 15)}<span>Explorar mapa</span></button>
          </div>
        </div>
      </section>

      <section class="card card-summary">
        <div class="card-head"><h2>Resumen</h2><a class="link" href="#/places">Ver todo ${icon('chevron-right', 14)}</a></div>
        <div class="big-stat"><span class="big-num">${s.total}</span><span class="muted">lugares guardados</span></div>
        <div class="mini-stats">
          <a href="#/places?status=visitado" class="mini"><span class="mini-l">${icon('circle-check', 14)} Visitados</span><span class="mini-n">${s.visited}</span></a>
          <a href="#/pending" class="mini"><span class="mini-l">${icon('clock', 14)} Pendientes</span><span class="mini-n">${s.pending}</span></a>
          <a href="#/favorites" class="mini"><span class="mini-l">${icon('heart', 14)} Favoritos</span><span class="mini-n">${s.favorites}</span></a>
          <a href="#/categories" class="mini"><span class="mini-l">${icon('shapes', 14)} Más usada</span><span class="mini-n mini-txt">${s.topCategory ? esc(s.topCategory.label) : '—'}</span></a>
        </div>
        <div class="cat-bars">
          ${cats.length ? cats.map(c => `
            <a class="cat-bar" href="#/map?cat=${c.id}" style="--c:${c.color}">
              <span class="cat-bar-l">${icon(c.icon, 13)} ${c.label}</span>
              <span class="cat-bar-track"><span style="width:${Math.max(6, (s.byCat[c.id] / maxCat) * 100)}%"></span></span>
              <span class="cat-bar-n">${s.byCat[c.id]}</span>
            </a>`).join('') : '<p class="muted small">Las categorías aparecerán aquí cuando guardes lugares.</p>'}
        </div>
      </section>

      <section class="card card-activity">
        <div class="card-head"><h2>Actividad reciente</h2><a class="link" href="#/activity">Ver todo ${icon('chevron-right', 14)}</a></div>
        ${activityList(6) || emptyBlock('activity', 'Sin actividad todavía', 'Lo que agregues o cambies aparecerá aquí.')}
      </section>

      <section class="card card-featured">
        <div class="card-head"><h2>Destacados</h2><span class="muted small">Favoritos y recomendaciones pendientes</span></div>
        ${featured.length ? `<div class="feat-row">${featured.map(({ p, tag }) => featCard(p, tag)).join('')}</div>`
          : emptyBlock('sparkles', 'Nada destacado aún', 'Marca favoritos o guarda lugares por visitar para verlos aquí.')}
      </section>
    </div>`;
}

function featCard(p, tag) {
  const c = category(p.category);
  const src = p.thumb || p.photo;
  return `<button class="feat" data-open="${esc(p.id)}" style="--c:${c.color}">
    <span class="feat-media">${src ? `<img src="${esc(src)}" alt="" loading="lazy" />` : `<span class="feat-ico">${icon(c.icon, 22)}</span>`}
      <span class="feat-tag">${esc(tag)}</span></span>
    <span class="feat-body"><strong>${esc(p.name)}</strong><span class="muted small">${esc(c.label)}${p.rating ? ` · ${p.rating}★` : ''}</span></span>
  </button>`;
}

function emptyBlock(ic, title, text, action = '') {
  return `<div class="empty"><span class="empty-ico">${icon(ic, 22)}</span><strong>${title}</strong><span class="muted">${text}</span>${action}</div>`;
}

const ACTION_TEXT = {
  add: 'Agregaste', edit: 'Editaste', delete: 'Eliminaste', restore: 'Restauraste',
  favorite: 'Marcaste como favorito', unfavorite: 'Quitaste de favoritos', status: 'Cambiaste el estado de',
};
const ACTION_ICON = { add: 'plus', edit: 'pencil', delete: 'trash-2', restore: 'rotate-ccw', favorite: 'heart', unfavorite: 'heart', status: 'repeat' };

function activityItem(a) {
  const c = category(a.category);
  const exists = !!byId(a.placeId) && a.action !== 'delete';
  const extra = a.action === 'status' ? ` <span class="muted">→ ${esc(a.statusLabel || statusOf(a.status).label)}</span>` : '';
  return `<li class="act ${exists ? '' : 'gone'}" ${exists ? `data-open="${esc(a.placeId)}" tabindex="0" role="button"` : ''}>
    <span class="act-ico" style="--c:${c.color}">${icon(ACTION_ICON[a.action] || 'activity', 14)}</span>
    <span class="act-txt">${ACTION_TEXT[a.action] || 'Actualizaste'} <strong>${esc(a.name)}</strong>${extra}</span>
    <time class="muted small" datetime="${new Date(a.at).toISOString()}">${timeAgo(a.at)}</time>
  </li>`;
}

function activityList(limit) {
  let items = state.activity.slice(0, limit);
  // Si no hay historial (datos de v1), mostrar los últimos lugares creados
  if (!items.length && state.places.length) {
    items = sortPlaces(state.places, 'newest').slice(0, limit).map(p => ({ action: 'add', placeId: p.id, name: p.name, category: p.category, at: p.createdAt }));
  }
  return items.length ? `<ul class="act-list">${items.map(activityItem).join('')}</ul>` : '';
}

/* Lugares guardados / Por visitar / Favoritos */
const placesState = { q: '', cat: '', status: '' };

function viewPlaces(kind) {
  const titles = {
    places: ['Lugares guardados', 'Todo lo que has marcado en tu mapa.'],
    pending: ['Por visitar', 'Lugares que tienes en la mira.'],
    favorites: ['Favoritos', 'Los que siempre recomiendas.'],
  };
  const [t, sub] = titles[kind];
  const qsStatus = route.params.get('status') || '';
  placesState.status = kind === 'places' ? qsStatus : '';
  const tabs = [['places', 'Todos'], ['pending', 'Por visitar'], ['favorites', 'Favoritos'], ['categories', 'Categorías']];
  return `
    ${pageHead(t, sub, addBtn())}
    <div class="toolbar">
      <div class="seg seg-nav">${tabs.map(([r, l]) => `<a href="#/${r}" class="${r === kind ? 'on' : ''}">${l}</a>`).join('')}</div>
      <div class="toolbar-right">
        <label class="input-ico">${icon('search', 15)}<input id="pl-q" type="search" placeholder="Nombre, dirección, etiqueta…" value="${esc(placesState.q)}" /></label>
        <select id="pl-cat" class="select-sm" aria-label="Categoría"><option value="">Todas las categorías</option>${CATEGORIES.map(c => `<option value="${c.id}" ${placesState.cat === c.id ? 'selected' : ''}>${c.label}</option>`).join('')}</select>
        ${kind === 'places' ? `<select id="pl-status" class="select-sm" aria-label="Estado"><option value="">Todos los estados</option>${STATUSES.map(s => `<option value="${s.id}" ${placesState.status === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}</select>` : ''}
        <select id="pl-sort" class="select-sm" aria-label="Ordenar"><option value="newest">Recientes</option><option value="rating">Mejor calificados</option><option value="name">A → Z</option></select>
      </div>
    </div>
    <div class="card card-list"><ul class="plist" id="plist"></ul></div>`;
}

function placesFor(kind) {
  const f = emptyFilters();
  f.q = placesState.q;
  if (placesState.cat) f.categories.add(placesState.cat);
  if (kind === 'pending') f.statuses.add('por_visitar');
  if (kind === 'favorites') f.favorite = true;
  if (kind === 'places' && placesState.status) f.statuses.add(placesState.status);
  return sortPlaces(applyFilters(state.places, f), $('#pl-sort')?.value || 'newest');
}

function renderPlist(kind) {
  const ul = $('#plist');
  if (!ul) return;
  const list = placesFor(kind);
  if (!list.length) {
    const none = !state.places.length;
    ul.innerHTML = `<li>${emptyBlock(kind === 'favorites' ? 'heart' : kind === 'pending' ? 'clock' : 'bookmark',
      none ? 'Todavía no hay lugares' : kind === 'favorites' && !placesState.q ? 'Aún no tienes favoritos' : kind === 'pending' && !placesState.q ? 'Nada pendiente' : 'Sin resultados',
      none ? 'Guarda tu primer lugar para empezar tu mapa.' : kind === 'favorites' ? 'Toca el corazón en cualquier lugar para guardarlo aquí.' : 'Prueba con otra búsqueda o filtro.',
      none ? `<button class="btn btn-primary btn-sm" data-action="new">${icon('plus', 15)} Nuevo lugar</button>` : '')}</li>`;
    return;
  }
  ul.innerHTML = list.map(p => {
    const c = category(p.category);
    return `<li class="prow" data-open="${esc(p.id)}" tabindex="0">
      ${ex.thumbHTML(p, 44)}
      <div class="prow-main">
        <div class="prow-title">${esc(p.name)}</div>
        <div class="prow-sub"><span class="cdot" style="--c:${c.color}"></span>${esc(subtitle(p))}${p.address ? ` <span class="sep">·</span> ${esc(p.address)}` : ''}</div>
        ${p.tags.length ? `<div class="tags tags-sm">${p.tags.slice(0, 4).map(t => `<span class="tag">#${esc(t)}</span>`).join('')}</div>` : ''}
      </div>
      <div class="prow-rating">${p.rating ? stars(p.rating, 12) : ''}</div>
      <span class="status-mini s-${p.status}">${esc(statusOf(p.status).label)}</span>
      <time class="muted small prow-date">${timeAgo(p.createdAt)}</time>
      <div class="prow-actions">
        <button class="icon-btn ${p.favorite ? 'on-fav' : ''}" data-fav="${esc(p.id)}" aria-label="Favorito" aria-pressed="${p.favorite}" data-tip="Favorito">${icon('heart', 16)}</button>
        <button class="icon-btn" data-edit="${esc(p.id)}" aria-label="Editar" data-tip="Editar">${icon('pencil', 16)}</button>
      </div>
    </li>`;
  }).join('');
}

function viewCategories() {
  const s = stats(state.places);
  const last = id => sortPlaces(state.places.filter(p => p.category === id), 'newest')[0];
  return `
    ${pageHead('Categorías', 'Organiza tu mapa por tipo de lugar.', addBtn())}
    <div class="toolbar"><div class="seg seg-nav"><a href="#/places">Todos</a><a href="#/pending">Por visitar</a><a href="#/favorites">Favoritos</a><a href="#/categories" class="on">Categorías</a></div></div>
    <h3 class="section-label">Colecciones</h3>
    <div class="cat-grid">
      ${SMART_COLLECTIONS.map(sc => {
        const n = state.places.filter(sc.test).length;
        return `<a class="cat-tile smart" href="${sc.id === 'favoritos' ? '#/map?fav=1' : '#/map?status=por_visitar'}">
          <span class="cat-tile-ico">${icon(sc.icon, 18)}</span>
          <span class="cat-tile-l">${sc.label}</span><span class="cat-tile-n">${n} ${n === 1 ? 'lugar' : 'lugares'}</span></a>`;
      }).join('')}
    </div>
    <h3 class="section-label">Categorías</h3>
    <div class="cat-grid">
      ${CATEGORIES.map(c => {
        const n = s.byCat[c.id] || 0;
        const l = last(c.id);
        return `<a class="cat-tile ${n ? '' : 'is-empty'}" href="#/map?cat=${c.id}" style="--c:${c.color}">
          <span class="cat-tile-ico">${icon(c.icon, 18)}</span>
          <span class="cat-tile-l">${c.label}</span>
          <span class="cat-tile-n">${n} ${n === 1 ? 'lugar' : 'lugares'}</span>
          <span class="cat-tile-last muted small">${l ? `Último: ${esc(l.name)}` : 'Sin lugares aún'}</span></a>`;
      }).join('')}
    </div>`;
}

function viewActivity() {
  let items = state.activity;
  if (!items.length && state.places.length) {
    items = sortPlaces(state.places, 'newest').map(p => ({ action: 'add', placeId: p.id, name: p.name, category: p.category, at: p.createdAt }));
  }
  const groups = [];
  for (const a of items) {
    const d = fmtDay(a.at);
    if (!groups.length || groups[groups.length - 1].d !== d) groups.push({ d, items: [] });
    groups[groups.length - 1].items.push(a);
  }
  return `
    ${pageHead('Actividad reciente', 'Lo último que agregaste o cambiaste.')}
    <div class="card card-timeline">
      ${groups.length ? groups.map(g => `<div class="tl-group"><h3 class="section-label">${esc(g.d)}</h3><ul class="act-list">${g.items.map(activityItem).join('')}</ul></div>`).join('')
        : emptyBlock('activity', 'Sin actividad todavía', 'Cuando guardes o edites lugares aparecerán aquí.', `<button class="btn btn-primary btn-sm" data-action="new">${icon('plus', 15)} Nuevo lugar</button>`)}
    </div>`;
}

function toggleRow(id, label, desc, on) {
  return `<div class="set-row"><div><strong>${label}</strong><span class="muted small">${desc}</span></div>
    <button class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on}" data-pref="${id}" aria-label="${label}"><span></span></button></div>`;
}

function viewSettings() {
  return `
    ${pageHead('Configuración', 'Ajusta el mapa y gestiona tus datos.')}
    <div class="set-grid">
      <section class="card">
        <div class="card-head"><h2>Mapa</h2></div>
        ${toggleRow('buildings3d', 'Edificios 3D', 'Extruye edificios cuando hay datos de altura.', prefs.buildings3d)}
        ${toggleRow('terrain', 'Relieve del terreno', 'Montañas y desniveles en 3D con sombreado sutil.', prefs.terrain)}
        ${toggleRow('autoTilt', 'Inclinación automática', 'Inclina la cámara al acercarte a una ciudad.', prefs.autoTilt)}
        ${toggleRow('globe', 'Vista de globo', 'Muestra la Tierra como esfera al alejarte.', prefs.globe)}
        <div class="set-row"><div><strong>Capa base</strong><span class="muted small">Mapa minimalista o imágenes satelitales.</span></div>
          <div class="seg seg-sm" id="set-base"><button data-base="map" class="${prefs.baseLayer === 'map' ? 'on' : ''}">Mapa</button><button data-base="satellite" class="${prefs.baseLayer === 'satellite' ? 'on' : ''}">Satélite</button></div></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Ubicación</h2></div>
        <div class="set-row"><div><strong>Permiso del navegador</strong><span class="muted small" id="perm-state">Comprobando…</span></div>
          <button class="btn btn-ghost btn-sm" data-action="locate-test">${icon('locate-fixed', 15)} Probar</button></div>
        ${toggleRow('startAtLocation', 'Empezar desde mi ubicación', 'Centra el mapa donde estás al abrir la app.', prefs.startAtLocation)}
        <p class="muted small note">${icon('info', 14)} Tu ubicación sólo se consulta cuando lo pides, una vez, y nunca se guarda.</p>
      </section>
      <section class="card">
        <div class="card-head"><h2>Tus datos</h2></div>
        <div class="set-row"><div><strong>${state.places.length} lugares</strong><span class="muted small">Guardados en este navegador (IndexedDB).</span></div></div>
        <div class="set-row"><div><strong>Exportar copia</strong><span class="muted small">Descarga un archivo JSON con todo, incluidas fotos.</span></div>
          <button class="btn btn-ghost btn-sm" data-action="export">${icon('download', 15)} Exportar</button></div>
        <div class="set-row"><div><strong>Importar</strong><span class="muted small">Compatible con copias de la versión anterior.</span></div>
          <button class="btn btn-ghost btn-sm" data-action="import">${icon('upload', 15)} Importar</button></div>
        <div class="set-row"><div><strong>Completar direcciones</strong><span class="muted small" id="addr-missing">${state.places.filter(p => !p.address).length} lugares sin dirección.</span></div>
          <button class="btn btn-ghost btn-sm" data-action="fill-addresses">${icon('map-pin', 15)} Completar</button></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Proveedores</h2></div>
        <ul class="providers">
          <li><strong>Motor</strong><span>MapLibre GL JS 5</span></li>
          <li><strong>Mapa</strong><span>OpenFreeMap · OpenStreetMap</span></li>
          <li><strong>Relieve</strong><span>AWS Terrain Tiles</span></li>
          <li><strong>Satélite</strong><span>${CONFIG.maptilerKey ? 'MapTiler' : 'Esri World Imagery'}</span></li>
          <li><strong>Búsqueda</strong><span>Photon (OSM)</span></li>
        </ul>
        <p class="muted small note">${icon('info', 14)} No se necesitan claves. Opcionalmente puedes usar MapTiler para el satélite: ver README.</p>
      </section>
    </div>`;
}

/* ── Interacciones de las vistas ──────────────────────── */

function bindView(name) {
  const view = $('#view');
  if (['places', 'pending', 'favorites'].includes(name)) {
    renderPlist(name);
    const rerender = debounce(() => renderPlist(name), 120);
    $('#pl-q').addEventListener('input', e => { placesState.q = e.target.value; rerender(); });
    $('#pl-cat').addEventListener('change', e => { placesState.cat = e.target.value; renderPlist(name); });
    $('#pl-status')?.addEventListener('change', e => { placesState.status = e.target.value; renderPlist(name); });
    $('#pl-sort').addEventListener('change', () => renderPlist(name));
  }
  if (name === 'settings') {
    locationPermission().then(s => {
      const el = $('#perm-state'); if (!el) return;
      el.textContent = { granted: 'Concedido', denied: 'Denegado: actívalo en los ajustes del sitio del navegador', prompt: 'Se pedirá cuando uses “Mi ubicación”', unknown: 'No disponible en este navegador' }[s];
    });
  }
}

function initViewEvents() {
  const view = $('#view');
  view.addEventListener('click', async e => {
    const t = e.target;
    const open = t.closest('[data-open]');
    const fav = t.closest('[data-fav]');
    const edit = t.closest('[data-edit]');
    const action = t.closest('[data-action]');
    const pref = t.closest('[data-pref]');
    const base = t.closest('[data-base]');
    if (fav) { e.stopPropagation(); const u = await toggleFavorite(fav.dataset.fav); toast(u.favorite ? 'Añadido a favoritos' : 'Quitado de favoritos', { icon: 'heart', timeout: 1600 }); return; }
    if (edit) { e.stopPropagation(); openEditor(edit.dataset.edit); return; }
    if (open) { go('map', { place: open.dataset.open }); return; }
    if (pref) {
      const k = pref.dataset.pref;
      savePrefs({ [k]: !prefs[k] });
      pref.classList.toggle('on', prefs[k]);
      pref.setAttribute('aria-checked', String(prefs[k]));
      if (['buildings3d', 'terrain', 'globe'].includes(k)) { mv.applyPrefs(); ex.paintControls(); }
      if (k === 'startAtLocation' && prefs[k]) ex.locateMe({ fly: false, offerAdd: false });
      return;
    }
    if (base) {
      savePrefs({ baseLayer: base.dataset.base });
      $$('#set-base button').forEach(b => b.classList.toggle('on', b === base));
      mv.applyPrefs(); ex.paintControls();
      return;
    }
    if (!action) return;
    const a = action.dataset.action;
    if (a === 'new') openEditor();
    if (a === 'explore') go('map');
    if (a === 'add-on-map') go('map', { add: 1 });
    if (a === 'search') openSearch();
    if (a === 'export') exportData();
    if (a === 'import') $('#import-file').click();
    if (a === 'fill-addresses') fillAddresses(action);
    if (a === 'locate-test') {
      const pos = await ex.locateMe({ fly: false, offerAdd: false });
      if (pos) toast('Ubicación disponible', { icon: 'locate-fixed' });
      bindView('settings');
    }
  });
  view.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('[data-open]')) go('map', { place: e.target.dataset.open });
  });
}

function openSearch() {
  go('map');
  setTimeout(() => $('#ex-q').focus(), 450);
}

/* ── Acciones globales ─────────────────────────────────── */

async function removeWithUndo(id) {
  const p = byId(id);
  if (!p) return;
  const snapshot = structuredClone(p);
  await deletePlace(id);
  toast(`“${p.name}” eliminado`, { icon: 'trash-2', action: 'Deshacer', timeout: 7000, onAction: async () => {
    await restorePlace(snapshot);
    toast('Lugar restaurado', { icon: 'rotate-ccw', timeout: 1800 });
  } });
}

async function sharePlace(id) {
  const p = byId(id);
  if (!p) return;
  // Mismo formato que la versión anterior (#place=…) para no romper enlaces
  const payload = btoa(encodeURIComponent(JSON.stringify({ id: p.id, lat: p.lat, lng: p.lng, name: p.name, type: p.type, category: p.category, rating: p.rating, notes: p.description || p.notes })));
  const url = `${location.origin}${location.pathname}#place=${payload}`;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: p.name, url }); return; }
    await navigator.clipboard.writeText(url);
    toast('Enlace copiado', { icon: 'copy', timeout: 2000 });
  } catch { /* cancelado */ }
}

function openShared(payload) {
  try {
    const d = JSON.parse(decodeURIComponent(atob(payload)));
    history.replaceState(null, '', '#/map');
    route = parseHash();
    onRoute();
    if (byId(d.id)) { setTimeout(() => ex.select(d.id, { fly: true }), 400); return; }
    setTimeout(() => {
      mv.flyTo([d.lng, d.lat], 17);
      ex.startPlacing({ lat: d.lat, lng: d.lng }, { name: d.name, address: '' });
      toast(`Te compartieron “${d.name}”. ¿Lo guardas?`, { icon: 'share-2', timeout: 6000 });
    }, 400);
  } catch { go('overview'); }
}

function lightbox(src) {
  if (!src) return;
  const lb = $('#lightbox');
  $('#lightbox-img').src = src;
  lb.hidden = false;
  requestAnimationFrame(() => lb.classList.add('open'));
}

function exportData() {
  const blob = new Blob([JSON.stringify(state.places, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: `personal-places-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`${state.places.length} lugares exportados`, { icon: 'download' });
}

async function importData(file) {
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed)) throw new Error('El archivo no contiene una lista de lugares.');
    const valid = parsed.filter(p => p && p.id && p.name && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)));
    if (!valid.length) throw new Error('No se encontraron lugares válidos.');
    const choice = await ask({
      title: `Importar ${valid.length} lugares`,
      text: 'Puedes añadirlos a los actuales (los que tengan el mismo identificador se actualizan) o reemplazar todo.',
      buttons: [{ label: 'Cancelar', value: null }, { label: 'Reemplazar todo', value: 'replace', cls: 'btn-danger-ghost' }, { label: 'Añadir', value: 'merge', cls: 'btn-primary' }],
    });
    if (!choice) return;
    if (choice === 'replace') {
      const sure = await ask({ title: '¿Reemplazar todos tus lugares?', text: `Se borrarán los ${state.places.length} lugares actuales. Te recomendamos exportar una copia antes.`,
        buttons: [{ label: 'Cancelar', value: false }, { label: 'Sí, reemplazar', value: true, cls: 'btn-danger' }] });
      if (!sure) return;
      await db.clearPlaces();
      state.places = [];
    }
    for (const raw of valid) await savePlace(normalizePlace(raw), { silent: true });
    toast(`${valid.length} lugares importados`, { icon: 'upload' });
  } catch (err) {
    toast('Error al importar: ' + err.message, { icon: 'info', tone: 'error', timeout: 6000 });
  }
}

let filling = false;
async function fillAddresses(btn) {
  if (filling) return;
  const missing = state.places.filter(p => !p.address);
  if (!missing.length) { toast('Todos tus lugares ya tienen dirección', { icon: 'circle-check' }); return; }
  filling = true;
  btn.disabled = true;
  let done = 0;
  for (const p of missing) {
    const r = await reverseGeocode(p.lat, p.lng);
    if (r) { await patchPlace(p.id, { address: r.address, city: r.city }); done++; }
    const el = $('#addr-missing');
    if (el) el.textContent = `Completando… ${done}/${missing.length}`;
    await new Promise(res => setTimeout(res, 1100)); // respetar el límite del servicio
  }
  filling = false;
  btn.disabled = false;
  toast(`${done} direcciones completadas`, { icon: 'map-pin' });
  if (route.name === 'settings') renderView();
}

/* ── Migraciones en segundo plano ─────────────────────── */

async function backfillThumbs() {
  const todo = state.places.filter(p => p.photo && !p.thumb);
  for (const p of todo) {
    try { await patchPlace(p.id, { thumb: await makeThumb(p.photo) }); } catch { /* foto dañada */ }
    await new Promise(r => (window.requestIdleCallback || setTimeout)(r));
  }
}

/* ── Arranque ─────────────────────────────────────────── */

async function boot() {
  initTooltips();
  hydrateIcons(document);
  initSidebar();
  try {
    await loadAll();
  } catch (err) {
    console.error(err);
    toast('No se pudo abrir tu base de datos local: ' + err.message, { icon: 'info', tone: 'error', timeout: 10000 });
  }

  if (!window.maplibregl) {
    toast('No se pudo cargar el motor de mapas. Revisa tu conexión.', { icon: 'info', tone: 'error', timeout: 10000 });
  } else initMap();

  initEditor({
    pickOnMap: d => {
      go('map');
      const at = d.lat != null ? { lat: d.lat, lng: d.lng } : mv.center();
      setTimeout(() => { ex.startPlacing(at, null, d); if (d.lat != null) mv.flyTo([d.lng, d.lat], 16.5); }, 450);
    },
    onSaved: (place, isNew) => {
      if (document.body.dataset.mode === 'explore') ex.select(place.id, { fly: isNew });
    },
    onDelete: id => removeWithUndo(id),
    mapCenter: () => (mv?.map ? mv.center() : null),
  });

  initViewEvents();
  $('#import-file').addEventListener('change', e => { if (e.target.files[0]) importData(e.target.files[0]); e.target.value = ''; });
  $('#lightbox').addEventListener('click', () => { const lb = $('#lightbox'); lb.classList.remove('open'); setTimeout(() => { lb.hidden = true; }, 200); });

  subscribe((reason, payload) => {
    if (reason !== 'places') return;
    paintNav();
    if (document.body.dataset.mode !== 'explore' && !payload?.quiet) renderView();
    else if (document.body.dataset.mode !== 'explore' && ['places', 'pending', 'favorites'].includes(route.name)) renderPlist(route.name);
  });

  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); }
    if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && !isEditorOpen()) {
      e.preventDefault(); openEditor();
    }
  });

  let resizeT;
  addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => mv?.resize(), 120); });
  addEventListener('hashchange', onRoute);
  onRoute();
  requestAnimationFrame(() => document.body.classList.remove('is-booting'));

  if (prefs.startAtLocation && mv) {
    const s = await locationPermission();
    if (s === 'granted' || s === 'prompt') ex.locateMe({ fly: true, offerAdd: false });
  }
  setTimeout(backfillThumbs, 1500);

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();

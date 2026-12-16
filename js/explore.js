/* ═══════════════════════════════════════════════════════════════
   Modo exploración: búsqueda, filtros, lista, controles de cámara,
   tarjeta del pin, panel de detalles y colocación de pines.
═══════════════════════════════════════════════════════════════ */

import { $, $$, esc, setIcon, toast, stars, timeAgo, fmtDate, debounce, hydrateIcons } from './ui.js';
import { icon } from './icons.js';
import { CATEGORIES, STATUSES, category, status as statusOf, subtitle, applyFilters, sortPlaces, activeFilterCount, emptyFilters, distanceKm } from './model.js';
import { state, byId, subscribe, toggleFavorite, setStatus, patchPlace } from './state.js';
import { prefs, savePrefs } from './store.js';
import { geocode, reverseGeocode, locateOnce } from './geo.js';

let mv;            // MapView
let app;           // { go(route), edit(id, seed), remove(id), share(id) }
let placing = null; // { lngLat, addr, resumeDraft }

export const filteredPlaces = () => applyFilters(state.places, state.filters);

export function initExplore(mapView, appHooks) {
  mv = mapView; app = appHooks;

  setIcon($('#ex-back'), 'arrow-left');
  setIcon($('#ex-panel-toggle'), 'panel-left');
  setIcon($('#ctl-zoom-in'), 'plus');
  setIcon($('#ctl-zoom-out'), 'minus');
  setIcon($('#ctl-rotate'), 'rotate-cw');
  setIcon($('#ctl-layer'), 'layers');
  setIcon($('#ctl-locate'), 'locate-fixed');
  $('#compass-needle').innerHTML = icon('navigation', 17);

  $('#ex-back').addEventListener('click', () => app.go('overview'));
  $('#ex-panel-toggle').addEventListener('click', () => setPanel(!document.body.classList.contains('panel-open')));
  setPanel(prefs.explorePanelOpen && innerWidth > 760, false);

  // Controles de cámara
  $('#ctl-zoom-in').addEventListener('click', () => mv.zoomBy(1));
  $('#ctl-zoom-out').addEventListener('click', () => mv.zoomBy(-1));
  $('#ctl-compass').addEventListener('click', () => mv.resetNorth());
  $('#ctl-rotate').addEventListener('click', () => mv.rotate(45));
  $('#ctl-tilt').addEventListener('click', () => mv.cycleTilt());
  $('#ctl-3d').addEventListener('click', () => {
    const on = !(prefs.buildings3d || prefs.terrain);
    savePrefs({ buildings3d: on, terrain: on });
    mv.applyPrefs();
    if (on && mv.pitch() < 30) mv.map.easeTo({ pitch: 55, duration: 700 });
    if (!on) mv.map.easeTo({ pitch: 0, duration: 600 });
    paintControls();
    toast(on ? 'Vista 3D activada' : 'Vista 2D', { icon: on ? 'box' : 'map', timeout: 1800 });
  });
  $('#ctl-layer').addEventListener('click', () => {
    savePrefs({ baseLayer: prefs.baseLayer === 'satellite' ? 'map' : 'satellite' });
    mv.applyPrefs();
    paintControls();
    toast(prefs.baseLayer === 'satellite' ? 'Vista satélite' : 'Vista de mapa', { icon: 'layers', timeout: 1800 });
  });
  $('#ctl-locate').addEventListener('click', () => locateMe());

  initSearch();
  initChips();
  initPanel();
  initPlacing();

  $('#ex-add').addEventListener('click', () => startPlacing(mv.center()));

  // Atajos de teclado
  document.addEventListener('keydown', e => {
    if (document.body.dataset.mode !== 'explore') return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
    if (e.key === '/' && !typing) { e.preventDefault(); $('#ex-q').focus(); }
    if (e.key === 'Escape' && !typing) {
      if (placing) cancelPlacing();
      else if (!$('#drawer').hidden) closeDrawer();
      else if (state.selectedId) select(null);
    }
  });

  subscribe((reason, payload) => {
    if (reason !== 'places' && reason !== 'load') return;
    refresh();
    if (payload?.deleted && payload.id === cardId) hideCard();
    else if (cardId && byId(cardId)) renderCard(byId(cardId));
    if (!$('#drawer').hidden && drawerId) byId(drawerId) ? renderDrawer(byId(drawerId)) : closeDrawer();
  });

  paintControls();
}

/* ── Panel lateral ──────────────────────────────────────── */

function setPanel(open, save = true) {
  if (open && innerWidth <= 760 && state.selectedId) select(null);
  document.body.classList.toggle('panel-open', open);
  $('#ex-panel-toggle').setAttribute('aria-pressed', String(open));
  $('#ex-panel-toggle').dataset.tip = open ? 'Ocultar lista' : 'Mostrar lista';
  if (save) savePrefs({ explorePanelOpen: open });
}

function initPanel() {
  const sort = $('#ex-sort');
  sort.value = prefs.sort;
  sort.addEventListener('change', async () => {
    if (sort.value === 'distance' && !state.userPos) {
      const ok = await locateMe({ fly: false });
      if (!ok) { sort.value = prefs.sort; return; }
    }
    savePrefs({ sort: sort.value });
    renderList();
  });
  const list = $('#ex-list');
  list.addEventListener('click', e => {
    const li = e.target.closest('[data-id]');
    if (li) select(li.dataset.id, { fly: true });
  });
  list.addEventListener('pointerover', e => {
    const li = e.target.closest('[data-id]');
    $$('.pin.is-hover').forEach(p => p.classList.remove('is-hover'));
    if (li) mv.markers.get(li.dataset.id)?.el.classList.add('is-hover');
  });
  list.addEventListener('pointerleave', () => $$('.pin.is-hover').forEach(p => p.classList.remove('is-hover')));
}

function renderList() {
  const list = sortPlaces(filteredPlaces(), prefs.sort, state.userPos);
  $('#ex-count').textContent = list.length;
  const ul = $('#ex-list');
  if (!state.places.length) {
    ul.innerHTML = `<li class="empty-mini">${icon('map-pin', 22)}<strong>Aún no tienes lugares</strong><span>Haz clic en el mapa o usa “Agregar lugar”.</span></li>`;
    return;
  }
  if (!list.length) {
    ul.innerHTML = `<li class="empty-mini">${icon('search', 22)}<strong>Nada coincide</strong><span>Prueba con otros filtros.</span><button class="btn btn-ghost btn-sm" data-reset>Limpiar filtros</button></li>`;
    ul.querySelector('[data-reset]').addEventListener('click', resetFilters);
    return;
  }
  ul.innerHTML = list.map(p => {
    const c = category(p.category);
    const dist = state.userPos ? `<span class="dist">${fmtDist(distanceKm(state.userPos, p))}</span>` : '';
    return `<li class="row ${p.id === state.selectedId ? 'is-active' : ''}" data-id="${esc(p.id)}" tabindex="0">
      ${thumbHTML(p, 40)}
      <div class="row-main">
        <div class="row-title">${esc(p.name)}${p.favorite ? `<span class="fav-dot" aria-label="Favorito">${icon('heart', 11)}</span>` : ''}</div>
        <div class="row-sub"><span class="cdot" style="--c:${c.color}"></span>${esc(c.label)}${p.rating ? ` · ${p.rating}★` : ''}</div>
      </div>
      ${dist || `<span class="status-mini s-${p.status}">${esc(statusOf(p.status).label)}</span>`}
    </li>`;
  }).join('');
}

export const fmtDist = km => km < 1 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;

export function thumbHTML(p, size = 40) {
  const c = category(p.category);
  const src = p.thumb || p.photo;
  return src
    ? `<img class="thumb" src="${esc(src)}" alt="" loading="lazy" width="${size}" height="${size}" style="--s:${size}px" />`
    : `<span class="thumb thumb-ico" style="--c:${c.color};--s:${size}px">${icon(c.icon, Math.round(size * 0.42))}</span>`;
}

/* ── Filtros ───────────────────────────────────────────── */

const STATUS_CHIPS = [
  { key: 'fav', label: 'Favoritos', icon: 'heart' },
  ...STATUSES.map(s => ({ key: 's:' + s.id, label: s.label, icon: s.icon })),
];

function initChips() {
  const box = $('#ex-chips');
  box.innerHTML = `
    <button class="chip chip-reset" data-k="all">Todos</button>
    ${STATUS_CHIPS.map(c => `<button class="chip" data-k="${c.key}" aria-pressed="false">${icon(c.icon, 14)}<span>${c.label}</span></button>`).join('')}
    <span class="chip-sep"></span>
    ${CATEGORIES.map(c => `<button class="chip chip-cat" data-k="c:${c.id}" style="--c:${c.color}" aria-pressed="false">${icon(c.icon, 14)}<span>${c.label}</span></button>`).join('')}
    <span class="chip-sep"></span>
    <button class="chip" data-k="rating" aria-pressed="false">${icon('star', 14)}<span id="chip-rating-l">Calificación</span></button>`;
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    const f = state.filters, k = b.dataset.k;
    if (k === 'all') return resetFilters();
    if (k === 'fav') f.favorite = !f.favorite;
    else if (k === 'rating') f.minRating = f.minRating === 0 ? 3 : f.minRating === 3 ? 4 : f.minRating === 4 ? 5 : 0;
    else {
      const [t, id] = k.split(':');
      const set = t === 's' ? f.statuses : f.categories;
      set.has(id) ? set.delete(id) : set.add(id);
    }
    refresh();
  });
}

function paintChips() {
  const f = state.filters;
  for (const b of $$('#ex-chips [data-k]')) {
    const k = b.dataset.k;
    let on = false;
    if (k === 'all') on = activeFilterCount(f) === 0;
    else if (k === 'fav') on = f.favorite;
    else if (k === 'rating') on = f.minRating > 0;
    else { const [t, id] = k.split(':'); on = (t === 's' ? f.statuses : f.categories).has(id); }
    b.classList.toggle('on', on);
    if (k !== 'all') b.setAttribute('aria-pressed', String(on));
  }
  $('#chip-rating-l').textContent = f.minRating ? (f.minRating === 5 ? '5 estrellas' : `${f.minRating}+ estrellas`) : 'Calificación';
}

export function resetFilters() {
  const q = state.filters.q;
  state.filters = emptyFilters();
  state.filters.q = q;
  refresh();
}

/** Aplica filtros desde fuera (p. ej. desde el dashboard). */
export function setFilters(patch) {
  state.filters = { ...emptyFilters(), ...patch };
  $('#ex-q').value = state.filters.q || '';
  refresh();
}

/** Actualiza mapa, lista y chips sin recargar nada más. */
export function refresh() {
  const list = filteredPlaces();
  mv.setPlaces(list);
  paintChips();
  renderList();
}

/* ── Búsqueda ──────────────────────────────────────────── */

function initSearch() {
  const q = $('#ex-q');
  const box = $('#ex-results');
  let items = [];
  let active = -1;

  const render = (local, remote, loading) => {
    items = [...local.map(p => ({ type: 'place', p })), ...remote.map(r => ({ type: 'geo', r }))];
    active = items.length ? 0 : -1;
    if (!q.value.trim()) { box.classList.add('hidden'); return; }
    let html = '';
    if (local.length) {
      html += `<div class="res-group">Tus lugares</div>` + local.map((p, i) => {
        const c = category(p.category);
        return `<button class="res" data-i="${i}" role="option"><span class="res-ico" style="--c:${c.color}">${icon(c.icon, 14)}</span><span><strong>${esc(p.name)}</strong><small>${esc(p.address || subtitle(p))}</small></span></button>`;
      }).join('');
    }
    if (remote.length || loading) {
      html += `<div class="res-group">Direcciones ${loading ? '<span class="spinner"></span>' : ''}</div>`;
      html += remote.map((r, i) => `<button class="res" data-i="${local.length + i}" role="option"><span class="res-ico">${icon('map-pin', 14)}</span><span><strong>${esc(r.name)}</strong><small>${esc(r.address)}</small></span></button>`).join('');
    }
    if (!html) html = `<div class="res-empty">Sin coincidencias</div>`;
    box.innerHTML = html;
    box.classList.remove('hidden');
    paintActive();
  };
  const paintActive = () => $$('.res', box).forEach((b, i) => b.classList.toggle('is-active', i === active));

  const remoteSearch = debounce(async (text, local) => {
    try {
      const remote = await geocode(text, mv.center());
      if (q.value.trim() === text) render(local, remote, false);
    } catch (err) {
      if (err.name !== 'AbortError' && q.value.trim() === text) render(local, [], false);
    }
  }, 380);

  q.addEventListener('input', () => {
    const text = q.value.trim();
    state.filters.q = text;
    refresh();
    const local = filteredPlaces().slice(0, 5);
    if (text.length >= 3) { render(local, [], true); remoteSearch(text, local); }
    else render(local, [], false);
  });
  q.addEventListener('focus', () => { if (q.value.trim()) box.classList.remove('hidden'); });
  q.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(items.length - 1, active + 1); paintActive(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); paintActive(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[active]) choose(items[active]); }
    else if (e.key === 'Escape') { q.value = ''; q.dispatchEvent(new Event('input')); q.blur(); }
  });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#ex-search')) box.classList.add('hidden'); });
  box.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) choose(items[Number(b.dataset.i)]); });

  function choose(it) {
    box.classList.add('hidden');
    q.blur();
    if (it.type === 'place') {
      select(it.p.id, { fly: true });
    } else {
      // Dirección: llevar el mapa y ofrecer guardarla
      q.value = ''; state.filters.q = ''; refresh();
      mv.flyTo([it.r.lng, it.r.lat], 17);
      startPlacing({ lat: it.r.lat, lng: it.r.lng }, { name: it.r.name, address: it.r.address, city: it.r.city });
    }
  }
}

/* ── Selección, tarjeta y detalles ─────────────────────── */

let cardId = null;
let drawerId = null;

export function select(id, { fly = false } = {}) {
  if (placing) cancelPlacing();
  state.selectedId = id;
  mv.select(id);
  $$('#ex-list .row').forEach(r => r.classList.toggle('is-active', r.dataset.id === id));
  if (!id) { hideCard(); return; }
  const p = byId(id);
  if (!p) return;
  // Si el filtro oculta el lugar, lo mostramos igualmente
  if (!filteredPlaces().some(x => x.id === id)) mv.setPlaces([...filteredPlaces(), p]);
  renderCard(p);
  if (fly) mv.flyToPlace(p, { offset: cardOffset() });
  if (innerWidth <= 760) setPanel(false, false);
}

const cardOffset = () => innerWidth <= 760 ? [0, -innerHeight * 0.18] : [document.body.classList.contains('panel-open') ? 170 : 0, 0];

function renderCard(p) {
  cardId = p.id;
  const c = category(p.category);
  const card = $('#place-card');
  const photo = p.photo || p.thumb;
  card.innerHTML = `
    ${photo ? `<button class="pc-photo" data-act="photo" aria-label="Ver foto"><img src="${esc(photo)}" alt="" /></button>` : ''}
    <button class="icon-btn pc-close" data-act="close" aria-label="Cerrar">${icon('x', 16)}</button>
    <div class="pc-body">
      <div class="pc-cat"><span class="cdot" style="--c:${c.color}"></span>${esc(subtitle(p))}</div>
      <h3 class="pc-title">${esc(p.name)}</h3>
      ${p.address ? `<div class="pc-addr">${esc(p.address)}</div>` : ''}
      <div class="pc-meta">${p.rating ? stars(p.rating) : '<span class="muted small">Sin calificar</span>'}
        ${state.userPos ? `<span class="muted small">· ${fmtDist(distanceKm(state.userPos, p))}</span>` : ''}</div>
      ${p.description || p.notes ? `<p class="pc-desc">${esc(p.description || p.notes)}</p>` : ''}
      <div class="pc-status">
        <label class="status-select s-${p.status}">
          ${icon(statusOf(p.status).icon, 14)}
          <select data-act="status" aria-label="Estado">${STATUSES.map(s => `<option value="${s.id}" ${s.id === p.status ? 'selected' : ''}>${s.label}</option>`).join('')}</select>
          ${icon('chevron-down', 13)}
        </label>
      </div>
    </div>
    <div class="pc-actions">
      <button class="pc-act ${p.favorite ? 'on' : ''}" data-act="fav" aria-pressed="${p.favorite}" data-tip="${p.favorite ? 'Quitar de favoritos' : 'Marcar favorito'}">${icon('heart', 16)}</button>
      <button class="pc-act" data-act="edit" data-tip="Editar">${icon('pencil', 16)}</button>
      <button class="pc-act" data-act="share" data-tip="Compartir">${icon('share-2', 16)}</button>
      <button class="pc-act danger" data-act="delete" data-tip="Eliminar">${icon('trash-2', 16)}</button>
      <button class="btn btn-ghost btn-sm pc-more" data-act="details">Detalles ${icon('chevron-right', 14)}</button>
    </div>`;
  card.hidden = false;
  requestAnimationFrame(() => card.classList.add('open'));
}

function hideCard() {
  cardId = null;
  const card = $('#place-card');
  card.classList.remove('open');
  setTimeout(() => { if (!cardId) card.hidden = true; }, 220);
}

async function cardAction(act, id, el) {
  const p = byId(id);
  if (!p) return;
  if (act === 'close') return select(null);
  if (act === 'fav') {
    const u = await toggleFavorite(id);
    toast(u.favorite ? 'Añadido a favoritos' : 'Quitado de favoritos', { icon: 'heart', timeout: 1800 });
  }
  if (act === 'edit') app.edit(id);
  if (act === 'share') app.share(id);
  if (act === 'delete') app.remove(id);
  if (act === 'details') openDrawer(id);
  if (act === 'photo') app.lightbox(p.photo || p.thumb);
  if (act === 'status') {
    await setStatus(id, el.value);
    toast(`Estado: ${statusOf(el.value).label}`, { icon: statusOf(el.value).icon, timeout: 1800 });
  }
  if (act === 'gmaps') window.open(`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`, '_blank', 'noopener');
  if (act === 'copy') {
    navigator.clipboard?.writeText(`${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`);
    toast('Coordenadas copiadas', { icon: 'copy', timeout: 1600 });
  }
}

function bindActions(root, getId) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.tagName === 'SELECT') return;
    cardAction(b.dataset.act, getId(), b);
  });
  root.addEventListener('change', e => {
    if (e.target.matches('select[data-act]')) cardAction(e.target.dataset.act, getId(), e.target);
  });
}

export function openDrawer(id) {
  const p = byId(id);
  if (!p) return;
  drawerId = id;
  renderDrawer(p);
  const d = $('#drawer');
  d.hidden = false;
  requestAnimationFrame(() => d.classList.add('open'));
  // Completar dirección si falta (una sola consulta)
  if (!p.address) reverseGeocode(p.lat, p.lng).then(r => { if (r) patchPlace(id, { address: r.address, city: r.city }); });
}

export function closeDrawer() {
  drawerId = null;
  const d = $('#drawer');
  d.classList.remove('open');
  setTimeout(() => { if (!drawerId) d.hidden = true; }, 260);
}

function renderDrawer(p) {
  const c = category(p.category);
  const photo = p.photo || p.thumb;
  const info = [
    ['map-pin', 'Dirección', p.address || '<span class="muted">Buscando dirección…</span>', true],
    ['crosshair', 'Coordenadas', `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} <button class="link-btn" data-act="copy">Copiar</button>`, true],
    ['calendar', 'Guardado', `${fmtDate(p.createdAt)} <span class="muted">· ${timeAgo(p.createdAt)}</span>`, true],
    p.updatedAt && p.updatedAt !== p.createdAt ? ['pencil', 'Actualizado', timeAgo(p.updatedAt), true] : null,
    p.schedule ? ['clock', 'Horario', esc(p.schedule), true] : null,
    p.price ? ['tag', 'Precio', esc(p.price), true] : null,
    p.url ? ['external-link', 'Enlace', `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url.replace(/^https?:\/\//, '').slice(0, 40))}</a>`, true] : null,
  ].filter(Boolean);
  $('#drawer').innerHTML = `
    <header class="dr-head">
      <button class="icon-btn" data-act="close-drawer" aria-label="Cerrar detalles">${icon('x', 18)}</button>
      <div class="dr-head-actions">
        <button class="icon-btn ${p.favorite ? 'on-fav' : ''}" data-act="fav" aria-pressed="${p.favorite}" data-tip="Favorito">${icon('heart', 17)}</button>
        <button class="icon-btn" data-act="share" data-tip="Compartir">${icon('share-2', 17)}</button>
        <button class="icon-btn" data-act="edit" data-tip="Editar">${icon('pencil', 17)}</button>
      </div>
    </header>
    <div class="dr-scroll">
      ${photo ? `<button class="dr-photo" data-act="photo"><img src="${esc(photo)}" alt="Foto de ${esc(p.name)}" /></button>` : `<div class="dr-photo dr-photo-empty" style="--c:${c.color}">${icon(c.icon, 34)}</div>`}
      <div class="dr-body">
        <div class="pc-cat"><span class="cdot" style="--c:${c.color}"></span>${esc(subtitle(p))}</div>
        <h2 class="dr-title">${esc(p.name)}</h2>
        <div class="dr-row">
          <label class="status-select s-${p.status}">${icon(statusOf(p.status).icon, 14)}
            <select data-act="status" aria-label="Estado">${STATUSES.map(s => `<option value="${s.id}" ${s.id === p.status ? 'selected' : ''}>${s.label}</option>`).join('')}</select>${icon('chevron-down', 13)}</label>
          ${p.rating ? stars(p.rating, 15) : '<span class="muted small">Sin calificar</span>'}
        </div>
        ${p.description ? `<section class="dr-sec"><h4>Descripción</h4><p>${esc(p.description)}</p></section>` : ''}
        ${p.notes ? `<section class="dr-sec"><h4>Notas</h4><p>${esc(p.notes)}</p></section>` : ''}
        ${p.tags.length ? `<section class="dr-sec"><h4>Etiquetas</h4><div class="tags">${p.tags.map(t => `<span class="tag">#${esc(t)}</span>`).join('')}</div></section>` : ''}
        <section class="dr-sec"><h4>Información</h4><dl class="info">
          ${info.map(([ic, k, v]) => `<div><dt>${icon(ic, 14)}${k}</dt><dd>${v === p.address ? esc(v) : v}</dd></div>`).join('')}
        </dl></section>
        <div class="dr-foot">
          <button class="btn btn-ghost" data-act="gmaps">${icon('external-link', 15)} Abrir en Google Maps</button>
          <button class="btn btn-danger-ghost" data-act="delete">${icon('trash-2', 15)} Eliminar</button>
        </div>
      </div>
    </div>`;
}

/* ── Colocar un pin (agregar lugar) ─────────────────────── */

function initPlacing() {
  bindActions($('#place-card'), () => cardId);
  bindActions($('#drawer'), () => drawerId);
  $('#drawer').addEventListener('click', e => { if (e.target.closest('[data-act="close-drawer"]')) closeDrawer(); });

  $('#place-hint-cancel').addEventListener('click', () => cancelPlacing());
  $('#place-hint-ok').addEventListener('click', () => {
    if (!placing) return;
    const { lngLat, info, resumeDraft } = placing;
    const seed = { lat: lngLat.lat, lng: lngLat.lng, address: info?.address || '', city: info?.city || '' };
    if (!resumeDraft && info?.name && info.useName) seed.name = info.name;
    cancelPlacing();
    resumeDraft ? app.resumeEdit(resumeDraft, seed) : app.edit(null, seed);
  });
}

export function onMapClick(lngLat) {
  if (placing) return movePlacing(lngLat);
  if (state.selectedId) return select(null);
  startPlacing(lngLat);
}

export function startPlacing(lngLat, info = null, resumeDraft = null) {
  if (state.selectedId) select(null);
  placing = { lngLat, info: info ? { ...info, useName: true } : null, resumeDraft };
  document.body.classList.add('is-placing');
  mv.showGhost([lngLat.lng, lngLat.lat], ll => movePlacing(ll, true));
  const hint = $('#place-hint');
  hint.hidden = false;
  requestAnimationFrame(() => hint.classList.add('open'));
  $('#place-hint-ok').disabled = false;
  if (info) $('#place-hint-addr').textContent = info.address || info.name;
  else lookupAddress(lngLat);
}

function movePlacing(lngLat, fromDrag = false) {
  if (!placing) return;
  placing.lngLat = { lat: lngLat.lat, lng: lngLat.lng };
  placing.info = null;
  if (!fromDrag) mv.ghost?.setLngLat([lngLat.lng, lngLat.lat]);
  lookupAddress(placing.lngLat);
}

const lookupAddress = debounce(async ll => {
  const el = $('#place-hint-addr');
  el.innerHTML = '<span class="spinner"></span> Buscando dirección…';
  const r = await reverseGeocode(ll.lat, ll.lng);
  if (!placing || placing.lngLat.lat !== ll.lat) return;
  placing.info = r ? { ...r, useName: false } : null;
  el.textContent = r?.address || `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`;
}, 250);

export function cancelPlacing() {
  placing = null;
  document.body.classList.remove('is-placing');
  mv.clearGhost();
  const hint = $('#place-hint');
  hint.classList.remove('open');
  setTimeout(() => { if (!placing) hint.hidden = true; }, 220);
  $('#place-hint-addr').textContent = 'Haz clic en el mapa o arrastra el pin';
}

/* ── Ubicación actual ──────────────────────────────────── */

export async function locateMe({ fly = true, offerAdd = true } = {}) {
  const btn = $('#ctl-locate');
  btn.classList.add('is-loading');
  try {
    const pos = await locateOnce();
    state.userPos = pos;
    mv.showUser(pos);
    if (fly) mv.flyTo([pos.lng, pos.lat], 16.5);
    renderList();
    if (offerAdd) toast('Estás aquí', { icon: 'locate-fixed', action: 'Agregar lugar aquí', onAction: () => startPlacing(pos), timeout: 5500 });
    return pos;
  } catch (err) {
    toast(err.message, { icon: 'info', tone: 'warn', timeout: 6500, action: err.code === 'denied' ? 'Buscar dirección' : undefined, onAction: () => $('#ex-q').focus() });
    return null;
  } finally {
    btn.classList.remove('is-loading');
  }
}

/* ── Controles ─────────────────────────────────────────── */

export function paintControls() {
  const on3d = prefs.buildings3d || prefs.terrain;
  $('#ctl-3d').classList.toggle('on', on3d);
  $('#ctl-3d').setAttribute('aria-pressed', String(on3d));
  $('#ctl-layer').classList.toggle('on', prefs.baseLayer === 'satellite');
  $('#ctl-layer').dataset.tip = prefs.baseLayer === 'satellite' ? 'Ver mapa' : 'Ver satélite';
}

export function onCamera() {
  $('#compass-needle').style.transform = `rotate(${-mv.bearing()}deg)`;
  $('#tilt-label').textContent = `${Math.round(mv.pitch())}°`;
  $('#ctl-compass').classList.toggle('on', Math.abs(mv.bearing()) > 0.5);
}

export { hydrateIcons };

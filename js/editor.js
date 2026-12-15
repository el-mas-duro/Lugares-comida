/* ═══════════════════════════════════════════════════════════════
   Editor de lugares (crear / editar)
═══════════════════════════════════════════════════════════════ */

import { $, esc, setIcon, toast, readFile, compressImage, makeThumb, genId, debounce } from './ui.js';
import { icon } from './icons.js';
import { CATEGORIES, STATUSES } from './model.js';
import { byId, savePlace } from './state.js';
import { geocode, reverseGeocode } from './geo.js';

let draft = null;        // datos del formulario mientras está abierto
let hooks = {};          // { pickOnMap(draft), onSaved(place), onDelete(id), mapCenter() }

const scrim = () => $('#editor-scrim');

export function initEditor(h) {
  hooks = h;
  setIcon($('#ed-close'), 'x');
  setIcon($('#ed-photo-remove'), 'x', 14);

  $('#ed-cats').innerHTML = CATEGORIES.map(c =>
    `<button type="button" class="cat-opt" role="radio" data-cat="${c.id}" style="--c:${c.color}" aria-checked="false">
      <span class="cat-dot">${icon(c.icon, 15)}</span><span>${esc(c.label)}</span></button>`).join('');
  $('#ed-status').innerHTML = STATUSES.map(s =>
    `<button type="button" role="radio" data-status="${s.id}" aria-checked="false">${icon(s.icon, 14)}<span>${esc(s.label)}</span></button>`).join('');
  $('#ed-rating').innerHTML = [1, 2, 3, 4, 5].map(n =>
    `<button type="button" role="radio" data-v="${n}" aria-label="${n} estrellas">${icon('star', 20)}</button>`).join('');

  $('#ed-cats').addEventListener('click', e => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    draft.category = b.dataset.cat; paint();
  });
  $('#ed-status').addEventListener('click', e => {
    const b = e.target.closest('[data-status]'); if (!b) return;
    draft.status = b.dataset.status; paint();
  });
  $('#ed-rating').addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const v = Number(b.dataset.v);
    draft.rating = draft.rating === v ? 0 : v; paint();
  });
  $('#ed-fav').addEventListener('click', () => { draft.favorite = !draft.favorite; paint(); });

  // Etiquetas
  const tagInput = $('#ed-tags');
  tagInput.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ',') && tagInput.value.trim()) {
      e.preventDefault();
      addTag(tagInput.value);
      tagInput.value = '';
    } else if (e.key === 'Backspace' && !tagInput.value && draft.tags.length) {
      draft.tags.pop(); paintTags();
    }
  });
  tagInput.addEventListener('blur', () => { if (tagInput.value.trim()) { addTag(tagInput.value); tagInput.value = ''; } });
  $('#ed-tagbox').addEventListener('click', e => {
    const x = e.target.closest('[data-rm]');
    if (x) { draft.tags.splice(Number(x.dataset.rm), 1); paintTags(); }
    else tagInput.focus();
  });

  // Foto
  $('#ed-photo').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const raw = await readFile(f);
      draft.photo = await compressImage(raw);
      draft.thumb = await makeThumb(draft.photo);
      paintPhoto();
    } catch (err) { toast(err.message, { icon: 'info', tone: 'warn' }); }
    e.target.value = '';
  });
  $('#ed-photo-remove').addEventListener('click', () => { draft.photo = ''; draft.thumb = ''; paintPhoto(); });

  // Búsqueda de ubicación
  const locq = $('#ed-locq');
  const results = $('#ed-loc-results');
  const runSearch = debounce(async q => {
    if (q.length < 3) { results.classList.add('hidden'); return; }
    results.innerHTML = '<div class="res-loading"><span class="spinner"></span>Buscando…</div>';
    results.classList.remove('hidden');
    try {
      const near = hooks.mapCenter?.();
      const list = await geocode(q, near);
      results.innerHTML = list.length ? list.map((r, i) =>
        `<button type="button" class="res" data-i="${i}">${icon('map-pin', 15)}<span><strong>${esc(r.name)}</strong><small>${esc(r.address)}</small></span></button>`).join('')
        : '<div class="res-empty">Sin resultados para esa búsqueda</div>';
      results._list = list;
    } catch (err) {
      if (err.name !== 'AbortError') results.innerHTML = '<div class="res-empty">No se pudo buscar. Revisa tu conexión.</div>';
    }
  }, 350);
  locq.addEventListener('input', () => runSearch(locq.value.trim()));
  results.addEventListener('click', e => {
    const b = e.target.closest('[data-i]'); if (!b) return;
    const r = results._list[Number(b.dataset.i)];
    setLocation({ lat: r.lat, lng: r.lng, address: r.address, city: r.city });
    if (!$('#ed-name').value.trim()) $('#ed-name').value = r.name;
    results.classList.add('hidden');
    locq.value = '';
  });
  locq.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('[data-i]')?.click(); } });

  $('#ed-pick-map').addEventListener('click', () => {
    collect();
    const d = draft;
    close(true);
    hooks.pickOnMap?.(d);
  });

  $('#ed-close').addEventListener('click', () => close());
  $('#ed-cancel').addEventListener('click', () => close());
  scrim().addEventListener('mousedown', e => { if (e.target === scrim()) close(); });
  scrim().addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  $('#ed-delete').addEventListener('click', () => { const id = draft.id; close(); hooks.onDelete?.(id); });
  $('#editor').addEventListener('submit', onSubmit);
}

function addTag(v) {
  v.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean).forEach(t => {
    if (!draft.tags.some(x => x.toLowerCase() === t.toLowerCase())) draft.tags.push(t);
  });
  paintTags();
}

function paintTags() {
  const box = $('#ed-tagbox');
  box.querySelectorAll('.chip-tag').forEach(n => n.remove());
  const input = $('#ed-tags');
  draft.tags.forEach((t, i) => {
    const s = document.createElement('span');
    s.className = 'chip-tag';
    s.innerHTML = `${esc(t)}<button type="button" data-rm="${i}" aria-label="Quitar ${esc(t)}">${icon('x', 12)}</button>`;
    box.insertBefore(s, input);
  });
}

function paintPhoto() {
  const img = $('#ed-photo-img');
  const has = !!draft.photo;
  img.hidden = !has;
  if (has) img.src = draft.photo;
  $('#ed-photo-remove').hidden = !has;
  $('#ed-photo-drop').classList.toggle('has-photo', has);
}

function paintLocation() {
  const t = $('#ed-loc-text');
  if (draft.lat != null && !Number.isNaN(draft.lat)) {
    t.textContent = draft.address || `${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}`;
    t.classList.remove('muted');
    $('#ed-loc-picked').classList.add('ok');
  } else {
    t.textContent = 'Sin ubicación todavía';
    t.classList.add('muted');
    $('#ed-loc-picked').classList.remove('ok');
  }
  $('#ed-address').value = draft.address || '';
}

function paint() {
  for (const b of $('#ed-cats').children) b.setAttribute('aria-checked', String(b.dataset.cat === draft.category));
  for (const b of $('#ed-status').children) b.setAttribute('aria-checked', String(b.dataset.status === draft.status));
  for (const b of $('#ed-rating').children) b.classList.toggle('on', Number(b.dataset.v) <= draft.rating);
  const fav = $('#ed-fav');
  fav.setAttribute('aria-pressed', String(!!draft.favorite));
  fav.classList.toggle('on', !!draft.favorite);
}

function setLocation(loc) {
  Object.assign(draft, loc);
  paintLocation();
}

/** Abre el editor. `seed` puede traer lat/lng/name/address de una búsqueda o del mapa. */
export function openEditor(id = null, seed = {}) {
  const p = id ? byId(id) : null;
  const base = p ? structuredClone(p) : {
    id: null, name: '', category: 'restaurantes', status: 'por_visitar', rating: 0, favorite: false,
    description: '', notes: '', tags: [], photo: '', thumb: '', schedule: '', price: '', url: '', address: '', city: '',
    lat: null, lng: null,
  };
  showDraft({ ...base, ...seed });
}

/** Vuelve al editor después de elegir ubicación en el mapa (conserva lo escrito). */
export function resumeEditor(d, loc) {
  showDraft({ ...d, ...loc, address: loc.address || '', city: loc.city || '' });
}

function showDraft(d) {
  draft = d;
  draft.tags = [...(draft.tags || [])];
  const isEdit = !!draft.id;
  $('#ed-title').textContent = isEdit ? 'Editar lugar' : 'Nuevo lugar';
  $('#ed-save').textContent = isEdit ? 'Guardar cambios' : 'Guardar lugar';
  $('#ed-delete').hidden = !isEdit;
  $('#ed-name').value = draft.name || '';
  $('#ed-desc').value = draft.description || '';
  $('#ed-notes').value = draft.notes || '';
  $('#ed-schedule').value = draft.schedule || '';
  $('#ed-price').value = draft.price || '';
  $('#ed-url').value = draft.url || '';
  $('#ed-locq').value = '';
  $('#ed-loc-results').classList.add('hidden');
  $('#editor').querySelector('details.more').open = !!(draft.notes || draft.schedule || draft.price || draft.url);
  paint(); paintTags(); paintPhoto(); paintLocation();

  // Sin dirección: intentar completarla
  if (draft.lat != null && !draft.address) {
    const at = { lat: draft.lat, lng: draft.lng };
    reverseGeocode(at.lat, at.lng).then(r => {
      if (!r || !draft || draft.lat !== at.lat) return;
      draft.address = r.address; draft.city = r.city;
      if (!$('#ed-name').value.trim() && r.name && r.kind && !/house|residential|road|street|yes/.test(r.kind)) $('#ed-name').value = r.name;
      paintLocation();
    });
  }

  const s = scrim();
  s.hidden = false;
  requestAnimationFrame(() => s.classList.add('open'));
  setTimeout(() => (draft.lat == null ? $('#ed-locq') : $('#ed-name')).focus({ preventScroll: true }), 60);
}

function collect() {
  draft.name = $('#ed-name').value.trim();
  draft.description = $('#ed-desc').value.trim();
  draft.notes = $('#ed-notes').value.trim();
  draft.schedule = $('#ed-schedule').value.trim();
  draft.price = $('#ed-price').value.trim();
  draft.url = $('#ed-url').value.trim();
  draft.address = $('#ed-address').value.trim();
}

export function isEditorOpen() { return !scrim().hidden; }

function close(keepDraft = false) {
  const s = scrim();
  s.classList.remove('open');
  setTimeout(() => { s.hidden = true; }, 220);
  if (!keepDraft) draft = null;
}

async function onSubmit(e) {
  e.preventDefault();
  collect();
  if (!draft.name) { $('#ed-name').focus(); toast('Ponle un nombre al lugar', { icon: 'info', tone: 'warn' }); return; }
  if (draft.lat == null || Number.isNaN(draft.lat)) {
    toast('Elige una ubicación: búscala o márcala en el mapa', { icon: 'map-pin', tone: 'warn' });
    $('#ed-locq').focus();
    return;
  }
  if (draft.url && !/^https?:\/\//i.test(draft.url)) draft.url = 'https://' + draft.url;
  const btn = $('#ed-save');
  btn.disabled = true;
  btn.classList.add('is-loading');
  try {
    const isNew = !draft.id;
    const place = await savePlace({ ...draft, id: draft.id || genId() });
    close();
    toast(isNew ? `“${place.name}” guardado en tu mapa` : 'Cambios guardados', { icon: 'circle-check' });
    hooks.onSaved?.(place, isNew);
  } catch (err) {
    console.error(err);
    toast('No se pudo guardar. ' + (err.message || ''), { icon: 'info', tone: 'error' });
  } finally {
    btn.disabled = false;
    btn.classList.remove('is-loading');
  }
}


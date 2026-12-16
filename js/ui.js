/* ═══════════════════════════════════════════════════════════════
   Utilidades de interfaz: DOM, toasts, tooltips, diálogos, fechas
═══════════════════════════════════════════════════════════════ */

import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Sustituye <span data-icon="x"> por su SVG. */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    if (el.dataset.hydrated) continue;
    el.innerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 18) + el.innerHTML;
    el.dataset.hydrated = '1';
  }
}

export function setIcon(el, name, size = 18) { if (el) el.innerHTML = icon(name, size); }

export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/* ── Fechas ─────────────────────────────────────────────── */
const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
export function timeAgo(ts) {
  const s = (ts - Date.now()) / 1000;
  const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [u, sec] of units) if (Math.abs(s) >= sec) return rtf.format(Math.round(s / sec), u);
  return 'hace un momento';
}
export const fmtDate = ts => new Date(ts).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtDay = ts => {
  const d = new Date(ts), today = new Date();
  const diff = Math.round((new Date(today.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  return d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
};

export function greeting() {
  const h = new Date().getHours();
  return h < 6 ? 'Buenas noches' : h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
}

export function stars(n, size = 13) {
  let out = '';
  for (let i = 1; i <= 5; i++) out += `<span class="star ${i <= n ? 'on' : ''}">${icon('star', size)}</span>`;
  return `<span class="stars-ro" aria-label="${n} de 5">${out}</span>`;
}

/* ── Toasts ─────────────────────────────────────────────── */
export function toast(message, { icon: ic = 'circle-check', action, onAction, timeout = 4200, tone = '' } = {}) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.innerHTML = `${icon(ic, 16)}<span class="toast-msg">${esc(message)}</span>${action ? `<button class="toast-action">${esc(action)}</button>` : ''}`;
  box.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    el.classList.remove('in');
    setTimeout(() => el.remove(), 260);
  };
  if (action) el.querySelector('.toast-action').addEventListener('click', () => { onAction?.(); close(); });
  setTimeout(close, timeout);
  return close;
}

/* ── Diálogo de confirmación accesible ───────────────────── */
export function ask({ title, text = '', buttons }) {
  return new Promise(resolve => {
    const scrim = document.createElement('div');
    scrim.className = 'modal-scrim';
    scrim.innerHTML = `<div class="dialog glass" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t">
      <h3 id="dlg-t">${esc(title)}</h3>${text ? `<p class="muted">${esc(text)}</p>` : ''}
      <div class="dialog-actions">${buttons.map((b, i) => `<button class="btn ${b.cls || 'btn-ghost'}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    document.body.appendChild(scrim);
    requestAnimationFrame(() => scrim.classList.add('open'));
    const done = v => { scrim.classList.remove('open'); setTimeout(() => scrim.remove(), 220); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    document.addEventListener('keydown', onKey, true);
    scrim.addEventListener('click', e => {
      const b = e.target.closest('[data-i]');
      if (b) done(buttons[b.dataset.i].value);
      else if (e.target === scrim) done(null);
    });
    scrim.querySelector('.btn-primary, .btn-danger, [data-i]')?.focus();
  });
}

/* ── Tooltips discretos (sólo con puntero fino) ──────────── */
export function initTooltips() {
  const tip = $('#tooltip');
  if (!matchMedia('(hover: hover)').matches) return;
  let timer;
  document.addEventListener('pointerover', e => {
    const t = e.target.closest('[data-tip]');
    if (!t) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      tip.textContent = t.dataset.tip;
      const r = t.getBoundingClientRect();
      const tr = tip.getBoundingClientRect();
      const side = t.closest('.ex-controls') ? 'left' : t.closest('.sidebar.collapsed') ? 'right' : 'bottom';
      let x, y;
      if (side === 'left') { x = r.left - tr.width - 10; y = r.top + r.height / 2 - tr.height / 2; }
      else if (side === 'right') { x = r.right + 10; y = r.top + r.height / 2 - tr.height / 2; }
      else { x = r.left + r.width / 2 - tr.width / 2; y = r.bottom + 8; }
      x = Math.max(8, Math.min(innerWidth - tr.width - 8, x));
      tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      tip.classList.add('show');
    }, 380);
  });
  document.addEventListener('pointerout', e => {
    if (!e.target.closest('[data-tip]')) return;
    clearTimeout(timer);
    tip.classList.remove('show');
  });
  document.addEventListener('pointerdown', () => { clearTimeout(timer); tip.classList.remove('show'); });
}

/* ── Imágenes ───────────────────────────────────────────── */
export function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function compressImage(dataURL, maxW = 1280, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxW / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('No se pudo leer la imagen'));
    img.src = dataURL;
  });
}

export const makeThumb = dataURL => compressImage(dataURL, 360, 0.72);

export function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

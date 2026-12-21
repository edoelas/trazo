// Controles del panel de detalles: filas con etiqueta y valor, y campos
// numéricos que se arrastran como en Blender: arrastrar el campo a izquierda o
// derecha cambia el número (Mayús: más fino; Ctrl: a saltos de 10 pasos); un
// clic sin arrastrar lo abre para escribir, y también admite cuentas («2*16»).
// Intro o salir del campo lo confirma; Esc lo deja como estaba. Las flechas
// arriba y abajo suben o bajan un paso.

import { escapeHtml as esc } from './html.js';

/** Píxeles que hay que mover el ratón antes de que un clic pase a ser un arrastre. */
export const DRAG_THRESHOLD = 3;

/**
 * Número escrito en un campo: admite coma decimal y cuentas sencillas
 * (+ − × ÷, paréntesis). null si no es un número.
 */
export function parseNumber(text) {
  const s = String(text).trim().replace(/,/g, '.');
  if (!s || !/^[0-9+\-*/().\s eE]+$/.test(s)) return null;
  // solo cifras y operadores: no puede llamar a nada
  let v;
  try {
    v = Function(`"use strict"; return (${s});`)();
  } catch {
    return null;
  }
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Decimales de un paso (0.5 → 1, 0.01 → 2), para no arrastrar errores de coma flotante. */
const decimals = (step) => {
  const m = /\.(\d+)$/.exec(String(step));
  return m ? m[1].length : 0;
};

/**
 * Valor al arrastrar `dx` píxeles desde `start`: un paso por píxel (Mayús: una
 * décima de paso; Ctrl: redondeado a 10 pasos) y nunca por debajo de `min`.
 */
export function dragValue(start, dx, { step = 1, fine = false, snap = false, min } = {}) {
  const px = fine ? step / 10 : step;
  let v = start + dx * px;
  const unit = snap ? step * 10 : px;
  v = Math.round(v / unit) * unit;
  // tantos decimales como el paso (uno más si es fino): fuera los restos de coma flotante
  v = Number(v.toFixed(decimals(step) + (fine && !snap ? 1 : 0)));
  if (min != null && v < min) v = min;
  return v;
}

/**
 * Fila etiqueta–valor. Sin etiqueta, el valor ocupa todo el ancho.
 * Devuelve la fila; el valor va en `row.lastChild`.
 */
export function fieldRow(parent, label, attrs = {}) {
  const row = document.createElement('div');
  row.className = 'insp-row' + (label ? '' : ' insp-full');
  for (const [k, v] of Object.entries(attrs)) row.dataset[k] = v;
  row.innerHTML = `${label ? `<span class="insp-rl"><span>${esc(label)}</span></span>` : ''}<div class="insp-rv"></div>`;
  parent.appendChild(row);
  return row;
}

/** Texto de solo lectura en una fila (o a todo el ancho, sin etiqueta). */
export function textRow(parent, label, text, cls = '') {
  const row = fieldRow(parent, label);
  row.classList.add('insp-ro');
  if (cls) row.classList.add(...cls.split(' '));
  row.lastChild.textContent = text;
  return row;
}

/**
 * Campo numérico. onInput(v) mientras se arrastra; onEnd(v) al soltar o al
 * confirmar lo escrito. `key`: para recuperar el foco si el panel se rehace.
 */
export function numberInput({ value, format = String, min, step = 1, disabled = false, label = '', key, onInput, onEnd }) {
  const el = document.createElement('input');
  el.type = 'text';
  el.inputMode = 'decimal';
  el.className = 'insp-numf';
  el.spellcheck = false;
  el.autocomplete = 'off';
  el.value = format(value);
  el.disabled = disabled;
  if (label) el.setAttribute('aria-label', label);
  if (key) el.dataset.key = key;
  if (disabled) return el;
  el.title = 'Arrastra para cambiarlo (Mayús: fino; Ctrl: a saltos) o haz clic para escribir';
  let current = value;
  const clamp = (v) => (min != null && v < min ? min : v);
  const commit = (v) => {
    current = clamp(v);
    el.value = format(current);
    onEnd(current);
  };

  // arrastrar (sin foco); un clic sin mover abre el campo para escribir
  el.addEventListener('pointerdown', (e) => {
    if (document.activeElement === el || e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const start = current;
    let dragging = false;
    let last = start;
    el.setPointerCapture?.(e.pointerId);
    const move = (ev) => {
      const dx = ev.clientX - x0;
      if (!dragging && Math.abs(dx) < DRAG_THRESHOLD) return;
      if (!dragging) {
        dragging = true;
        document.body.classList.add('insp-dragging');
      }
      const v = dragValue(start, dx, { step, fine: ev.shiftKey, snap: ev.ctrlKey || ev.metaKey, min });
      if (v === last) return;
      last = v;
      el.value = format(v);
      onInput(v);
    };
    const up = (ev) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      document.body.classList.remove('insp-dragging');
      if (dragging) {
        current = last;
        onEnd(last);
      } else if (ev.type === 'pointerup') {
        el.focus();
        el.select();
      }
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });

  // escribir: Intro o salir del campo confirma (evento change); Esc deshace
  el.addEventListener('change', () => {
    const v = parseNumber(el.value);
    if (v == null) el.value = format(current);
    else commit(v);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      el.blur(); // confirma (change) y sale del campo, como en Blender
    } else if (e.key === 'Escape') {
      el.value = format(current);
      el.blur();
      e.stopPropagation();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const base = parseNumber(el.value) ?? current;
      const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
      commit(Number((base + d).toFixed(decimals(step) + 2)));
    }
  });
  return el;
}

/** Casilla con su etiqueta (toda la fila se puede pulsar). */
export function checkRow(parent, label, checked, onChange, attrs = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'insp-crow';
  for (const [k, v] of Object.entries(attrs)) wrap.dataset[k] = v;
  wrap.innerHTML = `<label class="insp-row"><span class="insp-rl"><span>${esc(label)}</span></span><span class="insp-rv"><input type="checkbox"${checked ? ' checked' : ''}></span></label>`;
  wrap.querySelector('input').addEventListener('change', (e) => onChange(e.target.checked));
  parent.appendChild(wrap);
  return wrap;
}

/** Sección plegable dentro de un bloque (Vértices). Devuelve su cuerpo. */
export function foldRow(parent, title, open, onToggle, attrs = {}) {
  const f = document.createElement('div');
  f.className = 'insp-fold' + (open ? '' : ' closed');
  for (const [k, v] of Object.entries(attrs)) f.dataset[k] = v;
  f.innerHTML = `<button type="button" class="insp-fold-t" aria-expanded="${open}"><i class="chev" aria-hidden="true"></i>${esc(title)}</button><div class="insp-fold-b"></div>`;
  const t = f.firstChild;
  t.addEventListener('click', () => {
    const closed = f.classList.toggle('closed');
    t.setAttribute('aria-expanded', String(!closed));
    onToggle(!closed);
  });
  parent.appendChild(f);
  return f.lastChild;
}

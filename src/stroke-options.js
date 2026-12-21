// Opciones de la línea que comparten el panel Detalles y los botones Relleno y
// Trazo de la barra: nombre en español e icono de cada valor, patrones de
// discontinuas habituales (y su muestra), cómo se escribe un patrón a mano («3, 2»)
// y las botoneras (.tb-group) con que se eligen, iguales en los dos sitios.

import { icon } from './icons.js';
import { escapeHtml as esc } from './html.js';

export const CAP_LABELS = { butt: 'Recto', round: 'Redondeado', square: 'Cuadrado' };
export const JOIN_LABELS = { miter: 'En pico', round: 'Redondeadas', bevel: 'Cortadas' };
export const ALIGN_LABELS = { center: 'Sobre el borde', inside: 'Por dentro', outside: 'Por fuera' };

// Icono de cada valor (nombres de icons.js)
export const CAP_ICON = { butt: 'capButt', round: 'capRound', square: 'capSquare' };
export const JOIN_ICON = { miter: 'joinMiter', round: 'joinRound', bevel: 'joinBevel' };
export const ALIGN_ICON = { center: 'alignCenter', inside: 'alignInside', outside: 'alignOutside' };

// Patrones en veces el grosor: dibujado, vacío, dibujado…
export const DASH_PRESETS = [
  { id: 'solid', label: 'Continua', dash: null },
  { id: 'dashed', label: 'Discontinua', dash: [3, 2] },
  { id: 'long', label: 'Rayas largas', dash: [8, 3] },
  { id: 'dotted', label: 'Puntos', dash: [0, 2] },
  { id: 'dashdot', label: 'Raya y punto', dash: [6, 2, 0, 2] },
];

/**
 * Muestra pequeña (SVG) de un patrón, para los botones de patrones habituales. Los puntos (tramos de
 * longitud 0) se ven con extremo redondo.
 */
export function dashSample(dash, { width = 40, cls = '' } = {}) {
  const w = 3;
  const da = dash ? dash.map((x) => Math.max(x * w, 0.01)).join(' ') : 'none';
  const cap = dash && dash.includes(0) ? 'round' : 'butt';
  return `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 ${width} 10" aria-hidden="true"><line x1="3" y1="5" x2="${width - 3}" y2="5" stroke="currentColor" stroke-width="${w}" stroke-linecap="${cap}" stroke-dasharray="${da}"/></svg>`;
}

/** «3, 2» → [3, 2]; vacío → null (continua). Lanza un Error con el motivo si no vale. */
export function parseDash(text) {
  const t = String(text ?? '').trim();
  if (!t || /^(continua|null|none)$/i.test(t)) return null;
  const parts = t.split(/[\s,;]+/).filter(Boolean);
  const out = parts.map((p) => {
    const v = Number(p.replace(',', '.'));
    if (!Number.isFinite(v) || v < 0) throw new Error(`«${p}» no es una longitud: escribe números mayores o iguales que 0, como 3, 2`);
    return v;
  });
  if (!out.some((v) => v > 0)) throw new Error('alguna longitud tiene que ser mayor que 0');
  return out;
}

/** [3, 2] → «3, 2»; null → «» */
export const formatDash = (dash) => (dash ? dash.join(', ') : '');

const sameDash = (a, b) => (a || null) === (b || null) || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));

/** ¿A qué patrón habitual corresponde? (o 'custom') */
export function dashPreset(dash) {
  const p = DASH_PRESETS.find((q) => sameDash(q.dash, dash));
  return p ? p.id : 'custom';
}

/**
 * Botonera de patrones de discontinua. Con `custom` (true o false) añade la tecla del patrón
 * a mano y, si está puesta, ningún patrón habitual sale elegido. `attrs` va en cada tecla
 * (por ejemplo, disabled y su motivo).
 */
export function dashOptions(dash, { custom, attrs = '' } = {}) {
  const preset = dashPreset(dash);
  const keys = DASH_PRESETS.map(
    (p) =>
      `<button type="button" role="radio" aria-checked="${!custom && p.id === preset}" data-key="dash-${p.id}" data-dash="${p.id}" title="${esc(p.label)}${p.dash ? ` · ${p.dash.join(', ')}` : ''}"${attrs}>${dashSample(p.dash, { width: 30 })}</button>`,
  );
  if (custom !== undefined) keys.push(`<button type="button" role="radio" aria-checked="${custom}" data-key="dash-custom" data-dash="custom" title="Patrón a mano"${attrs}>${icon('pencil')}</button>`);
  return `<div class="tb-group opts opts-dash" role="radiogroup" aria-label="Discontinua">${keys.join('')}</div>`;
}

/** Botonera de un valor con nombre e icono (extremos, esquinas, posición): una tecla por valor. */
export function choiceOptions(prop, label, labels, icons, value, attrs = '') {
  const keys = Object.entries(labels).map(
    ([k, l]) => `<button type="button" role="radio" aria-checked="${k === value}" data-key="${prop}-${k}" data-choice="${prop}" data-value="${k}" title="${label}: ${esc(l)} · '${k}'"${attrs}>${icon(icons[k])}</button>`,
  );
  return `<div class="tb-group opts" role="radiogroup" aria-label="${label}">${keys.join('')}</div>`;
}

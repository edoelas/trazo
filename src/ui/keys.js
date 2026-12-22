// Atajos de teclado: un solo sitio decide qué hace cada tecla según dónde está
// el foco, y de la misma tabla salen los tooltips y la ayuda rápida
// (docs/DISENO.md §7, «Atajos»).
//
// Cada atajo es { id, key, also?, zone, label, group, run, when? }:
// - key: cómo se escribe y se enseña: 'V', 'Mayús+S', 'Ctrl+J', 'Supr', 'Esc', 'F2', '?'.
//   «Ctrl» es Ctrl o ⌘ (en el Mac se enseña ⌘). also: otras teclas que hacen lo mismo.
// - zone: 'all', en todas partes (también en el código y en los campos de texto);
//   'view' (por omisión), fuera del código, de los campos de texto, de los menús
//   y pestañas con teclas propias y de los diálogos.
// - when(): si devuelve false, la tecla sigue su camino (otro atajo o el navegador).
import { escapeHtml } from '../html.js';

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const NAMES = { Supr: 'Delete', Retroceso: 'Backspace', Intro: 'Enter', Esc: 'Escape', Espacio: ' ', Tab: 'Tab' };

/** 'Ctrl+Mayús+Z' → { mod, shift, alt, key } con la tecla como la da KeyboardEvent.key. */
export function parseKey(spec) {
  const parts = spec.split('+');
  // «Ctrl++» no se usa; el último trozo es la tecla
  const key = parts.pop();
  const has = (m) => parts.includes(m);
  return { mod: has('Ctrl') || has('⌘'), shift: has('Mayús'), alt: has('Alt'), key: NAMES[key] ?? key };
}

const isLetter = (k) => /^[A-Z]$/i.test(k);
// un símbolo que ya lleva Mayús en muchos teclados (?, !, …): Mayús no cuenta
const isSymbol = (k) => k.length === 1 && !isLetter(k) && !/[0-9 ]/.test(k);

/** Si el evento de teclado es esa tecla. Las letras van por la letra escrita (sirve en cualquier distribución). */
export function matchKey(spec, e) {
  const k = parseKey(spec);
  if (!!(e.ctrlKey || e.metaKey) !== k.mod || !!e.altKey !== k.alt) return false;
  if (isLetter(k.key)) {
    const typed = e.key && e.key.length === 1 ? e.key.toUpperCase() : e.code?.startsWith('Key') ? e.code.slice(3) : '';
    return typed === k.key.toUpperCase() && !!e.shiftKey === k.shift;
  }
  if (isSymbol(k.key)) return e.key === k.key;
  return e.key === k.key && !!e.shiftKey === k.shift;
}

/** Cómo se enseña: «Ctrl» pasa a ⌘ en el Mac. */
export const keyLabel = (spec) => (isMac ? spec.replace(/\bCtrl\b/g, '⌘') : spec);

/** Las teclas de un atajo, como <kbd> (Ctrl+J → <kbd>Ctrl</kbd>+<kbd>J</kbd>). */
export function keyHtml(spec) {
  const label = keyLabel(spec);
  const parts = label.endsWith('++') ? [...label.slice(0, -2).split('+'), '+'] : label.split('+');
  return parts.map((p) => `<kbd>${escapeHtml(p)}</kbd>`).join('+');
}

// Elementos con teclas propias: el editor, los campos de texto y los widgets que
// usan las letras, Intro, Supr, F2, Esc… a su manera (pestañas, menús, Relleno y Trazo). El
// árbol solo usa flechas e Intro: ahí siguen funcionando los atajos (Supr borra).
const TEXT = 'input, textarea, select, [contenteditable]';
const OWN = '#doc-tabs, #new-menu, #tab-menu, #tree-menu, #variant-menu, #insert-menu, #style-pop';

/**
 * Dónde está el foco: 'editor' (el código), 'text' (un campo), 'own' (un widget
 * con teclas propias), 'dialog' (hay un diálogo abierto) o 'view' (lo demás: el
 * dibujo, las barras…).
 */
export function zoneOf(target, doc = globalThis.document) {
  if (target?.closest?.('.monaco-editor')) return 'editor';
  if (target?.closest?.(TEXT)) return 'text';
  if (target?.closest?.(OWN)) return 'own';
  if (doc?.querySelector?.('dialog[open]')) return 'dialog';
  return 'view';
}

const specs = (b) => [b.key, ...(b.also || [])];

/** El atajo que toca para esa tecla con el foco en esa zona, o null. */
export function findBinding(bindings, e, zone) {
  return (
    bindings.find((b) => (b.zone === 'all' || zone === 'view') && specs(b).some((s) => matchKey(s, e)) && (!b.when || b.when())) || null
  );
}

/** Dos atajos con la misma tecla que pueden aplicarse a la vez (sin when que los separe). */
export function conflicts(bindings) {
  const out = [];
  const seen = new Map();
  for (const b of bindings) {
    if (b.when) continue;
    for (const s of specs(b)) {
      const k = parseKey(s);
      const id = `${k.mod}|${k.shift && !isSymbol(k.key)}|${k.alt}|${isLetter(k.key) ? k.key.toUpperCase() : k.key}`;
      const prev = seen.get(id);
      if (prev && prev.id !== b.id) out.push([prev.id, b.id, s]);
      else seen.set(id, b);
    }
  }
  return out;
}

/**
 * Instala el manejador único (en captura, antes que el editor y el visor).
 * getBindings() se consulta en cada tecla: la tabla puede cambiar (variantes de
 * la barra…).
 */
export function installKeys(getBindings, { doc = document } = {}) {
  const onKey = (e) => {
    const b = findBinding(getBindings(), e, zoneOf(e.target, doc));
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    b.run(e);
  };
  doc.addEventListener('keydown', onKey, true);
  return () => doc.removeEventListener('keydown', onKey, true);
}

/**
 * La ayuda de los atajos: primero los que funcionan en todas partes, luego los
 * demás por grupos, en el orden en que aparecen en la tabla.
 */
export function keysHelpHtml(bindings) {
  const shown = bindings.filter((b) => b.label && !b.hidden);
  const row = (b) => `<dt>${specs(b).map(keyHtml).join(' · ')}</dt><dd>${escapeHtml(b.label)}</dd>`;
  const groups = new Map();
  for (const b of shown.filter((x) => x.zone !== 'all')) {
    if (!groups.has(b.group)) groups.set(b.group, []);
    groups.get(b.group).push(b);
  }
  const all = shown.filter((b) => b.zone === 'all');
  let html = `<section class="help-sec" id="keys-all"><h3 class="sec-title">Atajos en todas partes</h3><p class="note">También con el cursor en el código.</p><dl class="help-list keys-list">${all.map(row).join('')}</dl></section>`;
  html += `<section class="help-sec" id="keys-view"><h3 class="sec-title">Atajos fuera del código</h3><p class="note">Con el foco en el dibujo o en las barras (no en el código ni en un campo de texto).</p>`;
  for (const [g, list] of groups) html += `<h4 class="help-sub">${escapeHtml(g)}</h4><dl class="help-list keys-list">${list.map(row).join('')}</dl>`;
  return html + '</section>';
}

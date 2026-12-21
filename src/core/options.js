// Opciones del documento que cambian la imagen exportada:
//   options({ margin, dimScale, pngScale })
// Lo que el código dice manda. Lo que no dice sale de Ajustes, y entonces el
// mismo código puede salir distinto en otro navegador: la previsualización lo
// avisa y ofrece escribir esos valores en el código (optionsEdits).

import * as walk from 'acorn-walk';
import { EditNotPossible, formatNumber, insertStatement } from './edits.js';

/** Las opciones, en el orden en que se escriben, con su nombre para el usuario. */
/** affects: si cambia la imagen de esa escena (el margen, sin size(); las cotas, si hay imprimibles). */
export const DOC_OPTIONS = [
  { key: 'margin', label: 'margen', fromSettings: (s) => s.margin, affects: (sc) => !!sc?.autoSize },
  { key: 'dimScale', label: 'cotas', fromSettings: (s) => s.dimScale / 100, affects: (sc) => !!sc?.printDims?.length },
  { key: 'pngScale', label: 'escala del PNG', fromSettings: (s) => s.scale, affects: () => true },
];

/** Las opciones que salen de Ajustes y cambian la imagen de esta escena: las que conviene escribir. */
export function unsetOptions(scene, settings) {
  const r = resolveOptions(scene, settings);
  return DOC_OPTIONS.filter((o) => r[o.key].from === 'settings' && o.affects(scene)).map((o) => ({ ...o, value: r[o.key].value }));
}

/**
 * Valor de cada opción y de dónde sale: { margin: { value, from: 'code' | 'settings' }, … }.
 * scene.options: lo que escribió options(); settings: los de Ajustes.
 */
export function resolveOptions(scene, settings) {
  const out = {};
  for (const o of DOC_OPTIONS) {
    const v = scene?.options?.[o.key];
    out[o.key] = v === undefined ? { value: o.fromSettings(settings), from: 'settings' } : { value: v, from: 'code' };
  }
  return out;
}

/**
 * Ediciones que escriben en el código las opciones que faltan (values: clave →
 * valor). Si ya hay una llamada a options({ … }), se añaden a su objeto; si
 * no, se escribe una al principio, delante de la primera sentencia.
 */
export function optionsEdits(ast, code, values) {
  const pairs = DOC_OPTIONS.filter((o) => values[o.key] !== undefined).map((o) => `${o.key}: ${formatNumber(values[o.key])}`);
  if (!pairs.length) return [];
  let call = null;
  if (ast) {
    walk.simple(ast, {
      CallExpression(n) {
        if (!call && n.callee.type === 'Identifier' && n.callee.name === 'options') call = n;
      },
    });
  }
  // delante de la primera sentencia: los comentarios del principio se quedan arriba
  if (!call) return insertStatement(ast, code, ast && ast.body.length ? ast.body[0].start : 0, `options({ ${pairs.join(', ')} });`);
  const obj = call.arguments[0];
  if (!obj) return [{ start: call.end - 1, end: call.end - 1, text: `{ ${pairs.join(', ')} }` }];
  if (obj.type !== 'ObjectExpression') throw new EditNotPossible('Las opciones de options() se calculan: escríbelas en el código');
  const last = obj.properties[obj.properties.length - 1];
  return last ? [{ start: last.end, end: last.end, text: `, ${pairs.join(', ')}` }] : [{ start: obj.start, end: obj.end, text: `{ ${pairs.join(', ')} }` }];
}

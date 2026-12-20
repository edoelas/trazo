// Programa = biblioteca estándar + código del usuario.
//
// La biblioteca se instrumenta una sola vez (sus nodos llevan los primeros
// identificadores y la marca __lib); el código del usuario empieza a contar a
// continuación. La tabla de nodos une las dos, así la traza, la escena y las
// ediciones pueden seguir una llamada del usuario hasta dentro de la
// biblioteca y volver.

import { instrument } from './instrument.js';
import { STD_SOURCE } from '../std/index.js';
import { HANDLE_SPECS } from './handles.js';
import { numericLiteral, argSource } from './edits.js';

let std = null;

/** Biblioteca instrumentada (se calcula una vez). */
function stdLib() {
  if (!std) {
    const ins = instrument(STD_SOURCE, { lib: true });
    // última línea: marca las funciones con tiradores declarados
    const tag = `__tag({${Object.keys(HANDLE_SPECS).join(',')}});`;
    std = { ...ins, code: ins.code + '\n' + tag, ids: new Set([...ins.calls.keys(), ...ins.loops.keys()]) };
  }
  return std;
}

/** Instrumenta el código del usuario a continuación de la biblioteca. */
export function compile(code) {
  const lib = stdLib();
  const ins = instrument(code, { startId: lib.nextId });
  return {
    ...ins,
    calls: new Map([...lib.calls, ...ins.calls]),
    loops: new Map([...lib.loops, ...ins.loops]),
    lib,
    pointVars: pointVarIds(ins.calls),
    numArgs: numArgTable(ins.calls),
  };
}

/**
 * Llamadas del usuario que crean puntos libres para el motor de restricciones:
 * point(x, y) o point(x, y, { … }) con x e y escritos como números.
 */
function pointVarIds(calls) {
  const out = [];
  for (const [id, n] of calls) {
    if (n.__lib || n.callee.type !== 'Identifier' || n.callee.name !== 'point') continue;
    const a = n.arguments;
    if ((a.length === 2 || (a.length === 3 && a[2].type === 'ObjectExpression')) && numericLiteral(a[0]) != null && numericLiteral(a[1]) != null) out.push(id);
  }
  return out;
}

// tiradores de un número (radio, ancho y alto…): argumentos que el motor puede cambiar
const NUMBER_HANDLES = new Set(['radius', 'dx', 'dy', 'size', 'halfsize', 'along']);

/**
 * De dónde salen los argumentos de las llamadas del usuario, para que la
 * ejecución sepa qué número escrito llega a cada figura (docs/DISENO.md §4.3).
 * { id: { c: función llamada, f: función en la que está la llamada (o null),
 * a: [argSource de cada argumento], g?: [argumentos que son medidas de la
 * figura (sus tiradores de un número)] } }. Solo las llamadas con algo que
 * seguir. Son datos simples: van al Worker.
 */
function numArgTable(calls) {
  const out = {};
  for (const [id, n] of calls) {
    if (n.__lib) continue;
    const a = n.arguments.map((x) => argSource(x, n));
    const spec = HANDLE_SPECS[n.callee.name];
    const g = spec ? spec.handles.filter((h) => NUMBER_HANDLES.has(h.kind)).flatMap((h) => h.idx) : [];
    if (!g.length && !a.some(Boolean)) continue;
    out[id] = { c: n.callee.name, f: n.__fn ? n.__fn.__fname ?? null : null, a, ...(g.length ? { g } : {}) };
  }
  return out;
}

/**
 * Sitúa un error en el código del usuario: si ocurrió dentro de la biblioteca,
 * en la llamada del usuario más interna que llevó hasta allí.
 */
export function userError(error, lib) {
  if (!error) return error;
  const chain = [...(error.stack || []), ...(error.loc != null ? [error.loc] : [])];
  if (!chain.length) return error;
  for (let k = chain.length - 1; k >= 0; k--) {
    if (!lib.ids.has(chain[k])) return { ...error, loc: chain[k] };
  }
  return error;
}

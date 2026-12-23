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
import * as walk from 'acorn-walk';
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

let stdDual = null;
// sin restricciones ni cotas no hay nada que derivar
const USES_CONSTRAINTS = /\b(keep|measure)[A-Z]/;

/**
 * Derivadas exactas (docs/MOTOR.md §10.1): el programa con las
 * cuentas convertidas en llamadas, para ejecutarlo con números duales. Los
 * identificadores son los mismos que los de compile(), así que la traza, las
 * claves y las restricciones coinciden. { code, lib } (lib: el texto de la
 * biblioteca), o null si no se puede instrumentar o no hay restricciones (con
 * always, aunque no las haya).
 */
export function compileDual(code, { always = false } = {}) {
  if (!always && !USES_CONSTRAINTS.test(code)) return null;
  try {
    if (!stdDual) {
      const ins = instrument(STD_SOURCE, { lib: true, dual: true });
      stdDual = ins.code + '\n' + `__tag({${Object.keys(HANDLE_SPECS).join(',')}});`;
    }
    const lib = stdLib();
    return { code: instrument(code, { startId: lib.nextId, dual: true }).code, lib: stdDual };
  } catch {
    return null;
  }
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
    numArgs: numArgTable(ins.calls, constants(ins.ast, ins.calls)),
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
function numArgTable(calls, consts = { nums: new Map(), fixed: new Set() }) {
  const out = {};
  for (const [id, n] of calls) {
    if (n.__lib) continue;
    // una constante que cumple (ver constants) cuenta como su número escrito
    const a = n.arguments.map((x) => argSource(x, n) ?? (x.type === 'Identifier' && consts.nums.has(x.name) ? { n: consts.nums.get(x.name) } : null));
    const g = measureArgs(n);
    const k = consts.fixed.has(id);
    if (!g.length && !a.some(Boolean) && !k) continue;
    out[id] = { c: n.callee.name, f: n.__fn ? n.__fn.__fname ?? null : null, a, ...(g.length ? { g } : {}), ...(k ? { k: 1 } : {}) };
  }
  return out;
}

/** Índices de los argumentos que son medidas de la figura (sus tiradores de un número). */
function measureArgs(call) {
  const spec = call.callee.type === 'Identifier' ? HANDLE_SPECS[call.callee.name] : null;
  return spec ? spec.handles.filter((h) => NUMBER_HANDLES.has(h.kind)).flatMap((h) => h.idx) : [];
}

const CONST_OPS = new Set(['+', '-', '*', '/', '%', '**']);

/**
 * Constantes del nivel principal que el motor de restricciones puede usar
 * (docs/DISENO.md §4.3). { nums: Map nombre → K (su número en la tabla nums)
 * de las const escritas con un número cuyos usos son todos medidas de
 * figuras pasadas tal cual (rect(p, d, …)): el motor las cambia y las
 * reescribe en su declaración; fixed: ids de los point(x, y) que salen solo
 * de números, constantes así y cuentas entre ellos (point(0, h + 10)): entran
 * en el motor como puntos fijos }. Un nombre declarado más de una vez (otra
 * variable, un parámetro) no cuenta: no se sabe a cuál se refiere cada uso.
 */
function constants(ast, calls) {
  const declared = new Map();
  const top = new Map();
  for (const st of ast.body) {
    if (st.type !== 'VariableDeclaration' || st.kind !== 'const') continue;
    for (const d of st.declarations) if (d.id.type === 'Identifier' && d.init) top.set(d.id.name, d.init);
  }
  const uses = new Map(); // nombre → ¿todos sus usos son medidas de figuras?
  walk.fullAncestor(ast, (node, _st, anc, type) => {
    if (node.type !== 'Identifier') return;
    if (type === 'VariablePattern') return void declared.set(node.name, (declared.get(node.name) || 0) + 1);
    if (type !== 'Identifier' || !top.has(node.name)) return;
    const parent = anc[anc.length - 2];
    const i = parent && parent.type === 'CallExpression' && !parent.__lib ? parent.arguments.indexOf(node) : -1;
    const ok = i >= 0 && measureArgs(parent).includes(i);
    uses.set(node.name, (uses.get(node.name) ?? true) && ok);
  });
  const names = new Map([...top].filter(([name]) => declared.get(name) === 1));
  const nums = new Map();
  for (const [name, init] of names) {
    if (numericLiteral(init) != null && init.__nid != null && uses.get(name)) nums.set(name, init.__nid);
  }
  // números, constantes (que no cambia el motor) y cuentas entre ellos
  const seen = new Set();
  const constant = (e) => {
    if (!e) return false;
    if (e.type === 'Literal') return typeof e.value === 'number';
    if (e.type === 'UnaryExpression') return (e.operator === '-' || e.operator === '+') && constant(e.argument);
    if (e.type === 'BinaryExpression') return CONST_OPS.has(e.operator) && constant(e.left) && constant(e.right);
    if (e.type === 'Identifier') {
      if (!names.has(e.name) || nums.has(e.name) || seen.has(e.name)) return false;
      seen.add(e.name);
      const ok = constant(names.get(e.name));
      seen.delete(e.name);
      return ok;
    }
    return false;
  };
  const fixed = new Set();
  for (const [id, n] of calls) {
    if (n.__lib || n.callee.type !== 'Identifier' || n.callee.name !== 'point') continue;
    const a = n.arguments;
    if (!(a.length === 2 || (a.length === 3 && a[2].type === 'ObjectExpression'))) continue;
    if (numericLiteral(a[0]) != null && numericLiteral(a[1]) != null) continue; // es un punto libre
    if (constant(a[0]) && constant(a[1])) fixed.add(id);
  }
  return { nums, fixed };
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

// API de dibujo que ve el usuario.
//
// Las funciones NO dibujan: solo validan sus argumentos y añaden una acción a la
// traza (la representación intermedia). Cada acción guarda:
//   - op:    nombre de la orden
//   - data:  argumentos ya normalizados (valores, no expresiones)
//   - opts:  estilo pasado en la propia llamada ({ fill, stroke, strokeWidth, dash, … })
//   - loc:   id del nodo de llamada en el código (lo pone la instrumentación)
//   - stack: ids de las llamadas a funciones del usuario por las que se llegó
//   - iter:  [[idBucle, vuelta], ...] de los bucles activos
//
// Aparte de la traza se guardan las llamadas del usuario a funciones de la
// biblioteca que declaran tiradores (@handle): sus argumentos y qué tramo de
// la traza produjeron. Con eso el visor sitúa los tiradores (centro y radio de
// un círculo…) y sabe qué argumento reescribir al arrastrarlos.
//
// Este módulo no depende del DOM: se usa dentro del Worker y en los tests.

import { solveSketch, varsAfter, freePointKey, figurePointKey, numberKey, pointScalarKey, radiusKey } from './solver.js';
import { refKeys, refRadiusKeys } from './kinds.js';
import { figureShape } from './figure.js';
import { booleanOp } from './boolean.js';
import { multiply, invert, curveCrossings, crossingPoints } from './geom.js';
import { txLayout, txPaint, txMissing, TX_FAMILIES, TX_ALIGN, TX_VALIGN, TX_WRAP, TX_FIT, TX_OVERFLOW } from './text.js';

// Posición del argumento de estilo en cada orden que crea una figura
export const SHAPE_OPTS_INDEX = {
  end: 0,
  close: 0,
  textBox: 2,
};

// Tipografía: lo que acepta font() (y también las opciones de textBox)
const FONT_KEYS = ['family', 'size', 'weight', 'style', 'lineHeight', 'letterSpacing', 'paragraphSpacing'];
const FONT_DEFAULTS = { family: 'sans', size: 16, weight: 400, style: 'normal', lineHeight: 1.2, letterSpacing: 0, paragraphSpacing: 0 };
// Opciones de maquetación de textBox
const TEXT_KEYS = ['padding', 'wrap', 'maxLines', 'align', 'valign', 'fit', 'minSize', 'maxSize', 'overflow', 'markup', 'icons', 'warn'];

const STYLE_KEYS = ['fill', 'stroke', 'strokeWidth', 'dash', 'lineCap', 'lineJoin', 'strokeAlign', 'construction'];
// Valores válidos de las propiedades de línea que se eligen de una lista
const LINE_CAPS = ['butt', 'round', 'square'];
const LINE_JOINS = ['miter', 'round', 'bevel'];
const STROKE_ALIGNS = ['center', 'inside', 'outside'];

class SketchError extends Error {
  constructor(message, loc) {
    super(message);
    this.name = 'Error';
    this.loc = loc;
  }
}

const SOURCE_URL = 'trazo-sketch.js';

// Generador pseudoaleatorio con semilla: cada ejecución da el mismo resultado,
// imprescindible para que los objetos conserven su identidad entre ejecuciones.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class SketchPoint {
  constructor(x, y, op) {
    this.x = x;
    this.y = y;
    Object.defineProperty(this, '__op', { value: op, enumerable: false });
  }
  toString() {
    return `point(${this.x}, ${this.y})`;
  }
}

/**
 * Punto de una figura que se calcula (la esquina de un rect, el vértice de un
 * polígono regular). Es geometría: se puede usar en restricciones y cotas, pero
 * el motor todavía no puede moverlo (docs/DISENO.md §4.3): cuenta como fijo.
 */
class GeomPoint {
  constructor(x, y, key) {
    this.x = x;
    this.y = y;
    Object.defineProperty(this, '__key', { value: key, enumerable: false });
  }
  toString() {
    return `[${this.x}, ${this.y}]`;
  }
}

// ---- números duales (prototipo de derivadas exactas: docs/MOTOR.md §10) ----
//
// En el modo dual (compileDual + createRuntime({ dual })), las cuentas del
// usuario y de la biblioteca son llamadas (__add…) y un número puede ser un
// Dual: su valor (v) y sus derivadas respecto a las entradas (d: { clave:
// derivada }, con las claves del motor: n<k> para un número escrito,
// <punto>.x / .y para un punto libre). Las comparaciones, los índices y las
// conversiones usan el valor (valueOf). Esa ejecución solo sirve para medir
// derivadas: su traza no se usa.

class Dual {
  constructor(v, d) {
    this.v = v;
    this.d = d;
  }
  valueOf() {
    return this.v;
  }
  toString() {
    return String(this.v);
  }
  toJSON() {
    return this.v;
  }
  toFixed(n) {
    return this.v.toFixed(n);
  }
  toPrecision(n) {
    return this.v.toPrecision(n);
  }
}
const dualValue = (a) => (a instanceof Dual ? a.v : a);
/** Derivadas de un número ({} si no tiene: es constante). */
const dualGrad = (a) => (a instanceof Dual ? a.d : {});
/** El número v con derivada ca·a' + cb·b' (un número normal si no hay derivadas). */
function dualLin(v, a, ca, b, cb) {
  const da = a instanceof Dual ? a.d : null;
  const db = b instanceof Dual ? b.d : null;
  if (!da && !db) return v;
  const d = {};
  if (da) for (const k in da) d[k] = ca * da[k];
  if (db) for (const k in db) d[k] = (d[k] || 0) + cb * db[k];
  return new Dual(v, d);
}
// una cuenta de dos números con derivada; si no son números, la de JS
const dualBin = (native, rule) => (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return native(a, b);
  const x = dualValue(a);
  const y = dualValue(b);
  if (typeof x !== 'number' || typeof y !== 'number' || (!(a instanceof Dual) && !(b instanceof Dual))) return native(a, b);
  return rule(x, y, a, b);
};
const DUAL_OPS = {
  __add: dualBin(
    (a, b) => a + b,
    (x, y, a, b) => dualLin(x + y, a, 1, b, 1)
  ),
  __sub: dualBin(
    (a, b) => a - b,
    (x, y, a, b) => dualLin(x - y, a, 1, b, -1)
  ),
  __mul: dualBin(
    (a, b) => a * b,
    (x, y, a, b) => dualLin(x * y, a, y, b, x)
  ),
  __div: dualBin(
    (a, b) => a / b,
    (x, y, a, b) => dualLin(x / y, a, 1 / y, b, -x / (y * y))
  ),
  __mod: dualBin(
    (a, b) => a % b,
    (x, y, a, b) => dualLin(x % y, a, 1, b, -Math.trunc(x / y))
  ),
  __pow: dualBin(
    (a, b) => a ** b,
    (x, y, a, b) => {
      const v = x ** y;
      return dualLin(v, a, y === 0 ? 0 : y * x ** (y - 1), b, x > 0 ? v * Math.log(x) : 0);
    }
  ),
  __neg: (a) => (a instanceof Dual ? dualLin(-a.v, a, -1, null, 0) : -a),
  __eq: (a, b) => dualValue(a) === dualValue(b),
  __leq: (a, b) => dualValue(a) == dualValue(b), // eslint-disable-line eqeqeq
  __typeof: (a) => (a instanceof Dual ? 'number' : typeof a),
  // switch (x): con el valor (instrument.js)
  __val: dualValue,
  __is: (a, b) => Object.is(dualValue(a), dualValue(b)),
  // a.includes(x), a.indexOf(x)…: en una lista o un texto, con los valores
  __m: (o, name, ...args) => (Array.isArray(o) || typeof o === 'string' ? (Array.isArray(o) ? o.map(dualValue) : o)[name](...args.map(dualValue)) : o[name](...args)),
};

/** Map y Set que comparan las claves numéricas por su valor (un Dual es un objeto). */
class DualMap extends Map {
  constructor(entries) {
    super();
    if (entries) for (const [k, v] of entries) this.set(k, v);
  }
  get(k) {
    return super.get(dualValue(k));
  }
  set(k, v) {
    return super.set(dualValue(k), v);
  }
  has(k) {
    return super.has(dualValue(k));
  }
  delete(k) {
    return super.delete(dualValue(k));
  }
}
class DualSet extends Set {
  constructor(values) {
    super();
    if (values) for (const v of values) this.add(v);
  }
  add(v) {
    return super.add(dualValue(v));
  }
  has(v) {
    return super.has(dualValue(v));
  }
  delete(v) {
    return super.delete(dualValue(v));
  }
}

/** Math con derivadas (las de redondeo y signo dan solo el valor). */
function dualMath(rng) {
  const M = Object.assign(Object.create(Math), { random: () => rng() });
  const unary = (fn, der) => (a) => (a instanceof Dual ? dualLin(fn(a.v), a, der(a.v), null, 0) : fn(a));
  Object.assign(M, {
    sin: unary(Math.sin, Math.cos),
    cos: unary(Math.cos, (x) => -Math.sin(x)),
    tan: unary(Math.tan, (x) => 1 / Math.cos(x) ** 2),
    asin: unary(Math.asin, (x) => 1 / Math.sqrt(1 - x * x)),
    acos: unary(Math.acos, (x) => -1 / Math.sqrt(1 - x * x)),
    atan: unary(Math.atan, (x) => 1 / (1 + x * x)),
    sqrt: unary(Math.sqrt, (x) => (x > 0 ? 0.5 / Math.sqrt(x) : 0)),
    cbrt: unary(Math.cbrt, (x) => (x ? 1 / (3 * Math.cbrt(x) ** 2) : 0)),
    exp: unary(Math.exp, Math.exp),
    log: unary(Math.log, (x) => 1 / x),
    abs: unary(Math.abs, (x) => Math.sign(x)),
    pow: (a, b) => DUAL_OPS.__pow(a, b),
    atan2: (y, x) => {
      const Y = dualValue(y);
      const X = dualValue(x);
      const r2 = X * X + Y * Y || 1;
      return dualLin(Math.atan2(Y, X), y, X / r2, x, -Y / r2);
    },
    hypot: (...xs) => {
      const v = Math.hypot(...xs.map(dualValue));
      if (!xs.some((a) => a instanceof Dual)) return v;
      const d = {};
      for (const a of xs) if (a instanceof Dual && v) for (const k in a.d) d[k] = (d[k] || 0) + (a.v / v) * a.d[k];
      return new Dual(v, d);
    },
    // el mínimo y el máximo son uno de ellos, con sus derivadas
    min: (...xs) => xs.reduce((m, a) => (dualValue(a) < dualValue(m) || Number.isNaN(dualValue(a)) ? a : m), Infinity),
    max: (...xs) => xs.reduce((m, a) => (dualValue(a) > dualValue(m) || Number.isNaN(dualValue(a)) ? a : m), -Infinity),
  });
  for (const k of ['round', 'floor', 'ceil', 'trunc', 'sign', 'fround']) M[k] = (a) => Math[k](dualValue(a));
  return M;
}

/** Number que acepta números duales (isFinite, isInteger…). */
const DUAL_NUMBER = Object.assign((v) => Number(dualValue(v)), {
  isFinite: (v) => Number.isFinite(dualValue(v)),
  isInteger: (v) => Number.isInteger(dualValue(v)),
  isSafeInteger: (v) => Number.isSafeInteger(dualValue(v)),
  isNaN: (v) => Number.isNaN(dualValue(v)),
  parseFloat: Number.parseFloat,
  parseInt: Number.parseInt,
  EPSILON: Number.EPSILON,
  MAX_SAFE_INTEGER: Number.MAX_SAFE_INTEGER,
  MIN_SAFE_INTEGER: Number.MIN_SAFE_INTEGER,
  MAX_VALUE: Number.MAX_VALUE,
  MIN_VALUE: Number.MIN_VALUE,
  POSITIVE_INFINITY: Number.POSITIVE_INFINITY,
  NEGATIVE_INFINITY: Number.NEGATIVE_INFINITY,
  NaN: Number.NaN,
});

/**
 * f(...args) con derivadas, para cuentas del núcleo que no están
 * instrumentadas (los cruces de geom.js): se mide cuánto cambia el resultado
 * al mover un poco los números duales de los argumentos (diferencias
 * centradas sobre f; no se vuelve a ejecutar el dibujo) y se encadena con sus
 * derivadas. Se mueve en la dirección de cada entrada del motor (todos los
 * números que dependen de ella a la vez) o de cada número, lo que dé menos
 * llamadas a f: dos circunferencias son unos 50 números y solo 6 entradas
 * (dos centros y dos radios). Los números del resultado se comparan por su
 * sitio: f tiene que dar siempre la misma forma (las booleanas no, y sus
 * vértices se derivan por su origen: originGrad).
 *
 * depth: hasta qué profundidad se buscan números en los argumentos y en el
 * resultado.
 */
function dualApply(f, args, { depth: maxDepth = 3 } = {}) {
  const leaves = [];
  const strip = (x, depth) => {
    if (x instanceof Dual) return x.v;
    if (!x || typeof x !== 'object' || depth > maxDepth) return x;
    const out = Array.isArray(x) ? [] : {};
    for (const k of Object.keys(x)) {
      const y = x[k];
      out[k] = strip(y, depth + 1);
      if (y instanceof Dual) leaves.push({ obj: out, k, v: y.v, d: y.d });
    }
    return out;
  };
  const plain = args.map((a) => strip(a, 0));
  const base = f(...plain);
  if (!leaves.length) return base;
  // las direcciones en que se mueve: moved (cada número y cuánto), h (el paso),
  // d (a qué entradas del motor pasa la derivada)
  const seeds = new Set();
  for (const leaf of leaves) for (const s in leaf.d) if (leaf.d[s]) seeds.add(s);
  let dirs;
  if (seeds.size < leaves.length) {
    const scale = Math.max(1, ...leaves.map((leaf) => Math.abs(leaf.v)));
    dirs = [...seeds].map((s) => {
      const moved = leaves.filter((leaf) => leaf.d[s]).map((leaf) => [leaf, leaf.d[s]]);
      const big = Math.max(...moved.map(([, c]) => Math.abs(c)));
      return { moved, h: (1e-6 * scale) / big, d: { [s]: 1 } };
    });
  } else {
    dirs = leaves.map((leaf) => {
      const h = 1e-6 * Math.max(1, Math.abs(leaf.v));
      return { moved: [[leaf, 1]], h, d: leaf.d };
    });
  }
  const at = (dir, sign) => {
    for (const [leaf, c] of dir.moved) leaf.obj[leaf.k] = leaf.v + sign * dir.h * c;
    const r = f(...plain);
    for (const [leaf] of dir.moved) leaf.obj[leaf.k] = leaf.v;
    return r;
  };
  const parts = dirs.map((dir) => ({ dir, p: at(dir, 1), m: at(dir, -1) }));
  // cada número del resultado: su valor y, si cambia con algún argumento, sus derivadas
  const dress = (x, path) => {
    if (typeof x === 'number') {
      const d = {};
      let any = false;
      for (const { dir, p, m } of parts) {
        const get = (r) => path.reduce((o, k) => (o == null ? undefined : o[k]), r);
        const P = get(p);
        const Q = get(m);
        const der = typeof P === 'number' && typeof Q === 'number' ? (P - Q) / (2 * dir.h) : typeof P === 'number' ? (P - x) / dir.h : typeof Q === 'number' ? (x - Q) / dir.h : 0;
        if (!der) continue;
        any = true;
        for (const k in dir.d) d[k] = (d[k] || 0) + der * dir.d[k];
      }
      return any ? new Dual(x, d) : x;
    }
    if (!x || typeof x !== 'object' || path.length > maxDepth) return x;
    const out = Array.isArray(x) ? [] : {};
    for (const k of Object.keys(x)) out[k] = dress(x[k], [...path, k]);
    return out;
  };
  return dress(base, []);
}

/** Copia de un argumento que se puede enviar desde el Worker (puntos con su ref). */
function plainArg(v, depth = 0) {
  if (v instanceof SketchPoint) return { x: dualValue(v.x), y: dualValue(v.y), ref: v.__op };
  if (v instanceof Dual) return v.v;
  if (v === null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (depth > 3 || typeof v !== 'object') return null;
  if (Array.isArray(v)) return v.length > 1000 ? null : v.map((x) => plainArg(x, depth + 1));
  const out = {};
  for (const k of Object.keys(v).slice(0, 20)) out[k] = plainArg(v[k], depth + 1);
  return out;
}

export function createRuntime({ maxOps = 200000, maxIterations = 5000000, seed = 1, fonts = null, pointVars = null, overrides = null, numbers = null, numArgs = null, dual = null } = {}) {
  // dual: { nums: Set de k, points: Set de claves } (las entradas con derivada), o null
  const trace = [];
  // Boceto: puntos libres (point(x, y) con números escritos; ids en pointVars),
  // posiciones resueltas por el motor (overrides), números del código con otro
  // valor (numbers: { K: valor }, K de la tabla nums), de dónde sale cada
  // argumento (numArgs, ver program.js) y restricciones keep…()
  const varIds = pointVars ? new Set(pointVars) : null;
  const sketchVars = []; // { key, id, n, x0, y0, x, y, fixed, op }
  const opVar = new Map(); // índice de la acción point -> clave del punto libre
  const varCount = new Map();
  const constraints = []; // { kind, refs, value, id, n }
  const consCount = new Map();
  const hcalls = []; // llamadas del usuario a funciones con tiradores
  const libArgs = []; // argumentos de las llamadas a funciones con tiradores en curso
  const hStack = []; // y sus entradas en hcalls
  // argumentos de las llamadas escritas por el usuario en curso (la más interna,
  // la última): de ellos sale un punto que calcula la biblioteca (midpoint(a, b))
  const userArgs = [];
  // puntos calculados de las figuras que usan las restricciones: { key, x, y, fixed, op, i, loc, deps }
  const geomConsts = new Map();
  // radios que el motor puede cambiar (circle(c, 40)): { key, x: el radio, y: 0, fixed, loc, nums, calc, deps }
  const radii = new Map();
  let userStart = Infinity; // primer id de nodo del código del usuario
  const logs = [];
  const callStack = []; // ids de nodos de llamada activos
  const loopStack = []; // [{ id, n }]
  // Ámbitos del código del usuario (para el árbol de la escena): llamadas a sus
  // funciones, bucles y vueltas, anidados en el orden en que ocurren. Solo se
  // guardan los que llegan a dibujar algo (se crean al registrar una acción).
  const scopes = []; // { p: padre (-1: raíz), k: 'f' | 'l' | 'i', id, n? (vuelta), site? (llamada) }
  const frames = []; // { k, id, n, sid }
  let iterations = 0;
  let rng = mulberry32(seed);

  const currentLoc = () => (callStack.length ? callStack[callStack.length - 1] : null);
  // llamada del código del usuario más interna (para situar los avisos)
  const userCallLoc = () => {
    for (let k = callStack.length - 1; k >= 0; k--) if (callStack[k] >= userStart) return callStack[k];
    return currentLoc();
  };
  const warn = (text) => logs.push({ level: 'warn', text, loc: userCallLoc() });

  function fail(message) {
    throw new SketchError(message, currentLoc());
  }

  function record(op, data = {}, opts = null) {
    if (trace.length >= maxOps) fail(`Demasiadas órdenes de dibujo (máximo ${maxOps})`);
    const entry = {
      i: trace.length,
      op,
      data,
      opts,
      loc: currentLoc(),
      stack: callStack.slice(0, -1),
      iter: loopStack.map((l) => [l.id, l.n]),
      sc: scopeId(),
    };
    trace.push(entry);
    return entry;
  }

  /** Ámbito más interno de la acción actual (crea los que aún no existen). */
  function scopeId() {
    let j = frames.length - 1;
    while (j >= 0 && frames[j].sid === null) j--;
    for (let k = j + 1; k < frames.length; k++) {
      const f = frames[k];
      f.sid = scopes.length;
      const sc = { p: k ? frames[k - 1].sid : -1, k: f.k, id: f.id };
      if (f.k === 'i') sc.n = f.n;
      if (f.k === 'f') sc.site = f.site;
      scopes.push(sc);
    }
    return frames.length ? frames[frames.length - 1].sid : -1;
  }
  /** Cierra el ámbito más interno de tipo k e id (y lo que quedara dentro). */
  function closeFrame(k, id) {
    let j = frames.length - 1;
    while (j >= 0 && !(frames[j].k === k && frames[j].id === id)) j--;
    if (j >= 0) frames.length = j;
  }

  // ---- validación -------------------------------------------------------

  function num(v, name) {
    if (v instanceof Dual) v = v.v;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      fail(`${name} debe ser un número (recibido: ${describe(v)})`);
    }
    return v;
  }

  function color(v, name) {
    if (typeof v !== 'string' || !v.trim()) fail(`${name} debe ser un color, p. ej. "red" o "#ff8800" (recibido: ${describe(v)})`);
    return v.trim();
  }

  function pt(v, name) {
    if (dual) return dualPt(v, name);
    if (v instanceof SketchPoint) return { x: num(v.x, `${name}.x`), y: num(v.y, `${name}.y`), ref: v.__op };
    if (Array.isArray(v) && v.length === 2) return { x: num(v[0], `${name}[0]`), y: num(v[1], `${name}[1]`), ref: null };
    if (v && typeof v === 'object' && 'x' in v && 'y' in v) return { x: num(v.x, `${name}.x`), y: num(v.y, `${name}.y`), ref: null };
    fail(`${name} debe ser un punto: point(x, y), [x, y] o {x, y} (recibido: ${describe(v)})`);
  }

  // modo dual: el punto, con las derivadas de sus coordenadas (gx, gy) si las tiene
  function dualPt(v, name) {
    let X;
    let Y;
    let ref = null;
    if (v instanceof SketchPoint) [X, Y, ref] = [v.x, v.y, v.__op];
    else if (Array.isArray(v) && v.length === 2) [X, Y] = v;
    else if (v && typeof v === 'object' && 'x' in v && 'y' in v) [X, Y] = [v.x, v.y];
    else fail(`${name} debe ser un punto: point(x, y), [x, y] o {x, y} (recibido: ${describe(v)})`);
    const q = { x: num(X, `${name}.x`), y: num(Y, `${name}.y`), ref };
    if (X instanceof Dual || Y instanceof Dual) Object.defineProperty(q, '__grad', { value: { x: dualGrad(X), y: dualGrad(Y) }, enumerable: false });
    return q;
  }

  function style(v) {
    if (v === undefined) return null;
    if (v === null || typeof v !== 'object' || Array.isArray(v)) fail('el estilo debe ser un objeto, p. ej. { fill: "red" }');
    const out = {};
    for (const k of Object.keys(v)) {
      if (!STYLE_KEYS.includes(k)) fail(`propiedad de estilo desconocida "${k}" (válidas: ${STYLE_KEYS.join(', ')})`);
      out[k] = styleValue(k, v[k]);
    }
    return out;
  }

  /** Un sí o no (true / false). */
  function bool(v, name) {
    if (typeof v !== 'boolean') fail(`${name} debe ser true o false (recibido: ${describe(v)})`);
    return v;
  }

  /** Valor ya validado de una propiedad de estilo. */
  function styleValue(k, v) {
    switch (k) {
      case 'strokeWidth':
        return num(v, 'strokeWidth');
      case 'dash':
        return dashArg(v, 'dash');
      case 'lineCap':
        return oneOf(v, LINE_CAPS, 'lineCap');
      case 'lineJoin':
        return oneOf(v, LINE_JOINS, 'lineJoin');
      case 'strokeAlign':
        return oneOf(v, STROKE_ALIGNS, 'strokeAlign');
      case 'construction':
        return bool(v, 'construction');
      default:
        return v === null || v === 'none' ? null : color(v, k);
    }
  }

  /**
   * Patrón de discontinuas: longitudes en veces el grosor, alternando dibujado
   * y vacío, que se repiten ([3, 2]: 3 dibujado, 2 vacío…). null o []: continua.
   */
  function dashArg(v, name) {
    if (v === null || (Array.isArray(v) && v.length === 0)) return null;
    if (!Array.isArray(v)) fail(`${name} debe ser una lista de longitudes, p. ej. [3, 2], o null para línea continua (recibido: ${describe(v)})`);
    const out = v.map((x0, i) => {
      const x = dualValue(x0);
      if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) fail(`${name}[${i}] debe ser un número mayor o igual que 0 (recibido: ${describe(x)})`);
      return x;
    });
    if (!out.some((x) => x > 0)) fail(`${name}: alguna longitud tiene que ser mayor que 0`);
    return out;
  }

  // ---- trazo en construcción ---------------------------------------------

  let openPath = null;
  let pathRaw = null; // lo que se pasó a begin / lineTo / curveTo, para la figura
  let pathTypes = null;
  let pathSegs = null; // los tramos con sus puntos de control, para las booleanas
  // un punto de un tramo: x, y y, en modo dual, sus derivadas (para las booleanas)
  const segPt = (q) => {
    const o = { x: q.x, y: q.y };
    if (q.__grad) Object.defineProperty(o, '__grad', { value: q.__grad, enumerable: false });
    return o;
  };
  // transformación actual (translate / rotate / scale, con push / pop), como la
  // escena: las booleanas pasan cada figura a las coordenadas de su llamada
  let matrix = [1, 0, 0, 1, 0, 0];
  const matrixStack = [];
  function needPath(op) {
    if (!openPath) fail(`${op}() necesita un trazo empezado con begin(p)`);
  }

  // ---- texto -----------------------------------------------------------------

  let fontState = { ...FONT_DEFAULTS };
  const fontStack = [];
  // último fill() (para el color que reciben los iconos del texto); undefined: nunca se llamó
  let fillNow;
  const fillStack = [];

  function oneOf(v, list, name) {
    if (!list.includes(v)) fail(`${name} debe ser ${list.map((x) => `'${x}'`).join(', ')} (recibido: ${describe(v)})`);
    return v;
  }

  function positive(v, name) {
    num(v, name);
    if (v <= 0) fail(`${name} debe ser mayor que 0 (recibido: ${v})`);
    return v;
  }

  function familyKey(v) {
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      for (const [k, name] of Object.entries(TX_FAMILIES)) if (s === k || s === name.toLowerCase()) return k;
    }
    fail(`fuente desconocida ${describe(v)} (disponibles: ${Object.entries(TX_FAMILIES).map(([k, n]) => `'${k}' (${n})`).join(', ')})`);
  }

  /** Valida las claves tipográficas de un objeto de opciones. */
  function fontProps(o, out = {}) {
    if ('family' in o) out.family = familyKey(o.family);
    if ('size' in o) out.size = positive(o.size, 'size');
    if ('weight' in o) {
      const w = o.weight === 'normal' ? 400 : o.weight === 'bold' ? 700 : o.weight;
      num(w, 'weight');
      out.weight = w;
    }
    if ('style' in o) out.style = oneOf(o.style, ['normal', 'italic'], 'style');
    if ('lineHeight' in o) out.lineHeight = positive(o.lineHeight, 'lineHeight');
    if ('letterSpacing' in o) out.letterSpacing = num(o.letterSpacing, 'letterSpacing');
    if ('paragraphSpacing' in o) {
      num(o.paragraphSpacing, 'paragraphSpacing');
      if (o.paragraphSpacing < 0) fail('paragraphSpacing no puede ser negativo');
      out.paragraphSpacing = o.paragraphSpacing;
    }
    return out;
  }

  function plainObject(v, what) {
    if (v === undefined || v === null) return {};
    if (typeof v !== 'object' || Array.isArray(v)) fail(`${what} debe ser un objeto, p. ej. { size: 24 }`);
    return v;
  }

  /** Caja de textBox: [x, y, ancho, alto] / {x, y, w, h}, o un punto (texto sin caja). */
  function textBoxArg(v) {
    const dim = (d, name) => {
      if (d === null || d === undefined) return null;
      num(d, name);
      if (d < 0) fail(`${name} de la caja no puede ser negativo`);
      return d;
    };
    if (v instanceof SketchPoint) return { x: v.x, y: v.y, w: null, h: null, point: true };
    if (Array.isArray(v) && v.length === 2) return { x: num(v[0], 'x'), y: num(v[1], 'y'), w: null, h: null, point: true };
    if (Array.isArray(v) && v.length === 4) return { x: num(v[0], 'x'), y: num(v[1], 'y'), w: dim(v[2], 'el ancho'), h: dim(v[3], 'el alto'), point: false };
    if (v && typeof v === 'object' && 'x' in v && 'y' in v) {
      if (!('w' in v) && !('h' in v)) return { x: num(v.x, 'x'), y: num(v.y, 'y'), w: null, h: null, point: true };
      return { x: num(v.x, 'x'), y: num(v.y, 'y'), w: dim(v.w, 'el ancho'), h: dim(v.h, 'el alto'), point: false };
    }
    fail(`la caja debe ser [x, y, ancho, alto], {x, y, w, h} o un punto (recibido: ${describe(v)})`);
  }

  function paddingArg(v) {
    const ok = (n) => {
      const x = num(n, 'padding');
      if (x < 0) fail('padding no puede ser negativo');
      return x;
    };
    if (v instanceof Dual) v = v.v;
    if (typeof v === 'number') return [ok(v), ok(v), ok(v), ok(v)];
    if (Array.isArray(v) && v.length === 2) return [ok(v[0]), ok(v[1]), ok(v[0]), ok(v[1])];
    if (Array.isArray(v) && v.length === 4) return v.map(ok);
    fail(`padding debe ser un número, [vertical, horizontal] o [arriba, derecha, abajo, izquierda] (recibido: ${describe(v)})`);
  }

  /** Opciones completas de un textBox: tipografía, maquetación y estilo. */
  function textOptions(box, raw) {
    const o = plainObject(raw, 'las opciones');
    const valid = [...FONT_KEYS, ...TEXT_KEYS, ...STYLE_KEYS];
    for (const k of Object.keys(o)) if (!valid.includes(k)) fail(`opción desconocida "${k}" (válidas: ${valid.join(', ')})`);
    if ('construction' in o) fail('los textos no pueden ser de construcción: siempre se pintan');
    const f = { ...fontState, ...fontProps(o) };
    const st = {};
    for (const k of STYLE_KEYS) if (k in o) st[k] = styleValue(k, o[k]);
    const r = {
      face: `${f.family}-${f.weight >= 550 ? 700 : 400}-${f.style}`,
      family: f.family,
      weight: f.weight >= 550 ? 700 : 400,
      fontStyle: f.style,
      size: f.size,
      lineHeight: f.lineHeight,
      letterSpacing: f.letterSpacing,
      paragraphSpacing: f.paragraphSpacing,
      padding: 'padding' in o ? paddingArg(o.padding) : [0, 0, 0, 0],
      wrap: 'wrap' in o ? oneOf(o.wrap, TX_WRAP, 'wrap') : box.w == null ? 'none' : 'word',
      maxLines: null,
      align: 'align' in o ? oneOf(o.align, TX_ALIGN, 'align') : 'left',
      valign: 'valign' in o ? oneOf(o.valign, TX_VALIGN, 'valign') : box.point ? 'baseline' : 'top',
      fit: 'fit' in o ? oneOf(o.fit, TX_FIT, 'fit') : 'none',
      overflow: 'overflow' in o ? oneOf(o.overflow, TX_OVERFLOW, 'overflow') : 'visible',
      warn: 'warn' in o ? !!o.warn : true,
      markup: false,
    };
    if ('markup' in o) {
      if (typeof o.markup !== 'boolean') fail(`markup debe ser true o false (recibido: ${describe(o.markup)})`);
      r.markup = o.markup;
    }
    // icons: { nombre: (caja, info) => …, otro: { draw, width } } (width en em)
    r.iconWidths = {};
    r.iconDraw = {};
    if ('icons' in o && o.icons != null) {
      const ic = plainObject(o.icons, 'icons');
      for (const [name, v] of Object.entries(ic)) {
        if (!/^[\w-]+$/.test(name)) fail(`nombre de icono no válido «${name}»: usa letras, números, _ o -`);
        let draw = v;
        let width = 1;
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          draw = v.draw;
          if ('width' in v) width = positive(v.width, `icons.${name}.width`);
        }
        if (typeof draw !== 'function') fail(`icons.${name} debe ser una función (caja, info) => … o { draw, width } (recibido: ${describe(v)})`);
        r.iconWidths[name] = width;
        r.iconDraw[name] = draw;
      }
      if (Object.keys(ic).length && !r.markup) fail('icons necesita markup: true para usar {:nombre:} en el texto');
    }
    if ('maxLines' in o && o.maxLines !== null) {
      const n = num(o.maxLines, 'maxLines');
      if (n < 1 || !Number.isInteger(n)) fail(`maxLines debe ser un número entero mayor que 0 (recibido: ${n})`);
      r.maxLines = n;
    }
    r.minSize = 'minSize' in o ? positive(o.minSize, 'minSize') : r.size / 2;
    if (r.fit === 'fit') {
      if (box.w == null || box.h == null) fail("fit: 'fit' necesita una caja con ancho y alto");
      r.maxSize = 'maxSize' in o ? positive(o.maxSize, 'maxSize') : Math.max(r.minSize, box.h - r.padding[0] - r.padding[2]);
    } else r.maxSize = 'maxSize' in o ? positive(o.maxSize, 'maxSize') : r.size;
    if (r.minSize > r.maxSize && r.fit === 'fit') fail(`minSize (${r.minSize}) no puede ser mayor que maxSize (${r.maxSize})`);
    return { o: r, style: Object.keys(st).length ? st : null };
  }

  function textContent(v) {
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    if (typeof v !== 'string') fail(`el texto debe ser una cadena, p. ej. "Hola" (recibido: ${describe(v)})`);
    return v;
  }

  function needFonts() {
    if (!fonts) fail('las fuentes no están cargadas');
  }

  /** Lo que ve el código del usuario (copias: modificarlo no afecta al dibujo). */
  function textResult(L) {
    const r2 = (v) => Math.round(v * 1000) / 1000;
    return {
      size: L.size,
      shrunk: L.shrunk,
      fits: L.fits,
      overflow: L.overflow,
      truncated: L.truncated,
      rest: L.rest,
      lineCount: L.lineCount,
      lines: L.lines.map((l) => ({ text: l.text, x: r2(l.x), y: r2(l.y), width: r2(l.width) })),
      bounds: { x: r2(L.bounds.x), y: r2(L.bounds.y), w: r2(L.bounds.w), h: r2(L.bounds.h) },
      box: { x: r2(L.box.x), y: r2(L.box.y), w: r2(L.box.w), h: r2(L.box.h) },
      end: [r2(L.end[0]), r2(L.end[1])],
    };
  }

  function textWarnings(L, o, box, content, fn) {
    const miss = txMissing(fonts, L.plain);
    if (miss.length) warn(`${fn}(): la fuente no tiene ${miss.map((c) => `«${c}»`).join(' ')}: se dibuja «?»`);
    if (L.why.unknownIcons.length) {
      const known = Object.keys(o.iconWidths);
      warn(`${fn}(): ${L.why.unknownIcons.length === 1 ? 'icono desconocido' : 'iconos desconocidos'} ${L.why.unknownIcons.map((n) => `«${n}»`).join(' ')}: se escribe tal cual (${known.length ? `definidos: ${known.join(', ')}` : 'no hay ninguno definido en icons'})`);
    }
    if (L.why.open.length) warn(`${fn}(): marcado sin cerrar: ${L.why.open.map((m) => `«${m}»`).join(' ')} llega hasta el final del texto`);
    if (!o.warn || L.fits) return;
    const why = [];
    if (L.why.wide) why.push('hay una palabra más ancha que la caja');
    if (L.why.many) why.push(`necesita más de ${o.maxLines} ${o.maxLines === 1 ? 'línea' : 'líneas'} (maxLines)`);
    if (L.why.tall) why.push(`no cabe en el alto de la caja (${box.h - o.padding[0] - o.padding[2]})`);
    const head = L.why.fitFailed ? `el texto no cabe ni con el tamaño mínimo (minSize: ${o.minSize})` : 'el texto no cabe';
    const tail = L.overflow ? 'se sale de la caja' : L.truncated ? (o.overflow === 'ellipsis' ? 'se ha cortado con «…»' : 'se ha recortado') : '';
    warn(`${fn}(): ${head}: ${why.join(' y ')}${tail ? ` (${tail})` : ''}`);
  }

  /** Dibuja los iconos de un textBox ya maquetado: cada uno entre push() y pop(). */
  function drawIcons(L, o, st, lines) {
    const base = st && 'fill' in st ? st.fill : fillNow === undefined ? '#000000' : fillNow;
    const h = L.size;
    // caja de 1 em centrada entre el ascendente y el descendente: queda a la altura de las mayúsculas
    const top = (L.ascent - L.descent) / 2 + h / 2;
    const r2 = (v) => Math.round(v * 1000) / 1000;
    let index = 0;
    lines.forEach((l, li) => {
      for (const ic of l.icons) {
        const c = L.styles[ic.s].c;
        const info = { name: ic.name, size: L.size, color: c == null ? base : c, line: li, index: index++ };
        api.push();
        try {
          const x = r2(l.x + ic.x);
          const y = r2(l.y - top);
          const w = r2(ic.w);
          o.iconDraw[ic.name]({ x, y, w, h: r2(h), cx: r2(x + w / 2), cy: r2(y + h / 2) }, info);
        } finally {
          api.pop();
        }
      }
    });
  }

  // ---- API pública --------------------------------------------------------

  // ---- restricciones (el dibujo entero es un boceto) ------------------------

  /**
   * La figura del trazo que acaba de terminar: { kind: 'figure', closed, points,
   * sides }. Los puntos que se pasaron como point() siguen siendo esos puntos
   * (libres, si lo eran); los demás son GeomPoint, con la clave g<acción>.<i>:
   * la acción end/close que crea la figura (la misma que usa la escena) y el
   * número de punto.
   */
  function figure(entry, closed, raw = pathRaw, types = pathTypes, contours = pathSegs && [pathSegs]) {
    const { keep, sides } = figureShape(raw.map((r) => r[1]), types, closed);
    pathRaw = null;
    pathTypes = null;
    pathSegs = null;
    const loc = userCallLoc();
    const deps = figureDeps(raw);
    // los números escritos que llegan a las medidas de la figura (rect(p, 30, 20))
    const nums = hStack.length ? hStack[hStack.length - 1].nums : [];
    const calc = hStack.length ? hStack[hStack.length - 1].calc : [];
    const points = keep.map((j, i) => {
      const [v, q] = raw[j];
      if (v instanceof SketchPoint || v instanceof GeomPoint) return v;
      const g = q.__grad ? new GeomPoint(new Dual(q.x, q.__grad.x), new Dual(q.y, q.__grad.y), figurePointKey(entry.i, i)) : new GeomPoint(q.x, q.y, figurePointKey(entry.i, i));
      Object.defineProperty(g, '__fig', { value: { op: entry.i, i, loc, deps, nums, calc }, enumerable: false });
      if (q.__nograd) Object.defineProperty(g, '__nograd', { value: true });
      return g;
    });
    const fig = {
      kind: 'figure',
      closed,
      points,
      sides: sides.map((sd) => ({ kind: sd.curve ? 'curve' : 'segment', a: points[sd.a], b: points[sd.b] })),
    };
    // su trazo completo (con los puntos de control) y su transformación, para las booleanas
    Object.defineProperty(fig, '__geo', { value: { contours, closed, matrix: matrix.slice(), op: entry.i }, enumerable: false });
    return fig;
  }

  /** Figura de varios contornos cerrados (una pieza de una booleana o __shape). */
  function shapeFigure(contours, opts, data = {}) {
    const list = contours.map((c) => {
      if (!Array.isArray(c) || !c.length || c[0].type !== 'M' || c.slice(1).some((s) => s.type !== 'L' && s.type !== 'C')) fail('cada contorno empieza con M y sigue con L o C');
      return c.map((s) => {
        const p = pt(s.p, 'p');
        // un vértice de una booleana cuyas derivadas no se saben (booleanCall)
        if (s.p.__nograd) Object.defineProperty(p, '__nograd', { value: true });
        return s.type === 'C' ? { type: 'C', c1: pt(s.c1, 'c1'), c2: pt(s.c2, 'c2'), p } : { type: s.type, p };
      });
    });
    const e = record('shape', { contours: list, ...data }, opts);
    const raw = [];
    const types = [];
    for (const c of list) for (const s of c) {
      raw.push([s.p, s.p]);
      types.push(s.type);
    }
    return figure(e, true, raw, types, list);
  }

  const BOOLEAN_FN = { union: 'union', subtract: 'subtract', intersection: 'intersection', exclude: 'exclude' };
  const isStyleArg = (v) => v != null && typeof v === 'object' && !Array.isArray(v) && !('kind' in v) && !('__geo' in v) && !('lines' in v);

  /**
   * union / subtract / intersection / exclude: figuras cerradas (o resultados de
   * otras booleanas) y, al final, el estilo. Las entradas pasan a construcción;
   * el resultado son sus piezas: { kind: 'pieces', pieces: [figura, …] }.
   */
  function booleanCall(op, args) {
    const fn = BOOLEAN_FN[op];
    const list = args.slice();
    const opts = list.length && isStyleArg(list[list.length - 1]) ? list.pop() : undefined;
    const figs = [];
    list.forEach((v, i) => {
      const what = `${fn}(): la figura ${i + 1}`;
      if (v && typeof v === 'object' && v.kind === 'pieces' && Array.isArray(v.pieces)) figs.push(...v.pieces);
      else if (v && typeof v === 'object' && v.__geo) {
        if (!v.__geo.closed) fail(`${what} es una línea abierta (end()): solo se combinan figuras cerradas`);
        figs.push(v);
      } else if (v && typeof v === 'object' && 'lines' in v && 'bounds' in v) fail(`${what} es un texto: los textos no se combinan, solo las figuras`);
      else fail(`${what} debe ser una figura cerrada (rect, circle, polygon, close()…) o el resultado de otra booleana (recibido: ${describe(v)})`);
    });
    if (list.length < 2) fail(`${fn}() necesita al menos dos figuras: ${fn}(a, b)`);
    const st = style(opts);
    const inv = invert(matrix);
    // cada figura, a las coordenadas de esta llamada (pueden tener translate /
    // rotate distintos), con sus curvas apuntadas en leafCurves; las piezas de
    // otra booleana llevan de dónde sale cada tramo y cada vértice (srcs), así
    // que los orígenes del resultado apuntan a las curvas de las figuras de verdad
    const shapes = figs.map((g) => {
      const geo = g.__geo;
      if (!geo.srcs) addLeafCurves(geo);
      const m = multiply(inv, geo.matrix);
      const T = (p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
      return geo.contours.map((c, ci) =>
        c.map((s, k) => {
          const e = s.type === 'C' ? { type: 'C', c1: T(s.c1), c2: T(s.c2), p: T(s.p) } : { type: s.type, p: T(s.p) };
          const o = geo.srcs && geo.srcs[ci][k];
          return o ? { ...e, src: o.src, origin: o.origin } : e;
        })
      );
    });
    let res;
    try {
      res = booleanOp(op, shapes, { keys: figs.map((g) => String(g.__geo.op)) });
    } catch (e) {
      fail(`${fn}(): no se ha podido calcular (${e.message})`);
    }
    // en modo dual, cada vértice de las piezas lleva sus derivadas, calculadas
    // con su origen (originGrad); si no se pueden calcular, ese vértice no se
    // mueve en esa pasada (__nograd: dualUnknowns lo deja quieto él solo)
    if (dual) {
      for (const pc of res.pieces)
        for (const c of pc.contours)
          for (const e of c) {
            const g = e.origin ? originGrad(e.origin, inv) : null;
            if (g) e.p = { x: new Dual(e.p.x, g.x), y: new Dual(e.p.y, g.y) };
            else e.p = Object.defineProperty({ x: e.p.x, y: e.p.y }, '__nograd', { value: true });
          }
    }
    // las entradas pasan a construcción (la escena lo aplica al montarse)
    record('consumed', { ops: figs.map((g) => g.__geo.op) });
    const n = res.pieces.length;
    // styled: el estilo es el último argumento (así el visor sabe dónde escribirlo);
    // inherit: la acción que creó la primera entrada, de la que hereda el estilo
    const pieces = res.pieces.map((pc, i) => {
      const fig = shapeFigure(pc.contours, st, { boolean: op, piece: i, pieces: n, inherit: figs[0].__geo.op, ...(opts !== undefined ? { styled: true } : {}) });
      if (pc.contours.every((c) => c.every((e) => e.origin))) fig.__geo.srcs = pc.contours.map((c) => c.map(({ src, origin }) => ({ src, origin })));
      else fig.__geo.piece = true; // sin orígenes: sus curvas no saben de qué dependen
      return fig;
    });
    return { kind: 'pieces', pieces };
  }

  // ---- de qué depende cada vértice de una booleana (por su origen) ----------
  //
  // Cada curva de una figura que entra en una booleana se apunta con su clave
  // (<acción>:<contorno>:<tramo>, la que usa booleanOp) y sus puntos de control
  // con sus derivadas. El origen de un vértice nombra una o dos de esas curvas:
  // una esquina es su punto de control y un cruce, el de dos curvas, que se
  // mueve con ellas (derivada implícita de A(ta) = B(tb)).
  const leafCurves = new Map();

  function addLeafCurves(geo) {
    geo.contours.forEach((c, ci) => {
      const n = c.length;
      for (let j = 0; j < n; j++) {
        const e = c[(j + 1) % n];
        // como inputSegments en boolean.js: el último tramo cierra con una recta
        const pts = j === n - 1 ? [c[j].p, c[0].p] : e.type === 'C' ? [c[j].p, e.c1, e.c2, e.p] : [c[j].p, e.p];
        leafCurves.set(`${geo.op}:${ci}:${j}`, { pts, m: geo.matrix, known: !geo.piece });
      }
    });
  }

  /** La curva `curve` en t, en las coordenadas de la llamada (inv): su tangente y las derivadas del punto. */
  function leafAt(curve, t, inv) {
    const L = leafCurves.get(curve);
    if (!L || !L.known) return null;
    const m = multiply(inv, L.m);
    const s = 1 - t;
    const w = L.pts.length === 2 ? [s, t] : [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
    const dw = L.pts.length === 2 ? [-1, 1] : [-3 * s * s, 3 * s * s - 6 * s * t, 6 * s * t - 3 * t * t, 3 * t * t];
    const gx = {};
    const gy = {};
    let tx = 0;
    let ty = 0;
    L.pts.forEach((q, k) => {
      tx += dw[k] * (m[0] * q.x + m[2] * q.y);
      ty += dw[k] * (m[1] * q.x + m[3] * q.y);
      if (!w[k] || !q.__grad) return;
      for (const [d, ax] of [[q.__grad.x, 0], [q.__grad.y, 1]])
        for (const key in d) {
          gx[key] = (gx[key] || 0) + w[k] * m[ax === 0 ? 0 : 2] * d[key];
          gy[key] = (gy[key] || 0) + w[k] * m[ax === 0 ? 1 : 3] * d[key];
        }
    });
    return { tx, ty, gx, gy };
  }

  /** Las derivadas ({ x, y }) del vértice con ese origen, o null si no se pueden calcular. */
  function originGrad(o, inv) {
    if (o.kind === 'vertex') {
      const A = leafAt(o.curve, o.t, inv);
      return A && { x: A.gx, y: A.gy };
    }
    const A = leafAt(o.a.curve, o.a.t, inv);
    const B = leafAt(o.b.curve, o.b.t, inv);
    if (!A || !B) return null;
    // A(ta) = B(tb): A' dta − B' dtb = dB − dA (las de los puntos de control, con t quieto)
    const det = -A.tx * B.ty + B.tx * A.ty;
    // casi tangentes: el cruce no se mueve de forma continua con las curvas
    if (!(Math.abs(det) > 1e-6 * Math.hypot(A.tx, A.ty) * Math.hypot(B.tx, B.ty))) return null;
    const x = { ...A.gx };
    const y = { ...A.gy };
    for (const key of new Set([...Object.keys(A.gx), ...Object.keys(A.gy), ...Object.keys(B.gx), ...Object.keys(B.gy)])) {
      const rx = (B.gx[key] || 0) - (A.gx[key] || 0);
      const ry = (B.gy[key] || 0) - (A.gy[key] || 0);
      const dta = (-B.ty * rx + B.tx * ry) / det;
      x[key] = (x[key] || 0) + A.tx * dta;
      y[key] = (y[key] || 0) + A.ty * dta;
    }
    return { x, y };
  }

  /**
   * Puntos libres de los que sale la figura: los point() del trazo y los de los
   * argumentos de la llamada a la biblioteca que la dibuja (el centro de un
   * regularPolygon…). Si se mueven, el motor mueve con ellos los puntos que
   * calcula la figura (runSketch).
   */
  function figureDeps(raw) {
    const out = new Set();
    const visit = (v, depth) => {
      if (v instanceof SketchPoint) {
        if (opVar.has(v.__op)) out.add(opVar.get(v.__op));
      } else if (v && typeof v === 'object' && depth < 3) {
        for (const x of Array.isArray(v) ? v : Object.values(v)) visit(x, depth + 1);
      }
    };
    raw.forEach(([v]) => visit(v, 0));
    if (libArgs.length) visit(libArgs[libArgs.length - 1], 0);
    return [...out];
  }

  /**
   * De qué depende un punto que calcula la biblioteca (midpoint(a, b),
   * intersectionPoint(r.sides[1], k)…): los puntos libres y los números
   * escritos de las figuras que llegan a los argumentos de la llamada del
   * usuario que lo creó. { deps: [claves], nums: [{ k, v }] }, o null si no
   * lo creó la biblioteca (un point(a.x + 10, 0) escrito a mano: sus
   * argumentos ya son números y no se sabe de qué salen).
   */
  function calcDeps(v, seen = new Set()) {
    if (!v.__from) return null;
    const deps = new Set();
    const nums = new Map();
    const addNums = (list) => {
      for (const n of list || []) if (!nums.has(n.k)) nums.set(n.k, n);
    };
    const visit = (x, depth) => {
      if (!x || typeof x !== 'object' || seen.has(x)) return;
      seen.add(x);
      if (x instanceof SketchPoint) {
        if (opVar.has(x.__op)) deps.add(opVar.get(x.__op));
        else {
          const d = calcDeps(x, seen);
          if (d) {
            d.deps.forEach((k) => deps.add(k));
            addNums(d.nums);
          }
        }
        return;
      }
      if (x instanceof GeomPoint) {
        if (x.__fig) {
          x.__fig.deps.forEach((k) => deps.add(k));
          addNums(x.__fig.nums);
        }
        return;
      }
      if (x.__rad) addNums(x.__rad.nums); // el radio de una circunferencia
      if (depth < 4) for (const y of Array.isArray(x) ? x : Object.values(x)) visit(y, depth + 1);
    };
    v.__from.forEach((a) => visit(a, 0));
    return { deps: [...deps], nums: [...nums.values()] };
  }

  const FREE = 'un point(x, y) con números escritos';
  // un punto calculado en una restricción no para el dibujo: la restricción
  // queda bloqueada (en rojo, con el motivo) y el motor no la usa
  let blocked = null;
  function cPoint(v, fn, name) {
    if (v === null) {
      // un corte que ya no existe (intersectionPoint da null): la restricción
      // queda rota, en rojo, y el dibujo sigue; no se engancha a otro punto
      if (!blocked || blocked.loc !== currentLoc()) blocked = { loc: currentLoc(), op: null, missing: true, reason: `${name} es null: el punto ya no existe (¿un intersectionPoint de dos lados que ya no se cortan?). La restricción no se usa hasta que vuelva a existir` };
      return { type: 'p', key: `none:${currentLoc()}:${name}` };
    }
    if (v && typeof v === 'object' && v.kind === 'circle') v = v.c; // circunferencia: su centro
    if (v instanceof GeomPoint && v.__fig) {
      // punto calculado de una figura: entra en el motor como fijo
      if (!geomConsts.has(v.__key)) geomConsts.set(v.__key, { key: v.__key, x: dualValue(v.x), y: dualValue(v.y), fixed: true, ...v.__fig, ...(dual ? { grad: v.__nograd ? null : { x: dualGrad(v.x), y: dualGrad(v.y) } } : {}) });
      return { type: 'p', key: v.__key };
    }
    if (v instanceof SketchPoint) {
      if (opVar.has(v.__op)) return { type: 'p', key: opVar.get(v.__op) };
      const key = `calc:${v.__op}`;
      if (!geomConsts.has(key)) geomConsts.set(key, { key, x: dualValue(v.x), y: dualValue(v.y), fixed: true, computed: true, op: v.__op, deps: [], ...(dual ? { grad: { x: dualGrad(v.x), y: dualGrad(v.y) } } : {}) });
      // point(0, h + 10) solo con números y constantes: un punto fijo (program.js)
      const made = trace[v.__op];
      if (made && numArgs && numArgs[made.loc]?.k) {
        geomConsts.get(key).constant = true; // no depende de nada: no hace falta derivarlo
        return { type: 'p', key };
      }
      // un punto calculado (por la biblioteca o a mano) entra en el motor como
      // las esquinas de las figuras: de qué depende lo dicen las derivadas con
      // números duales (dualUnknowns). calcDeps solo sirve si no se puede
      // derivar (figureUnknowns); sin dependencias, es fijo
      const d = calcDeps(v);
      if (d) {
        const g = geomConsts.get(key);
        g.deps = d.deps;
        g.nums = d.nums;
      }
      return { type: 'p', key };
    }
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number') fail(`${fn}(): ${name} es un [x, y] suelto; dale nombre: const p = point(x, y)`);
    fail(`${fn}(): ${name} debe ser un punto: ${FREE} (recibido: ${describe(v)})`);
  }
  const isLineArg = (v) => v && typeof v === 'object' && ((Array.isArray(v) && v.length === 2 && typeof v[0] === 'object') || (!Array.isArray(v) && 'a' in v && 'b' in v && v.kind !== 'circle'));
  function cLine(v, fn, name) {
    if (v && typeof v === 'object' && v.kind === 'curve') fail(`${fn}(): ${name} es un tramo curvo; las restricciones de lados solo valen para tramos rectos`);
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'object') return { type: 'l', a: cPoint(v[0], fn, `${name}[0]`).key, b: cPoint(v[1], fn, `${name}[1]`).key };
    if (v && typeof v === 'object' && 'a' in v && 'b' in v) return { type: 'l', a: cPoint(v.a, fn, `${name}.a`).key, b: cPoint(v.b, fn, `${name}.b`).key };
    fail(`${fn}(): ${name} debe ser un lado: [p, q], line(p, q) o lineThrough(p, q) (recibido: ${describe(v)})`);
  }
  function cCircle(v, fn, name) {
    if (!v || typeof v !== 'object' || v.kind !== 'circle') fail(`${fn}(): ${name} debe ser una circunferencia: circle(c, r) (recibido: ${describe(v)})`);
    const ref = { type: 'c', c: cPoint(v.c, fn, `el centro de ${name}`).key, r: num(v.r, `${fn}(): el radio de ${name}`) };
    // el radio (circle(c, 40)): el motor lo cambia si depende de algo que pueda
    // mover (un número escrito tal cual, un punto libre), como las medidas de las figuras
    const rad = v.__rad;
    if (rad) {
      if (!radii.has(rad.key)) radii.set(rad.key, { key: rad.key, x: ref.r, y: 0, fixed: true, loc: rad.loc, nums: rad.nums, calc: rad.calc, deps: [], ...(dual ? { grad: { x: dualGrad(v.r), y: {} } } : {}) });
      ref.rk = rad.key;
    }
    return ref;
  }
  const isCircleArg = (v) => v && typeof v === 'object' && v.kind === 'circle';
  /** Lo que mide una distancia: dos puntos, un punto y un lado, o dos lados. */
  function distanceRefs(a, b, fn) {
    if (isLineArg(a) && isLineArg(b)) return [cLine(a, fn, 'el primer lado'), cLine(b, fn, 'el segundo lado')];
    if (isLineArg(a)) [a, b] = [b, a];
    if (isLineArg(b)) return [cPoint(a, fn, 'el punto'), cLine(b, fn, 'el lado')];
    return [cPoint(a, fn, 'a'), cPoint(b, fn, 'b')];
  }
  // driven: cota de referencia (solo mide; el motor no la usa)
  function keep(kind, refs, value = null, driven = false, opts = null) {
    const id = currentLoc();
    const n = consCount.get(id) || 0;
    consCount.set(id, n + 1);
    const c = driven ? { kind, refs, value, id, n, driven: true } : { kind, refs, value, id, n };
    if (opts && opts.print) c.print = true; // cota imprimible: sale en el PNG
    if (blocked && blocked.loc === id && (!driven || blocked.missing)) c.blocked = { op: blocked.op, reason: blocked.reason, ...(blocked.missing ? { missing: true } : {}) }; // una cota de referencia sí puede medirlo (si existe)
    blocked = null;
    constraints.push(c);
  }
  /** Opciones de una cota: { print: true } la imprime (se pinta en el dibujo y en el PNG). */
  function dimOpts(o, fn) {
    if (o === undefined) return null;
    if (!o || typeof o !== 'object' || Array.isArray(o)) fail(`${fn}(): las opciones deben ser un objeto, p. ej. { print: true } (recibido: ${describe(o)})`);
    for (const k of Object.keys(o)) if (k !== 'print') fail(`${fn}(): opción desconocida «${k}» (la única es print)`);
    if (o.print !== undefined && typeof o.print !== 'boolean') fail(`${fn}(): print debe ser true o false (recibido: ${describe(o.print)})`);
    return o;
  }

  const api = {
    // Restricciones: no dibujan; el motor mueve los puntos libres para cumplirlas
    keepCoincident(a, b) {
      keep('coincident', [cPoint(a, 'keepCoincident', 'a'), cPoint(b, 'keepCoincident', 'b')]);
    },
    keepHorizontal(a, b) {
      if (b === undefined) keep('horizontal', [cLine(a, 'keepHorizontal', 'el lado')]);
      else keep('horizontal', [cPoint(a, 'keepHorizontal', 'a'), cPoint(b, 'keepHorizontal', 'b')]);
    },
    keepVertical(a, b) {
      if (b === undefined) keep('vertical', [cLine(a, 'keepVertical', 'el lado')]);
      else keep('vertical', [cPoint(a, 'keepVertical', 'a'), cPoint(b, 'keepVertical', 'b')]);
    },
    keepDistance(a, b, d, opciones) {
      num(d, 'keepDistance(): la distancia');
      if (d < 0) fail('keepDistance(): la distancia no puede ser negativa');
      // dos lados: el segundo queda paralelo al primero, a esa distancia
      keep('distance', distanceRefs(a, b, 'keepDistance'), d, false, dimOpts(opciones, 'keepDistance'));
    },
    // Cotas de referencia: muestran la medida sin imponerla
    measureDistance(a, b, opciones) {
      keep('distance', distanceRefs(a, b, 'measureDistance'), null, true, dimOpts(opciones, 'measureDistance'));
    },
    measureAngle(l1, l2, opciones) {
      keep('angle', [cLine(l1, 'measureAngle', 'el primer lado'), cLine(l2, 'measureAngle', 'el segundo lado')], null, true, dimOpts(opciones, 'measureAngle'));
    },
    keepAngle(l1, l2, grados, opciones) {
      num(grados, 'keepAngle(): el ángulo');
      keep('angle', [cLine(l1, 'keepAngle', 'el primer lado'), cLine(l2, 'keepAngle', 'el segundo lado')], grados, false, dimOpts(opciones, 'keepAngle'));
    },
    keepParallel(l1, l2) {
      keep('parallel', [cLine(l1, 'keepParallel', 'el primer lado'), cLine(l2, 'keepParallel', 'el segundo lado')]);
    },
    keepPerpendicular(l1, l2) {
      keep('perpendicular', [cLine(l1, 'keepPerpendicular', 'el primer lado'), cLine(l2, 'keepPerpendicular', 'el segundo lado')]);
    },
    keepOnLine(p, l) {
      keep('onLine', [cPoint(p, 'keepOnLine', 'el punto'), cLine(l, 'keepOnLine', 'el lado')]);
    },
    keepOnCircle(p, c) {
      if (!c || typeof c !== 'object' || c.kind !== 'circle') fail(`keepOnCircle(): el segundo argumento debe ser una circunferencia: circle(c, r) (recibido: ${describe(c)})`);
      keep('onCircle', [cPoint(p, 'keepOnCircle', 'el punto'), cCircle(c, 'keepOnCircle', 'la circunferencia')]);
    },
    keepEqual(l1, l2) {
      keep('equal', [cLine(l1, 'keepEqual', 'el primer lado'), cLine(l2, 'keepEqual', 'el segundo lado')]);
    },
    keepTangent(a, b) {
      // un lado y una circunferencia, o dos circunferencias
      if (isCircleArg(a) && isCircleArg(b)) {
        keep('tangent', [cCircle(a, 'keepTangent', 'la primera circunferencia'), cCircle(b, 'keepTangent', 'la segunda circunferencia')]);
        return;
      }
      if (isCircleArg(a)) [a, b] = [b, a];
      if (!isCircleArg(b)) fail(`keepTangent(): hace falta una circunferencia: keepTangent(lado, circunferencia) o keepTangent(c1, c2) (recibido: ${describe(a)}, ${describe(b)})`);
      keep('tangent', [cLine(a, 'keepTangent', 'el lado'), cCircle(b, 'keepTangent', 'la circunferencia')]);
    },
    keepConcentric(c1, c2) {
      keep('concentric', [cCircle(c1, 'keepConcentric', 'la primera circunferencia'), cCircle(c2, 'keepConcentric', 'la segunda circunferencia')]);
    },
    keepMidpoint(p, l) {
      keep('midpoint', [cPoint(p, 'keepMidpoint', 'el punto'), cLine(l, 'keepMidpoint', 'el lado')]);
    },
    keepSymmetric(p, q, l) {
      keep('symmetric', [cPoint(p, 'keepSymmetric', 'p'), cPoint(q, 'keepSymmetric', 'q'), cLine(l, 'keepSymmetric', 'el eje')]);
    },
    // Documento
    size(w, h) {
      record('size', { w: num(w, 'ancho'), h: num(h, 'alto') });
    },
    background(c) {
      record('background', { color: color(c, 'color') });
    },
    options(o) {
      if (o === undefined || o === null || typeof o !== 'object' || Array.isArray(o)) fail('options() espera un objeto, p. ej. options({ margin: 10, dimScale: 1.5, pngScale: 2 })');
      const valid = ['margin', 'dimScale', 'pngScale'];
      for (const k of Object.keys(o)) if (!valid.includes(k)) fail(`options(): opción desconocida «${k}» (válidas: ${valid.join(', ')})`);
      const out = {};
      if ('margin' in o) {
        num(o.margin, 'margin');
        if (o.margin < 0) fail(`margin no puede ser negativo (recibido: ${o.margin})`);
        out.margin = o.margin;
      }
      if ('dimScale' in o) out.dimScale = positive(o.dimScale, 'dimScale');
      if ('pngScale' in o) {
        out.pngScale = positive(o.pngScale, 'pngScale');
        if (o.pngScale > 16) fail(`pngScale no puede pasar de 16 (recibido: ${o.pngScale})`);
      }
      record('options', out);
    },

    // Estado de estilo (null: sin relleno / sin línea)
    fill(c) {
      fillNow = c === null ? null : color(c, 'color');
      record('fill', { color: fillNow });
    },
    stroke(c) {
      record('stroke', { color: c === null ? null : color(c, 'color') });
    },
    strokeWidth(w) {
      record('strokeWidth', { width: num(w, 'grosor') });
    },
    // Línea: discontinuas, extremos, esquinas y posición respecto al borde
    dash(list) {
      record('dash', { value: dashArg(list, 'dash()') });
    },
    lineCap(v) {
      record('lineCap', { value: oneOf(v, LINE_CAPS, 'lineCap()') });
    },
    lineJoin(v) {
      record('lineJoin', { value: oneOf(v, LINE_JOINS, 'lineJoin()') });
    },
    strokeAlign(v) {
      record('strokeAlign', { value: oneOf(v, STROKE_ALIGNS, 'strokeAlign()') });
    },
    // geometría de construcción: lo que se dibuje después no se pinta (sí se elige y se restringe)
    construction(on) {
      record('construction', { value: bool(on, 'construction()') });
    },
    push() {
      fontStack.push({ ...fontState });
      fillStack.push(fillNow);
      matrixStack.push(matrix);
      record('push');
    },
    pop() {
      if (fontStack.length) fontState = fontStack.pop();
      if (fillStack.length) fillNow = fillStack.pop();
      if (matrixStack.length) matrix = matrixStack.pop();
      record('pop');
    },

    // Texto
    font(o) {
      const opts = plainObject(o, 'font()');
      const p = fontProps(opts);
      for (const k of Object.keys(opts)) {
        if (!FONT_KEYS.includes(k)) fail(`propiedad de font() desconocida "${k}" (válidas: ${FONT_KEYS.join(', ')})`);
      }
      fontState = { ...fontState, ...p };
      record('font', p);
    },
    textBox(box, content, opts) {
      needFonts();
      const b = textBoxArg(box);
      const text = textContent(content);
      const { o, style: st } = textOptions(b, opts);
      const L = txLayout(fonts, b, text, o);
      textWarnings(L, o, b, text, 'textBox');
      const entry = record(
        'textBox',
        {
          box: { x: b.x, y: b.y, w: b.w, h: b.h },
          point: b.point,
          content: text.length > 2000 ? text.slice(0, 2000) : text,
          face: o.face,
          family: o.family,
          weight: o.weight,
          fontStyle: o.fontStyle,
          size: L.size,
          requested: o.size,
          minSize: o.minSize,
          fit: o.fit,
          overflowMode: o.overflow,
          align: o.align,
          valign: o.valign,
          ls: L.letterSpacing,
          markup: o.markup,
          // estilos de los tramos (con marcado): cara, rayas y color
          styles: L.styles.map((st, k) => ({ face: L.faceKeys[k], u: st.u, s: st.s, c: st.c })),
          // cada línea con la posición de cada letra (la misma medida que la maquetación)
          lines: L.lines.map((l) => ({ x: l.x, y: l.y, ...txPaint(fonts, L, l) })),
          ascent: L.ascent,
          descent: L.descent,
          bounds: L.bounds,
          cbox: L.box,
          clip: o.overflow === 'clip' && b.w != null && b.h != null ? { x: b.x, y: b.y, w: b.w, h: b.h } : null,
          fits: L.fits,
          overflow: L.overflow,
          truncated: L.truncated,
        },
        st,
      );
      drawIcons(L, o, st, entry.data.lines);
      return textResult(L);
    },
    measureText(box, content, opts) {
      needFonts();
      const b = textBoxArg(box);
      const { o } = textOptions(b, opts);
      return textResult(txLayout(fonts, b, textContent(content), o));
    },
    translate(x, y) {
      const e = record('translate', { x: num(x, 'x'), y: num(y, 'y') });
      matrix = multiply(matrix, [1, 0, 0, 1, e.data.x, e.data.y]);
    },
    rotate(deg) {
      const e = record('rotate', { deg: num(deg, 'ángulo') });
      const r = (e.data.deg * Math.PI) / 180;
      matrix = multiply(matrix, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
    },
    scale(sx, sy = sx) {
      const e = record('scale', { x: num(sx, 'sx'), y: num(sy, 'sy') });
      matrix = multiply(matrix, [e.data.x, 0, 0, e.data.y, 0, 0]);
    },

    // Operaciones booleanas: las entradas pasan a construcción y el resultado son sus piezas
    union(...args) {
      return booleanCall('union', args);
    },
    subtract(...args) {
      return booleanCall('subtract', args);
    },
    intersection(...args) {
      return booleanCall('intersection', args);
    },
    exclude(...args) {
      return booleanCall('exclude', args);
    },

    // Construcción
    point(x, y, opts) {
      // { fixed: true }: no se arrastra ni se mueve con restricciones
      if (opts !== undefined && (opts === null || typeof opts !== 'object' || Object.keys(opts).some((k) => k !== 'fixed') || (opts.fixed !== undefined && typeof opts.fixed !== 'boolean'))) {
        fail(`point(x, y, opciones): la única opción es { fixed: true } (recibido: ${describe(opts)})`);
      }
      num(x, 'x');
      num(y, 'y');
      const id = currentLoc();
      let key = null;
      let n = 0;
      if (varIds && varIds.has(id)) {
        n = varCount.get(id) || 0;
        varCount.set(id, n + 1);
        key = freePointKey(id, n);
      }
      const ov = key && overrides && !(opts && opts.fixed) ? overrides[key] : null;
      let X = ov ? ov[0] : x;
      let Y = ov ? ov[1] : y;
      if (dual && key && dual.points.has(key)) {
        X = new Dual(dualValue(X), { [pointScalarKey(key, 'x')]: 1 });
        Y = new Dual(dualValue(Y), { [pointScalarKey(key, 'y')]: 1 });
      }
      const e = record('point', { x: dualValue(X), y: dualValue(Y), ...(opts && opts.fixed ? { fixed: true } : {}) });
      if (key) {
        sketchVars.push({ key, id, n, x0: dualValue(x), y0: dualValue(y), x: dualValue(X), y: dualValue(Y), fixed: !!(opts && opts.fixed), op: e.i });
        opVar.set(e.i, key);
      }
      const sp = new SketchPoint(X, Y, e.i);
      // un punto que calcula la biblioteca: la llamada del usuario de la que sale
      // (para saber de qué depende si se restringe: calcDeps)
      if (!key && userArgs.length && userArgs[userArgs.length - 1].id !== id) Object.defineProperty(sp, '__from', { value: userArgs[userArgs.length - 1].args, enumerable: false });
      return sp;
    },

    // Trazos: la única figura. begin(p) … lineTo / curveTo … end() (abierto)
    // o close() (cerrado). Círculos, rectángulos, etc. se construyen con esto.
    begin(p) {
      if (openPath) fail('ya hay un trazo empezado: termínalo con end() o close() antes de empezar otro');
      const p0 = pt(p, 'inicio');
      openPath = true;
      pathRaw = [[p, p0]];
      pathTypes = ['M'];
      pathSegs = [{ type: 'M', p: segPt(p0) }];
      record('begin', { p: p0 });
    },
    lineTo(p) {
      needPath('lineTo');
      const q = pt(p, 'p');
      pathRaw.push([p, q]);
      pathTypes.push('L');
      pathSegs.push({ type: 'L', p: segPt(q) });
      record('lineTo', { p: q });
    },
    curveTo(c1, c2, p) {
      needPath('curveTo');
      const q = pt(p, 'p');
      pathRaw.push([p, q]);
      pathTypes.push('C');
      const e = record('curveTo', { c1: pt(c1, 'c1'), c2: pt(c2, 'c2'), p: q });
      pathSegs.push({ type: 'C', c1: segPt(e.data.c1), c2: segPt(e.data.c2), p: segPt(q) });
    },
    // end() y close() devuelven la figura: sus puntos y sus lados (figure.js)
    end(opts) {
      needPath('end');
      openPath = null;
      return figure(record('end', {}, style(opts)), false);
    },
    close(opts) {
      needPath('close');
      openPath = null;
      return figure(record('close', {}, style(opts)), true);
    },

  };

  const console = {
    log: (...a) => logs.push({ level: 'log', text: a.map(describe).join(' '), loc: currentLoc() }),
    info: (...a) => logs.push({ level: 'log', text: a.map(describe).join(' '), loc: currentLoc() }),
    warn: (...a) => logs.push({ level: 'warn', text: a.map(describe).join(' '), loc: currentLoc() }),
    error: (...a) => logs.push({ level: 'error', text: a.map(describe).join(' '), loc: currentLoc() }),
  };

  /**
   * Números escritos que llegan a las medidas de la llamada id (sus argumentos
   * g en numArgs): { nums: [{ k, v }] (k de la tabla nums y v su valor), calc:
   * [índices de las medidas que se calculan] }. Se siguen los parámetros de las
   * funciones del usuario hacia arriba por la pila, como followParams en
   * edits.js.
   */
  function numSources(id, args) {
    const t = numArgs && numArgs[id];
    if (!t || !t.g) return { nums: [], calc: [] };
    const out = [];
    const calc = [];
    for (const idx of t.g) {
      if (typeof dualValue(args[idx]) !== 'number') continue;
      let call = id;
      let j = idx;
      let depth = callStack.length;
      let k = null;
      for (;;) {
        const tc = numArgs[call];
        const s = tc && tc.a[j];
        if (!s) break;
        if (s.n != null) {
          k = s.n;
          break;
        }
        const caller = depth ? numArgs[callStack[depth - 1]] : null;
        if (!caller || caller.c !== tc.f) break;
        call = callStack[depth - 1];
        j = s.p;
        depth--;
      }
      if (k == null) calc.push(idx);
      else if (!out.some((o) => o.k === k)) out.push({ k, v: dualValue(args[idx]) });
    }
    return { nums: out, calc };
  }

  // ---- ganchos de la instrumentación -------------------------------------

  const hooks = {
    __w(id, f) {
      if (typeof f !== 'function') return f; // que falle con el error normal de JS
      return function (...args) {
        // llamada escrita por el usuario a una función de la biblioteca con tiradores
        const h =
          f.__trazo && id >= userStart && hcalls.length < 20000
            ? { id, fn: f.__trazo, args: args.map((a) => plainArg(a)), stack: callStack.slice(), from: trace.length, to: trace.length, ...numSources(id, args) }
            : null;
        if (h) {
          hcalls.push(h);
          libArgs.push(args);
          hStack.push(h);
        }
        const mine = id >= userStart;
        if (mine) userArgs.push({ id, args });
        callStack.push(id);
        try {
          const r = f.apply(this, args);
          if (h) h.to = trace.length;
          // una circunferencia (circle): de qué números escritos sale su radio
          if (h && r && typeof r === 'object' && r.kind === 'circle' && !Object.prototype.hasOwnProperty.call(r, '__rad') && Object.isExtensible(r)) {
            Object.defineProperty(r, '__rad', { value: { key: radiusKey(hcalls.lastIndexOf(h)), loc: id, nums: h.nums, calc: h.calc }, enumerable: false });
          }
          return r;
        } catch (e) {
          // pila de llamadas en el punto más profundo del error (para situarlo
          // en el código del usuario aunque ocurra dentro de la biblioteca)
          if (e && typeof e === 'object' && !e.__stack) {
            try {
              Object.defineProperty(e, '__stack', { value: callStack.slice(), enumerable: false });
            } catch {}
          }
          throw e;
        } finally {
          callStack.pop();
          if (mine) userArgs.pop();
          if (h) {
            libArgs.pop();
            hStack.pop();
          }
        }
      };
    },
    __le(id) {
      loopStack.push({ id, n: -1 });
      if (id >= userStart) frames.push({ k: 'l', id, sid: null });
    },
    __lx(id) {
      loopStack.pop();
      if (id >= userStart) closeFrame('l', id);
    },
    // entrada y salida de una función del usuario (k: su número en la tabla fns)
    __fe(k) {
      // site: la llamada desde la que se entró (la del usuario, o la de la API que la llama)
      frames.push({ k: 'f', id: k, site: callStack.length ? callStack[callStack.length - 1] : null, sid: null });
    },
    __fx(k) {
      closeFrame('f', k);
    },
    // geometría de construcción (solo la biblioteca): no se pinta, se ve en el visor
    // geometría de construcción; devuelve sus dos puntos como puntos fijos del
    // motor (así una recta hecha con [x, y], como una guía, sirve para restringir)
    __g(shape, a, b) {
      if (shape === 'circle') {
        record('guide', { shape, c: pt(a, 'c'), r: num(b, 'r') });
        return null;
      }
      const e = record('guide', { shape, a: pt(a, 'a'), b: pt(b, 'b') });
      const loc = userCallLoc();
      const fixed = (v, i) => {
        if (v instanceof SketchPoint || v instanceof GeomPoint) return v;
        const q = pt(v, i ? 'b' : 'a');
        const g = new GeomPoint(q.x, q.y, figurePointKey(e.i, i));
        Object.defineProperty(g, '__fig', { value: { op: e.i, i, loc, deps: [], nums: [], calc: [] }, enumerable: false });
        return g;
      };
      return { a: fixed(a, 0), b: fixed(b, 1) };
    },
    // cruces de dos rectas o circunferencias (solo la biblioteca): el cálculo
    // común de geom.js, el mismo que usan el imán y Restringir. all: cada cruce
    // en su sitio fijo (null si no está); si no, los que hay, sin repetir
    __cross(A, B, all) {
      const f = all ? curveCrossings : crossingPoints;
      return dual ? dualApply(f, [A, B]) : f(A, B);
    },
    // figura de varios contornos cerrados, calculada (solo la biblioteca y las
    // booleanas): contours = [[{ type: 'M' | 'L' | 'C', p, c1?, c2? }, …], …].
    // Devuelve la figura, como close(): sus puntos y sus lados, contorno a contorno
    __shape(contours, opts) {
      if (openPath) fail('ya hay un trazo empezado: termínalo con end() o close() antes de empezar otro');
      if (!Array.isArray(contours) || !contours.length) fail('la figura no tiene contornos');
      return shapeFigure(contours, style(opts));
    },
    // un número escrito en el código del usuario (K: su número en la tabla nums)
    __n(k, v) {
      const o = numbers ? numbers[k] : undefined;
      const x = o === undefined ? v : o;
      return dual && dual.nums.has(k) ? new Dual(x, { [numberKey(k)]: 1 }) : x;
    },
    // marca las funciones de la biblioteca que declaran tiradores
    __tag(fns) {
      for (const [name, f] of Object.entries(fns)) {
        if (typeof f === 'function') Object.defineProperty(f, '__trazo', { value: name });
      }
    },
    __it(id) {
      if (++iterations > maxIterations) fail('Demasiadas vueltas de bucle (¿bucle infinito?)');
      const top = loopStack[loopStack.length - 1];
      if (top && top.id === id) top.n++;
      if (id >= userStart) {
        let f = frames[frames.length - 1];
        if (f && f.k === 'i' && f.id === id) frames.pop();
        f = frames[frames.length - 1];
        if (f && f.k === 'l' && f.id === id) frames.push({ k: 'i', id, n: top ? top.n : 0, sid: null });
      }
    },
  };

  const scope = { ...hooks, ...DUAL_OPS, ...api, console, Math: dual ? dualMath(rng) : Object.assign(Object.create(Math), { random: () => rng() }), Number: dual ? DUAL_NUMBER : Number, Map: dual ? DualMap : Map, Set: dual ? DualSet : Set };
  const names = Object.keys(scope);

  /**
   * Ejecuta código ya instrumentado. Nunca lanza: devuelve { trace, logs, error }.
   *
   * `code` es el código instrumentado (se evalúa con eval) o, donde eval no está
   * permitido, la función externa ya creada a partir de wrapperSource().
   * `lineOffset`: líneas que hay antes de la primera línea del usuario.
   * `lib`: código instrumentado de la biblioteca estándar (solo con eval).
   * `userStart`: primer id de nodo del usuario (para registrar sus llamadas con tiradores).
   */
  function run(code, { lineOffset = 0, lib = '', userStart: us = Infinity } = {}) {
    userStart = us;
    if (typeof code !== 'function') lineOffset += libLines(lib);
    let error = null;
    try {
      const outer = typeof code === 'function' ? code : (0, eval)(wrapperSource(names, code, lib) + `\n//# sourceURL=${SOURCE_URL}`);
      outer(scope)();
      if (openPath) {
        throw new SketchError('hay un trazo sin terminar: falta end() o close()', null);
      }
    } catch (e) {
      error = serializeError(e, currentLoc(), lineOffset);
    }
    return { trace, logs, error, hcalls, scopes, vars: sketchVars, consts: [...geomConsts.values()], radii: [...radii.values()], constraints };
  }

  return { api, run, trace, logs, names, hcalls };
}

/** Estructura de las restricciones de una pasada (para ver si cambia entre pasadas). */
function sketchSignature(res) {
  return JSON.stringify(res.constraints.map((c) => [c.kind, c.refs, c.value, c.id, c.n, !!c.driven]));
}

const FIGURE_INPUT_LIMIT = 40; // números del código y puntos libres que se analizan como mucho en cada pasada
const MOVE_TOL = 1e-6; // por debajo, el motor ya no mueve un número ni un punto

/**
 * Lo que mueve los puntos calculados de las figuras que usan las restricciones
 * (docs/DISENO.md §4.3): los números del código que llegan a sus medidas (cada
 * uno, una incógnita más del motor) y los puntos libres de los que salen. Cuánto
 * mueve cada uno a cada punto se mide volviendo a ejecutar el dibujo con él un
 * poco cambiado. Devuelve { vars (los puntos para el motor; los de las figuras,
 * con depends), scalars, values: { k: valor }, linear (si algún punto depende
 * de algo: la solución es aproximada y hay que comprobarla) }.
 */
function figureUnknowns(res, act, rerun) {
  const { free, consts, values, points, vars } = unknownInputs(res, act);
  if (!values.size && !points.size) return { vars, scalars: [], values: {}, linear: false };
  const depends = new Map(consts.map((g) => [g.key, { x: [], y: [] }]));
  const measure = (r, h, key) => {
    if (r.error) return;
    const moved = new Map([...r.consts, ...(r.radii || [])].map((g) => [g.key, g]));
    for (const g of consts) {
      const g2 = moved.get(g.key);
      if (!g2) continue;
      const dx = (g2.x - g.x) / h;
      const dy = (g2.y - g.y) / h;
      if (dx) depends.get(g.key).x.push([key, dx]);
      if (dy) depends.get(g.key).y.push([key, dy]);
    }
  };
  for (const [k, v] of values) {
    const h = 1e-3 * Math.max(1, Math.abs(v));
    measure(rerun({ numbers: { [k]: v + h } }), h, numberKey(k));
  }
  for (const key of points) {
    const v = free.get(key);
    for (const axis of ['x', 'y']) {
      const h = 1e-3 * Math.max(1, Math.abs(v[axis]));
      const pos = axis === 'x' ? [v.x + h, v.y] : [v.x, v.y + h];
      measure(rerun({ overrides: { [key]: pos } }), h, pointScalarKey(key, axis));
    }
  }
  return unknownsResult(vars, depends, values);
}

/**
 * Las entradas que se analizan (las mismas para figureUnknowns y
 * dualUnknowns): los puntos de figuras y calculados que usan las
 * restricciones y que dependen de algo, los números escritos que llegan a sus
 * medidas y los puntos libres de los que salen.
 */
function unknownInputs(res, act) {
  const used = new Set(act.flatMap((c) => [...refKeys(c), ...refRadiusKeys(c)]));
  const free = new Map(res.vars.filter((v) => !v.fixed).map((v) => [v.key, v]));
  // los radios que se pueden cambiar entran como puntos auxiliares (x: el radio)
  const radii = res.radii || [];
  const consts = [...res.consts, ...radii].filter((g) => used.has(g.key) && ((g.nums && g.nums.length) || g.deps.some((d) => free.has(d))));
  const values = new Map();
  const points = new Set();
  for (const g of consts) {
    for (const { k, v } of g.nums || []) if (!values.has(k) && values.size + points.size < FIGURE_INPUT_LIMIT) values.set(k, v);
    for (const d of g.deps) if (free.has(d) && values.size + points.size < FIGURE_INPUT_LIMIT) points.add(d);
  }
  return { free, consts, values, points, vars: [...res.vars, ...res.consts, ...radii] };
}

function unknownsResult(vars, depends, values) {
  const withDeps = vars.map((g) => {
    const d = depends.get(g.key);
    return d && (d.x.length || d.y.length) ? { ...g, fixed: false, depends: d } : g;
  });
  return {
    vars: withDeps,
    scalars: [...values].map(([k, v]) => ({ key: numberKey(k), value: v })),
    values: Object.fromEntries(values),
    linear: withDeps.some((g) => g.depends),
  };
}

/**
 * De qué depende cada punto de figura o calculado que usan las restricciones,
 * y cuánto, con una sola ejecución con números duales (docs/MOTOR.md §10.1):
 * todos los puntos libres y todos los números que el motor puede cambiar (los
 * que llegan tal cual a una medida de una figura: DISENO §4.3) llevan su
 * derivada, y cada punto depende de los que aparecen en las suyas. Así no hay
 * reglas que se dejen dependencias (un point(a.x + 10, 0), una variable
 * intermedia, una función del usuario). Un punto sin dependencias es fijo.
 * Un punto sin derivadas (un vértice de booleana: originGrad) se queda
 * quieto en esta pasada (fixed: cuántos). null si no se puede (la ejecución
 * dual falla o sigue otro camino): entonces se usa figureUnknowns.
 */
function dualUnknowns(res, act, dualRun) {
  const used = new Set(act.flatMap((c) => [...refKeys(c), ...refRadiusKeys(c)]));
  const radii = res.radii || [];
  const vars = [...res.vars, ...res.consts, ...radii];
  const consts = [...res.consts, ...radii].filter((g) => used.has(g.key) && !g.constant);
  if (!consts.length) return { vars, scalars: [], values: {}, linear: false };
  // los números que el motor puede cambiar, con su valor
  const nums = new Map();
  for (const h of res.hcalls) for (const n of h.nums || []) if (!nums.has(n.k)) nums.set(n.k, n.v);
  for (const g of consts) for (const n of g.nums || []) if (!nums.has(n.k)) nums.set(n.k, n.v);
  const points = new Set(res.vars.filter((v) => !v.fixed).map((v) => v.key));
  const r = dualRun({ nums: new Set(nums.keys()), points });
  if (r.error) return null;
  const moved = new Map([...r.consts, ...(r.radii || [])].map((g) => [g.key, g]));
  const depends = new Map(consts.map((g) => [g.key, { x: [], y: [] }]));
  const values = new Map();
  // la ejecución dual tiene que ser la misma que la normal: si un punto no
  // está donde estaba (siguió otro camino: algo que compara por identidad un
  // número, que en ella es un objeto), sus derivadas son las de otro dibujo
  const near = (a, b) => (typeof a !== 'number' && typeof b !== 'number') || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
  // un punto sin derivadas (un vértice de booleana: originGrad) se queda
  // quieto él solo en esta pasada; los demás siguen con las suyas
  let fixed = 0;
  for (const g of consts) {
    const g2 = moved.get(g.key);
    if (!g2 || !near(g.x, g2.x) || !near(g.y, g2.y)) return null;
    if (!g2.grad) {
      fixed++;
      continue;
    }
    for (const axis of ['x', 'y']) {
      for (const [k, d] of Object.entries(g2.grad[axis])) {
        if (!d) continue;
        depends.get(g.key)[axis].push([k, d]);
        const n = k[0] === 'n' ? Number(k.slice(1)) : null;
        if (n != null && nums.has(n) && !values.has(n)) values.set(n, nums.get(n));
      }
    }
  }
  return { ...unknownsResult(vars, depends, values), fixed };
}

/**
 * Resuelve prefiriendo mover puntos: las medidas de las figuras solo cambian si
 * con los puntos no basta, y entonces se parte de lo que ya consiguieron los
 * puntos, para que solo cambie lo que hace falta (docs/DISENO.md §4.3). Si
 * bastan los puntos, los grados de libertad se cuentan igual con los números.
 */
function solvePreferringPoints(unk, act, pin) {
  // con medidas, los grados de libertad salen siempre de la segunda llamada
  const points = solveSketch(unk.vars, act, { pin, dof: !unk.scalars.length });
  if (!unk.scalars.length) return points;
  const all = solveSketch(varsAfter(unk.vars, points.positions), act, { pin, scalars: unk.scalars });
  if (!points.converged) return all;
  return { ...points, values: {}, dof: all.dof, scalarDof: all.scalarDof, total: all.total };
}

/**
 * Ejecuta el dibujo como un boceto: una primera pasada recoge los puntos libres
 * y las restricciones; el motor las resuelve; una segunda pasada dibuja con los
 * puntos resueltos. Si las restricciones dependen de las posiciones y cambian,
 * se repite (hasta 4 pasadas). Si usan puntos que calcula una figura, el motor
 * los mueve con una aproximación (ver figureUnknowns) y se repite mientras siga
 * moviendo algo (hasta 8 pasadas): los puntos de una figura no siempre se mueven
 * en línea recta con sus números o sus puntos. Sin restricciones, una sola
 * pasada.
 * Devuelve lo mismo que run() más `sketch`: { vars, consts (los puntos de las
 * figuras que usan las restricciones, con depends si se mueven), constraints
 * (con residual y ok), numbers: [{ k, x0 (el escrito), x (el resuelto), dof }]
 * (los números de las figuras que el motor puede mover), total, passes,
 * runs (ejecuciones completas, contando la primera), unstable } o null.
 */
export function runSketch(rtOpts, code, runOpts = {}) {
  let res = createRuntime(rtOpts).run(code, runOpts);
  if (res.error || !res.constraints.length) return { ...res, sketch: null };
  let sig = sketchSignature(res);
  let passes = 1;
  let sol = null;
  let unk = null;
  let unstable = false;
  let overrides = rtOpts.overrides || null;
  const numbers = {}; // números del código con el valor que les da el motor
  const written = new Map(); // k -> el número escrito en el código
  let approx = false; // si en algún momento se ha resuelto con la aproximación
  // las cotas de referencia no entran en el motor (solo miden), ni las bloqueadas
  const active = (r) => r.constraints.filter((c) => !c.driven && !c.blocked);
  let runs = 1; // ejecuciones completas del dibujo (para medir el coste: docs/MOTOR.md §8)
  const rerun = (extra = {}) => {
    runs++;
    return createRuntime({ ...rtOpts, overrides: { ...overrides, ...extra.overrides }, numbers: { ...numbers, ...extra.numbers } }).run(code, runOpts);
  };
  // derivadas exactas (docs/MOTOR.md §10.1): runOpts.dual = compileDual(código),
  // o { code: función } con el programa dual ya envuelto (Worker de blob)
  let dualRuns = 0;
  let dualFallbacks = 0;
  let dualFixed = 0; // puntos sin derivadas, quietos en una pasada (sumados en todas)
  const dualRun = runOpts.dual
    ? (seeds) => {
        dualRuns++;
        return createRuntime({ ...rtOpts, overrides, numbers: { ...numbers }, dual: seeds }).run(runOpts.dual.code, { ...runOpts, lib: runOpts.dual.lib });
      }
    : null;
  for (;;) {
    const act = active(res);
    unk = dualRun ? dualUnknowns(res, act, dualRun) : null;
    if (dualRun && !unk) dualFallbacks++;
    if (unk && unk.fixed) dualFixed += unk.fixed;
    if (!unk) unk = figureUnknowns(res, act, rerun);
    for (const [k, v] of Object.entries(unk.values)) if (!written.has(Number(k))) written.set(Number(k), v);
    sol = solvePreferringPoints(unk, act, runOpts.pin || []);
    if (!act.length) break; // solo cotas de referencia: nada que mover
    let moved = false;
    for (const [k, v] of Object.entries(unk.values)) {
      const x = sol.values[numberKey(k)];
      if (x === undefined || Math.abs(x - v) < MOVE_TOL) continue;
      numbers[k] = x;
      moved = true;
    }
    if (unk.linear) {
      approx = true;
      for (const v of res.vars) {
        const p = sol.positions[v.key];
        if (p && Math.hypot(p[0] - v.x, p[1] - v.y) > MOVE_TOL) moved = true;
      }
    }
    overrides = sol.positions;
    const next = rerun();
    passes++;
    if (next.error) return { ...next, sketch: null };
    const s2 = sketchSignature(next);
    res = next;
    if (s2 === sig && !moved) break;
    if (passes >= (approx ? 8 : 4)) {
      unstable = true;
      break;
    }
    sig = s2;
  }
  const depends = new Map(unk.vars.filter((v) => v.depends).map((v) => [v.key, v.depends]));
  return {
    ...res,
    sketch: {
      vars: res.vars.map((v) => ({ ...v, dof: sol.dof[v.key] ?? (v.fixed ? 0 : 2) })),
      consts: res.consts.map((g) => (depends.has(g.key) ? { ...g, fixed: false, depends: depends.get(g.key) } : g)),
      radii: (res.radii || []).map((g) => (depends.has(g.key) ? { ...g, fixed: false, depends: depends.get(g.key) } : g)),
      numbers: [...written].map(([k, x0]) => ({ k, x0, x: numbers[k] ?? x0, dof: sol.scalarDof[numberKey(k)] ?? 1 })),
      constraints: (() => {
        let k = 0;
        return res.constraints.map((c) => {
          if (c.blocked) return { ...c, residual: null, ok: false };
          if (c.driven) return { ...c, residual: 0, ok: true };
          const i = k++;
          return { ...c, residual: sol.residuals[i] ?? 0, ok: unstable ? false : sol.ok[i] ?? true };
        });
      })(),
      total: sol.total,
      passes,
      runs,
      ...(dualRun ? { dualRuns, dualFallbacks, dualFixed } : {}),
      unstable,
    },
  };
}

/**
 * Envuelve el código: la biblioteca queda en el ámbito exterior y el código
 * del usuario en una función interior, así el usuario puede redefinir
 * cualquier función de la biblioteca sin romperla. La cabecera va en la misma
 * línea que la primera del usuario: sus números de línea no se mueven.
 */
export function wrapperSource(names, code, lib = '') {
  return `(function(__rt){const {${names.join(',')}}=__rt;` + (lib ? lib + '\n' : '') + `return function(){` + code + `\n}})`;
}

/** Líneas que la biblioteca añade antes del código del usuario. */
export function libLines(lib) {
  return lib ? lib.split('\n').length : 0;
}

function serializeError(e, fallbackLoc, lineOffset = 0) {
  const err = {
    name: (e && e.name) || 'Error',
    message: (e && e.message) || String(e),
    loc: e instanceof SketchError ? e.loc ?? fallbackLoc : fallbackLoc,
    line: null,
    stack: (e && e.__stack) || null,
  };
  const stack = (e && e.stack) || '';
  const m = stack.match(/(?:trazo-sketch\.js|blob:\S+?):(\d+):(\d+)/);
  if (m && Number(m[1]) > lineOffset) err.line = Number(m[1]) - lineOffset;
  return err;
}

export function describe(v) {
  if (typeof v === 'string') return JSON.stringify(v);
  if (v === undefined) return 'undefined';
  if (typeof v === 'function') return 'función';
  if (v instanceof SketchPoint) return v.toString();
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/**
 * Prototipo (docs/MOTOR.md §10): las derivadas de la primera pasada medidas
 * de las dos formas, re-ejecutando (figureUnknowns) y con números duales
 * (dualUnknowns), para compararlas. { rerun, dual: Map clave → depends | null,
 * runs: ejecuciones de cada forma }.
 */
export function compareDerivatives(rtOpts, code, runOpts, dualProgram) {
  const res = createRuntime(rtOpts).run(code, runOpts);
  if (res.error || !res.constraints.length) return null;
  const act = res.constraints.filter((c) => !c.driven && !c.blocked);
  let runs = 0;
  const a = figureUnknowns(res, act, (extra = {}) => {
    runs++;
    return createRuntime({ ...rtOpts, overrides: { ...extra.overrides }, numbers: { ...extra.numbers } }).run(code, runOpts);
  });
  let druns = 0;
  const b = dualUnknowns(res, act, (seeds) => {
    druns++;
    return createRuntime({ ...rtOpts, dual: seeds }).run(dualProgram.code, { ...runOpts, lib: dualProgram.lib });
  });
  const map = (u) => u && new Map(u.vars.filter((v) => v.depends).map((v) => [v.key, v.depends]));
  return { rerun: map(a), dual: map(b), runs, druns };
}

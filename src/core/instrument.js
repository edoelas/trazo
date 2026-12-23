// Instrumentación del código del usuario.
//
// Analiza el código con Acorn y lo reescribe insertando texto (nunca saltos de
// línea, para que los números de línea sigan coincidiendo) de forma que:
//
//   - cada llamada `f(...)` cuyo destinatario es un identificador se convierte en
//     `__w(ID, f)(...)`. El envoltorio apila ID mientras dura la llamada, así la
//     API sabe exactamente desde qué nodo del código se la llamó y con qué pila
//     de llamadas de funciones del usuario.
//   - cada bucle se envuelve con `try{__le(ID);<bucle>}finally{__lx(ID)}` y su
//     cuerpo empieza con `__it(ID);`, para conocer la vuelta de cada bucle.
//   - (solo en el código del usuario) el cuerpo de cada función se envuelve con
//     `try{__fe(K);…}finally{__fx(K)}`: así se sabe qué dibujó cada llamada,
//     también las de funciones que llama JS por su cuenta (forEach, map…). Las
//     funciones se numeran aparte (tabla fns): no cambian los ids de llamadas.
//   - (solo en el código del usuario) cada número escrito (`30`, `-2.5`) se
//     convierte en `__n(K, 30)`: el motor de restricciones puede darle otro
//     valor al volver a ejecutar (docs/DISENO.md §4.3). Se numeran aparte
//     (tabla nums).
//
// Devuelve también la tabla de nodos (id -> nodo de Acorn), que el editor usa
// después para traducir "este objeto" en "este rango de texto".

import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import MagicString from 'magic-string';

const PARSE_OPTIONS = {
  ecmaVersion: 'latest',
  sourceType: 'script',
  locations: true,
  allowReturnOutsideFunction: true,
  allowAwaitOutsideFunction: false,
};

const RESERVED = ['__w', '__le', '__lx', '__it', '__g', '__tag', '__fe', '__fx', '__n', '__shape', '__cross', '__add', '__sub', '__mul', '__div', '__mod', '__pow', '__neg', '__eq', '__leq', '__typeof', '__val', '__m', '__is'];

// Modo dual (prototipo de derivadas exactas, docs/MOTOR.md §10): las cuentas
// pasan a ser llamadas para que los números lleven sus derivadas
const DUAL_BIN = { '+': '__add', '-': '__sub', '*': '__mul', '/': '__div', '%': '__mod', '**': '__pow' };
const DUAL_EQ = { '===': ['__eq', false], '!==': ['__eq', true], '==': ['__leq', false], '!=': ['__leq', true] };

export class SketchSyntaxError extends Error {
  constructor(message, line, column) {
    super(message);
    this.name = 'SyntaxError';
    this.line = line;
    this.column = column;
  }
}

export function parse(code) {
  try {
    return acorn.parse(code, PARSE_OPTIONS);
  } catch (e) {
    if (e.loc) {
      throw new SketchSyntaxError(e.message.replace(/\s*\(\d+:\d+\)$/, ''), e.loc.line, e.loc.column + 1);
    }
    throw e;
  }
}

const LOOPS = new Set([
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
]);

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/** Nombre con el que se llama a una función: `function f`, `const f = () => …` */
function functionName(fn, parent) {
  if (fn.id) return fn.id.name;
  if (parent && parent.type === 'VariableDeclarator' && parent.init === fn && parent.id.type === 'Identifier') return parent.id.name;
  return null;
}

/**
 * @param {string} code
 * @param {{ startId?: number, lib?: boolean, dual?: boolean }} opts
 *   startId: primer identificador (la biblioteca estándar usa los primeros)
 *   lib: marca los nodos como de la biblioteca (nunca se editan desde el visor)
 *   dual: también las cuentas (a + b → __add(a, b), a === b, typeof…), para
 *     ejecutar con números duales; los identificadores no cambian
 * @returns {{ code: string, ast: any, calls: Map<number, any>, loops: Map<number, any>, fns: Map<number, any>, nums: Map<number, any>, nextId: number }}
 */
export function instrument(code, { startId = 1, lib = false, dual = false } = {}) {
  const ast = parse(code);
  const s = new MagicString(code);
  const calls = new Map();
  const loops = new Map();
  const fns = new Map();
  const nums = new Map();
  let nextId = startId;
  let nextFn = 1;
  let nextNum = 1;

  // Recorrido determinista (postorden): los identificadores son estables
  // mientras la estructura del código no cambie (p. ej. al editar un literal).
  walk.fullAncestor(ast, (node, _state, ancestors) => {
    if (!lib && node.type === 'Identifier' && RESERVED.includes(node.name)) {
      const { line, column } = node.loc.start;
      throw new SketchSyntaxError(`"${node.name}" es un nombre reservado`, line, column + 1);
    }

    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && !node.optional) {
      const id = nextId++;
      node.__id = id;
      if (lib) node.__lib = true;
      calls.set(id, node);
      // Nombre de la variable si es `const a = f(...)` (para etiquetar puntos)
      const parent = ancestors[ancestors.length - 2];
      if (parent && parent.type === 'VariableDeclarator' && parent.init === node && parent.id.type === 'Identifier') {
        node.__name = parent.id.name;
      }
      // Función del usuario en la que está escrita la llamada (para seguir los
      // valores de sus parámetros hasta el punto de llamada)
      for (let k = ancestors.length - 2; k >= 0; k--) {
        const a = ancestors[k];
        if (FUNCTIONS.has(a.type)) {
          node.__fn = a;
          if (a.__fname === undefined) a.__fname = functionName(a, ancestors[k - 1]);
          break;
        }
      }
      s.appendLeft(node.callee.start, `__w(${id},`);
      s.prependRight(node.callee.end, `)`);
    }

    if (!lib && isNumberNode(node, ancestors[ancestors.length - 2])) {
      const k = nextNum++;
      node.__nid = k;
      nums.set(k, node);
      s.appendLeft(node.start, `__n(${k},`);
      s.prependRight(node.end, `)`);
    }

    if (dual) dualRewrite(node, code, s);

    if (LOOPS.has(node.type)) {
      const id = nextId++;
      node.__id = id;
      if (lib) node.__lib = true;
      loops.set(id, node);
      const parent = ancestors[ancestors.length - 2];
      // Si el bucle tiene etiqueta (`fuera: for ...`) envolvemos la etiqueta,
      // para que `continue fuera` siga siendo válido.
      const outer = parent && parent.type === 'LabeledStatement' ? parent : node;
      // El recorrido es en postorden: los hijos ya han insertado su texto.
      // `prependLeft` coloca nuestras aperturas delante de las suyas y los
      // cierres se añaden (appendRight) detrás, primero el del cuerpo.
      const body = node.body;
      if (body.type === 'BlockStatement') {
        s.prependLeft(body.start + 1, `__it(${id});`);
      } else {
        s.prependLeft(body.start, `{__it(${id});`);
        s.appendRight(body.end, `}`);
      }
      s.prependLeft(outer.start, `try{__le(${id});`);
      s.appendRight(outer.end, `}finally{__lx(${id})}`);
    }

    if (!lib && FUNCTIONS.has(node.type) && !node.generator && !node.async) {
      const k = nextFn++;
      node.__fid = k;
      fns.set(k, node);
      const parent = ancestors[ancestors.length - 2];
      node.__label = functionName(node, parent);
      // función pasada a otra: arr.forEach((x) => …) → «forEach»
      if (parent && parent.type === 'CallExpression' && parent.arguments.includes(node)) {
        const c = parent.callee;
        node.__via = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed ? c.property.name : null;
      }
      // y si es un método: { draw: (c) => … } → «draw»
      if (parent && parent.type === 'Property' && parent.value === node && !parent.computed && parent.key.type === 'Identifier') {
        node.__label = node.__label ?? parent.key.name;
        // { carta: { draw: (c) => … } } → «carta»
        const obj = ancestors[ancestors.length - 3];
        const outer = ancestors[ancestors.length - 4];
        if (parent.key.name === 'draw' && obj && obj.type === 'ObjectExpression' && outer && outer.type === 'Property' && !outer.computed && outer.key.type === 'Identifier') {
          node.__label = outer.key.name;
        }
      }
      const body = node.body;
      if (body.type === 'BlockStatement') {
        s.prependLeft(body.start + 1, `try{__fe(${k});`);
        s.appendRight(body.end - 1, `}finally{__fx(${k})}`);
      } else {
        // desde justo detrás de «=>» hasta el final: incluye los paréntesis del cuerpo
        const from = code.lastIndexOf('=>', body.start) + 2;
        s.prependLeft(from, `{try{__fe(${k});return (`);
        s.appendRight(node.end, `)}finally{__fx(${k})}}`);
      }
    }
  });

  return { code: s.toString(), ast, calls, loops, fns, nums, nextId };
}

/** Posición del operador op entre from y to (fuera de comentarios sencillos). */
function operatorAt(code, from, to, op) {
  const slice = code.slice(from, to);
  let i = -1;
  // el operador es lo que queda al quitar paréntesis y espacios
  for (let j = 0; j < slice.length; j++) {
    if (slice.startsWith(op, j) && !/[=!<>*]/.test(slice[j + op.length] || '') && !/[=!<>*]/.test(slice[j - 1] || '')) {
      i = j;
      break;
    }
  }
  if (i < 0) throw new Error(`instrumentación dual: no se encuentra «${op}»`);
  return from + i;
}

// Cuentas a llamadas (postorden: los hijos ya están reescritos; las aperturas
// van delante de las suyas con prependLeft y los cierres detrás con appendRight)
function dualRewrite(node, code, s) {
  if (node.type === 'BinaryExpression' && (DUAL_BIN[node.operator] || DUAL_EQ[node.operator])) {
    const op = node.operator;
    const at = operatorAt(code, node.left.end, node.right.start, op);
    if (DUAL_BIN[op]) s.prependLeft(node.start, `${DUAL_BIN[op]}(`);
    else s.prependLeft(node.start, `${DUAL_EQ[op][1] ? '!' : ''}${DUAL_EQ[op][0]}(`);
    s.overwrite(at, at + op.length, ',', { contentOnly: true });
    s.appendRight(node.end, ')');
    return;
  }
  if (node.type === 'UnaryExpression' && node.operator === '-' && !isNumberLiteral(node.argument)) {
    s.overwrite(node.start, node.start + 1, '__neg(', { contentOnly: true });
    s.appendRight(node.end, ')');
    return;
  }
  if (node.type === 'UnaryExpression' && node.operator === 'typeof') {
    // typeof de un nombre sin declarar es 'undefined', no un error: no se evalúa
    if (node.argument.type === 'Identifier') {
      const name = node.argument.name;
      s.overwrite(node.start, node.end, `(typeof ${name} === 'undefined' ? 'undefined' : __typeof(${name}))`, { contentOnly: true });
      return;
    }
    s.overwrite(node.start, node.argument.start, '__typeof(', { contentOnly: true });
    s.appendRight(node.end, ')');
    return;
  }
  // lo que compara por identidad (===) un número con otro: con el valor, que
  // un Dual es un objeto y nunca sería igual (switch, includes, indexOf, Object.is)
  if (node.type === 'SwitchStatement') {
    for (const e of [node.discriminant, ...node.cases.map((c) => c.test).filter(Boolean)]) {
      s.prependLeft(e.start, '__val(');
      s.appendRight(e.end, ')');
    }
    return;
  }
  const callee = node.type === 'CallExpression' && !node.optional && node.callee.type === 'MemberExpression' && !node.callee.computed && !node.callee.optional ? node.callee : null;
  if (callee && callee.object.type === 'Identifier' && callee.object.name === 'Object' && callee.property.name === 'is') {
    s.overwrite(callee.start, callee.end, '__is', { contentOnly: true });
    return;
  }
  if (callee && BY_VALUE.has(callee.property.name)) {
    const args = node.arguments;
    s.prependLeft(node.start, '__m(');
    const from = node.callee.object.end;
    const to = args.length ? args[0].start : node.end - 1;
    s.overwrite(from, to, `, '${node.callee.property.name}'${args.length ? ', ' : ''}`, { contentOnly: true });
  }
  // x += e → x = __add(x, e): solo con un nombre o a.b (se repite el texto)
  if (node.type === 'AssignmentExpression' && node.operator.length > 1 && DUAL_BIN[node.operator.slice(0, -1)]) {
    const L = node.left;
    const simple = L.type === 'Identifier' || (L.type === 'MemberExpression' && !L.computed && L.object.type === 'Identifier');
    if (!simple) return;
    const text = code.slice(L.start, L.end);
    const op = node.operator;
    const at = operatorAt(code, L.end, node.right.start, op);
    s.overwrite(at, at + op.length, `= ${DUAL_BIN[op.slice(0, -1)]}(${text},`, { contentOnly: true });
    s.appendRight(node.end, ')');
  }
}

const BY_VALUE = new Set(['includes', 'indexOf', 'lastIndexOf']);
const isNumberLiteral = (n) => n && n.type === 'Literal' && typeof n.value === 'number';
const isSigned = (n) => n && n.type === 'UnaryExpression' && (n.operator === '-' || n.operator === '+') && isNumberLiteral(n.argument);

/**
 * Un número escrito que se puede envolver: `30` o `-30` (el signo va con el
 * número, como en numericLiteral de edits.js). No las claves de un objeto o una
 * clase (`{ 1: … }`), que no son expresiones.
 */
function isNumberNode(node, parent) {
  if (isSigned(node)) return true;
  if (!isNumberLiteral(node) || isSigned(parent)) return false;
  const isKey = parent && (parent.type === 'Property' || parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') && parent.key === node && !parent.computed;
  return !isKey;
}

// Ediciones del código guiadas por el visor.
//
// Todas las funciones devuelven cambios de texto mínimos `{ start, end, text }`
// (desplazamientos sobre el código de la última ejecución) o lanzan
// EditNotPossible con una explicación para el usuario. Nunca regeneran el
// código completo: el formato y los comentarios del usuario se respetan.

import * as walk from 'acorn-walk';
import { SHAPE_OPTS_INDEX } from './runtime.js';

export class EditNotPossible extends Error {}

// ---- literales ------------------------------------------------------------

export function numericLiteral(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'number') return node.value;
  if (
    node.type === 'UnaryExpression' &&
    (node.operator === '-' || node.operator === '+') &&
    node.argument.type === 'Literal' &&
    typeof node.argument.value === 'number'
  ) {
    return node.operator === '-' ? -node.argument.value : node.argument.value;
  }
  return null;
}

function stringLiteral(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return null;
}

export function formatNumber(v, decimals = 2) {
  const f = 10 ** decimals;
  const r = Math.round(v * f) / f;
  return Object.is(r, -0) ? '0' : String(r);
}

function quoteOf(node, code) {
  if (node && node.type === 'Literal' && typeof node.value === 'string') return code[node.start];
  return '"';
}

function formatString(value, quote = '"') {
  if (quote === '`') quote = '"';
  return quote + String(value).replaceAll('\\', '\\\\').replaceAll(quote, '\\' + quote) + quote;
}

function propKey(prop) {
  if (prop.type !== 'Property' || prop.computed) return null;
  if (prop.key.type === 'Identifier') return prop.key.name;
  if (prop.key.type === 'Literal') return String(prop.key.value);
  return null;
}

export function lineOf(node) {
  return node.loc.start.line;
}

// ---- funciones del usuario: de un parámetro a su punto de llamada -------------

/**
 * Si `node` es un parámetro de la función en la que está escrita `call`, devuelve
 * el argumento correspondiente en la llamada a esa función que produjo este
 * objeto (siguiendo la pila de llamadas). Se repite mientras el argumento sea a
 * su vez un parámetro. Devuelve { node, call } con el nodo definitivo.
 */
function followParams(node, call, stack, run) {
  let depth = stack.length;
  let index = -1;
  while (node && node.type === 'Identifier' && call && call.__fn && depth > 0) {
    const fn = call.__fn;
    const k = fn.params.findIndex((p) => p.type === 'Identifier' && p.name === node.name);
    if (k < 0) break;
    const caller = run.calls.get(stack[depth - 1]);
    if (!caller || caller.callee.name !== fn.__fname) break;
    if (assigned(fn.body, node.name)) break;
    node = caller.arguments[k] || null;
    call = caller;
    index = k;
    depth--;
  }
  return { node, call, index };
}

/**
 * De dónde sale un argumento, para seguirlo durante la ejecución como hace
 * followParams: { n: K } (un número escrito, K de la tabla nums), { p: j } (el
 * parámetro j de la función con nombre en la que está la llamada, si no se
 * reasigna) o null.
 */
export function argSource(node, call) {
  if (numericLiteral(node) != null) return node.__nid != null ? { n: node.__nid } : null;
  const fn = call.__fn;
  if (!node || node.type !== 'Identifier' || !fn || !fn.__fname) return null;
  const j = fn.params.findIndex((p) => p.type === 'Identifier' && p.name === node.name);
  if (j < 0) return null;
  if (!fn.__assigned) fn.__assigned = new Map();
  if (!fn.__assigned.has(node.name)) fn.__assigned.set(node.name, assigned(fn.body, node.name));
  return fn.__assigned.get(node.name) ? null : { p: j };
}

function assigned(body, name) {
  let found = false;
  walk.full(body, (n) => {
    if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && n.left.name === name) found = true;
    if (n.type === 'UpdateExpression' && n.argument.type === 'Identifier' && n.argument.name === name) found = true;
  });
  return found;
}

/** Nombre de la función de la biblioteca que llamó el usuario (para los mensajes). */
function libName(entry, run) {
  const chain = [...entry.stack, entry.loc];
  for (let k = chain.length - 1; k >= 0; k--) {
    const c = run.calls.get(chain[k]);
    if (c && !c.__lib) return c.callee.name;
  }
  return 'la biblioteca';
}

function notInLib(call, entry, run, what) {
  if (call && call.__lib) {
    throw new EditNotPossible(`${what} lo calcula ${libName(entry, run)}() de la biblioteca estándar: cámbialo con los argumentos de la llamada`);
  }
}

/** Llamada más externa del usuario por la que se creó el objeto, o null. */
export function outerCall(item, run) {
  const op = run.trace[item.from.create];
  if (!op || !op.stack.length) return null;
  const call = run.calls.get(op.stack[0]);
  return call ? { call, name: call.callee.name, line: lineOf(call) } : null;
}

// ---- posiciones: arrastrar puntos ---------------------------------------------

/** point(x, y, { fixed: true }) */
export function isFixedPoint(call) {
  const o = call && call.arguments && call.arguments[2];
  return !!o && o.type === 'ObjectExpression' && o.properties.some((p) => propKey(p) === 'fixed' && p.value.type === 'Literal' && p.value.value === true);
}

/**
 * Busca en el código los dos literales numéricos que definen un ancla de la
 * escena. Devuelve { kind, node, xNode, yNode } o lanza EditNotPossible.
 */
export function resolveAnchor(anchor, run) {
  const { trace, calls } = run;
  if (anchor.calc) throw new EditNotPossible('Este punto lo calcula la figura: se mueve cambiando aquello de lo que sale (las figuras de entrada de una booleana se ven con H)');
  // 1) El punto viene de point(x, y): se editan sus argumentos.
  if (anchor.ref != null) {
    const pointOp = trace[anchor.ref];
    const call = calls.get(pointOp.loc);
    if (!call) throw new EditNotPossible('No se encuentra la llamada a point() en el código');
    if (isFixedPoint(call)) throw new EditNotPossible(`punto fijo (point(…, { fixed: true }) en la línea ${lineOf(call)}): quítale «Fijo» para moverlo`);
    const fx = followParams(call.arguments[0], call, pointOp.stack, run);
    const fy = followParams(call.arguments[1], call, pointOp.stack, run);
    notInLib(fx.call, pointOp, run, 'Este punto');
    notInLib(fy.call, pointOp, run, 'Este punto');
    // basta con una coordenada literal: point(400, c.y) se arrastra en horizontal
    const xNode = numericLiteral(fx.node) != null ? fx.node : null;
    const yNode = numericLiteral(fy.node) != null ? fy.node : null;
    if (!xNode && !yNode) {
      throw new EditNotPossible(`point() de la línea ${lineOf(call)} usa valores calculados: no se puede mover arrastrando`);
    }
    return { kind: 'point', node: call, xNode, yNode };
  }
  // 2) El punto está escrito en la llamada: [x, y] o { x, y }.
  const op = trace[anchor.op];
  return resolveArgPath(op.loc, op.stack, anchor.arg, run);
}

/**
 * Literales de un punto escrito como argumento: `arg` = [índice del argumento,
 * índice en la lista, ...] de la llamada `loc` (con su pila de llamadas).
 */
export function resolveArgPath(loc, stack, arg, run) {
  const call = run.calls.get(loc);
  if (!call) throw new EditNotPossible('No se encuentra la llamada en el código');
  const op = { loc, stack };
  let node = call.arguments[arg[0]];
  let at = call;
  for (let k = 1; k < arg.length && node; k++) {
    const f = followParams(node, at, stack, run);
    node = f.node;
    at = f.call || at;
    node = node && node.type === 'ArrayExpression' ? node.elements[arg[k]] : null;
  }
  const followed = followParams(node, at, stack, run);
  node = followed.node;
  notInLib(followed.call, op, run, 'Este punto');
  if (node && node.type === 'ArrayExpression' && node.elements.length === 2) {
    const [xNode, yNode] = node.elements.map((n) => followParams(n, followed.call, stack, run).node).map((n) => (numericLiteral(n) != null ? n : null));
    if (xNode || yNode) return { kind: 'array', node, xNode, yNode };
  }
  if (node && node.type === 'ObjectExpression') {
    const xp = node.properties.find((p) => propKey(p) === 'x');
    const yp = node.properties.find((p) => propKey(p) === 'y');
    if (xp && yp && numericLiteral(xp.value) != null && numericLiteral(yp.value) != null) {
      return { kind: 'object', node, xNode: xp.value, yNode: yp.value };
    }
  }
  throw new EditNotPossible(`Este punto se calcula en la línea ${lineOf(call)}: no se puede mover arrastrando`);
}

/** Literal numérico del argumento `index` de la llamada `loc` (siguiendo parámetros). */
export function resolveNumberArg(loc, stack, index, run, name = 'Este valor') {
  const call = run.calls.get(loc);
  if (!call) throw new EditNotPossible('No se encuentra la llamada en el código');
  const followed = followParams(call.arguments[index], call, stack, run);
  notInLib(followed.call, { loc, stack }, run, name);
  const node = followed.node;
  if (!node) throw new EditNotPossible(`${name} no está escrito en la llamada de la línea ${lineOf(call)}`);
  if (numericLiteral(node) == null) {
    throw new EditNotPossible(`${name} se calcula en la línea ${lineOf(node)}: no se puede cambiar arrastrando`);
  }
  return node;
}

export function moveAnchorEdits(target, x, y, decimals = 0) {
  const out = [];
  if (target.xNode) out.push({ start: target.xNode.start, end: target.xNode.end, text: formatNumber(x, decimals) });
  if (target.yNode) out.push({ start: target.yNode.start, end: target.yNode.end, text: formatNumber(y, decimals) });
  return out;
}

// ---- estilo ---------------------------------------------------------------------

export function formatStyleValue(prop, value, quote = '"') {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return String(value);
  if (prop === 'strokeWidth') return formatNumber(value, 2);
  if (prop === 'dash') return `[${value.map((x) => formatNumber(x, 2)).join(', ')}]`;
  return formatString(value, quote);
}

const isNull = (n) => n && n.type === 'Literal' && n.value === null;

function editableValue(prop, node) {
  if (!node) return false;
  if (prop === 'strokeWidth') return numericLiteral(node) != null;
  if (prop === 'dash') return isNull(node) || (node.type === 'ArrayExpression' && node.elements.every((e) => e && numericLiteral(e) != null));
  if (prop === 'lineCap' || prop === 'lineJoin' || prop === 'strokeAlign') return stringLiteral(node) != null;
  return stringLiteral(node) != null || isNull(node);
}

/**
 * Dónde está el estilo propio { ... } de la orden que creó el objeto. Si llega
 * por un parámetro de una función del usuario, se sigue hasta la llamada.
 * Devuelve { call, idx, obj } (obj null si no hay objeto todavía).
 */
function optsTarget(entry, run) {
  const t = optsTargetRaw(entry, run);
  if (t.call.__lib) throw new EditNotPossible(`${libName(entry, run)}() de la biblioteca no recibe estilo propio`);
  return t;
}

/** ¿Recibe estilo propio la acción? (end, close, textBox y las piezas de una booleana) */
const hasOpts = (entry) => entry.op in SHAPE_OPTS_INDEX || (entry.op === 'shape' && !!entry.data && !!entry.data.boolean);

/** Posición del estilo en la llamada: en una booleana, el último argumento (o detrás de las figuras). */
function optsIndex(entry, call) {
  if (entry.op !== 'shape') return SHAPE_OPTS_INDEX[entry.op];
  return entry.data.styled ? call.arguments.length - 1 : call.arguments.length;
}

function optsTargetRaw(entry, run) {
  const call = run.calls.get(entry.loc);
  if (!call) throw new EditNotPossible('no se encuentra la llamada en el código');
  const idx = optsIndex(entry, call);
  const args = call.arguments;
  if (args.some((a) => a.type === 'SpreadElement')) throw new EditNotPossible('la llamada usa "...": no se puede editar el estilo');
  if (args.length < idx) throw new EditNotPossible(`a ${entry.op}() le faltan argumentos`);
  const arg = args[idx];
  if (arg && arg.type === 'Identifier') {
    const f = followParams(arg, call, entry.stack, run);
    if (f.call !== call) {
      const cargs = f.call.arguments;
      if (!f.node) {
        if (cargs.length < f.index) throw new EditNotPossible(`a ${f.call.callee.name}() de la línea ${lineOf(f.call)} le faltan argumentos para añadir el estilo`);
        return { call: f.call, idx: f.index, obj: null, param: true };
      }
      if (f.node.type === 'ObjectExpression') return { call: f.call, idx: f.index, obj: f.node, param: true };
      throw new EditNotPossible(`el estilo de la línea ${lineOf(f.call)} es una expresión, no un objeto { ... }`);
    }
  }
  if (!arg) return { call, idx, obj: null };
  if (arg.type !== 'ObjectExpression') throw new EditNotPossible(`el estilo de la línea ${lineOf(call)} es una expresión, no un objeto { ... }`);
  return { call, idx, obj: arg };
}

/**
 * ¿Se puede cambiar el valor en su origen? Devuelve { possible, reason, line }.
 */
export function describeOrigin(item, prop, run) {
  const f = item.from[prop];
  if (!f || f.via === 'default') return { possible: false, reason: 'valor por defecto (no aparece en el código)' };
  if (f.via === 'none') return { possible: false, reason: 'no aplicable' };
  const entry = run.trace[f.op];
  const call = run.calls.get(entry.loc);
  if (!call) return { possible: false, reason: 'no se encuentra en el código' };
  if (f.via === 'opts') {
    try {
      const t = optsTarget(entry, run);
      const line = call.__lib ? lineOf(t.call) : lineOf(call);
      return { possible: true, line, via: 'opts', target: t.call, ...(t.param && !call.__lib ? { param: true, paramLine: lineOf(t.call), fn: t.call.callee.name } : {}) };
    } catch (e) {
      const user = run.calls.get(item.userLoc ?? entry.loc) || call;
      return { possible: false, reason: e.message, line: lineOf(call.__lib ? user : call) };
    }
  }
  const { node: arg, call: at } = followParams(call.arguments[0], call, entry.stack, run);
  if (at.__lib) return { possible: false, reason: `lo fija ${libName(entry, run)}() de la biblioteca estándar` };
  const param = at !== call ? { param: true, paramLine: lineOf(at), fn: at.callee.name } : {};
  return editableValue(prop, arg)
    ? { possible: true, line: lineOf(call), via: 'call', node: arg, ...param }
    : { possible: false, reason: `valor calculado en la línea ${lineOf(at)}`, line: lineOf(call), ...param };
}

/** Cambia el valor allí donde se definió (afecta a todo lo que lo comparte). */
export function setStyleAtOrigin(item, prop, value, run) {
  const f = item.from[prop];
  const info = describeOrigin(item, prop, run);
  if (!info.possible) throw new EditNotPossible(`No se puede cambiar en el origen: ${info.reason}`);
  if (f.via === 'opts') return setOptsProperty(optsTarget(run.trace[f.op], run), prop, value, run.code);
  const arg = info.node;
  return [{ start: arg.start, end: arg.end, text: formatStyleValue(prop, value, quoteOf(arg, run.code)) }];
}

/**
 * Cambia el valor solo en la orden que crea el objeto (estilo propio). Si el
 * objeto lo dibuja una función que recibe el estilo como parámetro, se escribe
 * en la llamada a la función.
 */
export function setStyleLocal(item, prop, value, run) {
  const op = run.trace[item.from.create];
  if (item.kind === 'background') return setStyleAtOrigin(item, prop, value, run);
  if (!hasOpts(op)) throw new EditNotPossible('Este objeto no admite estilo propio');
  return setOptsProperty(optsTarget(op, run), prop, value, run.code);
}

/**
 * «Pasar a construcción» / «Pasar a trazo»: escribe construction: true en el
 * estilo propio de la figura o, para volver, quita la propiedad (y el objeto
 * de estilo si se queda vacío). Si la construcción viene de la orden global
 * construction(true), se escribe construction: false.
 */
export function constructionEdits(item, on, run) {
  if (item.kind !== 'path') throw new EditNotPossible(item.kind === 'text' ? 'Los textos no pueden ser de construcción: siempre se pintan' : 'Solo las figuras pasan a construcción');
  if (item.consumedBy != null) {
    const call = run.calls.get(run.trace[item.consumedBy].loc);
    throw new EditNotPossible(`Es una entrada de ${call ? `${call.callee.name}() (línea ${lineOf(call)})` : 'una operación booleana'}: es de construcción mientras la use`);
  }
  const op = run.trace[item.from.create];
  if (!hasOpts(op)) throw new EditNotPossible('Este objeto no admite estilo propio');
  const t = optsTarget(op, run);
  const f = item.from.construction;
  const prop = !on && t.obj && f && f.via === 'opts' ? t.obj.properties.find((p) => propKey(p) === 'construction') : null;
  if (!prop) return setOptsProperty(t, 'construction', on, run.code);
  const props = t.obj.properties;
  const i = props.indexOf(prop);
  if (props.length > 1) {
    return i < props.length - 1 ? [{ start: prop.start, end: props[i + 1].start, text: '' }] : [{ start: props[i - 1].end, end: prop.end, text: '' }];
  }
  // era lo único del estilo: se quita el argumento entero si es el último
  const args = t.call.arguments;
  if (args[args.length - 1] !== t.obj) return [{ start: t.obj.start, end: t.obj.end, text: '{}' }];
  return [{ start: t.idx > 0 ? args[t.idx - 1].end : t.obj.start, end: t.obj.end, text: '' }];
}

/** Llamada en la que «Solo este objeto» escribe el estilo (para el inspector). */
export function localTarget(item, run) {
  try {
    return optsTarget(run.trace[item.from.create], run);
  } catch {
    return null;
  }
}

function setOptsProperty({ call, idx, obj }, prop, value, code) {
  if (!obj) {
    const text = `{ ${prop}: ${formatStyleValue(prop, value, '"')} }`;
    const args = call.arguments;
    if (idx === 0) {
      // call.end es exclusivo: el ')' de cierre está en call.end - 1
      const close = code.lastIndexOf(')', call.end - 1);
      return [{ start: close, end: close, text }];
    }
    const last = args[idx - 1];
    return [{ start: last.end, end: last.end, text: `, ${text}` }];
  }
  const existing = obj.properties.find((p) => propKey(p) === prop);
  if (existing) {
    const v = existing.value;
    // dentro de una función, un valor calculado (p. ej. un parámetro) no se pisa
    if (call.__fn && !editableValue(prop, v)) {
      throw new EditNotPossible(`el ${prop} de la línea ${lineOf(call)} se calcula dentro de la función ${call.__fn.__fname || ''}(): cámbialo en el código`);
    }
    if (existing.shorthand) {
      return [{ start: existing.start, end: existing.end, text: `${prop}: ${formatStyleValue(prop, value, '"')}` }];
    }
    return [{ start: v.start, end: v.end, text: formatStyleValue(prop, value, quoteOf(v, code)) }];
  }
  const newProp = `${prop}: ${formatStyleValue(prop, value, '"')}`;
  if (obj.properties.length === 0) return [{ start: obj.start + 1, end: obj.end - 1, text: ` ${newProp} ` }];
  const last = obj.properties[obj.properties.length - 1];
  return [{ start: last.end, end: last.end, text: `, ${newProp}` }];
}

// ---- eliminar ----------------------------------------------------------------------

/** Sentencia que es exactamente esta llamada (`f(...);` o `const p = f(...);`). */
export function statementOf(ast, call) {
  let found = null;
  walk.fullAncestor(ast, (node, _st, ancestors) => {
    if (found || node !== call) return;
    const parent = ancestors[ancestors.length - 2];
    if (parent && parent.type === 'ExpressionStatement' && parent.expression === call) {
      found = { stmt: parent };
    } else if (parent && parent.type === 'VariableDeclarator' && parent.init === call) {
      const decl = ancestors[ancestors.length - 3];
      if (decl && decl.type === 'VariableDeclaration' && decl.declarations.length === 1 && parent.id.type === 'Identifier') {
        found = { stmt: decl, name: parent.id.name, declId: parent.id };
      }
    }
  });
  return found;
}

function countReferences(ast, name, except) {
  let n = 0;
  walk.full(ast, (node) => {
    if (node.type === 'Identifier' && node.name === name && node !== except) n++;
  });
  return n;
}

/**
 * Borra del código la sentencia que crea el objeto (para un trazo, todas sus
 * sentencias, de begin a end/close). Si el objeto se dibujó dentro de una
 * función del usuario, la función nunca se toca: se borra la llamada a ella
 * (la más externa). Quita las líneas completas cuando la sentencia ocupa su
 * propia línea.
 */
export function deleteItemEdits(item, run) {
  const { trace } = run;
  const outer = outerCall(item, run);
  const ops = item.parts ? item.parts : [item.from.create];
  const locs = outer ? [outer.call.__id] : [...new Set(ops.map((i) => trace[i].loc))];
  return deleteCallEdits(locs, run);
}

/** Borra las sentencias que contienen las llamadas `locs` (líneas completas si pueden). */
export function deleteCallEdits(locs, run) {
  const { calls, ast, code } = run;
  const ranges = [];
  for (const loc of locs) {
    const call = calls.get(loc);
    if (!call) throw new EditNotPossible('No se encuentra la llamada en el código');
    const found = statementOf(ast, call);
    if (!found) throw new EditNotPossible(`La llamada de la línea ${lineOf(call)} forma parte de otra expresión: bórrala a mano`);
    if (found.name && countReferences(ast, found.name, found.declId) > 0) {
      throw new EditNotPossible(`"${found.name}" se usa en otras partes del código: no se puede eliminar`);
    }
    const { stmt } = found;
    let start = stmt.start;
    let end = stmt.end;
    const ls = lineStart(code, start);
    const eol = code.indexOf('\n', end);
    const lineEnd = eol === -1 ? code.length : eol;
    if (/^[ \t]*$/.test(code.slice(ls, start)) && /^[ \t]*$/.test(code.slice(end, lineEnd))) {
      start = ls;
      end = eol === -1 ? code.length : eol + 1;
    }
    ranges.push({ start, end, text: '' });
  }
  return ranges.sort((a, b) => a.start - b.start);
}

// ---- insertar sentencias (herramientas del visor) ----------------------------------

/**
 * Inserta una sentencia nueva donde está el cursor, con la misma sangría: detrás
 * de la sentencia en la que está, o delante de la que empieza justo en él (con
 * el cursor al principio de una línea, la nueva ocupa esa línea).
 */
export function insertStatement(ast, code, offset, statement) {
  const lines = statement.split('\n');
  const ind = (indent) => lines.join('\n' + indent);
  if (!ast || ast.body.length === 0) {
    const sep = code.length && !code.endsWith('\n') ? '\n' : '';
    return [{ start: code.length, end: code.length, text: sep + statement + '\n' }];
  }
  const { body, block } = innermostBody(ast, offset);
  let after = null;
  for (const st of body) {
    if (st.start < offset) after = st;
  }
  // cursor al principio de una línea (solo espacios delante) y fuera de toda
  // sentencia: la nueva ocupa esa línea, aunque delante haya comentarios
  const ls0 = lineStart(code, offset);
  if (/^[ \t]*$/.test(code.slice(ls0, offset)) && !(after && offset < after.end)) {
    const ref = body.find((st) => st.start >= offset) || after;
    const indent = ref ? code.slice(lineStart(code, ref.start), ref.start).match(/^\s*/)[0] : code.slice(lineStart(code, block.start)).match(/^\s*/)[0] + '  ';
    return [{ start: ls0, end: ls0, text: indent + ind(indent) + '\n' }];
  }
  if (!after) {
    if (body.length) {
      const first = body[0];
      const ls = lineStart(code, first.start);
      const indent = code.slice(ls, first.start).match(/^\s*/)[0];
      return [{ start: ls, end: ls, text: indent + ind(indent) + '\n' }];
    }
    // Bloque vacío: justo después de la llave
    const ls = lineStart(code, block.start);
    const indent = code.slice(ls).match(/^\s*/)[0] + '  ';
    return [{ start: block.start + 1, end: block.start + 1, text: '\n' + indent + ind(indent) }];
  }
  const ls = lineStart(code, after.start);
  const indent = code.slice(ls, after.start).match(/^\s*/)[0];
  let pos = after.end;
  const eol = code.indexOf('\n', pos);
  const rest = code.slice(pos, eol === -1 ? code.length : eol);
  if (/^\s*(\/\/.*)?$/.test(rest)) pos = eol === -1 ? code.length : eol;
  return [{ start: pos, end: pos, text: '\n' + indent + ind(indent) }];
}

function lineStart(code, pos) {
  return code.lastIndexOf('\n', pos - 1) + 1;
}

function innermostBody(ast, offset) {
  let best = { body: ast.body, block: ast, size: Infinity };
  walk.full(ast, (node) => {
    if (node.type === 'BlockStatement' && node.start < offset && offset < node.end) {
      const size = node.end - node.start;
      if (size < best.size) best = { body: node.body, block: node, size };
    }
  });
  return best;
}

/** Siguiente nombre libre: p1, p2, ... */
export function nextName(code, prefix = 'p') {
  const re = new RegExp(`\\b${prefix}(\\d+)\\b`, 'g');
  let max = 0;
  for (const m of code.matchAll(re)) max = Math.max(max, Number(m[1]));
  return `${prefix}${max + 1}`;
}

/**
 * Une en una sola las inserciones que caen en el mismo sitio, en el orden en que
 * las aplica applyEdits (la que va después en la lista queda delante). Así el
 * editor, que las ordena a su manera, escribe lo mismo que applyEdits (p. ej.
 * `const p1 = point(…);` antes de la línea y `const r1 = ` delante de `rect(`).
 */
export function mergeInserts(edits) {
  const out = [];
  const at = new Map();
  for (const e of edits) {
    if (e.start !== e.end) {
      out.push(e);
      continue;
    }
    const prev = at.get(e.start);
    if (prev) prev.text = e.text + prev.text;
    else {
      const m = { ...e };
      at.set(e.start, m);
      out.push(m);
    }
  }
  return out;
}

/** Aplica cambios {start,end,text} a una cadena (para tests y vista previa). */
export function applyEdits(code, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let out = code;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

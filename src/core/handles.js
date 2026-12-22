// Tiradores declarados: las funciones de la biblioteca estándar dicen en su
// JSDoc qué argumentos se pueden manipular desde el visor y cómo.
//
//   @handle c                  el argumento c es un punto: se arrastra
//   @handle puntos             una lista de puntos: cada uno es un tirador
//   @handle r radius c [ang]   número: distancia al centro c (ángulo en grados,
//                              puede ser una expresión con otros argumentos)
//   @handle rx dx c            número: distancia horizontal al centro c
//   @handle ry dy c            número: distancia vertical al centro c
//   @handle ancho,alto size p  dos números: la esquina p + (ancho, alto)
//   @handle ancho,alto halfsize c  igual, pero medidos desde el centro c
//   @handle x coordx           número: una x del documento (una guía vertical);
//   @handle y coordy           número: una y del documento. No tienen punto en
//                              el visor: se cambian moviendo el objeto entero.
//   @handle t along e          número: posición sobre la entidad e (distancia
//                              desde e.a en una recta; ángulo en una
//                              circunferencia). El punto que devuelve la
//                              función se arrastra deslizándose sobre e.
//
// En la ejecución se registran las llamadas del usuario a estas funciones
// (argumentos y tramo de la traza, ver runtime.js). Aquí se sitúan los
// tiradores y se traduce un arrastre en cambios del código: siempre en los
// argumentos que escribió el usuario, nunca dentro de la biblioteca.

import * as acorn from 'acorn';
import { STD_SOURCE } from '../std/index.js';
import { EditNotPossible, resolveAnchor, resolveArgPath, resolveNumberArg, moveAnchorEdits, formatNumber, lineOf } from './edits.js';

const KINDS = new Set(['point', 'radius', 'dx', 'dy', 'size', 'halfsize', 'along', 'coordx', 'coordy']);
const COORD = new Set(['coordx', 'coordy']);

/** { nombreFunción: { params: [...], handles: [{ params, idx, kind, center, angle }] } } */
export function parseHandleSpecs(source) {
  const comments = [];
  const ast = acorn.parse(source, { ecmaVersion: 'latest', onComment: comments });
  const specs = {};
  for (const node of ast.body) {
    if (node.type !== 'FunctionDeclaration') continue;
    const doc = comments
      .filter((c) => c.type === 'Block' && c.value.startsWith('*') && c.end <= node.start && /^\s*$/.test(source.slice(c.end, node.start)))
      .pop();
    if (!doc) continue;
    const text = doc.value.split('\n').map((l) => l.replace(/^\s*\*+ ?/, '')).join('\n');
    const fn = node.id.name;
    const params = node.params.map((p) => (p.type === 'Identifier' ? p.name : p.type === 'AssignmentPattern' ? p.left.name : null));
    const types = Object.fromEntries([...text.matchAll(/^@param[ \t]+\{(.*)\}[ \t]+\[?(\w+)/gm)].map((m) => [m[2], m[1]]));
    const handles = [];
    for (const m of text.matchAll(/^@handle[ \t]+(.+)$/gm)) {
      const [names, kind0 = 'point', center, ...rest] = m[1].trim().split(/\s+/);
      const ps = names.split(',');
      const idx = ps.map((n) => params.indexOf(n));
      if (idx.some((i) => i < 0)) throw new Error(`@handle de ${fn}(): parámetro desconocido en "${m[1]}"`);
      if (!KINDS.has(kind0)) throw new Error(`@handle de ${fn}(): tipo desconocido "${kind0}"`);
      const kind = kind0 === 'point' && /\[\]\s*$/.test(types[ps[0]] || '') ? 'points' : kind0;
      const c = center ? params.indexOf(center) : -1;
      if (kind0 !== 'point' && !COORD.has(kind0) && c < 0) throw new Error(`@handle de ${fn}(): falta el punto de referencia en "${m[1]}"`);
      handles.push({ params: ps, idx, kind, center: c, angle: rest.length ? acorn.parseExpressionAt(rest.join(' '), 0, { ecmaVersion: 'latest' }) : null });
    }
    if (handles.length) specs[fn] = { params, handles };
  }
  return specs;
}

export const HANDLE_SPECS = parseHandleSpecs(STD_SOURCE);

/** Expresión aritmética sencilla del JSDoc, con los argumentos por nombre. */
function evalExpr(n, env) {
  switch (n.type) {
    case 'Literal':
      return Number(n.value);
    case 'Identifier':
      return typeof env[n.name] === 'number' ? env[n.name] : NaN;
    case 'UnaryExpression':
      return n.operator === '-' ? -evalExpr(n.argument, env) : evalExpr(n.argument, env);
    case 'BinaryExpression': {
      const a = evalExpr(n.left, env);
      const b = evalExpr(n.right, env);
      return n.operator === '+' ? a + b : n.operator === '-' ? a - b : n.operator === '*' ? a * b : n.operator === '/' ? a / b : NaN;
    }
    default:
      return NaN;
  }
}

/** Entidad geométrica de un argumento (recta o circunferencia), o null. */
function asEntity(v) {
  if (!v || typeof v !== 'object') return null;
  if (v.kind === 'circle') {
    const c = asPoint(v.c);
    return c && typeof v.r === 'number' ? { kind: 'circle', c, r: v.r } : null;
  }
  const a = asPoint(v.a);
  const b = asPoint(v.b);
  if (!a || !b) return null;
  const n = Math.hypot(b.x - a.x, b.y - a.y);
  return n ? { kind: v.kind, a, ux: (b.x - a.x) / n, uy: (b.y - a.y) / n } : null;
}

/** Posición sobre una entidad y su inversa (la que da t para un punto). */
function alongPoint(e, t) {
  if (e.kind === 'circle') {
    const a = (t * Math.PI) / 180;
    return { x: e.c.x + e.r * Math.cos(a), y: e.c.y + e.r * Math.sin(a) };
  }
  return { x: e.a.x + t * e.ux, y: e.a.y + t * e.uy };
}
function alongParam(e, p) {
  if (e.kind === 'circle') return (Math.atan2(p.y - e.c.y, p.x - e.c.x) * 180) / Math.PI;
  return (p.x - e.a.x) * e.ux + (p.y - e.a.y) * e.uy;
}

/** Un argumento que es un punto: { x, y, ref } o null. */
export function asPoint(v) {
  if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number') return { x: v[0], y: v[1], ref: null };
  if (v && typeof v === 'object' && typeof v.x === 'number' && typeof v.y === 'number') return { x: v.x, y: v.y, ref: v.ref ?? null };
  return null;
}

/** Une cada objeto de la escena con la llamada con tiradores que lo creó. */
export function attachHandles(scene, hcalls) {
  scene.hcalls = hcalls || [];
  if (!scene.hcalls.length) return scene;
  const byCreate = new Map();
  for (const it of scene.items) if (it.from && it.from.create != null) byCreate.set(it.from.create, it);
  scene.hcalls.forEach((h, k) => {
    for (let t = h.from; t < h.to; t++) {
      const it = byCreate.get(t);
      if (it && it.handleCall == null) it.handleCall = k;
    }
  });
  return scene;
}

/** Llamada con tiradores del objeto y su declaración, o null. */
function callOf(item, scene) {
  if (item.handleCall == null || !scene.hcalls) return null;
  const call = scene.hcalls[item.handleCall];
  const spec = call && HANDLE_SPECS[call.fn];
  return spec ? { call, spec } : null;
}

/**
 * Tiradores declarados del objeto, en sus coordenadas locales:
 * [{ key, x, y, kind, label }]. Vacío si no los tiene.
 */
export function itemHandles(item, scene) {
  const cs = callOf(item, scene);
  if (!cs) return [];
  const { call, spec } = cs;
  const env = Object.fromEntries(spec.params.map((p, k) => [p, call.args[k]]));
  const out = [];
  spec.handles.forEach((h, i) => {
    const v = call.args[h.idx[0]];
    if (h.kind === 'point') {
      const p = asPoint(v);
      if (p) out.push({ key: `h${i}`, x: p.x, y: p.y, ref: p.ref, kind: 'point', label: h.params[0] });
      return;
    }
    if (h.kind === 'points') {
      if (Array.isArray(v)) v.forEach((e, j) => { const p = asPoint(e); if (p) out.push({ key: `h${i}.${j}`, x: p.x, y: p.y, ref: p.ref, kind: 'point', label: null }); });
      return;
    }
    if (h.kind === 'along') {
      const e = asEntity(call.args[h.center]);
      if (e && typeof v === 'number') out.push({ key: `h${i}`, ...alongPoint(e, v), kind: 'point', label: null });
      return;
    }
    if (COORD.has(h.kind)) return; // sin punto: se mueve el objeto entero
    const c = asPoint(call.args[h.center]);
    if (!c) return;
    if (h.kind === 'size' || h.kind === 'halfsize') {
      const [w, hh] = h.idx.map((k) => call.args[k]);
      const f = h.kind === 'halfsize' ? 0.5 : 1; // halfsize: medido desde el centro
      if (typeof w === 'number' && typeof hh === 'number') out.push({ key: `h${i}`, x: c.x + w * f, y: c.y + hh * f, kind: 'value', label: h.params.join('×') });
      return;
    }
    if (typeof v !== 'number') return;
    let x = c.x;
    let y = c.y;
    if (h.kind === 'dx') x += v;
    else if (h.kind === 'dy') y += v;
    else {
      const deg = h.angle ? evalExpr(h.angle, env) : 0;
      const a = ((Number.isFinite(deg) ? deg : 0) * Math.PI) / 180;
      x += v * Math.cos(a);
      y += v * Math.sin(a);
    }
    out.push({ key: `h${i}`, x, y, kind: 'value', label: h.params[0] });
  });
  return out;
}

function parseKey(key) {
  const m = /^h(\d+)(?:\.(\d+))?$/.exec(key);
  return m ? { i: Number(m[1]), j: m[2] == null ? null : Number(m[2]) } : null;
}

/**
 * Si el punto `ref` lo creó una llamada del usuario con un tirador `along`
 * (pointOn), arrastrarlo cambia ese número: { item, key } del punto.
 */
function drivenPoint(ref, scene) {
  if (ref == null || !scene || !scene.hcalls) return null;
  const k = scene.hcalls.findIndex((h) => h.from <= ref && ref < h.to);
  if (k < 0) return null;
  const spec = HANDLE_SPECS[scene.hcalls[k].fn];
  const i = spec ? spec.handles.findIndex((h) => h.kind === 'along') : -1;
  if (i < 0) return null;
  const item = scene.items.find((it) => it.from && it.from.create === ref);
  return item ? { item, key: `h${i}` } : null;
}

/** Destino de un vértice de la escena: un punto del código o un punto deslizante. */
export function anchorTarget(anchor, run) {
  const d = drivenPoint(anchor.ref, run.scene);
  if (d) return { driven: d, ...handleTargets(d.item, d.key, run) };
  return { point: resolveAnchor(anchor, run) };
}

/** Cambios al llevar un vértice a `p` (local); vacío si no cambia nada. */
export function anchorEdits(anchor, p, run, decimals = 0) {
  const d = drivenPoint(anchor.ref, run.scene);
  if (d) return handleEdits(d.item, d.key, p, run, decimals);
  return pointEdits(resolveAnchor(anchor, run), p, run, decimals);
}

function pointEdits(target, p, run, decimals) {
  return moveAnchorEdits(target, p.x, p.y, decimals).filter((e) => run.code.slice(e.start, e.end) !== e.text);
}

/** Destinos en el código de un tirador (lanza EditNotPossible si no se puede editar). */
export function handleTargets(item, key, run) {
  const cs = callOf(item, run.scene);
  const k = parseKey(key);
  if (!cs || !k || !cs.spec.handles[k.i]) throw new EditNotPossible('Este tirador ya no existe');
  const { call, spec } = cs;
  const h = spec.handles[k.i];
  if (h.kind === 'point' || h.kind === 'points') {
    const path = h.kind === 'points' ? [h.idx[0], k.j] : [h.idx[0]];
    const v = h.kind === 'points' ? call.args[h.idx[0]]?.[k.j] : call.args[h.idx[0]];
    const p = asPoint(v);
    if (p && p.ref != null) {
      const d = drivenPoint(p.ref, run.scene);
      if (d) return { h, call, driven: d, ...handleTargets(d.item, d.key, run) };
      return { h, call, point: resolveAnchor({ ref: p.ref }, run) };
    }
    return { h, call, point: resolveArgPath(call.id, call.stack, path, run) };
  }
  const nums = h.idx.map((idx, n) => resolveNumberArg(call.id, call.stack, idx, run, `${h.params[n]} (${call.fn})`));
  return { h, call, nums };
}

/** Cambios de texto al llevar el tirador `key` a `p` (coordenadas locales). */
export function handleEdits(item, key, p, run, decimals = 0) {
  const t = handleTargets(item, key, run);
  if (t.driven) return handleEdits(t.driven.item, t.driven.key, p, run, decimals);
  if (t.point) return pointEdits(t.point, p, run, decimals);
  const { h, call } = t;
  const c = asPoint(call.args[h.center]);
  let values;
  if (h.kind === 'along') {
    const e = asEntity(call.args[h.center]);
    if (!e) return [];
    values = [alongParam(e, p)];
  } else if (h.kind === 'coordx') values = [p.x];
  else if (h.kind === 'coordy') values = [p.y];
  else if (h.kind === 'size') values = [p.x - c.x, p.y - c.y];
  else if (h.kind === 'halfsize') values = [Math.abs(p.x - c.x) * 2, Math.abs(p.y - c.y) * 2];
  else if (h.kind === 'dx') values = [Math.abs(p.x - c.x)];
  else if (h.kind === 'dy') values = [Math.abs(p.y - c.y)];
  else values = [Math.hypot(p.x - c.x, p.y - c.y)];
  const edits = [];
  t.nums.forEach((node, n) => {
    const text = formatNumber(values[n], decimals);
    if (run.code.slice(node.start, node.end) !== text) edits.push({ start: node.start, end: node.end, text });
  });
  return edits;
}

/**
 * Un punto con una coordenada calculada y la otra escrita solo se mueve por
 * la escrita: { free: 'x' | 'y', text } para avisarlo, o null si se mueve
 * libre (docs/DISENO.md, principio 2: no se adivina, se explica).
 */
function axisNote(target) {
  const p = target && target.point;
  if (!p || (p.xNode && p.yNode)) return null;
  const free = p.xNode ? 'x' : 'y';
  return { free, text: `${free === 'x' ? 'La y' : 'La x'} se calcula (línea ${lineOf(p.node)}): solo se mueve en ${free === 'x' ? 'horizontal' : 'vertical'}` };
}

/** Aviso al empezar a arrastrar el tirador o vértice k (clave o índice), o null. */
export function dragNote(item, k, run) {
  const t = typeof k === 'string' ? handleTargets(item, k, run) : anchorTarget(item.anchors[k], run);
  return axisNote(t)?.text ?? null;
}

/** Resumen para la referencia: "c (punto), r (radio)". */
export function describeHandles(fn) {
  const spec = HANDLE_SPECS[fn];
  if (!spec) return '';
  const what = { point: 'punto', points: 'cada punto', radius: 'radio', dx: 'ancho', dy: 'alto', size: 'tamaño', halfsize: 'tamaño', along: 'se desliza', coordx: 'posición', coordy: 'posición' };
  return spec.handles.map((h) => `${h.params.join(', ')} (${what[h.kind]})`).join(' · ');
}

// ---- mover la figura entera ------------------------------------------------------------------

/**
 * Puntos que fijan la posición de un objeto, en sus coordenadas locales: los
 * tiradores de punto de su función (centro, esquina, lista de vértices) o, si
 * no los tiene, sus vértices y puntos de control. Los de tamaño (radio,
 * ancho…) no: son relativos y no cambian al moverlo.
 * Lanza EditNotPossible, con el motivo, si alguno no se puede escribir. Si
 * alguno tiene una coordenada calculada, la figura solo se mueve por el otro
 * eje: la lista lleva axis ('x' | 'y', el que se mueve) y note (el aviso); si
 * unos solo van en horizontal y otros en vertical, no se mueve (se deformaría).
 * @returns {{ key?: string, anchor?: number, x: number, y: number, label?: string }[] & { axis: string|null, note: string|null }}
 */
export function movablePoints(item, run) {
  const cs = callOf(item, run.scene);
  const out = [];
  if (cs) {
    for (const h of itemHandles(item, run.scene)) {
      const k = parseKey(h.key);
      const kind = k && cs.spec.handles[k.i]?.kind;
      if (kind !== 'point' && kind !== 'points') continue;
      out.push({ key: h.key, x: h.x, y: h.y, label: h.label });
    }
    // una coordenada (la x de una guía): mover el objeto la desplaza
    cs.spec.handles.forEach((h, i) => {
      const v = cs.call.args[h.idx[0]];
      if (!COORD.has(h.kind) || typeof v !== 'number') return;
      out.push({ key: `h${i}`, x: h.kind === 'coordx' ? v : 0, y: h.kind === 'coordy' ? v : 0, label: h.params[0] });
    });
  } else if (item.anchors) {
    item.anchors.forEach((a, i) => out.push({ anchor: i, x: a.x, y: a.y }));
  }
  if (!out.length) throw new EditNotPossible('Este objeto no tiene puntos que se puedan mover');
  // todos tienen que poder escribirse: mover solo una parte deformaría la figura
  const notes = [];
  for (const p of out) {
    try {
      const t = p.key ? handleTargets(item, p.key, run) : anchorTarget(item.anchors[p.anchor], run);
      if (t.point === undefined && !t.driven && !t.nums) throw new EditNotPossible('no se encuentra en el código');
      const n = axisNote(t);
      if (n) notes.push(n);
    } catch (e) {
      if (!(e instanceof EditNotPossible)) throw e;
      const what = p.key ? (p.label ? `«${p.label}»` : 'un vértice') : `el punto ${p.anchor + 1}`;
      throw new EditNotPossible(`No se puede mover entera: ${what} ${e.message.replace(/^No se puede[^:]*:\s*/, '')}`);
    }
  }
  out.axis = null;
  out.note = null;
  if (notes.length) {
    const axes = new Set(notes.map((n) => n.free));
    if (axes.size > 1) throw new EditNotPossible('No se puede mover entera: unos puntos solo se mueven en horizontal y otros solo en vertical (tienen una coordenada calculada); se deformaría');
    out.axis = notes[0].free;
    const fixed = out.axis === 'x' ? 'y' : 'x';
    out.note = notes.length === 1 ? notes[0].text : `La ${fixed} de ${notes.length} puntos se calcula: solo se mueve en ${out.axis === 'x' ? 'horizontal' : 'vertical'}`;
  }
  return out;
}

/** Cambios para mover el objeto: cada punto de `pts` (de movablePoints) desplazado d (local). */
export function moveEdits(item, pts, d, run, decimals = 0) {
  // con una coordenada calculada, todos los puntos se mueven solo por el otro eje
  if (pts.axis === 'x') d = { x: d.x, y: 0 };
  else if (pts.axis === 'y') d = { x: 0, y: d.y };
  const all = [];
  for (const p of pts) {
    const to = { x: p.x + d.x, y: p.y + d.y };
    const es = p.key ? handleEdits(item, p.key, to, run, decimals) : anchorEdits(item.anchors[p.anchor], to, run, decimals);
    all.push(...es);
  }
  // un mismo número usado por dos puntos (el primer vértice repetido al cerrar…) se cambia una vez
  const seen = new Set();
  return all.filter((e) => {
    const k = `${e.start}:${e.end}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Las figuras de las que sale el resultado de una booleana (las del código,
 * también las de las booleanas que tenga dentro), sin repetir; [] si `item` no
 * es una booleana. Mover el resultado entero es moverlas todas lo mismo.
 */
export function booleanInputs(item, run) {
  const out = [];
  const seen = new Set();
  const visit = (it) => {
    if (seen.has(it.id)) return;
    seen.add(it.id);
    if (!it.boolean) {
      out.push(it);
      return;
    }
    for (const inp of booleanDirectInputs(it, run)) visit(inp);
  };
  if (item.boolean) visit(item);
  return out;
}

/**
 * Acción 'consumed' de la booleana de la que sale una pieza (la que marca sus
 * entradas), o -1 si `item` no es una pieza de una booleana.
 */
export function booleanConsumed(item, run) {
  if (!item.boolean) return -1;
  // va justo antes de sus piezas
  const e = item.parts?.[0];
  let c = e - (item.piece || 0) - 1;
  if (!run.trace) return -1;
  if (run.trace[c]?.op !== 'consumed') for (c = e - 1; c >= 0 && run.trace[c].op !== 'consumed'; c--);
  return c;
}

/** Entradas de una booleana tal cual (una booleana de dentro, por sus piezas), en el orden de la llamada. */
export function booleanDirectInputs(item, run) {
  const c = booleanConsumed(item, run);
  if (c < 0) return [];
  const ops = run.trace[c].data?.ops || [];
  const at = (it) => {
    const k = ops.indexOf(it.from?.create);
    return k < 0 ? Infinity : k;
  };
  return run.scene.items.filter((it) => it.consumedBy === c).sort((a, b) => at(a) - at(b));
}

/**
 * Lo que hay que mover para mover entero el resultado de una booleana: cada
 * figura de entrada con sus puntos (movablePoints). Si alguna solo puede ir en
 * horizontal o en vertical, todas van así (si no, la figura se deformaría).
 * Si una no se puede mover, el error lleva `input` (cuál es).
 */
export function booleanMoveParts(item, run) {
  const inputs = booleanInputs(item, run);
  if (!inputs.length) throw new EditNotPossible('No se encuentran las figuras de las que sale esta booleana');
  const parts = inputs.map((inp) => {
    try {
      return { item: inp, pts: movablePoints(inp, run) };
    } catch (e) {
      if (e instanceof EditNotPossible) e.input = inp;
      throw e;
    }
  });
  const axes = new Set(parts.map((p) => p.pts.axis).filter(Boolean));
  if (axes.size > 1) throw new EditNotPossible('No se puede mover entera: unas figuras de entrada solo se mueven en horizontal y otras solo en vertical (tienen una coordenada calculada); se deformaría');
  if (axes.size) {
    const axis = [...axes][0];
    const note = parts.find((p) => p.pts.note).pts.note;
    for (const p of parts) {
      p.pts.axis = axis;
      p.pts.note = note;
    }
  }
  return parts;
}

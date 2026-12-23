// El dibujo como boceto, en el hilo principal: lo que la interfaz necesita del
// resultado del motor de restricciones (run.sketch, ver core/solver.js).
//
//   - writeBackEdits: escribe en los point(x, y) las posiciones resueltas y en
//     su sitio los números de las figuras que ha cambiado el motor, así el
//     código muestra lo que se ve (tras arrastrar o aplicar una restricción).
//   - constraintList: las restricciones keep…() para el árbol y Detalles.
//   - sketchDims: cotas de las distancias y los ángulos, para el visor.
//   - constraintMarks: marcas de las demás restricciones y lo que relaciona
//     cada una, para el visor.

import { apply } from './scene.js';
import { constraintKey, pointScalarKey, numberKey } from './solver.js';
import { CONSTRAINT_KINDS, refKeys, refRadiusKeys, kindMeasure } from './kinds.js';
import { formatNumber, numericLiteral, lineOf, EditNotPossible } from './edits.js';
import { HANDLE_SPECS } from './handles.js';


/**
 * Posición en el documento de cada punto del boceto: los libres (point) y los
 * que calculan las figuras (la esquina de un rect): { key: { x, y, op, item, v } }.
 */
function sketchPoints(run) {
  const out = new Map();
  if (!run.sketch) return out;
  const items = new Map();
  for (const it of run.scene?.items || []) if ((it.kind === 'point' || it.kind === 'path') && it.from) items.set(it.from.create, it);
  for (const v of [...run.sketch.vars, ...(run.sketch.consts || [])]) {
    const it = items.get(v.op);
    const p = it ? apply(it.matrix, { x: v.x, y: v.y }) : { x: v.x, y: v.y };
    out.set(v.key, { ...p, op: v.op, item: it || null, v });
  }
  return out;
}

/**
 * Números escritos en el código que mandan las restricciones: los que el motor
 * ha cambiado y los que fijan del todo (no les queda ningún grado de libertad),
 * aunque coincidan. Son las coordenadas de los point(x, y) que se ejecutan una
 * vez (en un bucle no hay un único valor) y los números de las figuras (uno
 * escrito es uno solo aunque se ejecute en un bucle: docs/DISENO.md §4.3).
 * [{ start, end, text (el valor calculado, como se escribiría), value, was (lo
 * escrito), changed (si no coinciden), determined (si lo fijan del todo), why
 * (qué restricciones) }]. El editor los tacha con el valor calculado detrás y
 * writeBackEdits escribe los que cambian.
 */
export function solvedLiterals(run) {
  const sk = run.sketch;
  if (!sk || run.error) return [];
  const count = new Map();
  for (const v of sk.vars) count.set(v.id, (count.get(v.id) || 0) + 1);
  const out = [];
  const add = (node, value, determined, keys, scalars, shared = 0) => {
    const text = formatNumber(value);
    const was = numericLiteral(node);
    const changed = was !== Number(text);
    if (!changed && !determined) return;
    // a - 20 → a - (-5), no a --5
    const before = run.code ? run.code.slice(0, node.start).trimEnd().slice(-1) : '';
    const safe = text.startsWith('-') && (before === '-' || before === '+') ? '(' + text + ')' : text;
    const why = governedBy(run, keys, scalars, determined ? 'fija' : 'cambia');
    out.push({ start: node.start, end: node.end, text: safe, value: Number(text), was, changed, determined, why, shared });
  };
  for (const v of sk.vars) {
    if (v.fixed || count.get(v.id) > 1) continue;
    const determined = v.dof === 0;
    if (!determined && Math.abs(v.x - v.x0) < 0.005 && Math.abs(v.y - v.y0) < 0.005) continue;
    const node = run.calls.get(v.id);
    if (!node || node.arguments.length < 2) continue;
    const scalars = [pointScalarKey(v.key, 'x'), pointScalarKey(v.key, 'y')];
    add(node.arguments[0], v.x, determined, [v.key], scalars);
    add(node.arguments[1], v.y, determined, [v.key], scalars);
  }
  for (const n of sk.numbers || []) {
    const node = run.nums && run.nums.get(n.k);
    const determined = n.dof === 0;
    if (!node || (!determined && Math.abs(n.x - n.x0) < 0.005)) continue;
    // un número que llega a varias figuras (un bucle, varias llamadas): cambian todas
    const uses = (run.hcalls || []).filter((h) => h.nums && h.nums.some((x) => x.k === n.k)).length;
    add(node, n.x, determined, [], [numberKey(n.k)], uses > 1 ? uses : 0);
  }
  return out;
}

/** Ediciones que escriben en el código los números que ha cambiado el motor (ver solvedLiterals). */
export function writeBackEdits(run) {
  return solvedLiterals(run)
    .filter((m) => m.changed)
    .map(({ start, end, text }) => ({ start, end, text }));
}

/**
 * Qué restricciones cambian un número escrito: las que usan el punto (keys) o
 * un punto de figura que depende de él (scalars, claves de incógnitas del
 * motor). Texto para el editor.
 */
function governedBy(run, keys, scalars, verb = 'cambia') {
  const sk = run.sketch;
  const moved = new Set(keys);
  for (const g of [...(sk.consts || []), ...(sk.radii || [])]) {
    const d = g.depends;
    if (d && [...d.x, ...d.y].some(([k]) => scalars.includes(k))) moved.add(g.key);
  }
  const lines = [];
  const fns = new Set();
  for (const c of sk.constraints) {
    if (c.driven || ![...refKeys(c), ...refRadiusKeys(c)].some((k) => moved.has(k))) continue;
    const node = run.calls.get(c.id);
    if (!node) continue;
    const line = lineOf(node);
    if (!lines.includes(line)) lines.push(line);
    if (node.callee.type === 'Identifier') fns.add(node.callee.name);
  }
  if (!lines.length) return verb === 'fija' ? 'Lo fijan las restricciones' : 'Lo ha cambiado el motor de restricciones';
  if (lines.length === 1) return `Lo ${verb} ${[...fns][0] || 'una restricción'}() de la línea ${lines[0]}`;
  const ls = lines.sort((x, y) => x - y);
  return `Lo ${verb}n las restricciones de las líneas ${ls.slice(0, -1).join(', ')} y ${ls[ls.length - 1]}`;
}

/**
 * Si alguno de los puntos es de una figura con una medida que se calcula
 * (rect(p, w * 2, h)), por qué el motor no la puede cambiar y, si la llamada
 * está en el nivel principal (ni en un bucle ni en una función), cómo
 * arreglarlo: { reason, fix: { label, edits() } | null }; si no, null.
 */
function calculatedMeasure(run, keys) {
  for (const k of keys) {
    const g = run.sketch.consts?.find((x) => x.key === k);
    if (!g || !g.calc || !g.calc.length) continue;
    const node = run.calls.get(g.loc);
    const fn = node && node.callee.type === 'Identifier' ? node.callee.name : null;
    const spec = fn && HANDLE_SPECS[fn];
    if (!spec) continue;
    const many = g.calc.length > 1;
    const names = g.calc.map((i) => `«${spec.params[i]}»`).join(' y ');
    // una constante (const d = 32) que no es solo medidas de figuras: el motor no la cambia
    const ids = g.calc.map((i) => node.arguments[i]).filter((a) => a && a.type === 'Identifier' && literalConst(run, a.name));
    const reason =
      ids.length === g.calc.length && !many
        ? `La medida ${names} de ${fn}() (línea ${lineOf(node)}) es la constante ${ids[0].name}, que también se usa para otra cosa: el motor solo cambia las constantes con un número escrito que solo son medidas de figuras`
        : `${many ? 'Las medidas' : 'La medida'} ${names} de ${fn}() (línea ${lineOf(node)}) ${many ? 'se calculan' : 'se calcula'}: el motor solo puede cambiar números escritos`;
    const hs = (run.hcalls || run.scene?.hcalls || []).filter((h) => h.id === g.loc);
    const h = hs.length === 1 ? hs[0] : null;
    const top = h && !h.stack.length && !(run.trace[h.from]?.iter || []).length;
    const vals = h ? g.calc.map((i) => h.args[i]) : [];
    const fix =
      top && vals.every((v) => typeof v === 'number' && Number.isFinite(v))
        ? { label: many ? 'Escribir los números' : 'Escribir el número', edits: () => g.calc.map((i, j) => ({ start: node.arguments[i].start, end: node.arguments[i].end, text: formatNumber(vals[j]) })) }
        : null;
    return { reason: fix ? `${reason}. «${fix.label}» pone su valor (${vals.map((v) => formatNumber(v)).join(', ')}) en lugar de la cuenta` : reason, fix };
  }
  return null;
}

/** Si name es una const del nivel principal escrita con un número (const d = 32). */
function literalConst(run, name) {
  for (const st of run.ast?.body || []) {
    if (st.type !== 'VariableDeclaration' || st.kind !== 'const') continue;
    for (const d of st.declarations) if (d.id.type === 'Identifier' && d.id.name === name) return numericLiteral(d.init) != null;
  }
  return false;
}

/**
 * Restricción que no se cumple con un punto calculado que el motor no ha
 * podido mover porque no tiene sus derivadas (runSketch: noGrad): cuál y por
 * qué. { reason, fix: null }, o null.
 */
function withoutDerivatives(run, keys) {
  const noGrad = run.sketch.noGrad || {};
  const key = keys.find((k) => noGrad[k]);
  return key ? { reason: `${pointName(run, key)} no se ha podido mover: ${noGrad[key]}`, fix: null } : null;
}

/**
 * Restricción que no se cumple con un punto que se calcula y no depende de
 * nada que el motor pueda mover (point(p0.x, 110) con p0 fijo): cuenta como
 * fijo. Por qué y, si es un point() del nivel principal, cómo arreglarlo
 * (escribir sus números, y pasa a ser un punto libre): { reason, fix }, o null.
 */
function fixedCalculated(run, keys) {
  const g = keys.map((k) => run.sketch.consts?.find((x) => x.key === k)).find((x) => x && x.computed && !x.depends);
  if (!g) return null;
  const entry = run.trace[g.op];
  const node = entry && run.calls.get(entry.loc);
  const isPoint = node && !node.__lib && node.callee.type === 'Identifier' && node.callee.name === 'point';
  const name = pointName(run, g.key);
  const where = isPoint ? ` (línea ${lineOf(node)})` : '';
  const args = isPoint ? node.arguments.slice(0, 2) : [];
  const vals = [entry?.data.x, entry?.data.y];
  const fix =
    isPoint && !entry.stack.length && !entry.iter.length && args.length === 2 && args.some((a) => numericLiteral(a) == null)
      ? { label: 'Escribir los números', edits: () => args.flatMap((a, i) => (numericLiteral(a) == null ? [{ start: a.start, end: a.end, text: formatNumber(vals[i]) }] : [])) }
      : null;
  const why = `${name}${where} se calcula y no depende de ningún punto libre ni medida que el motor pueda mover: cuenta como fijo`;
  const reason = fix ? `${why}. «Escribir los números» pone point(${vals.map((v) => formatNumber(v)).join(', ')}) y pasa a ser un punto libre` : why;
  return { reason, fix };
}

/** Nombre con el que se muestra un punto: su constante, r.points[i], o (x, y). */
function pointName(run, key) {
  const g = run.sketch?.consts?.find((x) => x.key === key);
  if (g && g.computed) {
    // un point() con cuentas, o un punto de la biblioteca (midpoint…): por la
    // constante de la llamada del usuario más interna, si la tiene
    const e = run.trace[g.op];
    const chain = e ? [...e.stack, e.loc] : [];
    for (let k = chain.length - 1; k >= 0; k--) {
      const node = run.calls.get(chain[k]);
      if (node && !node.__lib) {
        if (node.__name) return node.__name;
        break;
      }
    }
    return `(${formatNumber(g.x, 0)}, ${formatNumber(g.y, 0)})`;
  }
  if (g) {
    // punto calculado de una figura: r1.points[2], o «punto 3 de rect()»
    const node = run.calls.get(g.loc);
    if (node && node.__name) return `${node.__name}.points[${g.i}]`;
    const fn = node && node.callee && node.callee.type === 'Identifier' ? node.callee.name : null;
    return fn ? `punto ${g.i + 1} de ${fn}()` : `(${formatNumber(g.x, 0)}, ${formatNumber(g.y, 0)})`;
  }
  const v = run.sketch?.vars.find((x) => x.key === key);
  if (!v) return '?';
  const node = run.calls.get(v.id);
  if (node && node.__name) return node.__name;
  return `(${formatNumber(v.x, 0)}, ${formatNumber(v.y, 0)})`;
}

function refLabel(run, r) {
  if (r.type === 'p') return pointName(run, r.key);
  if (r.type === 'l') return `${pointName(run, r.a)}–${pointName(run, r.b)}`;
  if (r.type === 'c') return `circunferencia de ${pointName(run, r.c)}`;
  return '?';
}


/**
 * Las restricciones de la ejecución: [{ key, index, kind, label, icon, text
 * (valor), names, line, ok, residual, value, valueEdit(v) | null, reason,
 * driven (cota de referencia), drivenEdit() | null (pasa de cota que manda a
 * cota de referencia y al revés), print (cota imprimible), printEdit(on) | null
 * (pone o quita { print: true }), blocked (un punto calculado: el motor no la
 * usa), fix: { label, edits() } | null (el arreglo de una que no se puede
 * cumplir: escribir el número), keys (puntos que usa), ops, ids (objetos de
 * la escena: los puntos), targets (lo que relaciona, en orden: [{ label, ids }],
 * p. ej. { label: 'a–b', ids: [los dos puntos] }) }].
 */
export function constraintList(run) {
  const sk = run.sketch;
  if (!sk) return [];
  const pts = sketchPoints(run);
  const sites = new Map();
  for (const c of sk.constraints) sites.set(c.id, (sites.get(c.id) || 0) + 1);
  return sk.constraints.map((c, index) => {
    const node = run.calls.get(c.id);
    const keys = refKeys(c);
    const ids = [...new Set(keys.map((k) => pts.get(k)?.item?.id).filter(Boolean))];
    let valueEdit = null;
    let reason = null;
    let drivenEdit = null;
    let printEdit = null;
    let value = c.value;
    const kind = CONSTRAINT_KINDS[c.kind];
    const argNode = !c.driven && kind?.valueArg != null && node ? node.arguments[kind.valueArg] : null;
    if (c.driven) {
      value = kindMeasure(c, (k) => {
        const v = pts.get(k)?.v;
        return v ? [v.x, v.y] : null;
      });
      reason = 'Cota de referencia: solo mide (el dibujo ya está definido por otras restricciones)';
    }
    let fix = null;
    if (c.blocked?.missing) ({ reason, fix } = { reason: c.blocked.reason, fix: null });
    else if (!c.ok && !reason) {
      const m = withoutDerivatives(run, keys) || calculatedMeasure(run, keys) || fixedCalculated(run, keys);
      if (m) ({ reason, fix } = m);
    }
    if (kind?.measureFn && node && node.callee.type === 'Identifier' && sites.get(c.id) === 1) {
      const args = node.arguments;
      drivenEdit = c.driven
        ? () => (value == null ? [] : [{ start: node.callee.start, end: node.callee.end, text: kind.fn }, { start: args[1].end, end: args[1].end, text: `, ${formatNumber(Math.round(value * 100) / 100)}` }])
        : () => [{ start: node.callee.start, end: node.callee.end, text: kind.measureFn }, { start: args[1].end, end: args[2].end, text: '' }]; // solo el valor: las opciones se quedan
      printEdit = (on) => printOptionEdits(node, c.driven ? 2 : 3, on, run.code);
    }
    if (argNode) {
      const lit = numericLiteral(argNode);
      if (sites.get(c.id) > 1) reason = 'Se repite en un bucle o una función: cámbialo en el código';
      else if (lit == null) reason = `El valor se calcula en la línea ${lineOf(node)}: cámbialo en el editor`;
      else valueEdit = (v) => [{ start: argNode.start, end: argNode.end, text: formatNumber(v < 0 ? v : lit < 0 ? -v : v) }];
    }
    let text = value == null ? '' : c.kind === 'angle' ? `${formatNumber(Math.abs(value), c.driven ? 1 : 2)}°` : c.kind === 'distance' ? formatNumber(value, c.driven ? 1 : 2) : '';
    if (c.driven && text) text = `(${text})`;
    return {
      key: constraintKey(c),
      index,
      kind: c.kind,
      label: (kind?.label || c.kind) + (c.driven ? ' (referencia)' : ''),
      icon: kind?.icon || 'constrain',
      text,
      names: c.refs.map((r) => refLabel(run, r)).join(' · '),
      line: node ? lineOf(node) : null,
      ok: c.ok,
      residual: c.residual,
      value: value == null ? null : Math.abs(value),
      signed: value,
      valueEdit,
      reason,
      driven: !!c.driven,
      drivenEdit,
      print: !!c.print,
      printEdit,
      blocked: !!c.blocked,
      missing: !!c.blocked?.missing,
      fix,
      keys,
      ids,
      targets: c.refs.map((r) => ({
        label: refLabel(run, r),
        ids: [...new Set((r.type === 'p' ? [r.key] : r.type === 'l' ? [r.a, r.b] : [r.c]).map((k) => pts.get(k)?.item?.id).filter(Boolean))],
      })),
      raw: c,
    };
  });
}

/**
 * Pone o quita { print: true } en la llamada de una cota (idx: dónde van sus
 * opciones). Un objeto de opciones que no es un literal no se toca.
 */
function printOptionEdits(node, idx, on, code) {
  const args = node.arguments;
  const obj = args[idx];
  if (!obj) {
    if (!on) return [];
    return [{ start: args[args.length - 1].end, end: args[args.length - 1].end, text: ', { print: true }' }];
  }
  if (obj.type !== 'ObjectExpression') throw new EditNotPossible(`Las opciones de la línea ${lineOf(node)} se calculan: cámbialas en el código`);
  const prop = obj.properties.find((p) => p.type === 'Property' && (p.key.name === 'print' || p.key.value === 'print'));
  if (on) {
    if (prop) return [{ start: prop.value.start, end: prop.value.end, text: 'true' }];
    const last = obj.properties[obj.properties.length - 1];
    return last ? [{ start: last.end, end: last.end, text: ', print: true' }] : [{ start: obj.start, end: obj.end, text: '{ print: true }' }];
  }
  if (!prop) return [];
  // era la única opción: fuera el objeto entero (con su coma)
  if (obj.properties.length === 1) return [{ start: args[idx - 1].end, end: obj.end, text: '' }];
  const i = obj.properties.indexOf(prop);
  const next = obj.properties[i + 1];
  const prev = obj.properties[i - 1];
  return [next ? { start: prop.start, end: next.start, text: '' } : { start: prev.end, end: prop.end, text: '' }];
}

/**
 * Dónde dibujar la cota de un ángulo, como en un plano. El vértice es el cruce
 * de las dos rectas, y **el orden de los puntos decide el sector**: el arco va
 * del rayo A→B al rayo C→P, los dos saliendo del cruce. En el cruce de dos
 * rectas hay cuatro sectores (dos y dos miden lo mismo); cada uno es un orden
 * de los puntos de cada lado, y el número de la cota es siempre el del sector
 * que se dibuja (el ángulo de A→B a C→P). Para cambiarla de sector se
 * reescribe el orden (angleSideEdits).
 *
 * Si el cruce cae lejos (casi paralelas), la cota se pone en C. `ext`:
 * prolongaciones a trazos (de un lado que no llega al cruce, y del rayo que no
 * pasa por su lado). `sector`: { c, u, v }, el cruce y los dos rayos
 * (unitarios), para elegir otro sector desde el visor; null si no hay cruce.
 */
export function angleGeometry(A, B, C, P, deg) {
  const u = { x: B.x - A.x, y: B.y - A.y };
  const v = { x: P.x - C.x, y: P.y - C.y };
  const lu = Math.hypot(u.x, u.y) || 1;
  const lv = Math.hypot(v.x, v.y) || 1;
  const cross = u.x * v.y - u.y * v.x;
  const size = Math.max(lu, lv);
  const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  let X = null;
  if (Math.abs(cross) / (lu * lv) > 0.05) {
    const s = ((C.x - A.x) * v.y - (C.y - A.y) * v.x) / cross; // X = A + s·u
    X = { x: A.x + s * u.x, y: A.y + s * u.y };
    const far = (m) => Math.hypot(m.x - X.x, m.y - X.y);
    if (far(mid(A, B)) > 2 * size || far(mid(C, P)) > 2 * size) X = null;
  }
  const a0u = Math.atan2(u.y, u.x);
  if (!X) {
    const a1 = a0u + (deg * Math.PI) / 180;
    return { c: C, a0: a0u, a1, len: lv, ext: [{ a: C, b: { x: C.x + Math.cos(a0u) * lv * 0.5, y: C.y + Math.sin(a0u) * lv * 0.5 } }], sector: null };
  }
  // los dos rayos, en el sentido en que están escritos los lados
  const r1 = { x: u.x / lu, y: u.y / lu };
  const r2 = { x: v.x / lv, y: v.y / lv };
  const reach = Math.min(Math.hypot(mid(A, B).x - X.x, mid(A, B).y - X.y), Math.hypot(mid(C, P).x - X.x, mid(C, P).y - X.y));
  const len = Math.max(reach, size * 0.15);
  const ext = [];
  for (const [p, q, r] of [
    [A, B, r1],
    [C, P, r2],
  ]) {
    // el lado que no llega al cruce, prolongado hasta él
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const t = ((X.x - p.x) * dx + (X.y - p.y) * dy) / (dx * dx + dy * dy || 1);
    if (t < -0.01) ext.push({ a: X, b: p });
    else if (t > 1.01) ext.push({ a: X, b: q });
    // el rayo no pasa por su lado (el lado queda al otro lado del cruce): a trazos
    const ahead = Math.max((p.x - X.x) * r.x + (p.y - X.y) * r.y, (q.x - X.x) * r.x + (q.y - X.y) * r.y);
    if (ahead < len * 0.5) ext.push({ a: X, b: { x: X.x + r.x * len * 0.9, y: X.y + r.y * len * 0.9 } });
  }
  const a0 = Math.atan2(r1.y, r1.x);
  const delta = Math.atan2(r1.x * r2.y - r1.y * r2.x, r1.x * r2.x + r1.y * r2.y);
  return { c: X, a0, a1: a0 + delta, len, ext, sector: { c: X, u: r1, v: r2 } };
}

/**
 * En qué sector del cruce cae un punto: { su, sv }, el sentido (+1 o −1) de
 * cada rayo que lo encierra (ver angleGeometry). null si no hay cruce.
 */
export function angleSectorAt(sector, p) {
  if (!sector) return null;
  const { c, u, v } = sector;
  const det = u.x * v.y - u.y * v.x;
  if (Math.abs(det) < 1e-9) return null;
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  const alpha = (dx * v.y - dy * v.x) / det;
  const beta = (u.x * dy - u.y * dx) / det;
  return { su: alpha < 0 ? -1 : 1, sv: beta < 0 ? -1 : 1 };
}

/**
 * Lleva la cota de un ángulo (keepAngle o measureAngle; c, de constraintList)
 * a otro sector: su = −1 invierte el primer lado ([a, b] → [b, a]) y sv = −1
 * el segundo. En keepAngle el número pasa a ser el del sector nuevo (θ o
 * 180° − θ), y los lados se intercambian si hace falta para que salga
 * positivo. Los lados tienen que estar escritos como [a, b].
 */
export function angleSideEdits(run, c, su, sv) {
  if (su > 0 && sv > 0) return [];
  const node = run.calls.get(c.raw.id);
  if (!node || node.type !== 'CallExpression' || node.arguments.length < 2) throw new EditNotPossible('No encuentro la cota en el código');
  if (run.sketch.constraints.filter((x) => x.id === c.raw.id).length > 1) throw new EditNotPossible('Se repite en un bucle o una función: cámbiala en el código');
  const code = run.code;
  const args = node.arguments;
  const sideText = (arg, flip) => {
    if (!flip) return code.slice(arg.start, arg.end);
    if (arg.type !== 'ArrayExpression' || arg.elements.length !== 2 || arg.elements.some((e) => !e || e.type === 'SpreadElement')) {
      throw new EditNotPossible(`Para cambiar la cota de lado, escribe ese lado como [a, b] (línea ${lineOf(node)})`);
    }
    const [e0, e1] = arg.elements;
    return code.slice(arg.start, e0.start) + code.slice(e1.start, e1.end) + code.slice(e0.end, e1.start) + code.slice(e0.start, e0.end) + code.slice(e1.end, arg.end);
  };
  let t0 = sideText(args[0], su < 0);
  let t1 = sideText(args[1], sv < 0);
  // el ángulo del sector nuevo, de -180 a 180; si sale negativo, se cambian los lados
  let v = (c.signed ?? 0) + 180 * ((su < 0 ? 1 : 0) + (sv < 0 ? 1 : 0));
  v = ((((v % 360) + 540) % 360) - 180);
  if (v < 0) {
    [t0, t1] = [t1, t0];
    v = -v;
  }
  const edits = [
    { start: args[0].start, end: args[0].end, text: t0 },
    { start: args[1].start, end: args[1].end, text: t1 },
  ];
  if (!c.driven) {
    const lit = args[2];
    if (!lit || numericLiteral(lit) == null) throw new EditNotPossible(`El ángulo se calcula en la línea ${lineOf(node)}: cámbialo en el editor`);
    edits.push({ start: lit.start, end: lit.end, text: formatNumber(v) });
  }
  return edits.filter((e) => code.slice(e.start, e.end) !== e.text);
}

/**
 * Centro de las figuras que usan alguno de estos puntos (por sus vértices, en el
 * documento): la cota de una distancia se pone del otro lado, por fuera.
 */
function shapeCenter(run, ops) {
  let sx = 0;
  let sy = 0;
  let n = 0;
  const add = (q) => {
    sx += q.x;
    sy += q.y;
    n++;
  };
  for (const item of run.scene?.items || []) {
    if (item.kind === 'point' || item.kind === 'background' || item.kind === 'text') continue;
    if (item.kind === 'guide') {
      const ps = [item.a, item.b, item.c].filter(Boolean);
      if (ps.some((p) => ops.has(p.ref))) ps.forEach((p) => add(apply(item.matrix, p)));
      continue;
    }
    const an = (item.anchors || []).filter((a) => a.role !== 'control');
    // ops: los puntos libres (por su ref) o la figura de un punto calculado (por su close)
    if (an.some((a) => ops.has(a.ref)) || (item.from && ops.has(item.from.create))) an.forEach((a) => add(apply(item.matrix, a)));
  }
  return n ? { x: sx / n, y: sy / n } : null;
}

/** Cotas de las restricciones keep…() con número (distancia, ángulo). */
export function sketchDims(run, list = constraintList(run)) {
  const pts = sketchPoints(run);
  const out = [];
  // lado de la cota respecto a a→b (+1: izquierda en pantalla), lejos de las figuras
  const sideOf = (a, b, keys) => {
    const c = shapeCenter(run, new Set(keys.map((k) => pts.get(k)?.op).filter((o) => o != null)));
    if (!c) return 1;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (b.y - a.y) / len;
    const ny = -(b.x - a.x) / len;
    const dot = (c.x - (a.x + b.x) / 2) * nx + (c.y - (a.y + b.y) / 2) * ny;
    return dot > 1e-6 * len ? -1 : 1;
  };
  for (const c of list) {
    if (c.kind !== 'distance' && c.kind !== 'angle') continue;
    const R = c.raw.refs;
    const P = (k) => pts.get(k);
    if (c.value == null) continue;
    const base = { value: c.value, text: c.text, line: c.line, editable: !!c.valueEdit, reason: c.reason, edits: c.valueEdit, bad: !c.ok, cons: c.key, driven: c.driven, print: c.print, min: c.kind === 'distance' ? 0 : undefined };
    if (c.kind === 'distance' && R[0].type === 'l') {
      // dos lados paralelos: del punto medio del segundo, en perpendicular al primero
      const [a, b, c2, d2] = [P(R[0].a), P(R[0].b), P(R[1].a), P(R[1].b)];
      if (!a || !b || !c2 || !d2) continue;
      const m = { x: (c2.x + d2.x) / 2, y: (c2.y + d2.y) / 2 };
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = ((m.x - a.x) * dx + (m.y - a.y) * dy) / (dx * dx + dy * dy || 1);
      const foot = { x: a.x + t * dx, y: a.y + t * dy };
      const ext = t < 0 ? [{ a, b: foot }] : t > 1 ? [{ a: b, b: foot }] : [];
      out.push({ kind: 'linear', a: foot, b: m, side: 0, ext, ...base });
    } else if (c.kind === 'distance' && R[1].type === 'p') {
      const a = P(R[0].key);
      const b = P(R[1].key);
      if (a && b) out.push({ kind: 'linear', a, b, side: sideOf(a, b, [R[0].key, R[1].key]), ...base });
    } else if (c.kind === 'distance' && R[1].type === 'l') {
      const p = P(R[0].key);
      const a = P(R[1].a);
      const b = P(R[1].b);
      if (!p || !a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
      const foot = { x: a.x + t * dx, y: a.y + t * dy };
      // sobre la perpendicular misma; si el pie cae fuera del lado, se prolonga a trazos
      const ext = t < 0 ? [{ a, b: foot }] : t > 1 ? [{ a: b, b: foot }] : [];
      out.push({ kind: 'linear', a: foot, b: p, side: 0, ext, ...base });
    } else if (c.kind === 'angle') {
      const [A, B, C, D] = [P(R[0].a), P(R[0].b), P(R[1].a), P(R[1].b)];
      if (!A || !B || !C || !D) continue;
      // sideEdits: llevarla a otro sector (arrastrando su número en el visor)
      out.push({ kind: 'angle', ...angleGeometry(A, B, C, D, c.signed), ...base, sideEdits: (su, sv) => angleSideEdits(run, c, su, sv) });
    }
  }
  return out;
}


/**
 * Las restricciones sobre el dibujo, para el visor (coordenadas del documento):
 *   marks: una marca con el icono de cada restricción sin cota (horizontal,
 *     paralela, coincidente…; las de distancia y ángulo ya tienen su cota):
 *     [{ cons, icon, label, line, bad, at, n }], con `n` la dirección (unitaria)
 *     hacia la que se separa del dibujo. Las de dos lados llevan una en cada uno.
 *   refs: Map(cons -> { segs: [{ a, b }], pts: [p], circles: [{ c, r }] }), lo
 *     que relaciona cada restricción (se resalta al elegirla).
 */
export function constraintMarks(run, list = constraintList(run)) {
  const pts = sketchPoints(run);
  const marks = [];
  const refs = new Map();
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const normal = (a, b) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.y - a.y) / len, y: -(b.x - a.x) / len };
  };
  const DIAG = { x: Math.SQRT1_2, y: -Math.SQRT1_2 }; // junto a un punto: arriba a la derecha
  for (const c of list) {
    const g = { segs: [], pts: [], circles: [] };
    for (const r of c.raw.refs) {
      const P = (k) => pts.get(k);
      if (r.type === 'p' && P(r.key)) g.pts.push(P(r.key));
      else if (r.type === 'l' && P(r.a) && P(r.b)) g.segs.push({ a: P(r.a), b: P(r.b) });
      else if (r.type === 'c' && P(r.c)) g.circles.push({ c: P(r.c), r: r.r });
    }
    refs.set(c.key, g);
    if (c.kind === 'distance' || c.kind === 'angle') continue;
    const base = { cons: c.key, icon: c.icon, label: c.label, line: c.line, bad: !c.ok };
    if (c.kind === 'tangent' && g.circles.length) {
      // en el punto de contacto, hacia fuera de la circunferencia
      const k = g.circles[g.circles.length - 1];
      const r = Math.abs(k.r) * (k.c.item ? Math.hypot(k.c.item.matrix[0], k.c.item.matrix[1]) : 1);
      let at;
      let n;
      if (g.segs.length) {
        const { a, b } = g.segs[0];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = ((k.c.x - a.x) * dx + (k.c.y - a.y) * dy) / (dx * dx + dy * dy || 1);
        at = { x: a.x + t * dx, y: a.y + t * dy };
      } else {
        const o = g.circles[0].c;
        const d = Math.hypot(k.c.x - o.x, k.c.y - o.y) || 1;
        at = { x: k.c.x + ((o.x - k.c.x) / d) * r, y: k.c.y + ((o.y - k.c.y) / d) * r };
      }
      const d = Math.hypot(at.x - k.c.x, at.y - k.c.y) || 1;
      n = { x: (at.x - k.c.x) / d, y: (at.y - k.c.y) / d };
      marks.push({ ...base, at, n });
    } else if (c.kind === 'concentric' && g.circles.length) marks.push({ ...base, at: g.circles[0].c, n: DIAG });
    else if (c.kind === 'midpoint' && g.pts.length && g.segs.length) marks.push({ ...base, at: g.pts[0], n: normal(g.segs[0].a, g.segs[0].b) });
    else if (c.kind === 'symmetric' && g.pts.length === 2 && g.segs.length) {
      // una en cada punto, por fuera del eje
      for (const p of g.pts) {
        const { a, b } = g.segs[0];
        const nn = normal(a, b);
        const sd = (p.x - a.x) * nn.x + (p.y - a.y) * nn.y >= 0 ? 1 : -1;
        marks.push({ ...base, at: p, n: { x: nn.x * sd, y: nn.y * sd } });
      }
    } else if (g.segs.length && !g.pts.length) for (const s of g.segs) marks.push({ ...base, at: mid(s.a, s.b), n: normal(s.a, s.b) });
    else if (g.pts.length === 2 && (c.kind === 'horizontal' || c.kind === 'vertical')) marks.push({ ...base, at: mid(g.pts[0], g.pts[1]), n: normal(g.pts[0], g.pts[1]) });
    else if (g.pts.length) marks.push({ ...base, at: g.pts[0], n: DIAG });
  }
  return { marks, refs };
}

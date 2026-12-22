// Parámetros geométricos de un objeto para el panel de detalles.
//
// Cada fila dice qué valor tiene, de qué parte del código sale y si se puede
// cambiar escribiendo un número (lo mismo que permite arrastrar en el visor).
// Lo que no se puede cambiar lleva el motivo: se calcula, viene de un bucle,
// de la biblioteca, de un parámetro de función…

import { HANDLE_SPECS, handleTargets, anchorTarget, itemHandles, asPoint } from './handles.js';
import { EditNotPossible, formatNumber, lineOf, resolveNumberArg, numericLiteral, isFixedPoint } from './edits.js';
import { contentBounds } from './scene.js';
import { angleGeometry, sketchDims } from './sketch.js';

/**
 * @typedef {{ name: string, v: number, editable: boolean, reason?: string }} Field
 * @typedef {{ key: string, label: string, fields: Field[], note?: string, ref?: number|null, edits?: (vals: number[]) => object[] }} Row
 *   ref: en una fila de un punto, la acción point() de la que sale (null: escrito o calculado)
 * @returns {{ type: string, fn: string|null, rows: Row[], measures: Row[], info: Row[] }}
 *   type: 'point' | 'line' | 'polyline' | 'polygon' | 'circle' | 'ellipse' | 'rect' | 'shape' | 'text' | 'guide'
 *   rows: parámetros del código; measures: medidas de la forma (algunas
 *   editables: la longitud de una línea mueve su extremo b); info: datos
 *   calculados (solo lectura)
 */
export function geometryParams(item, run) {
  const rows = [];
  const cs = item.handleCall != null && run.scene.hcalls ? run.scene.hcalls[item.handleCall] : null;
  const spec = cs && HANDLE_SPECS[cs.fn];
  if (spec) rows.push(...specRows(item, cs, spec, run), ...extraArgRows(cs, spec, run));
  else if (item.kind === 'point') rows.push(pointRow('pos', 'Posición', item.anchors[0], { x: item.x, y: item.y }, run));
  else if (item.kind === 'path') {
    let n = 0;
    let c = 0;
    for (const a of item.anchors) {
      const label = a.role === 'control' ? `control ${++c}` : `vértice ${++n}`;
      rows.push(pointRow(`a${n}.${c}`, label, a, a, run));
    }
  }
  if (cs && cs.fn === 'pointOn') constraintRows(rows, cs, run);
  // las filas de los puntos deslizantes van seguidas de sus valores
  for (let k = rows.length - 1; k >= 0; k--) if (rows[k].extra && rows[k].extra.length) rows.splice(k + 1, 0, ...rows[k].extra);
  if (item.kind === 'point' && item.anchors[0]?.ref != null) {
    const call = run.calls.get(run.trace[item.anchors[0].ref]?.loc);
    if (isFixedPoint(call)) for (const r of rows) for (const f of r.fields) Object.assign(f, { editable: false, reason: `Punto fijo (point(…, { fixed: true }), línea ${lineOf(call)}): quítale «Fijo» para moverlo` });
  }
  const type = shapeType(item, cs);
  return { type, fn: cs ? cs.fn : null, rows, measures: measureRows(type, item, rows, run), info: infoRows(item, run) };
}

function shapeType(item, cs) {
  const fn = cs && cs.fn;
  if (item.kind === 'guide') return 'guide';
  if (item.kind === 'point') return 'point';
  if (item.kind === 'text') return 'text';
  if (fn === 'line') return 'line';
  if (fn === 'circle') return 'circle';
  if (fn === 'ellipse') return 'ellipse';
  if (fn === 'rect' || fn === 'roundRect') return 'rect';
  if (fn === 'polyline') return 'polyline';
  if (fn === 'polygon' || fn === 'regularPolygon' || fn === 'star' || item.op === 'shape') return 'polygon';
  if (fn) return 'shape';
  if (item.kind !== 'path') return 'shape';
  const n = item.anchors.filter((a) => a.role !== 'control').length;
  if (item.closed) return 'polygon';
  return n === 2 && item.anchors.length === 2 ? 'line' : 'polyline';
}

/** Vértices de cada contorno (un 'M' empieza uno), sin repetir el de cierre. */
function contoursOf(item) {
  const out = [];
  for (const sg of item.segs || []) {
    if (sg.type === 'M') out.push([sg.p]);
    else if (sg.p && out.length) out[out.length - 1].push(sg.p);
  }
  if (item.closed) for (const c of out) if (c.length > 2 && Math.abs(c[0].x - c[c.length - 1].x) < 1e-9 && Math.abs(c[0].y - c[c.length - 1].y) < 1e-9) c.pop();
  return out;
}

/** Vértices de la forma (sin puntos de control), en coordenadas locales. */
function vertices(item) {
  return (item.segs || []).filter((sg) => sg.p).map((sg) => sg.p);
}

const R2 = (v) => Math.round(v * 100) / 100;

function measureRows(type, item, rows, run) {
  const out = [];
  // derived: un valor que nunca se edita (área, perímetro…); los demás podrían editarse si el código lo permite
  const ro = (key, label, v, reason) => ({ key, label, derived: true, fields: [{ name: label, v: R2(v), editable: false, reason }] });
  if (type === 'line') {
    const [ra, rb] = rows;
    if (!ra || !rb || ra.fields.length !== 2 || rb.fields.length !== 2) return out;
    const a = { x: ra.fields[0].v, y: ra.fields[1].v };
    const b = { x: rb.fields[0].v, y: rb.fields[1].v };
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    const free = rb.edits && rb.fields.every((f) => f.editable);
    const reason = free ? null : `Se calculan a partir de los extremos: para cambiarlas aquí, ${rb.label} debe tener x e y escritas como números`;
    const moveB = (l, deg) => {
      const t = (deg * Math.PI) / 180;
      return rb.edits([a.x + l * Math.cos(t), a.y + l * Math.sin(t)]);
    };
    out.push({ key: 'm.len', label: 'longitud', fields: [{ name: 'longitud', v: R2(len), editable: free, reason, min: 0 }], edits: free ? ([l]) => moveB(l, ang) : null });
    out.push({ key: 'm.ang', label: 'ángulo', fields: [{ name: 'ángulo', v: R2(ang), editable: free, reason, unit: '°' }], edits: free ? ([d]) => moveB(len, d) : null });
    return out;
  }
  const calc = 'Se calcula a partir de la geometría';
  if (type === 'text') {
    const sizeWhy =
      item.size !== item.requested
        ? `fit: '${item.fit}' lo ha cambiado desde ${R2(item.requested)} para que quepa (mínimo ${R2(item.minSize)}). El tamaño pedido se escribe en size`
        : item.fit === 'none'
          ? 'Se escribe en el código: opción size de la llamada o font({ size })'
          : `Es el tamaño pedido: con fit: '${item.fit}' no ha hecho falta cambiarlo`;
    out.push(ro('m.size', 'tamaño', item.size, sizeWhy));
    out.push(ro('m.lines', 'líneas', item.lines.length, 'Resultado de repartir el texto en el ancho de la caja'));
    const b = item.bounds;
    out.push({
      key: 'm.used',
      label: 'ocupa',
      derived: true,
      fields: [
        { name: 'ancho', v: R2(b.w), editable: false, reason: 'Lo que ocupan las líneas de texto' },
        { name: 'alto', v: R2(b.h), editable: false, reason: 'Lo que ocupan las líneas de texto' },
      ],
    });
    return out;
  }
  if (type === 'circle') {
    const r = rows.find((x) => x.label === 'r');
    if (!r) return out;
    const v = r.fields[0].v;
    out.push({
      key: 'm.diam',
      label: 'diámetro',
      fields: [{ name: 'diámetro', v: R2(2 * v), editable: !!r.edits, reason: r.edits ? null : r.fields[0].reason, min: 0 }],
      edits: r.edits ? ([d]) => r.edits([d / 2]) : null,
    });
    out.push(ro('m.per', 'perímetro', 2 * Math.PI * v, calc));
    out.push(ro('m.area', 'área', Math.PI * v * v, calc));
    return out;
  }
  if (type === 'polyline' || type === 'polygon' || type === 'rect') {
    const vs = vertices(item);
    if (vs.length < 2) return out;
    const curved = (item.segs || []).some((sg) => sg.type === 'C');
    const closed = type !== 'polyline';
    let per = 0;
    let area = 0;
    // contorno a contorno (un agujero va en sentido contrario y resta área)
    const cs = contoursOf(item);
    for (const c of cs) {
      for (let k = 0; k < c.length; k++) {
        const p = c[k];
        const q = c[(k + 1) % c.length];
        if (k < c.length - 1 || closed) per += Math.hypot(q.x - p.x, q.y - p.y);
        area += p.x * q.y - q.x * p.y;
      }
    }
    if (cs.length > 1) out.push(ro('m.contours', 'contornos', cs.length, 'Líneas cerradas que forman su borde: piezas separadas o agujeros'));
    const why = curved ? `${calc} (aproximado: no tiene en cuenta las curvas)` : calc;
    if (type !== 'rect') out.push(ro('m.n', 'vértices', vs.length, 'Cuántos puntos tiene: añade o quita puntos en el código'));
    out.push(ro('m.per', closed ? 'perímetro' : 'longitud', per, why));
    if (closed) out.push(ro('m.area', 'área', Math.abs(area) / 2, why));
  }
  return out;
}

// Puntos restringidos: pointOn(construcción, t). El número de la restricción
// (distancia, ángulo) se edita aquí; t es lo que queda libre (arrastrando).
const CONSTRAINT_ARGS = {
  circle: { idx: 1, label: 'distancia', t: 'ángulo' },
  circleThrough: { t: 'ángulo' },
  offset: { idx: 1, label: 'distancia', t: 'posición' },
  angledLine: { idx: 2, label: 'ángulo', t: 'longitud' },
  parallel: { t: 'longitud' },
  perpendicular: { t: 'longitud' },
};
function constraintRows(rows, cs, run) {
  const call = run.calls.get(cs.id);
  const inner = call && call.arguments[0];
  const spec = inner && inner.type === 'CallExpression' && inner.callee.type === 'Identifier' ? CONSTRAINT_ARGS[inner.callee.name] : null;
  if (!spec) return;
  const tRow = rows.find((r) => r.label === 't');
  if (tRow) {
    tRow.label = spec.t;
    tRow.fields.forEach((f) => (f.name = spec.t));
  }
  if (spec.idx == null) return;
  const node = inner.arguments[spec.idx];
  const v = numericLiteral(node);
  const reason = v == null ? `Se calcula en la línea ${lineOf(inner)}: solo se cambia escribiendo en el editor` : null;
  rows.unshift({
    key: 'c.' + inner.callee.name,
    label: spec.label,
    fields: [{ name: spec.label, v: v ?? 0, editable: v != null, reason, min: spec.label === 'distancia' && inner.callee.name === 'circle' ? 0 : undefined }],
    edits: v != null ? (vals) => literalEdits([node], vals, run) : null,
  });
}

/** Argumentos numéricos de la llamada que no tienen tirador (lados, puntas…). */
function extraArgRows(call, spec, run) {
  const used = new Set(spec.handles.flatMap((h) => h.idx));
  const out = [];
  spec.params.forEach((name, k) => {
    if (used.has(k) || typeof call.args[k] !== 'number') return;
    let node = null;
    let reason = null;
    try {
      node = resolveNumberArg(call.id, call.stack, k, run, `${name} (${call.fn})`);
    } catch (e) {
      reason = why(e);
    }
    const int = Number.isInteger(call.args[k]);
    const min = { lados: 3, puntas: 2 }[name];
    out.push({
      key: `arg${k}`,
      label: name,
      fields: [{ name, v: call.args[k], editable: !!node, reason, step: int ? 1 : undefined, min }],
      edits: node ? (vals) => literalEdits([node], vals, run) : null,
    });
  });
  return out;
}

const why = (e) => {
  if (e instanceof EditNotPossible) return e.message.replace(/no se puede (cambiar|mover) arrastrando$/, 'solo se cambia escribiendo en el editor');
  throw e;
};

/** Fila x, y de un punto (vértice o punto suelto). */
function pointRow(key, label, anchor, p, run) {
  return { ...pointRow_(key, label, anchor, p, run), ref: anchor.ref ?? null };
}
function pointRow_(key, label, anchor, p, run) {
  try {
    const t = anchorTarget(anchor, run);
    if (t.driven) return driven(key, label, p, t.driven, run);
    return pointFields(key, label, p, t.point, run);
  } catch (e) {
    const reason = why(e);
    return { key, label, fields: xy(p, false, reason) };
  }
}

function xy(p, editable, reason) {
  return [
    { name: 'x', v: p.x, editable, reason },
    { name: 'y', v: p.y, editable, reason },
  ];
}

function pointFields(key, label, p, target, run) {
  const calc = (n) => `${n} se calcula en el código (línea ${lineOf(target.node)}): solo se cambia escribiendo en el editor`;
  return {
    key,
    label,
    fields: [
      { name: 'x', v: p.x, editable: !!target.xNode, reason: target.xNode ? null : calc('x') },
      { name: 'y', v: p.y, editable: !!target.yNode, reason: target.yNode ? null : calc('y') },
    ],
    edits: ([x, y]) => literalEdits([target.xNode, target.yNode], [x, y], run),
  };
}

function driven(key, label, p, d, run) {
  // el punto lo coloca pointOn(): sus valores (t, distancia, ángulo…) se editan desde aquí
  let extra = [];
  try {
    if (d.item.kind === 'point') {
      extra = geometryParams(d.item, run).rows.map((r) => ({ ...r, key: `${key}>${r.key}`, label: `${label} · ${r.label}` }));
    }
  } catch (e) {
    if (!(e instanceof EditNotPossible)) throw e;
  }
  return {
    key,
    label,
    fields: xy(p, false, `Punto deslizante: lo coloca ${d.item.kind === 'point' ? 'pointOn' : 'su construcción'}(). Cambia sus valores debajo o arrástralo en el visor`),
    extra,
  };
}

/** Escribe valores en nodos literales (los null se saltan). */
function literalEdits(nodes, vals, run) {
  const out = [];
  nodes.forEach((node, k) => {
    if (!node || !Number.isFinite(vals[k])) return;
    const text = formatNumber(vals[k], 2);
    if (run.code.slice(node.start, node.end) !== text) out.push({ start: node.start, end: node.end, text });
  });
  return out;
}

/** Filas de una función de la biblioteca con tiradores declarados (@handle). */
function specRows(item, call, spec, run) {
  const rows = [];
  const keys = new Set(itemHandles(item, run.scene).map((h) => h.key));
  spec.handles.forEach((h, i) => {
    const arg = call.args[h.idx[0]];
    if (h.kind === 'points') {
      if (!Array.isArray(arg)) return;
      arg.forEach((v, j) => {
        const p = asPoint(v);
        if (p) rows.push(handlePointRow(item, `h${i}.${j}`, `${h.params[0].replace(/s$/, '')} ${j + 1}`, p, run));
      });
      return;
    }
    if (h.kind === 'point') {
      const p = asPoint(arg);
      if (p) rows.push(handlePointRow(item, `h${i}`, h.params[0], p, run));
      return;
    }
    // valores numéricos: radio, ancho, alto, tamaño, t…
    const vals = h.idx.map((k) => call.args[k]);
    if (!vals.every((v) => typeof v === 'number')) return;
    const key = `h${i}`;
    let t = null;
    let reason = null;
    try {
      if (!keys.has(key)) throw new EditNotPossible('Este valor no está disponible');
      t = handleTargets(item, key, run);
    } catch (e) {
      reason = why(e);
    }
    rows.push({
      key,
      label: h.kind === 'size' ? 'tamaño' : h.params[0],
      fields: h.params.map((name, n) => ({ name, v: vals[n], editable: !!t, reason })),
      edits: t ? (nv) => literalEdits(t.nums, nv, run) : null,
    });
  });
  return rows;
}

function handlePointRow(item, key, label, p, run) {
  return { ...handlePointRow_(item, key, label, p, run), ref: p.ref ?? null };
}
function handlePointRow_(item, key, label, p, run) {
  try {
    const t = handleTargets(item, key, run);
    if (t.driven) return driven(key, label, p, t.driven, run);
    return pointFields(key, label, p, t.point, run);
  } catch (e) {
    return { key, label, fields: xy(p, false, why(e)) };
  }
}

/** Datos que se calculan: caja que ocupa, transformaciones. Nunca editables. */
function infoRows(item, run) {
  const out = [];
  const L = (i) => run.calls.get(run.trace[i]?.loc)?.loc.start.line;
  if (item.kind !== 'background' && item.kind !== 'guide') {
    const b = contentBounds([item]);
    if (b && item.kind !== 'point') {
      const reason = 'Se calcula a partir de la geometría y del grosor de línea: cambia los parámetros de arriba';
      out.push({
        key: 'bounds',
        label: 'Caja',
        fields: [
          { name: 'x', v: b.x, editable: false, reason },
          { name: 'y', v: b.y, editable: false, reason },
          { name: 'ancho', v: b.w, editable: false, reason },
          { name: 'alto', v: b.h, editable: false, reason },
        ],
      });
    }
  }
  const tr = (item.from && item.from.transform) || [];
  if (tr.length) {
    const parts = tr.map((i) => {
      const e = run.trace[i];
      const d = e.data;
      const args = e.op === 'rotate' ? fmt(d.deg) : `${fmt(d.x)}, ${fmt(d.y)}`; // translate, scale
      return { text: `${e.op}(${args})`, line: L(i) };
    });
    out.push({
      key: 'transform',
      label: 'Movido por',
      transform: parts,
      fields: [],
      reason: 'Las coordenadas de arriba son locales: el objeto se dibuja movido por estas transformaciones. Cámbialas en el código',
    });
  }
  return out;
}

const fmt = (v) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : '?');

// ---- cotas ----------------------------------------------------------------------
// Las restricciones con número (distancia, ángulo) se dibujan en el visor como
// cotas al estilo CAD; su valor se cambia ahí mismo o en el código.

const keepSign = (orig, v) => (v < 0 ? v : orig < 0 ? -v : v);

/** Punto de pointOn(e, t) con los valores de la ejecución. */
function pointOnValue(e, t) {
  if (e.kind === 'circle') {
    const a = (t * Math.PI) / 180;
    return { x: e.c.x + e.r * Math.cos(a), y: e.c.y + e.r * Math.sin(a) };
  }
  const dx = e.b.x - e.a.x;
  const dy = e.b.y - e.a.y;
  const n = Math.hypot(dx, dy) || 1;
  return { x: e.a.x + (t * dx) / n, y: e.a.y + (t * dy) / n };
}

/**
 * Cotas de las restricciones escritas en el código, fuera de bucles y
 * funciones: primero las keep…() del motor y luego las construcciones
 * pointOn(circle…), pointOn(offset…) y pointOn(angledLine…).
 * Cada una: { kind: 'linear', a, b } o { kind: 'angle', ...angleGeometry },
 * más value, text, line, editable, reason?, edits(v) | null y min?.
 */
export function constraintDims(run) {
  // primero las del motor (keep…()); luego las construcciones pointOn(…) escritas a mano
  const out = run.sketch ? sketchDims(run) : [];
  const hcalls = run.scene && run.scene.hcalls;
  if (!hcalls || !hcalls.length) return out;
  const count = new Map();
  for (const h of hcalls) count.set(h.id, (count.get(h.id) || 0) + 1);
  for (const h of hcalls) {
    if (h.fn !== 'pointOn' || h.stack.length || count.get(h.id) !== 1) continue;
    const call = run.calls.get(h.id);
    const inner = call && call.arguments[0];
    if (!inner || inner.type !== 'CallExpression' || inner.callee.type !== 'Identifier') continue;
    const fn = inner.callee.name;
    const e = h.args[0];
    const t = h.args[1];
    if (!e || typeof t !== 'number' || !CONSTRAINT_ARGS[fn] || CONSTRAINT_ARGS[fn].idx == null) continue;
    const node = inner.arguments[CONSTRAINT_ARGS[fn].idx];
    const lit = numericLiteral(node);
    const line = lineOf(inner);
    const reason = lit == null ? `El valor se calcula en la línea ${line}: cámbialo en el editor` : null;
    const edits = lit == null ? null : (v) => literalEdits([node], [keepSign(lit, v)], run);
    const P = pointOnValue(e, t);
    if (fn === 'circle' && e.kind === 'circle' && e.c) {
      out.push({ kind: 'linear', a: { x: e.c.x, y: e.c.y }, b: P, value: Math.abs(e.r), text: formatNumber(Math.abs(e.r)), line, editable: !!edits, reason, edits, min: 0 });
    } else if (fn === 'offset' && e.a && e.b) {
      if (lit == null) continue; // sin el número no se sabe dónde está la recta de referencia
      const dx = e.b.x - e.a.x;
      const dy = e.b.y - e.a.y;
      const n = Math.hypot(dx, dy) || 1;
      const F = { x: P.x - (dy / n) * lit, y: P.y + (dx / n) * lit };
      out.push({ kind: 'linear', a: F, b: P, value: Math.abs(lit), text: formatNumber(Math.abs(lit)), line, editable: true, reason, edits, min: 0 });
    } else if (fn === 'angledLine' && e.a && e.b) {
      const al = hcalls.find((x) => x.fn === 'angledLine' && run.calls.get(x.id) === inner);
      const ref = al && al.args[0];
      const deg = al && al.args[2];
      if (!ref || !ref.a || !ref.b || typeof deg !== 'number') continue;
      const c = { x: e.a.x, y: e.a.y };
      out.push({ kind: 'angle', ...angleGeometry(ref.a, ref.b, c, P, deg), value: Math.abs(deg), text: `${formatNumber(Math.abs(deg))}°`, line, editable: !!edits, reason, edits });
    }
  }
  return out;
}

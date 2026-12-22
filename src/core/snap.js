// Imán a la geometría: los puntos del dibujo que atraen al cursor al dibujar o
// al arrastrar (vértices, centros, puntos medios de los lados y cortes entre
// lados y circunferencias), en coordenadas del documento.
//
// Cada punto dice de qué tipo es y, si es un point(…) con nombre declarado
// fuera de funciones y bucles, cómo se llama y dónde se declara: así lo que se
// dibuja encima puede usar la variable en vez de copiar los números y queda
// unido de verdad (si el punto se mueve, lo nuevo lo sigue).

import { apply } from './scene.js';
import { candidates } from './constraints.js';

export const SNAP_KINDS = {
  point: 'punto',
  vertex: 'vértice',
  center: 'centro',
  midpoint: 'punto medio',
  intersection: 'corte',
  line: 'sobre la recta',
  side: 'sobre el lado',
  circle: 'sobre la circunferencia',
};

const MAX_SEGMENTS = 400; // con más lados no se buscan cortes (sería lento)

/** Nombre utilizable de un punto: { name, at } si es una constante de nivel superior. */
function nameOf(p, run) {
  const s = p.src;
  if (!s || s.type !== 'name' || !s.decl || !s.decl.stmt) return null;
  if (!run.ast.body.includes(s.decl.stmt)) return null;
  return { name: s.name, at: s.decl.stmt.end };
}

/**
 * Puntos de atracción de una ejecución. Se calculan una vez por ejecución.
 * @returns {{ x, y, kind, itemId, name?, at? }[]}
 */
export function snapTargets(run, { guides = false } = {}) {
  const key = guides ? '__snapG' : '__snap';
  if (run[key]) return run[key];
  const out = [];
  const seen = new Map();
  const add = (q, kind, itemId, nm = null) => {
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return;
    const k = `${Math.round(q.x * 1e4)},${Math.round(q.y * 1e4)}`;
    const prev = seen.get(k);
    if (prev) {
      // el mismo sitio: gana el que tiene nombre, y el tipo más concreto
      if (!prev.name && nm?.name) Object.assign(prev, nm);
      if (prev.kind === 'vertex' && (kind === 'point' || kind === 'center')) prev.kind = kind;
      return;
    }
    const t = { x: q.x, y: q.y, kind, itemId, ...(nm || {}) };
    seen.set(k, t);
    out.push(t);
  };
  if (!run.scene) return (run[key] = out);
  const { points, edges, circles } = candidates(run, { guides });
  const centers = new Set(circles.map((c) => c.c));
  // 1. puntos con nombre o de las figuras (centros, esquinas que son tiradores…)
  // (cand: el punto, para escribirlo si se dibuja encima: r1.points[1]…)
  for (const p of points) add(p.doc, p.kind || (p.item.kind === 'point' ? 'point' : centers.has(p) ? 'center' : 'vertex'), p.item.id, { ...nameOf(p, run), cand: p });

  // 2. vértices de todos los trazos (también los de la biblioteca: esquinas de un rect, puntas de una estrella…)
  const segs = [];
  for (const item of run.scene.items) {
    if (item.kind !== 'path' || item.guide || (item.construction && !guides)) continue;
    const m = item.matrix;
    let start = null;
    let prev = null;
    for (const s of item.segs) {
      if (s.type === 'Z') {
        if (prev && start && (prev.x !== start.x || prev.y !== start.y)) segs.push({ a: prev, b: start, itemId: item.id, shape: 'segment' });
        prev = start;
        continue;
      }
      const q = apply(m, s.p);
      add(q, 'vertex', item.id);
      if (s.type === 'M') start = q;
      else if (s.type === 'L' && prev) segs.push({ a: prev, b: q, itemId: item.id, shape: 'segment' });
      prev = q;
    }
  }
  // lados de la geometría de construcción (segmentos, rectas, semirrectas)
  if (guides) for (const e of edges) if (e.item.kind === 'guide') segs.push({ a: e.a.doc, b: e.b.doc, itemId: e.item.id, shape: e.shape });

  // 3. puntos medios de los segmentos; entre dos puntos con nombre, como midpoint(a, b)
  for (const e of edges) {
    if (e.shape !== 'segment') continue;
    const na = nameOf(e.a, run);
    const nb = nameOf(e.b, run);
    if (na && nb) add({ x: (e.a.doc.x + e.b.doc.x) / 2, y: (e.a.doc.y + e.b.doc.y) / 2 }, 'midpoint', e.item.id, { name: `midpoint(${na.name}, ${nb.name})`, at: Math.max(na.at, nb.at) });
  }
  for (const s of segs) if (s.shape === 'segment') add({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, 'midpoint', s.itemId);

  // 4. cortes: lado con lado y lado con circunferencia
  const circs = circles.map((c) => ({ c: c.c.doc, r: c.rDoc, itemId: c.item.id }));
  if (segs.length <= MAX_SEGMENTS) {
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const q = segSeg(segs[i], segs[j]);
        if (q) add(q, 'intersection', segs[i].itemId);
      }
      for (const c of circs) for (const q of segCircle(segs[i], c)) add(q, 'intersection', segs[i].itemId);
    }
    for (let i = 0; i < circs.length; i++) for (let j = i + 1; j < circs.length; j++) for (const q of circleCircle(circs[i], circs[j])) add(q, 'intersection', circs[i].itemId);
  }
  return (run[key] = out);
}

/**
 * Lados y circunferencias que se pueden restringir (los de la herramienta
 * Restringir), para que un punto dibujado encima quede sobre ellos:
 * { a, b, shape, edge } o { c, r, circle }, en coordenadas del documento.
 */
export function snapCurves(run, { guides = false } = {}) {
  const key = guides ? '__curvesG' : '__curves';
  if (run[key]) return run[key];
  if (!run.scene) return (run[key] = []);
  const { edges, circles } = candidates(run, { guides });
  const out = [];
  for (const e of edges) if (!e.guide) out.push({ a: e.a.doc, b: e.b.doc, shape: e.shape, edge: e, itemId: e.item.id });
  for (const c of circles) out.push({ c: c.c.doc, r: c.rDoc, circle: c, itemId: c.item.id });
  return (run[key] = out);
}

/**
 * El punto de un lado o una circunferencia más cercano a doc, a menos de
 * radius: { x, y, curve, kind: 'side' | 'circle' }, o null.
 */
export function nearestCurve(curves, doc, radius) {
  let best = null;
  let bd = radius;
  for (const cv of curves) {
    let q;
    if (cv.circle) {
      const d = Math.hypot(doc.x - cv.c.x, doc.y - cv.c.y);
      if (d < 1e-9) continue;
      q = { x: cv.c.x + ((doc.x - cv.c.x) * cv.r) / d, y: cv.c.y + ((doc.y - cv.c.y) * cv.r) / d };
    } else {
      const dx = cv.b.x - cv.a.x;
      const dy = cv.b.y - cv.a.y;
      const n2 = dx * dx + dy * dy;
      if (n2 < 1e-12) continue;
      let t = ((doc.x - cv.a.x) * dx + (doc.y - cv.a.y) * dy) / n2;
      if (cv.shape === 'segment') t = Math.max(0, Math.min(1, t));
      else if (cv.shape === 'ray') t = Math.max(0, t);
      q = { x: cv.a.x + t * dx, y: cv.a.y + t * dy };
    }
    const d = Math.hypot(doc.x - q.x, doc.y - q.y);
    if (d <= bd) {
      bd = d;
      best = { x: q.x, y: q.y, curve: cv, kind: cv.circle ? 'circle' : 'side' };
    }
  }
  return best;
}

/**
 * Lo que da el imán al dibujar: el punto de atracción t si lo hay (un vértice
 * que no se puede escribir como punto, como los de una circunferencia, vale
 * como «sobre» la curva en la que está) o el punto más cercano de un lado o
 * una circunferencia. { x, y, snap } o null.
 */
export function drawSnap(t, curves, doc, radius) {
  if (t) {
    if (t.kind === 'vertex' && !t.cand && !t.name) {
      const c = nearestCurve(curves, t, 1e-6);
      if (c) return { x: t.x, y: t.y, snap: { ...t, curve: c.curve } };
    }
    return { x: t.x, y: t.y, snap: t };
  }
  const c = nearestCurve(curves, doc, radius);
  if (!c) return null;
  const k = (v) => Math.round(v * 100) / 100;
  return { x: k(c.x), y: k(c.y), snap: { ...c, x: k(c.x), y: k(c.y) } };
}

// t dentro del tramo según el tipo: segmento [0, 1], semirrecta [0, ∞), recta todo
const within = (t, shape) => (shape === 'segment' ? t >= -1e-9 && t <= 1 + 1e-9 : shape === 'ray' ? t >= -1e-9 : true);

function segSeg(s, u) {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const ex = u.b.x - u.a.x;
  const ey = u.b.y - u.a.y;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((u.a.x - s.a.x) * ey - (u.a.y - s.a.y) * ex) / den;
  const v = ((u.a.x - s.a.x) * dy - (u.a.y - s.a.y) * dx) / den;
  if (!within(t, s.shape) || !within(v, u.shape)) return null;
  return { x: s.a.x + t * dx, y: s.a.y + t * dy };
}

function segCircle(s, c) {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const fx = s.a.x - c.c.x;
  const fy = s.a.y - c.c.y;
  const A = dx * dx + dy * dy;
  if (A < 1e-12) return [];
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - c.r * c.r;
  const D = B * B - 4 * A * C;
  if (D < 0) return [];
  const sq = Math.sqrt(D);
  return [(-B - sq) / (2 * A), (-B + sq) / (2 * A)].filter((t) => within(t, s.shape)).map((t) => ({ x: s.a.x + t * dx, y: s.a.y + t * dy }));
}

function circleCircle(a, b) {
  const dx = b.c.x - a.c.x;
  const dy = b.c.y - a.c.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-9 || d > a.r + b.r || d < Math.abs(a.r - b.r)) return [];
  const l = (a.r * a.r - b.r * b.r + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a.r * a.r - l * l));
  const mx = a.c.x + (dx * l) / d;
  const my = a.c.y + (dy * l) / d;
  return [
    { x: mx + (dy * h) / d, y: my - (dx * h) / d },
    { x: mx - (dy * h) / d, y: my + (dx * h) / d },
  ];
}

/**
 * El punto de atracción más cercano a `doc` dentro de `radius` (unidades del
 * documento), o null. Los puntos y vértices ganan a los cortes y estos a los
 * puntos medios cuando están casi a la misma distancia.
 */
export function nearestTarget(targets, doc, radius, skip = null) {
  const bias = { point: 0, vertex: 0, center: 0, intersection: 0.15, midpoint: 0.3 };
  let best = null;
  let bs = Infinity;
  for (const t of targets) {
    if (skip && skip(t)) continue;
    const d = Math.hypot(t.x - doc.x, t.y - doc.y);
    if (d > radius) continue;
    const s = d + (bias[t.kind] ?? 0) * radius;
    if (s < bs) {
      bs = s;
      best = t;
    }
  }
  return best;
}

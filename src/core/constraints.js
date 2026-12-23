// Restricciones desde el visor (fase 2 de la geometría).
//
// Una restricción no se guarda aparte: se ESCRIBE en el código como una línea
// keep…() tras los puntos que relaciona, con el valor que se mide ahora; los
// puntos siguen siendo point(x, y) libres y el motor (solver.js) los ajusta:
//
//   const a = point(100, 100);
//   const b = point(300, 120);
//   keepHorizontal(a, b);
//
// Además: «Fijar» añade { fixed: true } a point(), «Liberar» borra las keep…()
// de un punto.
//
// Limitaciones: solo se restringen puntos libres (point(x, y) con números o
// [x, y] literales, que reciben nombre: const p1 = point(x, y)) del nivel
// principal del código, no de dentro de funciones ni bucles.

import * as walk from 'acorn-walk';
import { apply } from './scene.js';
import { solveSketch, figurePointKey, numberKey } from './solver.js';
import { CONSTRAINT_KINDS, refKeys, kindMeasure } from './kinds.js';
import { itemHandles, HANDLE_SPECS } from './handles.js';
import { figureShape } from './figure.js';
import { signedDistance, lineEntity, circleEntity, curveCrossings } from './geom.js';
import { writeBackEdits } from './sketch.js';
import { EditNotPossible, numericLiteral, formatNumber, nextName, isFixedPoint, insertStatement } from './edits.js';

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);
const LINE_FNS = { line: 'segment', lineThrough: 'line', ray: 'ray' };

/**
 * Formas de crear una restricción desde la interfaz: qué hay que elegir (needs)
 * y qué tipo del motor escribe (kind, una ficha de kinds.js: de ella salen la
 * función keep…() y la etiqueta en la lista). Varias formas escriben el mismo
 * tipo con elementos distintos (Distancia: dos puntos, un punto y un lado, dos
 * lados). Fijo y Liberar no son restricciones: son acciones sobre un punto.
 */
export const CONSTRAINTS = {
  horizontal: { label: 'Horizontal', needs: 'edge', kind: 'horizontal' },
  vertical: { label: 'Vertical', needs: 'edge', kind: 'vertical' },
  parallel: { label: 'Paralela', needs: 'edge+edge', kind: 'parallel' },
  perpendicular: { label: 'Perpendicular', needs: 'edge+edge', kind: 'perpendicular' },
  onLine: { label: 'Sobre la recta', needs: 'point+edge', kind: 'onLine' },
  onCircle: { label: 'Sobre la circunferencia', needs: 'point+circle', kind: 'onCircle' },
  coincident: { label: 'Coincidentes', needs: 'point+point', kind: 'coincident' },
  alignH: { label: 'Misma altura', needs: 'point+point', kind: 'horizontal' },
  alignV: { label: 'Misma vertical', needs: 'point+point', kind: 'vertical' },
  distance: { label: 'Distancia', needs: 'point+point', kind: 'distance' },
  edgeLength: { label: 'Longitud', needs: 'edge', kind: 'distance' },
  distanceLine: { label: 'Distancia a la recta', needs: 'point+edge', kind: 'distance' },
  distanceLines: { label: 'Distancia entre lados', needs: 'edge+edge', kind: 'distance' },
  angle: { label: 'Ángulo', needs: 'edge+edge', kind: 'angle' },
  equal: { label: 'Misma longitud', needs: 'edge+edge', kind: 'equal' },
  concentric: { label: 'Concéntricas', needs: 'circle+circle', kind: 'concentric' },
  tangent: { label: 'Tangente', needs: 'edge+circle', kind: 'tangent' },
  tangentCircles: { label: 'Tangentes', needs: 'circle+circle', kind: 'tangent' },
  midpoint: { label: 'Punto medio', needs: 'point+edge', kind: 'midpoint' },
  symmetric: { label: 'Simétricos', needs: 'point+point+edge', kind: 'symmetric' },
  fixed: { label: 'Fijo', needs: 'point', action: true },
  free: { label: 'Liberar', needs: 'point', action: true },
};

/**
 * Herramientas de la barra: cada una agrupa las relaciones de CONSTRAINTS que
 * son la misma idea con elementos distintos, y decide cuál según lo que se
 * elija (Horizontal: un lado, o dos puntos a la misma altura).
 * forms: [needs, forma de CONSTRAINTS], con needs como en CONSTRAINTS (el orden
 * no importa). help: qué hay que elegir y qué pasa (botón y aviso).
 */
export const CONSTRAINT_TOOLS = {
  horizontal: { label: 'Horizontal', forms: [['edge', 'horizontal'], ['point+point', 'alignH']], help: 'elige un lado (queda horizontal) o dos puntos (quedan a la misma altura) · keepHorizontal' },
  vertical: { label: 'Vertical', forms: [['edge', 'vertical'], ['point+point', 'alignV']], help: 'elige un lado (queda vertical) o dos puntos (quedan en la misma vertical) · keepVertical' },
  coincident: {
    label: 'Coincidente',
    forms: [['point+point', 'coincident'], ['point+edge', 'onLine'], ['point+circle', 'onCircle'], ['circle+circle', 'concentric']],
    help: 'elige un punto y otro punto (coinciden), un lado (queda sobre la recta) o una circunferencia (queda sobre ella); o dos circunferencias (comparten centro) · keepCoincident, keepOnLine, keepOnCircle, keepConcentric',
  },
  midpoint: { label: 'Punto medio', forms: [['point+edge', 'midpoint']], help: 'elige un punto y un lado: el punto queda en el centro del lado (keepMidpoint)' },
  parallel: { label: 'Paralela', forms: [['edge+edge', 'parallel']], help: 'elige dos lados y quedan paralelos (keepParallel)' },
  perpendicular: { label: 'Perpendicular', forms: [['edge+edge', 'perpendicular']], help: 'elige dos lados y quedan perpendiculares (keepPerpendicular)' },
  distance: {
    label: 'Distancia',
    forms: [['edge', 'edgeLength'], ['point+point', 'distance'], ['point+edge', 'distanceLine'], ['edge+edge', 'distanceLines']],
    help: 'elige un lado y pulsa Enter o vuelve a hacer clic en él: su longitud queda fija; o elige dos elementos (puntos, centros o lados): su distancia queda fija con el valor que miden ahora; dos lados quedan paralelos (keepDistance). Si el dibujo ya la define, se pone como cota de referencia (measureDistance)',
  },
  angle: { label: 'Ángulo', forms: [['edge+edge', 'angle']], help: 'elige dos lados: el ángulo entre ellos queda fijo (keepAngle); si el dibujo ya lo define, se pone como cota de referencia (measureAngle)' },
  equal: { label: 'Misma longitud', forms: [['edge+edge', 'equal']], help: 'elige dos lados: miden lo mismo (keepEqual)' },
  tangent: { label: 'Tangente', forms: [['edge+circle', 'tangent'], ['circle+circle', 'tangentCircles']], help: 'elige un lado y una circunferencia, o dos circunferencias: se tocan (keepTangent)' },
  symmetric: { label: 'Simétrico', forms: [['point+point+edge', 'symmetric']], help: 'elige dos puntos y el lado que hace de eje: quedan simétricos (keepSymmetric)' },
  fixed: { label: 'Fijo', forms: [['point', 'fixed']], help: 'elige un punto: queda fijo (no se arrastra ni lo mueven las restricciones); otra vez, lo suelta' },
  free: { label: 'Liberar', forms: [['point', 'free']], help: 'elige un punto y se quitan sus restricciones' },
};

/**
 * Paso de una herramienta con lo elegido hasta ahora (picks, con su `type`):
 * { kind } si ya está completa (la relación que toca), o { want } con los
 * tipos que pueden venir después; want vacío: esa combinación no vale.
 */
export function constraintToolStep(tool, picks) {
  const types = picks.map((p) => p.type);
  const want = new Set();
  let kind = null;
  for (const [needs, k] of CONSTRAINT_TOOLS[tool].forms) {
    const rest = needs.split('+');
    if (!types.every((t) => rest.includes(t) && rest.splice(rest.indexOf(t), 1))) continue;
    if (rest.length) rest.forEach((t) => want.add(t));
    else kind = k;
  }
  // { kind }: completa; { want }: falta algo; { kind, want }: ya vale (un lado: su
  // longitud), pero también admite otro elemento (la distancia a él)
  if (kind && !want.size) return { kind };
  return kind ? { kind, want: [...want] } : { want: [...want] };
}

// ---- estructura del código (se calcula una vez por ejecución) ----------------------

function info(run) {
  if (run.__cinfo) return run.__cinfo;
  const parents = new Map();
  walk.fullAncestor(run.ast, (node, _s, anc) => {
    if (anc.length > 1) parents.set(node, anc[anc.length - 2]);
  });
  const decls = new Map(); // nombre -> { declarator, stmt, init }
  for (const stmt of run.ast.body) {
    if (stmt.type !== 'VariableDeclaration') continue;
    for (const d of stmt.declarations) {
      if (d.id.type === 'Identifier' && !decls.has(d.id.name)) decls.set(d.id.name, { declarator: d, stmt, init: d.init, name: d.id.name });
    }
  }
  run.__cinfo = { parents, decls };
  return run.__cinfo;
}

function ancestors(node, run) {
  const { parents } = info(run);
  const out = [];
  for (let n = parents.get(node); n; n = parents.get(n)) out.push(n);
  return out;
}

const inFunction = (node, run) => ancestors(node, run).some((a) => FUNCTIONS.has(a.type));
const inLoop = (node, run) => ancestors(node, run).some((a) => LOOPS.has(a.type));

/** Sentencia del nivel principal que contiene el nodo. */
function topStatement(node, run) {
  const chain = [node, ...ancestors(node, run)];
  return chain.find((n) => run.ast.body.includes(n)) || null;
}

const lineOf = (node) => node.loc.start.line;
const isLiteralPoint = (n) => n && n.type === 'ArrayExpression' && n.elements.length === 2 && n.elements.every((e) => numericLiteral(e) != null);
const isPointCall = (n) => n && n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'point' && !n.__lib;
const isLiteralPointCall = (n) => isPointCall(n) && n.arguments.length === 2 && n.arguments.every((e) => numericLiteral(e) != null);
/** point(x, y, { fixed: true }) con x e y literales */
const isFixedCall = (n) => isPointCall(n) && n.arguments.length === 3 && n.arguments.slice(0, 2).every((e) => numericLiteral(e) != null) && isFixedPoint(n);

/** Cómo se escribe un punto en el código del usuario. */
function srcOf(node, run) {
  if (!node || node.__lib) return { type: 'expr', node: null };
  const { decls } = info(run);
  if (node.type === 'Identifier') {
    const d = decls.get(node.name);
    return d ? { type: 'name', name: node.name, decl: d } : { type: 'expr', node, why: `«${node.name}» no es una constante del nivel principal del código` };
  }
  if (isPointCall(node) && node.__name) {
    const d = decls.get(node.__name);
    if (d && d.init === node) return { type: 'name', name: node.__name, decl: d };
  }
  if (isLiteralPoint(node) || isLiteralPointCall(node)) return { type: 'literal', node };
  return { type: 'expr', node };
}

// ---- candidatos: puntos y lados que se pueden elegir ----------------------------------

function pointDesc(item, local, src, ref) {
  return { item, x: local.x, y: local.y, doc: apply(item.matrix, local), src, ref: ref ?? null, m: item.matrix };
}

/** Nombre de la constante a la que se asigna una llamada del usuario (const s = line(...)). */
function callName(callNode, run) {
  if (!callNode || !callNode.__name) return null;
  const d = info(run).decls.get(callNode.__name);
  return d && d.init === callNode ? callNode.__name : null;
}

/** Nombre corto para una figura sin nombre (const r1 = rect(…)). */
const FIG_PREFIX = { union: 'u', subtract: 'u', intersection: 'u', exclude: 'u', circle: 'k', rect: 'r', rectCenter: 'r', roundRect: 'r', polygon: 'pg', regularPolygon: 'pg', star: 'st', ellipse: 'e', polyline: 'pl', line: 's', lineThrough: 'l', ray: 'l', guideX: 'g', guideY: 'g' };
/** Guías: rectas de construcción cuyos dos puntos calcula la biblioteca (la recta se usa entera). */
const GUIDE_FNS = new Set(['guideX', 'guideY']);

/**
 * Puntos, lados y circunferencias que se pueden elegir. La geometría de cada
 * trazo (figure.js: sus puntos y sus lados) se puede elegir entera, no solo sus
 * tiradores: las cuatro esquinas y los cuatro lados de un rect. Cada punto dice
 * cómo se escribe en el código (src): su nombre, un [x, y] escrito, o, si lo
 * calcula una figura de la biblioteca, r.points[i] (src.type 'geom').
 */
export function candidates(run, { guides = false } = {}) {
  const key = guides ? '__candsG' : '__cands';
  if (run[key]) return run[key];
  const scene = run.scene;
  const points = [];
  const edges = [];
  const circles = [];
  const edge = (item, a, b, shape, entity = null, node = null, side = null) => a && b && edges.push({ item, a, b, shape, entity, node, side });
  const near = (p, q) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;
  for (const item of scene.items) {
    if (item.kind === 'background') continue;
    if ((item.kind === 'guide' || item.construction) && !guides) continue;
    const hc = item.handleCall != null ? scene.hcalls[item.handleCall] : null;
    const spec = hc && HANDLE_SPECS[hc.fn];
    const callNode = hc ? run.calls.get(hc.id) : null;
    if (item.kind === 'point') {
      const call = run.calls.get(item.loc);
      let src;
      if (item.lib) {
        const name = callName(callNode, run);
        src = name ? srcOf({ type: 'Identifier', name }, run) : { type: 'expr', node: null };
      } else src = srcOf(call, run);
      points.push(pointDesc(item, item, src, item.anchors[0]?.ref));
      continue;
    }
    // tiradores de punto de la biblioteca: así se escriben los puntos que llegan
    // por parámetro (la esquina p de rect, los vértices de polygon, el centro…)
    const hp = [];
    if (spec && callNode) {
      const hs = itemHandles(item, scene);
      spec.handles.forEach((h, i) => {
        if (h.kind === 'point') {
          const x = hs.find((q) => q.key === `h${i}`);
          if (x) hp.push(pointDesc(item, x, srcOf(callNode.arguments[h.idx[0]], run), x.ref));
        } else if (h.kind === 'points') {
          const listNode = callNode.arguments[h.idx[0]];
          for (const x of hs.filter((q) => q.key.startsWith(`h${i}.`))) {
            const j = Number(x.key.split('.')[1]);
            const node = listNode && listNode.type === 'ArrayExpression' ? listNode.elements[j] : null;
            hp.push(pointDesc(item, x, srcOf(node, run), x.ref));
          }
        }
      });
    }
    if (hc && hc.fn === 'circleThrough') {
      // circunferencia por tres puntos: sus tres puntos (el centro y el radio se calculan)
      points.push(...hp);
      continue;
    }
    if (hc && hc.fn === 'circle') {
      // circunferencia: su centro y su borde (los puntos de sus curvas no cuentan)
      const c = hp[0];
      const rim = itemHandles(item, scene).find((x) => x.key === 'h1');
      if (c) points.push(c);
      if (c && rim) {
        const rd = apply(item.matrix, rim);
        circles.push({ item, c, r: Math.hypot(rim.x - c.x, rim.y - c.y), rDoc: Math.hypot(rd.x - c.doc.x, rd.y - c.doc.y), node: callNode, entity: callName(callNode, run) });
      }
      continue;
    }
    if (item.kind === 'guide' && hc && GUIDE_FNS.has(hc.fn) && item.a && item.b) {
      // una guía: solo la recta (sus dos puntos son internos), que recibe nombre si no lo tiene
      const P = [item.a, item.b].map((q, i) => ({ ...pointDesc(item, q, { type: 'geom', call: callNode, index: i, fn: hc.fn }, null), gkey: figurePointKey(item.from.create, i) }));
      edges.push({ item, a: P[0], b: P[1], shape: 'line', entity: callName(callNode, run), node: callNode, side: null, guide: true });
      continue;
    }
    if (item.kind === 'guide') {
      // construcción: sus tiradores de punto; lineThrough y ray, también el lado
      points.push(...hp);
      if (hc && LINE_FNS[hc.fn] && hp.length >= 2 && edge(item, hp[0], hp[1], LINE_FNS[hc.fn], callName(callNode, run)) && !edges[edges.length - 1].entity) edges[edges.length - 1].call = callNode;
      continue;
    }
    if (item.kind !== 'path') continue;
    if (item.lib && !callNode) continue;
    if (item.boolean) continue; // piezas de una booleana: se restringen sus entradas (los cruces, más adelante)
    // geometría del trazo: el inicio y el final de cada tramo, y los lados rectos
    const verts = [];
    const types = [];
    let k = 0;
    for (const s of item.segs) {
      if (s.type === 'Z') continue;
      const anchors = s.type === 'C' ? item.anchors.slice(k, k + 3) : item.anchors.slice(k, k + 1);
      k += anchors.length;
      verts.push(anchors[anchors.length - 1]);
      types.push(s.type);
    }
    const { keep, sides } = figureShape(verts, types, item.closed);
    const P = keep.map((j, i) => {
      const a = verts[j];
      if (item.lib || a.calc) {
        // llega por parámetro (un tirador en el mismo sitio) o lo calcula la figura
        const h = hp.find((q) => near(q, a));
        if (h) return h;
        const src = { type: 'geom', call: callNode || run.calls.get(item.userLoc), index: i, fn: hc ? hc.fn : item.op };
        return { ...pointDesc(item, a, src, a.ref), gkey: figurePointKey(item.from.create, i) };
      }
      // trazo escrito a mano: el argumento de su begin / lineTo / curveTo
      const op = run.trace[a.op];
      const call = op && run.calls.get(op.loc);
      const node = call && !call.__fn ? call.arguments[a.arg[0]] : null;
      return pointDesc(item, a, srcOf(node, run), a.ref);
    });
    points.push(...P);
    // los tiradores que no son puntos del trazo: el centro de un polígono regular…
    for (const h of hp) if (!P.includes(h)) points.push(h);
    const entity = hc && LINE_FNS[hc.fn] ? callName(callNode, run) : null;
    sides.forEach((s, i) => {
      if (!s.curve) edge(item, P[s.a], P[s.b], 'segment', entity, item.lib && !LINE_FNS[hc.fn] ? callNode : null, item.lib ? i : null);
    });
    if (hc && LINE_FNS[hc.fn] && !entity && edges.length && edges[edges.length - 1].item === item) edges[edges.length - 1].call = callNode;
  }
  points.push(...crossings(run, points, edges, circles));
  run[key] = { points, edges, circles };
  return run[key];
}

/**
 * Cruces entre las entradas de cada booleana (fase 4b, docs/DISENO.md §4.5):
 * lado con lado, lado con circunferencia y circunferencia con circunferencia.
 * Se escriben intersectionPoint(e1, e2, i), con i contado como lo cuenta la
 * biblioteca: es el mismo cálculo (curveCrossings de geom.js), así que el
 * índice es siempre el mismo corte. Los que caen en un punto que ya se puede
 * elegir (una esquina) no se repiten.
 */
function crossings(run, points, edges, circles) {
  const groups = new Map();
  for (const it of run.scene.items) if (it.consumedBy != null) groups.set(it.consumedBy, [...(groups.get(it.consumedBy) || []), it]);
  if (!groups.size) return [];
  const out = [];
  const taken = (q) => [...points, ...out].some((p) => Math.abs(p.doc.x - q.x) < 1e-6 && Math.abs(p.doc.y - q.y) < 1e-6);
  const add = (e1, e2, i, q, item) => {
    const doc = apply(item.matrix, q);
    if (taken(doc)) return;
    out.push({ ...pointDesc(item, q, { type: 'crossing', e1, e2, i }, null), kind: 'intersection' });
  };
  for (const items of groups.values()) {
    const ids = new Set(items.map((it) => it.id));
    const es = edges.filter((e) => ids.has(e.item.id));
    const cs = circles.filter((c) => ids.has(c.item.id));
    pairCrossings(es, cs, add, true);
  }
  return out;
}

/**
 * Cruce a cruce entre lados (es) y circunferencias (cs) con la misma
 * transformación, en coordenadas locales: add(e1, e2, i, q, item), con i
 * contado como intersectionPoint (null entre dos lados). Si se tocan, los dos
 * cruces caen en el mismo sitio: quien los recibe no repite.
 */
function pairCrossings(es, cs, add, apart = false) {
  const ents = [...es.map((e) => ({ x: e, ent: lineEntity(e.a, e.b, e.shape), item: e.item })), ...cs.map((c) => ({ x: c, ent: circleEntity(c.c, c.r), item: c.item }))];
  for (let m = 0; m < ents.length; m++) {
    for (let n = m + 1; n < ents.length; n++) {
      const A = ents[m];
      const B = ents[n];
      if ((apart && A.item.id === B.item.id) || !sameMatrix(A.item.matrix, B.item.matrix)) continue;
      const qs = curveCrossings(A.ent, B.ent);
      qs.forEach((q, i) => q && add(A.x, B.x, qs.length > 1 ? i : null, q, A.item));
    }
  }
}

const MAX_DRAW_CROSSINGS = 400; // con más lados y circunferencias no se buscan (sería lento)

/**
 * Cruces de todos los lados y circunferencias que se pueden restringir, para
 * dibujar encima (el imán): cada uno se escribe intersectionPoint(e1, e2, i) y
 * lo dibujado sigue al cruce cuando se mueven sus lados. La herramienta
 * Restringir solo ofrece los de las entradas de una booleana (crossings).
 * @returns {object[]} puntos como los de candidates, con src.type 'crossing'
 */
export function drawCrossings(run, { guides = false } = {}) {
  const key = guides ? '__dcrossG' : '__dcross';
  if (run[key]) return run[key];
  const out = [];
  if (!run.scene) return (run[key] = out);
  const { edges, circles } = candidates(run, { guides });
  if (edges.length + circles.length > MAX_DRAW_CROSSINGS) return (run[key] = out);
  pairCrossings(edges, circles, (e1, e2, i, q, item) => out.push({ ...pointDesc(item, q, { type: 'crossing', e1, e2, i }, null), kind: 'intersection' }));
  return (run[key] = out);
}

function distToEdge(e, p) {
  const a = e.a.doc;
  const b = e.b.doc;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L2 = dx * dx + dy * dy || 1;
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
  if (e.shape === 'segment') t = Math.max(0, Math.min(1, t));
  else if (e.shape === 'ray') t = Math.max(0, t);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Elemento bajo el puntero (documento): un punto (prioridad) o un lado, o null. */
export function pickAt(run, doc, radius, opts = {}) {
  const { points, edges, circles } = candidates(run, opts);
  const rank = (p) => (p.src.type === 'name' ? 0 : p.src.type === 'literal' ? 1 : 2);
  let best = null;
  for (const p of points) {
    const d = Math.hypot(p.doc.x - doc.x, p.doc.y - doc.y);
    if (d <= radius && (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) < 1e-9 && rank(p) < rank(best.p)))) best = { d, p };
  }
  if (best) return { type: 'point', p: best.p, at: doc };
  let be = null;
  for (const e of edges) {
    const d = distToEdge(e, doc);
    if (d <= radius && (!be || d < be.d)) be = { d, e };
  }
  let bc = null;
  for (const c of circles) {
    const d = Math.abs(Math.hypot(doc.x - c.c.doc.x, doc.y - c.c.doc.y) - c.rDoc);
    if (d <= radius && (!bc || d < bc.d)) bc = { d, c };
  }
  if (bc && (!be || bc.d < be.d)) return { type: 'circle', c: bc.c, at: doc };
  return be ? { type: 'edge', e: be.e, at: doc } : null;
}

/** Restricciones que admite la selección (en este orden). */
export function availableConstraints(picks, run) {
  const sig = picks.map((p) => p.type).sort().join('+');
  const out = Object.entries(CONSTRAINTS)
    .filter(([, c]) => c.needs.split('+').sort().join('+') === sig)
    .map(([kind]) => kind);
  return out.filter((k) => (k !== 'free' || keepsOf(picks[0].p, run).length > 0) && (k !== 'fixed' || canFix(picks[0].p, run)));
}

/** «Fijo» vale para un punto libre (lo fija) o ya fijo (lo suelta). */
function canFix(p, run) {
  const s = p.src;
  if (s.type === 'name') return isLiteralPointCall(s.decl.init) || isFixedCall(s.decl.init);
  return s.type === 'literal' && !inFunction(s.node, run) && !inLoop(s.node, run);
}

// ---- reescritura ---------------------------------------------------------------------

const ident = (p) => (p.src.type === 'name' ? `n:${p.src.name}` : p.src.node ? `o:${p.src.node.start}` : p.ref != null ? `r:${p.ref}` : `p:${p.x},${p.y}`);
const same = (a, b) => ident(a) === ident(b);
const sameMatrix = (a, b) => a.every((v, k) => Math.abs(v - b[k]) < 1e-9);

/** Cómo se llama lo elegido: «punto a», «lado de polygon()». */
export function pickLabel(pick, run) {
  if (pick.type === 'point') {
    // «punto 3 de rect()» ya lo dice: sin «punto punto…»
    const name = pointLabel(pick.p);
    return name.startsWith('punto ') ? name : `punto ${name}`;
  }
  if (pick.type === 'circle') return pick.c.entity ? `circunferencia ${pick.c.entity}` : `circunferencia de centro ${pointLabel(pick.c.c)}`;
  const it = pick.e.item;
  const hc = it.handleCall != null ? run.scene.hcalls[it.handleCall] : null;
  if (it.kind === 'guide') return { segment: 'segmento', line: 'recta', ray: 'semirrecta' }[it.shape] || 'guía';
  if (hc && LINE_FNS[hc.fn]) return `${hc.fn}(${pointLabel(pick.e.a)}, ${pointLabel(pick.e.b)})`;
  if (hc && pick.e.side != null) {
    const name = callName(pick.e.node, run);
    return name ? `lado ${name}.sides[${pick.e.side}]` : `lado ${pick.e.side + 1} de ${hc.fn}()`;
  }
  return hc ? `lado de ${hc.fn}()` : 'lado del trazo';
}

/** Cómo se llama un punto para el usuario. */
function pointLabel(p) {
  if (p.src.type === 'name') return p.src.name;
  if (p.src.type === 'crossing') {
    const lab = (e) => (e.c ? e.entity || 'una circunferencia' : e.entity || (e.node && e.node.__name && e.side != null ? `${e.node.__name}.sides[${e.side}]` : 'un lado'));
    return `cruce de ${lab(p.src.e1)} y ${lab(p.src.e2)}`;
  }
  if (p.src.type === 'geom') {
    const name = p.src.call && p.src.call.__name;
    return name ? `${name}.points[${p.src.index}]` : `punto ${p.src.index + 1} de ${p.src.fn}()`;
  }
  if (p.src.node) return `[${formatNumber(p.x)}, ${formatNumber(p.y)}] (línea ${lineOf(p.src.node)})`;
  return `(${formatNumber(p.x)}, ${formatNumber(p.y)})`;
}

/** Su definición ya es una construcción escrita por el usuario (se puede liberar). */
function isConstrained(p, run) {
  const s = p.src;
  if (s.type === 'name') {
    const init = s.decl.init;
    return !!init && !isLiteralPointCall(init) && !isLiteralPoint(init) && !isFixedCall(init) && !init.__lib && init.type !== 'Literal';
  }
  if (s.type === 'expr' && s.node && !s.node.__lib && !inFunction(s.node, run) && !inLoop(s.node, run)) return run.ast.body.includes(topStatement(s.node, run));
  return false;
}

/**
 * «Fijar» un [x, y] escrito en una llamada: recibe nombre en una constante
 * nueva, const pN = point(x, y, { fixed: true }), antes de su sentencia.
 */
function fixLiteralEdits(p, run) {
  const code = run.code;
  const node = p.src.node;
  const name = nextName(code, 'p');
  const decl = `const ${name} = point(${formatNumber(p.x)}, ${formatNumber(p.y)}, { fixed: true });`;
  const at = topStatement(node, run).start;
  const ls = code.lastIndexOf('\n', at - 1) + 1;
  const indent = code.slice(ls, at);
  const insert = indent.trim() === '' ? { start: ls, end: ls, text: indent + decl + '\n' } : { start: at, end: at, text: decl + ' ' };
  return { name, edits: [{ start: node.start, end: node.end, text: name }, insert] };
}

/**
 * Cómo aplicar `kind` a la selección: lista de planes [{ kind, edits, desc }]
 * (hoy siempre uno; la interfaz aplica el primero).
 * Lanza EditNotPossible con el motivo si no hay ninguna.
 */
/** opts.at: posición del cursor; la línea keep…() va ahí si lo que usa ya está definido antes. */
export function planConstraint(kind, picks, run, opts = {}) {
  const plans = [];
  const reasons = [];
  const all = picks.flatMap((p) => (p.type === 'point' ? [p.p] : p.type === 'circle' ? [p.c.c] : [p.e.a, p.e.b]));
  if (!all.every((p) => sameMatrix(p.m, all[0].m))) {
    throw new EditNotPossible('Los elementos están en sistemas de coordenadas distintos (translate, rotate…): todavía no se pueden relacionar');
  }

  if (kind === 'fixed') {
    const p = picks[0].p;
    const s = p.src;
    const code = run.code;
    if (s.type === 'name' && isFixedCall(s.decl.init)) {
      const node = s.decl.init;
      const [ax, ay] = node.arguments;
      return [{ kind, edits: [{ start: node.start, end: node.end, text: `point(${code.slice(ax.start, ay.end)})` }], desc: `${s.name} deja de ser fijo` }];
    }
    if (s.type === 'name' && isLiteralPointCall(s.decl.init)) {
      const last = s.decl.init.arguments[1];
      return [{ kind, edits: [{ start: last.end, end: last.end, text: ', { fixed: true }' }], desc: `${s.name} queda fijo: no se arrastra ni lo mueven las restricciones` }];
    }
    if (s.type === 'literal' && !inFunction(s.node, run) && !inLoop(s.node, run)) {
      // [x, y] escrito en la llamada: recibe nombre y queda fijo
      const { name, edits } = fixLiteralEdits(p, run);
      return [{ kind, edits, desc: `${name} queda fijo: no se arrastra ni lo mueven las restricciones` }];
    }
    throw new EditNotPossible(isConstrained(p, run) ? `${pointLabel(p)} ya depende de otros puntos: no se puede fijar` : `${pointLabel(p)} se calcula: no se puede fijar`);
  }

  if (kind === 'free') {
    const p = picks[0].p;
    const list = keepsOf(p, run);
    if (!list.length) throw new EditNotPossible(`${pointLabel(p)} no tiene ninguna restricción que quitar`);
    const edits = [];
    for (const c of list) edits.push(...constraintLineEdits(run, c));
    edits.push(...withSolved(run, edits).slice(edits.length));
    return [{ kind, edits, desc: `Se quitan ${list.length === 1 ? 'su restricción' : `sus ${list.length} restricciones`}: ${pointLabel(p)} vuelve a ser libre` }];
  }

  // el resto: una línea keep…() con el valor que se mide ahora (no se mueve nada
  // salvo lo que la relación obliga; el motor decide cómo)
  const w = new KeepWriter(run, opts.at);
  const [A, B] = picks;
  // se mide en las coordenadas en que se escriben los puntos (p.x, p.y), las
  // del motor: con scale o rotate no coinciden con las del lienzo
  const ang = (e) => Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x);
  // la función keep…() que escribe esta forma: la de la ficha de su tipo
  const fn = CONSTRAINT_KINDS[CONSTRAINTS[kind]?.kind]?.fn;
  let text;
  let desc;
  switch (kind) {
    case 'horizontal':
    case 'vertical':
      text = `${fn}(${w.side(A.e)})`;
      desc = `el lado queda ${kind}`;
      break;
    case 'alignH':
    case 'alignV':
      text = `${fn}(${w.ref(A.p)}, ${w.ref(B.p)})`;
      desc = kind === 'alignH' ? 'los dos puntos quedan a la misma altura' : 'los dos puntos quedan en la misma vertical';
      break;
    case 'coincident':
      text = `${fn}(${w.ref(A.p)}, ${w.ref(B.p)})`;
      desc = 'los dos puntos coinciden';
      break;
    case 'parallel':
    case 'perpendicular':
      text = `${fn}(${w.side(A.e)}, ${w.side(B.e)})`;
      desc = `los lados quedan ${kind === 'parallel' ? 'paralelos' : 'perpendiculares'}`;
      break;
    case 'onLine': {
      const [pt, ed] = A.type === 'point' ? [A, B] : [B, A];
      text = `${fn}(${w.ref(pt.p)}, ${w.side(ed.e)})`;
      desc = 'el punto queda sobre la recta';
      break;
    }
    case 'edgeLength': {
      const { a, b } = A.e;
      const d = Math.round(Math.hypot(b.x - a.x, b.y - a.y));
      if (!d) throw new EditNotPossible('el lado no tiene longitud');
      text = `${fn}(${w.ref(a)}, ${w.ref(b)}, ${d})`;
      desc = `longitud ${d}`;
      break;
    }
    case 'distance': {
      const d = Math.round(Math.hypot(B.p.x - A.p.x, B.p.y - A.p.y));
      text = `${fn}(${w.ref(A.p)}, ${w.ref(B.p)}, ${d})`;
      desc = `distancia ${d}`;
      break;
    }
    case 'distanceLine': {
      const [pt, ed] = A.type === 'point' ? [A, B] : [B, A];
      const a = ed.e.a;
      const b = ed.e.b;
      const q = pt.p;
      const n = Math.hypot(b.x - a.x, b.y - a.y);
      if (!n) throw new EditNotPossible('el lado no tiene longitud');
      const d = Math.round(Math.abs(signedDistance(a.x, a.y, b.x, b.y, q.x, q.y)));
      text = `${fn}(${w.ref(pt.p)}, ${w.side(ed.e)}, ${d})`;
      desc = `distancia ${d} a la recta`;
      break;
    }
    case 'distanceLines': {
      // se mide desde el punto medio del segundo lado; el motor los deja paralelos
      const { a, b } = A.e;
      const m = { x: (B.e.a.x + B.e.b.x) / 2, y: (B.e.a.y + B.e.b.y) / 2 };
      const n = Math.hypot(b.x - a.x, b.y - a.y);
      if (!n) throw new EditNotPossible('el lado no tiene longitud');
      const d = Math.round(Math.abs(signedDistance(a.x, a.y, b.x, b.y, m.x, m.y)));
      text = `${fn}(${w.side(A.e)}, ${w.side(B.e)}, ${d})`;
      desc = `los lados quedan paralelos, a distancia ${d}`;
      break;
    }
    case 'angle': {
      // El orden de los puntos decide en qué sector del cruce va la cota (ver
      // angleGeometry): cada lado se escribe desde el cruce hacia su segmento,
      // así la cota sale en la esquina que se ve, como en un plano. Si los lados
      // se tocan, los dos salen del vértice común (el ángulo interior).
      let [ea, eb] = [A.e, B.e];
      // (al invertirlo se escribe [b, a]: ni su nombre ni r.sides[i], que van en el otro sentido)
      const canFlip = (e) => !e.entity && !e.guide;
      const flip = (e) => ({ ...e, a: e.b, b: e.a, entity: null, side: null });
      const touch = (e, f) => (same(e.a, f.a) ? 'aa' : same(e.a, f.b) ? 'ab' : same(e.b, f.a) ? 'ba' : same(e.b, f.b) ? 'bb' : null);
      const t = touch(ea, eb);
      if (t) {
        if (t[0] === 'b' && canFlip(ea)) ea = flip(ea);
        if (t[1] === 'b' && canFlip(eb)) eb = flip(eb);
      } else {
        const ux = ea.b.x - ea.a.x;
        const uy = ea.b.y - ea.a.y;
        const vx = eb.b.x - eb.a.x;
        const vy = eb.b.y - eb.a.y;
        const cr = ux * vy - uy * vx;
        if (Math.abs(cr) > 1e-9) {
          const k = ((eb.a.x - ea.a.x) * vy - (eb.a.y - ea.a.y) * vx) / cr;
          const X = { x: ea.a.x + k * ux, y: ea.a.y + k * uy };
          // del cruce hacia el medio del segmento: si el lado va al revés, se invierte
          const away = (e) => (e.b.x - e.a.x) * ((e.a.x + e.b.x) / 2 - X.x) + (e.b.y - e.a.y) * ((e.a.y + e.b.y) / 2 - X.y) >= 0;
          if (!away(ea) && canFlip(ea)) ea = flip(ea);
          if (!away(eb) && canFlip(eb)) eb = flip(eb);
        }
      }
      let deg = ((ang(eb) - ang(ea)) * 180) / Math.PI;
      deg = Math.round((((deg % 360) + 540) % 360) - 180);
      // el número, positivo: del lado que va antes al que va después (en sentido horario)
      if (deg < 0) {
        [ea, eb] = [eb, ea];
        deg = -deg;
      }
      text = `${fn}(${w.side(ea)}, ${w.side(eb)}, ${deg})`;
      desc = `ángulo ${Math.abs(deg)}°`;
      break;
    }
    case 'equal':
      text = `${fn}(${w.side(A.e)}, ${w.side(B.e)})`;
      desc = 'los dos lados miden lo mismo';
      break;
    case 'onCircle': {
      const [pt, ci] = A.type === 'point' ? [A, B] : [B, A];
      text = `${fn}(${w.ref(pt.p)}, ${w.circle(ci.c)})`;
      desc = 'el punto queda sobre la circunferencia';
      break;
    }
    case 'concentric':
      text = `${fn}(${w.circle(A.c)}, ${w.circle(B.c)})`;
      desc = 'las circunferencias comparten centro';
      break;
    case 'tangent': {
      const [ed, ci] = A.type === 'edge' ? [A, B] : [B, A];
      text = `${fn}(${w.side(ed.e)}, ${w.circle(ci.c)})`;
      desc = 'la recta toca la circunferencia';
      break;
    }
    case 'tangentCircles':
      text = `${fn}(${w.circle(A.c)}, ${w.circle(B.c)})`;
      desc = 'las circunferencias se tocan';
      break;
    case 'midpoint': {
      const [pt, ed] = A.type === 'point' ? [A, B] : [B, A];
      text = `${fn}(${w.ref(pt.p)}, ${w.side(ed.e)})`;
      desc = 'el punto queda en el centro del lado';
      break;
    }
    case 'symmetric': {
      const [p, q] = picks.filter((x) => x.type === 'point');
      const ax = picks.find((x) => x.type === 'edge');
      if (same(p.p, q.p)) throw new EditNotPossible('Elige dos puntos distintos');
      text = `${fn}(${w.ref(p.p)}, ${w.ref(q.p)}, ${w.side(ax.e)})`;
      desc = 'los puntos quedan simétricos respecto al eje';
      break;
    }
    default:
      throw new EditNotPossible(`«${CONSTRAINTS[kind]?.label ?? kind}» no se puede aplicar a esto`);
  }
  if (DIMENSIONS.has(kind) && overdefines(kind, picks, run)) {
    // una cota que sobra (el dibujo ya la define) se escribe como cota de
    // referencia: solo mide, no manda
    text = text.replace(/^keepDistance\((.*), [^,]+\)$/, 'measureDistance($1)').replace(/^keepAngle\((.*), [^,]+\)$/, 'measureAngle($1)');
    desc = `${desc}, como cota de referencia: el dibujo ya estaba definido`;
  }
  const edits = w.finish(text + ';');
  return [{ kind, edits, stmt: w.stmtEdit, movedAfter: w.movedAfter, desc: `${desc} · ${text}` }];
}

const DIMENSIONS = new Set(['distance', 'edgeLength', 'distanceLine', 'distanceLines', 'angle']);


/** Acciones (ref) de los point() que recibe la llamada a la biblioteca que dibuja la figura. */
function figureDeps(item, run) {
  const hc = item.handleCall != null ? run.scene.hcalls[item.handleCall] : null;
  const out = new Set();
  const visit = (v, d) => {
    if (!v || typeof v !== 'object') return;
    if (v.ref != null && 'x' in v) out.add(v.ref);
    if (d < 3) for (const x of Array.isArray(v) ? v : Object.values(v)) visit(x, d + 1);
  };
  if (hc) visit(hc.args, 0);
  return out;
}

/**
 * ¿Se mueve la figura? Sí si alguna de sus medidas es un número escrito que el
 * motor puede cambiar o si sale de un punto que no es fijo (docs/DISENO.md §4.3).
 */
function figureMoves(item, run) {
  const hc = item && item.handleCall != null ? run.scene.hcalls[item.handleCall] : null;
  if (!hc) return false;
  if (hc.nums && hc.nums.length) return true;
  return [...figureDeps(item, run)].some((op) => !run.trace[op]?.data?.fixed);
}

/**
 * ¿La cota no añade nada? Lo está si no quita ningún grado de libertad al dibujo
 * (lo que mide ya lo fijan otras restricciones o puntos fijos): se compara el
 * número de grados de libertad con y sin ella, en la posición actual (donde se
 * cumple, porque se mide ahí).
 */
function overdefines(kind, picks, run) {
  const pts = picks.flatMap((p) => (p.type === 'point' ? [p.p] : p.type === 'edge' ? [p.e.a, p.e.b] : []));
  const sk = run.sketch;
  if (!sk) {
    // sin restricciones: solo sobra si todos sus puntos son fijos (o los calcula una figura que no se mueve)
    return pts.every((p) => (p.gkey && !figureMoves(p.item, run)) || (p.src.type === 'name' && isFixedCall(p.src.decl.init)));
  }
  // un punto de una figura que se mueve y que aún no usa ninguna restricción: no
  // se sabe todavía cómo se mueve, así que la cota no sobra
  if (pts.some((p) => p.gkey && !sk.consts?.some((g) => g.key === p.gkey) && figureMoves(p.item, run))) return false;
  const keyOf = (p) => p.gkey ?? (p.ref == null ? null : sk.vars.find((v) => v.op === p.ref)?.key ?? null);
  if (pts.some((p) => keyOf(p) == null)) return false; // un punto aún sin nombre: es libre del todo
  const P = (p) => ({ type: 'p', key: keyOf(p) });
  const L = (e) => ({ type: 'l', a: keyOf(e.a), b: keyOf(e.b) });
  const [A, B] = picks;
  let refs;
  if (kind === 'distance') refs = [P(A.p), P(B.p)];
  else if (kind === 'edgeLength') refs = [P(A.e.a), P(A.e.b)];
  else if (kind === 'distanceLine') refs = A.type === 'point' ? [P(A.p), L(B.e)] : [P(B.p), L(A.e)];
  else refs = [L(A.e), L(B.e)];
  const vars = [...sk.vars, ...(sk.consts || []), ...(sk.radii || [])].map((v) => ({ key: v.key, x: v.x, y: v.y, fixed: v.fixed, depends: v.depends }));
  const scalars = (sk.numbers || []).map((n) => ({ key: numberKey(n.k), value: n.x }));
  for (const p of pts) if (p.gkey && !vars.some((v) => v.key === p.gkey)) vars.push({ key: p.gkey, x: p.x, y: p.y, fixed: true });
  const pos = new Map(vars.map((v) => [v.key, [v.x, v.y]]));
  const solverKind = kind === 'angle' ? 'angle' : 'distance';
  // el valor que tiene ahora (se cumple: el motor no mueve nada)
  const value = kindMeasure({ kind: solverKind, refs }, (k) => pos.get(k));
  const existing = sk.constraints.filter((c) => !c.driven).map((c) => ({ kind: c.kind, refs: c.refs, value: c.value }));
  const before = solveSketch(vars, existing, { scalars }).total;
  const after = solveSketch(vars, [...existing, { kind: solverKind, refs, value }], { scalars }).total;
  if (before == null || after == null) return false;
  return after >= before;
}

/** Restricciones keep…() de la última ejecución que usan el punto. */
function keepsOf(p, run) {
  const sk = run.sketch;
  if (!sk || p.ref == null) return [];
  const v = sk.vars.find((x) => x.op === p.ref);
  if (!v) return [];
  return sk.constraints.filter((c) => refKeys(c).includes(v.key));
}

/**
 * Quita la línea keep…() de una restricción (si es una sentencia propia del
 * nivel principal). Antes escribe en el código las posiciones que ha resuelto
 * el motor (writeBackEdits): si no, lo que la restricción corregía volvería a
 * lo escrito y el dibujo saltaría al quitarla.
 */
export function deleteConstraintEdits(run, c) {
  return withSolved(run, constraintLineEdits(run, c));
}

/** Las ediciones de quitar restricciones, más las posiciones resueltas fuera de lo que se borra. */
function withSolved(run, edits) {
  const solved = writeBackEdits(run).filter((w) => !edits.some((e) => w.start < e.end && e.start < w.end));
  return [...edits, ...solved];
}

function constraintLineEdits(run, c) {
  const node = run.calls.get(c.id);
  if (!node) throw new EditNotPossible('No se encuentra la restricción en el código');
  const stmt = topStatement(node, run);
  if (!stmt || stmt.type !== 'ExpressionStatement' || stmt.expression !== node) {
    throw new EditNotPossible(`La restricción de la línea ${lineOf(node)} está dentro de otra sentencia (bucle, función…): quítala en el código`);
  }
  const code = run.code;
  const ls = code.lastIndexOf('\n', stmt.start - 1) + 1;
  let le = code.indexOf('\n', stmt.end);
  if (le < 0) le = code.length;
  const alone = code.slice(ls, stmt.start).trim() === '' && code.slice(stmt.end, le).trim() === '';
  if (alone) return [{ start: ls, end: Math.min(code.length, le + 1), text: '' }];
  return [{ start: stmt.start, end: stmt.end, text: '' }];
}

/**
 * Escribe una restricción: nombres de los puntos (dando nombre a los [x, y]
 * literales) y la línea keep…() donde está el cursor (at) o, si no hay cursor o
 * está antes de algo que usa, detrás de la última definición que usa.
 */
class KeepWriter {
  constructor(run, at = null) {
    this.run = run;
    this.at = at;
    this.stmtEdit = null;
    this.movedAfter = null;
    this.edits = [];
    this.decls = [];
    this.taken = '';
    this.after = 0;
  }
  _need(stmt) {
    if (stmt) this.after = Math.max(this.after, stmt.end);
  }
  ref(p) {
    const s = p.src;
    const run = this.run;
    if (s.type === 'geom') return `${this.figure(s.call, s.fn)}.points[${s.index}]`;
    if (s.type === 'crossing') {
      // un cruce de las entradas de una booleana: intersectionPoint(e1, e2, i)
      const w = (e) => (e.c ? this.circle(e) : this.crossSide(e));
      return `intersectionPoint(${w(s.e1)}, ${w(s.e2)}${s.i != null ? `, ${s.i}` : ''})`;
    }
    if (s.type === 'name') {
      const init = s.decl.init;
      if (!isLiteralPointCall(init) && !isFixedCall(init)) throw new EditNotPossible(`${s.name} se calcula a partir de otros puntos: restringe los puntos de los que sale (los libres son point(x, y) con números)`);
      this._need(s.decl.stmt);
      return s.name;
    }
    if (s.type === 'literal') {
      if (inFunction(s.node, run) || inLoop(s.node, run)) throw new EditNotPossible(`${pointLabel(p)} está dentro de una función o un bucle: dale nombre fuera (const p = point(x, y))`);
      const prev = this.decls.find((d) => d.node === s.node);
      if (prev) return prev.name;
      const name = nextName(run.code + this.taken, 'p');
      this.taken += ` ${name}`;
      const stmt = topStatement(s.node, run);
      const text = isLiteralPointCall(s.node) ? run.code.slice(s.node.start, s.node.end) : `point(${formatNumber(p.x)}, ${formatNumber(p.y)})`;
      this.decls.push({ name, node: s.node, at: stmt.start, text: `const ${name} = ${text};` });
      this.edits.push({ start: s.node.start, end: s.node.end, text: name });
      this._need(stmt);
      return name;
    }
    // un point(x, y) con nombre pero dentro de una función o un bucle
    const op = p.ref != null ? run.trace[p.ref] : null;
    const call = op ? run.calls.get(op.loc) : null;
    if (call && (isLiteralPointCall(call) || isFixedCall(call)) && (inFunction(call, run) || inLoop(call, run))) {
      throw new EditNotPossible(`${pointLabel(p)} está dentro de una función o un bucle: escribe la restricción en el código, junto al punto, o crea el punto fuera`);
    }
    throw new EditNotPossible(`${pointLabel(p)} se calcula: solo se restringen puntos libres (point(x, y) con números)`);
  }
  /** La circunferencia como expresión: su nombre, o se le da uno (const k1 = circle(…)). */
  circle(c) {
    const run = this.run;
    this.ref(c.c); // el centro tiene que ser un punto libre o fijo (y recibe nombre si es [x, y])
    const d = c.entity && info(run).decls.get(c.entity);
    if (d) {
      this._need(d.stmt);
      return c.entity;
    }
    const node = c.node;
    const stmt = node && topStatement(node, run);
    if (!stmt || stmt.type !== 'ExpressionStatement' || stmt.expression !== node || inFunction(node, run) || inLoop(node, run)) {
      throw new EditNotPossible('Esa circunferencia no tiene nombre: escribe const k = circle(…) y usa k');
    }
    const name = nextName(run.code + this.taken, 'k');
    this.taken += ` ${name}`;
    this.edits.push({ start: node.start, end: node.start, text: `const ${name} = ` });
    this._need(stmt);
    return name;
  }
  /**
   * La figura como expresión: su nombre, o se le da uno (const r1 = rect(…)).
   * Solo si la llamada es una sentencia propia del nivel principal.
   */
  figure(node, fn) {
    const run = this.run;
    const name = callName(node, run);
    if (name) {
      this._need(info(run).decls.get(name).stmt);
      return name;
    }
    this.named = this.named || new Map();
    if (this.named.has(node)) return this.named.get(node);
    const stmt = node && topStatement(node, run);
    if (!stmt || stmt.type !== 'ExpressionStatement' || stmt.expression !== node || inFunction(node, run) || inLoop(node, run)) {
      throw new EditNotPossible(`Esa figura no tiene nombre: escribe const r = ${fn}(…) en el nivel principal del código y usa r.points[i] o r.sides[i]`);
    }
    const nm = nextName(run.code + this.taken, FIG_PREFIX[fn] || 'f');
    this.taken += ` ${nm}`;
    this.named.set(node, nm);
    this.edits.push({ start: node.start, end: node.start, text: `const ${nm} = ` });
    this._need(stmt);
    return nm;
  }
  /**
   * Un lado como argumento de intersectionPoint, que necesita una recta (no
   * vale [a, b]): su nombre; un line() sin nombre lo recibe (const s1 =
   * line(…)); si no, lineThrough(a, b), que corta en el mismo sitio y con el
   * mismo índice (va de a hacia b).
   */
  crossSide(e) {
    const d = !e.guide && e.entity && info(this.run).decls.get(e.entity);
    if (d) {
      this._need(d.stmt);
      return e.entity;
    }
    if (!e.guide && e.call) {
      const fn = e.item.handleCall != null ? this.run.scene.hcalls[e.item.handleCall].fn : 'line';
      try {
        return this.figure(e.call, fn);
      } catch (err) {
        if (!(err instanceof EditNotPossible)) throw err;
      }
    }
    const t = this.side(e);
    return t.startsWith('[') ? `lineThrough(${t.slice(1, -1)})` : t;
  }
  side(e) {
    // una guía: su nombre (const g1 = guideX(…))
    if (e.guide) return this.figure(e.node, e.item.handleCall != null ? this.run.scene.hcalls[e.item.handleCall].fn : 'guideX');
    // lado de una figura con algún punto calculado: r1.sides[i]
    if (e.node && e.side != null && (e.a.src.type === 'geom' || e.b.src.type === 'geom') && !e.entity) {
      const hc = e.item.handleCall != null ? this.run.scene.hcalls[e.item.handleCall] : null;
      return `${this.figure(e.node, hc ? hc.fn : 'f')}.sides[${e.side}]`;
    }
    const a = this.ref(e.a);
    const b = this.ref(e.b);
    // la restricción va después de la figura que tiene el lado, no entre sus vértices
    if (e.node && !inFunction(e.node, this.run) && !inLoop(e.node, this.run)) this._need(topStatement(e.node, this.run));
    const d = e.entity && info(this.run).decls.get(e.entity);
    if (d) {
      this._need(d.stmt);
      return e.entity;
    }
    return `[${a}, ${b}]`;
  }
  finish(stmtText) {
    const code = this.run.code;
    const edits = [...this.edits];
    const groups = new Map();
    for (const d of this.decls) {
      if (!groups.has(d.at)) groups.set(d.at, []);
      groups.get(d.at).push(d.text);
    }
    for (const [at, decl] of groups) {
      const ls = code.lastIndexOf('\n', at - 1) + 1;
      const atLineStart = code.slice(ls, at).trim() === '';
      edits.push(atLineStart ? { start: ls, end: ls, text: decl.map((t) => code.slice(ls, at) + t + '\n').join('') } : { start: at, end: at, text: decl.join(' ') + ' ' });
    }
    if (this.at != null && this.run.ast) {
      const [e] = insertStatement(this.run.ast, code, this.at, stmtText);
      if (e.start >= this.after) {
        this.stmtEdit = e;
        edits.push(e);
        return edits;
      }
    }
    let le = code.indexOf('\n', this.after);
    if (le < 0) le = code.length;
    const ls = code.lastIndexOf('\n', this.after - 1) + 1;
    const indent = code.slice(ls).match(/^[ \t]*/)[0];
    if (this.at != null) this.movedAfter = code.slice(0, this.after).split('\n').length;
    this.stmtEdit = { start: le, end: le, text: `\n${indent}${stmtText}` };
    edits.push(this.stmtEdit);
    return edits;
  }
}


// ---- dibujar pegado a la geometría ---------------------------------------------------

/**
 * Lo que se dibuja con clics pegados por el imán a la geometría (docs/DISENO.md
 * §4.6): un clic en un punto que ya existe usa ese punto (p, r1.points[1]…,
 * dando nombre a lo que haga falta) y uno sobre un lado o una circunferencia
 * crea un punto con nombre y la restricción que lo deja ahí (keepOnLine,
 * keepOnCircle). Si algo no se puede escribir así, el clic se queda en sus
 * números, como sin imán.
 * - name(base): nombre libre (lo usa también drawCode, para no repetir);
 * - point(p, { only: 'curve' }): la expresión del clic p (con p.snap), o null;
 * - empty: si no hay que escribir nada más que lo dibujado, en el cursor;
 * - finish(code): las ediciones, con lo dibujado (code) entre las
 *   declaraciones de los puntos nuevos y sus restricciones; stmt es la
 *   sentencia insertada y keeps, las restricciones creadas.
 */
export function drawBinder(run, at) {
  const w = new KeepWriter(run, at);
  const decls = [];
  const keeps = [];
  const done = new Map();
  const r1 = (v) => formatNumber(Math.round(v * 10) / 10);
  // si falla a medias, el escritor vuelve a como estaba
  const attempt = (f) => {
    const saved = { edits: w.edits.length, decls: w.decls.length, taken: w.taken, after: w.after, named: w.named && new Map(w.named) };
    try {
      return f();
    } catch (e) {
      if (!(e instanceof EditNotPossible)) throw e;
      w.edits.length = saved.edits;
      w.decls.length = saved.decls;
      Object.assign(w, { taken: saved.taken, after: saved.after, named: saved.named });
      return null;
    }
  };
  const name = (base) => {
    const n = nextName(run.code + w.taken, base);
    w.taken += ` ${n}`;
    return n;
  };
  const bind = (p, only) => {
    const s = p.snap;
    if (!s) return null;
    if (s.curve) {
      const c = s.curve;
      const expr = attempt(() => (c.circle ? w.circle(c.circle) : w.side(c.edge)));
      if (!expr) return null;
      const n = name('p');
      decls.push(`const ${n} = point(${r1(p.x)}, ${r1(p.y)});`);
      keeps.push(`${c.circle ? 'keepOnCircle' : 'keepOnLine'}(${n}, ${expr});`);
      return n;
    }
    if (only || !s.cand) return null;
    return attempt(() => w.ref(s.cand));
  };
  return {
    name,
    point(p, { only = null } = {}) {
      const k = `${only}|${p.x},${p.y}`;
      if (!done.has(k)) done.set(k, bind(p, only));
      return done.get(k);
    },
    get keeps() {
      return keeps;
    },
    get empty() {
      return !decls.length && !keeps.length && !w.edits.length && !w.decls.length && w.after <= (at ?? 0);
    },
    finish(code) {
      const text = [...decls, code, ...keeps].filter(Boolean).join('\n');
      const edits = w.finish(text);
      return { edits, stmt: w.stmtEdit, movedAfter: w.movedAfter };
    },
  };
}

// ---- operaciones booleanas desde el visor ------------------------------------------

/** Las cuatro operaciones: su nombre en la API y cómo se nombra en la interfaz. */
export const BOOLEAN_OPS = {
  union: { label: 'Unir', verb: 'unión' },
  subtract: { label: 'Restar', verb: 'resta' },
  intersection: { label: 'Intersecar', verb: 'intersección' },
  exclude: { label: 'Excluir', verb: 'exclusión' },
};

/**
 * Escribe const uN = op(a, b, …) con las figuras elegidas, en ese orden (en
 * subtract, a la primera se le quitan las demás). Las que no tienen nombre lo
 * reciben (const r1 = rect(…)); una pieza de otra booleana se escribe u.pieces[i]
 * si hay más de una. La sentencia va donde está el cursor (at) o, si ahí no se ven
 * las entradas, detrás de la última. build(refs), si se da, escribe la expresión
 * con los nombres de las figuras, en su orden (Construir formas).
 */
export function booleanEdits(op, items, run, at = null, build = null) {
  if (!BOOLEAN_OPS[op]) throw new EditNotPossible(`Operación desconocida: ${op}`);
  if (!run.ast) throw new EditNotPossible('El código tiene errores');
  const w = new KeepWriter(run, at);
  const found = [];
  for (const item of items) {
    if (item.kind === 'text') throw new EditNotPossible('Los textos no se combinan: elige solo figuras');
    if (item.kind !== 'path') throw new EditNotPossible('Elige solo figuras cerradas (rectángulos, círculos, polígonos…)');
    if (!item.closed) throw new EditNotPossible('Una línea abierta no se combina: elige figuras cerradas');
    const node = run.calls.get(item.userLoc);
    if (!node || node.type !== 'CallExpression' || node.callee.type !== 'Identifier') throw new EditNotPossible('No encuentro en el código la llamada que dibuja esa figura');
    if (inFunction(node, run) || inLoop(node, run)) throw new EditNotPossible(`Esa figura se dibuja dentro de una función o un bucle: guárdala en una constante (const r = ${node.callee.name}(…)) y escribe ${op}(…) a mano`);
    found.push({ item, node });
  }
  // los nombres nuevos, en el orden del código (r1 antes que r2); las entradas, en el de la selección
  for (const { node } of [...found].sort((p, q) => p.node.start - q.node.start)) w.figure(node, node.callee.name);
  const refs = [];
  for (const { item, node } of found) {
    const name = w.figure(node, node.callee.name);
    const ref = item.boolean && item.pieces > 1 ? `${name}.pieces[${item.piece}]` : name;
    if (!refs.includes(ref)) refs.push(ref);
  }
  if (refs.length < 2) throw new EditNotPossible(`Elige al menos dos figuras para la ${BOOLEAN_OPS[op].verb} (Mayús+clic añade a la selección)`);
  // con build, la expresión usa las figuras por su posición: no puede haber repetidas
  if (build && refs.length !== found.length) throw new EditNotPossible('Hay una figura repetida en la selección');
  const name = nextName(run.code + w.taken, 'u');
  const edits = w.finish(`const ${name} = ${build ? build(refs) : `${op}(${refs.join(', ')})`};`);
  return { edits, name, stmt: w.stmtEdit };
}

// ---- dar nombre a un objeto desde el árbol ----------------------------------------------

/**
 * Le da nombre a la llamada que dibuja un objeto: rect(…) pasa a
 * const r1 = rect(…), para poder usarlo después (r1.points[0], subtract(r1, …)).
 * Una pieza de una booleana nombra la booleana. Solo si la llamada es una
 * sentencia propia del nivel principal (fuera de funciones y bucles).
 * @returns {{ edits: Array, name: string }}
 */
export function nameFigureEdits(item, run) {
  if (!run.ast) throw new EditNotPossible('El código tiene errores');
  const node = run.calls.get(item.userLoc ?? item.loc);
  if (!node || node.type !== 'CallExpression' || node.callee.type !== 'Identifier') throw new EditNotPossible('No encuentro en el código la llamada que lo dibuja');
  const fn = node.callee.name;
  const have = callName(node, run);
  if (have) throw new EditNotPossible(`Ya se llama ${have}`);
  if (inFunction(node, run) || inLoop(node, run)) throw new EditNotPossible(`Se dibuja dentro de una función o un bucle: no se le puede poner nombre desde aquí`);
  const stmt = topStatement(node, run);
  if (!stmt || stmt.type !== 'ExpressionStatement' || stmt.expression !== node) throw new EditNotPossible(`${fn}(…) es parte de otra expresión: escribe const … = a mano`);
  const name = nextName(run.code, FIG_PREFIX[fn] || (fn === 'point' || fn === 'fixed' ? 'p' : 'f'));
  return { edits: [{ start: node.start, end: node.start, text: `const ${name} = ` }], name };
}

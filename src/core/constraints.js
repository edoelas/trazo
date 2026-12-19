// Restricciones desde el visor (fase 2 de la geometría).
//
// Una restricción no se guarda aparte: se ESCRIBE en el código. Aplicarla es
// reescribir la definición de un punto libre para quitarle grados de libertad;
// lo que le queda sigue siendo un literal con su tirador:
//
//   const d = point(400, 120);                          // libre: x e y
//   const d = pointOn(parallel(lineThrough(a, b), c), 210);  // paralela: solo 210
//
// Quién se adapta (ver README): el segundo elemento elegido se adapta al
// primero; de él se mueve un extremo libre (escrito con literales), que no sea
// el compartido con la referencia ni cree un ciclo; entre los válidos, el más
// cercano a donde se tocó, luego el que menos se usa, luego el final. Si el
// segundo no puede, se prueba con el primero. Todas las opciones válidas se
// ofrecen en orden («Mover el otro extremo»).
//
// Limitaciones de esta primera versión: los puntos que se reescriben deben
// estar en el nivel principal del código (no dentro de funciones ni bucles), y
// los que se usan como referencia deben tener nombre o ser [x, y] literales
// (estos reciben un nombre nuevo: const p1 = point(x, y)).

import * as walk from 'acorn-walk';
import { apply } from './scene.js';
import { itemHandles, asPoint, HANDLE_SPECS } from './handles.js';
import { EditNotPossible, numericLiteral, formatNumber, nextName, isFixedPoint } from './edits.js';

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);
const LINE_FNS = { line: 'segment', segment: 'segment', lineThrough: 'line', ray: 'ray' };

export const CONSTRAINTS = {
  horizontal: { label: 'Horizontal', needs: 'edge' },
  vertical: { label: 'Vertical', needs: 'edge' },
  parallel: { label: 'Paralela', needs: 'edge+edge' },
  perpendicular: { label: 'Perpendicular', needs: 'edge+edge' },
  online: { label: 'Sobre la recta', needs: 'point+edge' },
  onCircle: { label: 'Sobre la circunferencia', needs: 'point+circle' },
  coincident: { label: 'Coincidentes', needs: 'point+point' },
  alignH: { label: 'Misma altura', needs: 'point+point' },
  alignV: { label: 'Misma vertical', needs: 'point+point' },
  distance: { label: 'Distancia', needs: 'point+point' },
  distanceLine: { label: 'Distancia a la recta', needs: 'point+edge' },
  angle: { label: 'Ángulo', needs: 'edge+edge' },
  equal: { label: 'Misma longitud', needs: 'edge+edge' },
  fixed: { label: 'Fijo', needs: 'point' },
  free: { label: 'Liberar', needs: 'point' },
};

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

export function candidates(run, { guides = false } = {}) {
  const key = guides ? '__candsG' : '__cands';
  if (run[key]) return run[key];
  const scene = run.scene;
  const points = [];
  const edges = [];
  const circles = [];
  const edge = (item, a, b, shape, entity = null, node = null) => a && b && edges.push({ item, a, b, shape, entity, node });
  for (const item of scene.items) {
    if (item.kind === 'background') continue;
    if (item.kind === 'guide' && !guides) continue;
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
    if (spec && callNode) {
      // formas de la biblioteca: sus tiradores de punto
      const hs = itemHandles(item, scene);
      const hsP = itemHandles(item, scene);
      spec.handles.forEach((h, i) => {
        if (h.kind === 'point' && !LINE_FNS[hc.fn]) {
          // un punto de la figura: el centro de un círculo, la esquina de un rectángulo…
          const x = hsP.find((q) => q.key === `h${i}`);
          if (x) points.push(pointDesc(item, x, srcOf(callNode.arguments[h.idx[0]], run), x.ref));
          return;
        }
        if (h.kind === 'points') {
          const listNode = callNode.arguments[h.idx[0]];
          const elems = hs.filter((x) => x.key.startsWith(`h${i}.`));
          const ps = elems.map((x) => {
            const j = Number(x.key.split('.')[1]);
            const node = listNode && listNode.type === 'ArrayExpression' ? listNode.elements[j] : null;
            return pointDesc(item, x, srcOf(node, run), x.ref);
          });
          points.push(...ps);
          for (let k = 0; k + 1 < ps.length; k++) edge(item, ps[k], ps[k + 1], 'segment', null, callNode);
          if (item.closed && ps.length > 2) edge(item, ps[ps.length - 1], ps[0], 'segment', null, callNode);
        }
      });
      if (hc.fn === 'circle' || hc.fn === 'circleAround') {
        // circunferencia de la biblioteca: centro (h0) y radio (h1 está en el borde)
        const hs3 = itemHandles(item, scene);
        const c = points.find((q) => q.item === item);
        const rim = hs3.find((x) => x.key === 'h1');
        if (c && rim) {
          const rd = apply(item.matrix, rim);
          circles.push({ item, c, r: Math.hypot(rim.x - c.x, rim.y - c.y), rDoc: Math.hypot(rd.x - c.doc.x, rd.y - c.doc.y), node: callNode, entity: callName(callNode, run) });
        }
      }
      if (LINE_FNS[hc.fn]) {
        const hs2 = itemHandles(item, scene);
        const pa = hs2.find((x) => x.key === 'h0');
        const pb = hs2.find((x) => x.key === 'h1');
        if (pa && pb) {
          const a = pointDesc(item, pa, srcOf(callNode.arguments[0], run), pa.ref);
          const b = pointDesc(item, pb, srcOf(callNode.arguments[1], run), pb.ref);
          points.push(a, b);
          edge(item, a, b, LINE_FNS[hc.fn], callName(callNode, run));
        }
      }
      continue;
    }
    if (item.kind === 'path' && !item.lib) {
      // trazo escrito a mano: begin(p) / lineTo(p)
      const verts = [];
      let k = 0;
      item.segs.forEach((s) => {
        if (s.type === 'Z') return;
        const anchors = s.type === 'C' ? item.anchors.slice(k, k + 3) : item.anchors.slice(k, k + 1);
        k += anchors.length;
        const a = anchors[anchors.length - 1];
        const op = run.trace[a.op];
        const call = op && run.calls.get(op.loc);
        const node = call && !call.__fn ? call.arguments[a.arg[0]] : null;
        verts.push({ seg: s.type, p: pointDesc(item, a, srcOf(node, run), a.ref) });
      });
      verts.forEach((v) => points.push(v.p));
      for (let i = 1; i < verts.length; i++) if (verts[i].seg === 'L') edge(item, verts[i - 1].p, verts[i].p, 'segment');
      if (item.closed && verts.length > 2) edge(item, verts[verts.length - 1].p, verts[0].p, 'segment');
    }
  }
  run[key] = { points, edges, circles };
  return run[key];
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
  const sig = picks.map((p) => p.type).join('+');
  const out = Object.entries(CONSTRAINTS)
    .filter(([, c]) => c.needs === sig || c.needs === sig.split('+').reverse().join('+'))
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
  if (pick.type === 'point') return `punto ${pointLabel(pick.p)}`;
  if (pick.type === 'circle') return pick.c.entity ? `circunferencia ${pick.c.entity}` : `circunferencia de centro ${pointLabel(pick.c.c)}`;
  const it = pick.e.item;
  const hc = it.handleCall != null ? run.scene.hcalls[it.handleCall] : null;
  if (it.kind === 'guide') return { segment: 'segmento', line: 'recta', ray: 'semirrecta' }[it.shape] || 'guía';
  if (hc && LINE_FNS[hc.fn]) return `${hc.fn}(${pointLabel(pick.e.a)}, ${pointLabel(pick.e.b)})`;
  return hc ? `lado de ${hc.fn}()` : 'lado del trazo';
}

/** Cómo se llama un punto para el usuario. */
export function pointLabel(p) {
  if (p.src.type === 'name') return p.src.name;
  if (p.src.node) return `[${formatNumber(p.x)}, ${formatNumber(p.y)}] (línea ${lineOf(p.src.node)})`;
  return `(${formatNumber(p.x)}, ${formatNumber(p.y)})`;
}

/** El punto se puede reescribir: devuelve { node, stmt } o un motivo. */
function rewritable(p, run) {
  const s = p.src;
  if (s.type === 'name') {
    const d = s.decl;
    if (isFixedCall(d.init)) return { why: `${s.name} es fijo: quítale «Fijo» para moverlo` };
    if (!isLiteralPointCall(d.init) && !isLiteralPoint(d.init)) {
      return { why: isConstrained(p, run) ? `${s.name} ya tiene una restricción: libérala primero` : `${s.name} se calcula: no se puede mover` };
    }
    return { node: d.init, stmt: d.stmt };
  }
  if (s.type === 'literal') {
    if (inFunction(s.node, run) || inLoop(s.node, run)) return { why: `${pointLabel(p)} está dentro de una función o un bucle: todavía no se puede restringir` };
    return { node: s.node, stmt: topStatement(s.node, run) };
  }
  return { why: `${pointLabel(p)} se calcula: no se puede mover` };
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

/** Nombres de los que depende una constante (siguiendo otras constantes). */
function dependsOn(name, target, run, seen = new Set()) {
  if (name === target) return true;
  if (seen.has(name)) return false;
  seen.add(name);
  const d = info(run).decls.get(name);
  if (!d || !d.init) return false;
  let found = false;
  walk.full(d.init, (n) => {
    if (!found && n.type === 'Identifier' && dependsOn(n.name, target, run, seen)) found = true;
  });
  return found;
}

function uses(p, run) {
  if (p.src.type !== 'name') return 1;
  let n = 0;
  walk.full(run.ast, (x) => {
    if (x.type === 'Identifier' && x.name === p.src.name) n++;
  });
  return n;
}

/**
 * Contexto de una reescritura: referencias a otros puntos (por nombre, o
 * dando nombre a un [x, y] literal) que deben estar definidas antes de `stmt`.
 */
class Rewrite {
  constructor(run, target, moving) {
    this.run = run;
    this.target = target; // { node, stmt }
    this.moving = moving;
    this.edits = [];
    this.newDecls = [];
    this.insertAt = target.stmt.start;
    this.taken = '';
  }
  /** Texto con el que se escribe el punto p en la expresión nueva. */
  ref(p) {
    const s = p.src;
    if (s.type === 'name') {
      if (s.decl.stmt.start >= this.target.stmt.start) throw new EditNotPossible(`${s.name} se define después (línea ${lineOf(s.decl.stmt)}): muévelo antes`);
      if (this.moving.src.type === 'name' && dependsOn(s.name, this.moving.src.name, this.run)) {
        throw new EditNotPossible(`crearía un ciclo: ${s.name} depende de ${this.moving.src.name}`);
      }
      return { text: s.name, array: s.decl.init && s.decl.init.type === 'ArrayExpression' };
    }
    if (s.type === 'literal') {
      if (inFunction(s.node, this.run)) throw new EditNotPossible(`${pointLabel(p)} está dentro de una función: dale nombre fuera (const p = point(…))`);
      const prev = this.newDecls.find((d) => d.node === s.node);
      if (prev) return { text: prev.name, array: false };
      const name = nextName(this.run.code + this.taken, 'p');
      this.taken += ` ${name}`;
      this.newDecls.push({ name, node: s.node, x: p.x, y: p.y });
      this.edits.push({ start: s.node.start, end: s.node.end, text: name });
      this.insertAt = Math.min(this.insertAt, topStatement(s.node, this.run).start);
      return { text: name, array: false };
    }
    if (s.type === 'expr' && s.node && !s.node.__lib && !inFunction(s.node, this.run) && !inLoop(s.node, this.run)) {
      // Punto calculado sin nombre (lineTo(pointOn(…))): se saca a una constante justo antes de su sentencia
      const stmt = topStatement(s.node, this.run);
      const inTarget = s.node.start < this.target.node.end && s.node.end > this.target.node.start;
      if (this.run.ast.body.includes(stmt) && stmt.start <= this.target.stmt.start && !inTarget) {
        const prev = this.newDecls.find((d) => d.node === s.node);
        if (prev) return { text: prev.name, array: false };
        const name = nextName(this.run.code + this.taken, 'p');
        this.taken += ` ${name}`;
        this.newDecls.push({ name, node: s.node, at: stmt.start, expr: this.run.code.slice(s.node.start, s.node.end) });
        this.edits.push({ start: s.node.start, end: s.node.end, text: name });
        return { text: name, array: false };
      }
    }
    throw new EditNotPossible(`${pointLabel(p)} no tiene nombre: para usarlo en una restricción, guárdalo en una constante (const q = …)`);
  }
  coord(r, axis) {
    return r.array ? `${r.text}[${axis === 'x' ? 0 : 1}]` : `${r.text}.${axis}`;
  }
  /** Entidad (recta) de un lado: su constante si la tiene, o lineThrough(a, b). */
  line(e) {
    const d = e.entity && info(this.run).decls.get(e.entity);
    if (d && d.stmt.start < this.target.stmt.start && !(this.moving.src.type === 'name' && dependsOn(e.entity, this.moving.src.name, this.run))) {
      return e.entity;
    }
    return `lineThrough(${this.ref(e.a).text}, ${this.ref(e.b).text})`;
  }
  finish(text) {
    const code = this.run.code;
    const edits = text == null ? [...this.edits] : [...this.edits, { start: this.target.node.start, end: this.target.node.end, text }];
    // Literales: todos juntos en insertAt; expresiones: cada una antes de su sentencia
    const groups = new Map();
    for (const d of this.newDecls) {
      const at = d.expr != null ? d.at : this.insertAt;
      const text = d.expr != null ? `const ${d.name} = ${d.expr};` : `const ${d.name} = point(${formatNumber(d.x)}, ${formatNumber(d.y)}${d.fixed ? ', { fixed: true }' : ''});`;
      if (!groups.has(at)) groups.set(at, []);
      groups.get(at).push(text);
    }
    for (const [at, decl] of groups) {
      const ls = code.lastIndexOf('\n', at - 1) + 1;
      const atLineStart = code.slice(ls, at).trim() === '';
      edits.push(
        atLineStart
          ? { start: ls, end: ls, text: decl.map((t) => code.slice(ls, at) + t + '\n').join('') }
          : { start: at, end: at, text: decl.join(' ') + ' ' },
      );
    }
    return edits;
  }
}

const unit = (a, b) => {
  const n = Math.hypot(b.x - a.x, b.y - a.y);
  return n ? { x: (b.x - a.x) / n, y: (b.y - a.y) / n } : null;
};
const fmt = (v) => formatNumber(v, 0);

/**
 * Opciones para aplicar `kind` a la selección: lista de planes
 * [{ moving, to, edits, ghost, desc }] (la primera es la recomendada).
 * Lanza EditNotPossible con el motivo si no hay ninguna.
 */
export function planConstraint(kind, picks, run) {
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
      const [ax, , az] = s.decl.init.arguments;
      const node = s.decl.init;
      return [{ kind, moving: p, to: p, edits: [{ start: node.start, end: node.end, text: `point(${code.slice(ax.start, s.decl.init.arguments[1].end)})` }], ghost: ghost(p, p, null), desc: `${s.name} deja de ser fijo` }];
    }
    if (s.type === 'name' && isLiteralPointCall(s.decl.init)) {
      const last = s.decl.init.arguments[1];
      return [{ kind, moving: p, to: p, edits: [{ start: last.end, end: last.end, text: ', { fixed: true }' }], ghost: ghost(p, p, null), desc: `${s.name} queda fijo: no se arrastra ni lo mueven las restricciones` }];
    }
    if (s.type === 'literal' && !inFunction(s.node, run) && !inLoop(s.node, run)) {
      // [x, y] escrito en la llamada: recibe nombre y queda fijo
      const rw = new Rewrite(run, { node: s.node, stmt: topStatement(s.node, run) }, p);
      const r = rw.ref(p);
      rw.newDecls[0].fixed = true;
      return [{ kind, moving: p, to: p, edits: rw.finish(null), ghost: ghost(p, p, null), desc: `${r.text} queda fijo: no se arrastra ni lo mueven las restricciones` }];
    }
    throw new EditNotPossible(isConstrained(p, run) ? `${pointLabel(p)} ya depende de otros puntos: no se puede fijar` : `${pointLabel(p)} se calcula: no se puede fijar`);
  }

  if (kind === 'free') {
    const p = picks[0].p;
    const list = keepsOf(p, run);
    if (!list.length) throw new EditNotPossible(`${pointLabel(p)} no tiene ninguna restricción que quitar`);
    const edits = [];
    for (const c of list) edits.push(...deleteConstraintEdits(run, c));
    return [{ kind, edits, ghost: null, desc: `Se quitan ${list.length === 1 ? 'su restricción' : `sus ${list.length} restricciones`}: ${pointLabel(p)} vuelve a ser libre` }];
  }

  // el resto: una línea keep…() con el valor que se mide ahora (no se mueve nada
  // salvo lo que la relación obliga; el motor decide cómo)
  const w = new KeepWriter(run);
  const [A, B] = picks;
  const pts = (x) => (x.type === 'point' ? [x.p] : [x.e.a, x.e.b]);
  // se mide en las coordenadas en que se escriben los puntos, las del motor
  // (con scale o rotate no coinciden con las del lienzo)
  const P = (x) => x.p;
  const ang = (e) => Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x);
  let text;
  let desc;
  switch (kind) {
    case 'horizontal':
    case 'vertical':
      text = `${kind === 'horizontal' ? 'keepHorizontal' : 'keepVertical'}(${w.side(A.e)})`;
      desc = `el lado queda ${kind}`;
      break;
    case 'alignH':
    case 'alignV':
      text = `${kind === 'alignH' ? 'keepHorizontal' : 'keepVertical'}(${w.ref(A.p)}, ${w.ref(B.p)})`;
      desc = kind === 'alignH' ? 'los dos puntos quedan a la misma altura' : 'los dos puntos quedan en la misma vertical';
      break;
    case 'coincident':
      text = `keepCoincident(${w.ref(A.p)}, ${w.ref(B.p)})`;
      desc = 'los dos puntos coinciden';
      break;
    case 'parallel':
    case 'perpendicular':
      text = `${kind === 'parallel' ? 'keepParallel' : 'keepPerpendicular'}(${w.side(A.e)}, ${w.side(B.e)})`;
      desc = `los lados quedan ${kind === 'parallel' ? 'paralelos' : 'perpendiculares'}`;
      break;
    case 'online': {
      const [pt, ed] = A.type === 'point' ? [A, B] : [B, A];
      text = `keepOnLine(${w.ref(pt.p)}, ${w.side(ed.e)})`;
      desc = 'el punto queda sobre la recta';
      break;
    }
    case 'distance': {
      const d = Math.round(Math.hypot(P(B).x - P(A).x, P(B).y - P(A).y));
      text = `keepDistance(${w.ref(A.p)}, ${w.ref(B.p)}, ${d})`;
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
      const d = Math.round(Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / n);
      text = `keepDistance(${w.ref(pt.p)}, ${w.side(ed.e)}, ${d})`;
      desc = `distancia ${d} a la recta`;
      break;
    }
    case 'angle': {
      // si los lados se tocan, los dos salen del vértice común: se mide el ángulo
      // que se ve entre ellos (el interior), no el de sus direcciones
      let [ea, eb] = [A.e, B.e];
      const flip = (e) => ({ ...e, a: e.b, b: e.a, entity: null });
      const touch = (e, f) => (same(e.a, f.a) ? 'aa' : same(e.a, f.b) ? 'ab' : same(e.b, f.a) ? 'ba' : same(e.b, f.b) ? 'bb' : null);
      const t = touch(ea, eb);
      if (t && t[0] === 'b' && !ea.entity) ea = flip(ea);
      if (t && t[1] === 'b' && !eb.entity) eb = flip(eb);
      let deg = ((ang(eb) - ang(ea)) * 180) / Math.PI;
      deg = Math.round((((deg % 360) + 540) % 360) - 180);
      text = `keepAngle(${w.side(ea)}, ${w.side(eb)}, ${deg})`;
      desc = `ángulo ${Math.abs(deg)}°`;
      break;
    }
    case 'equal':
      text = `keepEqual(${w.side(A.e)}, ${w.side(B.e)})`;
      desc = 'los dos lados miden lo mismo';
      break;
    case 'onCircle': {
      const [pt, ci] = A.type === 'point' ? [A, B] : [B, A];
      text = `keepOnCircle(${w.ref(pt.p)}, ${w.circle(ci.c)})`;
      desc = 'el punto queda sobre la circunferencia';
      break;
    }
    default:
      throw new EditNotPossible(`«${CONSTRAINTS[kind]?.label ?? kind}» no se puede aplicar a esto`);
  }
  void pts;
  return [{ kind, edits: w.finish(text + ';'), ghost: null, desc: `${desc} · ${text}` }];
}

/** Restricciones keep…() de la última ejecución que usan el punto. */
// Trazo <-> geometría de construcción (la misma figura, sin pintar)
export const CONVERT = {
  line: { to: 'segment', label: 'Pasar a construcción' },
  circle: { to: 'circleAround', label: 'Pasar a construcción' },
  segment: { to: 'line', label: 'Pasar a trazo' },
  circleAround: { to: 'circle', label: 'Pasar a trazo' },
};

/** Cambios para convertir la llamada `id` (line ↔ segment, circle ↔ circleAround). */
export function convertEdits(run, id) {
  const node = run.calls.get(id);
  const fn = node && node.callee && node.callee.type === 'Identifier' ? node.callee.name : null;
  const conv = fn && CONVERT[fn];
  if (!conv) throw new EditNotPossible('Solo se convierten line(), circle(), segment() y circleAround()');
  const edits = [{ start: node.callee.start, end: node.callee.end, text: conv.to }];
  const args = node.arguments;
  // la construcción no tiene estilo: se quita el tercer argumento
  if ((fn === 'line' || fn === 'circle') && args.length > 2) edits.push({ start: args[1].end, end: args[args.length - 1].end, text: '' });
  return edits;
}

/** Restricciones keep…() de la última ejecución que usan el punto. */
export function keepsOf(p, run) {
  const sk = run.sketch;
  if (!sk || p.ref == null) return [];
  const v = sk.vars.find((x) => x.op === p.ref);
  if (!v) return [];
  return sk.constraints.filter((c) => constraintKeys(c).includes(v.key));
}

/** Claves de los puntos que usa una restricción. */
export function constraintKeys(c) {
  return c.refs.flatMap((r) => (r.type === 'p' ? [r.key] : r.type === 'l' ? [r.a, r.b] : [r.c]));
}

/** Quita la línea keep…() de una restricción (si es una sentencia propia del nivel principal). */
export function deleteConstraintEdits(run, c) {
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
 * literales) y la línea keep…() detrás de la última definición que usa.
 */
class KeepWriter {
  constructor(run) {
    this.run = run;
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
  side(e) {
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
    let le = code.indexOf('\n', this.after);
    if (le < 0) le = code.length;
    const ls = code.lastIndexOf('\n', this.after - 1) + 1;
    const indent = code.slice(ls).match(/^[ \t]*/)[0];
    edits.push({ start: le, end: le, text: `\n${indent}${stmtText}` });
    return edits;
  }
}

function ghost(moving, to, pivot) {
  const m = moving.m;
  return { from: moving.doc, to: apply(m, to), pivot: pivot ? pivot.doc : null };
}


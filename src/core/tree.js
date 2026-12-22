// Árbol de la escena: los objetos agrupados según el código que los dibujó.
//
// El runtime anota cada acción con su ámbito (scopes): la llamada a una
// función del usuario, el bucle y la vuelta en que ocurrió, anidados en el
// orden real de ejecución. Aquí se convierten en un árbol para el panel:
//
//   Escena
//   ├─ Rectángulo                 (dibujado en el nivel superior)
//   ├─ carta()          L40       (una llamada a una función del usuario)
//   │  ├─ Texto «Dragón…»
//   │  └─ for           L52       (un bucle, con sus vueltas)
//   │     ├─ #0  …
//   │     └─ #1  …
//   └─ forEach(…)       L60       (las llamadas de una función pasada a forEach, map…)
//      ├─ #0 …
//
// Un grupo con un solo hijo se sustituye por ese hijo, que se lleva el nombre
// del grupo como etiqueta (p. ej. «Rectángulo · marco()»): menos niveles sin
// perder de dónde viene. Los objetos de la biblioteca (circle, text…) no
// enseñan su código por dentro, sino sus partes (itemParts): al desplegarlos,
// un enlace a cada point() que usan y los demás valores como atributos.
//
// Los puntos declarados con point() salen donde se declaran, con lo que les
// deja el motor (fijo, definido, grados de libertad); los que calcula la
// biblioteca (midpoint, intersectionPoint…), con la etiqueta «calculado».

import { geometryParams } from './params.js';
import { formatNumber } from './edits.js';

const CALL_LABEL = {
  union: 'Unión',
  subtract: 'Resta',
  intersection: 'Intersección',
  exclude: 'Exclusión',
  circle: 'Circunferencia',
  ellipse: 'Elipse',
  rect: 'Rectángulo',
  roundRect: 'Rectángulo redondeado',
  rectCenter: 'Rectángulo',
  polygon: 'Polígono',
  regularPolygon: 'Polígono regular',
  star: 'Estrella',
  polyline: 'Sucesión de líneas',
  line: 'Línea',
  ray: 'Semirrecta',
  lineThrough: 'Recta',
  guideX: 'Guía vertical',
  guideY: 'Guía horizontal',
  circleThrough: 'Circunferencia',
  parallel: 'Paralela',
  perpendicular: 'Perpendicular',
  text: 'Texto',
  textBox: 'Texto',
  point: 'Punto',
  midpoint: 'Punto medio',
  intersectionPoint: 'Corte',
  pointOn: 'Punto sobre',
  project: 'Proyección',
  mirror: 'Simétrico',
  background: 'Fondo',
};
const KIND_LABEL = { path: 'Trazo', point: 'Punto', background: 'Fondo', text: 'Texto' };
const LOOP_LABEL = {
  ForStatement: 'for',
  ForInStatement: 'for…in',
  ForOfStatement: 'for…of',
  WhileStatement: 'while',
  DoWhileStatement: 'do…while',
};

/** Texto sin marcado, corto, para la etiqueta de un texto. */
function preview(item) {
  let t = String(item.content || '');
  if (item.markup) t = t.replace(/\{:[\w-]+:\}/g, '◆').replace(/\{[^|{}]*\|/g, '').replace(/\\(.)/g, '$1').replace(/\*\*|~~|__|[*}]/g, '');
  t = t.replace(/\s+/g, ' ').trim();
  return t.length > 28 ? t.slice(0, 27) + '…' : t;
}

/** Nombre, tipo e icono de un objeto. */
function itemInfo(item, run) {
  const call = run.calls.get(item.userLoc ?? item.loc);
  const fn = call && call.callee && call.callee.name;
  let label = KIND_LABEL[item.kind] || item.kind;
  if (item.kind === 'path') label = item.closed ? 'Forma' : 'Trazo';
  if (fn && CALL_LABEL[fn]) label = CALL_LABEL[fn];
  else if (fn && item.lib) label = `${fn}()`;
  // una booleana con varias piezas: cada pieza es un objeto
  if (item.boolean && item.pieces > 1) label += ` · pieza ${item.piece + 1} de ${item.pieces}`;
  const icon =
    item.kind === 'text' ? 'textT' : item.kind === 'point' ? 'point' : item.kind === 'background' ? 'paint' : fn === 'circle' || fn === 'ellipse' ? 'circle' : fn === 'rect' || fn === 'rectCenter' ? 'rectSharp' : fn === 'roundRect' ? 'rectRound' : fn === 'line' || fn === 'segment' ? 'line' : item.closed ? 'polygon' : 'bezier';
  return {
    label,
    name: call && call.__name ? call.__name : null,
    detail: item.kind === 'text' ? `«${preview(item)}»` : null,
    line: call ? call.loc.start.line : null,
    icon,
  };
}

/**
 * Etiquetas de un punto: «calculado» si lo pone la biblioteca; si es tuyo,
 * «fijo» o lo que le deja el motor («definido», «1 GDL»…).
 */
function pointTags(item, run) {
  if (item.lib) return ['calculado'];
  const op = item.anchors[0]?.ref;
  if (run.trace?.[op]?.data?.fixed) return ['fijo'];
  const v = (run.sketch?.vars || []).find((x) => x.op === op);
  if (!v || v.fixed || v.dof == null) return [];
  return [v.dof === 0 ? 'definido' : `${v.dof} GDL`];
}

/**
 * @param {object} run  ejecución: scene, scopes, calls, loops, fns (y, para
 *   las etiquetas de los puntos, trace y sketch)
 * @returns {object} raíz: { key, type: 'root', children, ids }
 *   cada nodo: { key, type: 'item'|'fn'|'loop'|'iter'|'group', label, name?, detail?,
 *   tags: [], line, icon, children, ids (objetos que contiene), itemId? }
 */
export function buildTree(run) {
  const root = { key: '', type: 'root', label: 'Escena', tags: [], children: [], ids: [] };
  const scene = run && run.scene;
  if (!scene) return root;
  const scopes = run.scopes || [];
  const fns = run.fns || new Map();
  const nodes = new Map();

  const lineOf = (n) => (n && n.loc ? n.loc.start.line : null);
  const scopeNode = (sid) => {
    if (sid == null || sid < 0 || !scopes[sid]) return root;
    let n = nodes.get(sid);
    if (n) return n;
    const s = scopes[sid];
    const parent = scopeNode(s.p);
    if (s.k === 'f') {
      const fn = fns.get(s.id);
      const name = fn && fn.__label;
      const site = s.site != null ? run.calls.get(s.site) : null;
      n = { type: 'fn', fid: s.id, anon: !name, via: fn && fn.__via, label: `${name || (fn && fn.__via) || 'función'}()`, line: name && site && !site.__lib ? lineOf(site) : lineOf(fn), icon: 'fn' };
    } else if (s.k === 'l') {
      const loop = run.loops.get(s.id);
      n = { type: 'loop', label: LOOP_LABEL[loop && loop.type] || 'bucle', line: lineOf(loop), icon: 'repeat' };
    } else {
      n = { type: 'iter', label: `#${s.n}`, line: null, icon: 'hash' };
    }
    n.seg = `${s.k}${s.id}${s.k === 'i' ? `.${s.n}` : ''}`;
    n.tags = [];
    n.children = [];
    nodes.set(sid, n);
    parent.children.push(n);
    return n;
  };

  for (const item of scene.items) {
    if (item.guide && item.kind !== 'guide' && item.kind !== 'point') continue;
    const info = itemInfo(item, run);
    // geometría de construcción: se lista (se puede elegir y restringir) con su etiqueta
    const cons = item.kind === 'guide' || item.construction;
    const tags = cons ? ['construcción'] : item.kind === 'point' ? pointTags(item, run) : [];
    if (cons) info.icon = 'construction';
    // sus partes se calculan al desplegarlo (itemParts): lazy
    const leaf = { type: 'item', key: item.id, itemId: item.id, ...info, tags, children: [], ids: [item.id], lazy: item.kind !== 'background' };
    scopeNode(item.sc).children.push(leaf);
  }

  groupCallbacks(root);
  finish(root, '');
  return root;
}

/**
 * Las llamadas a una función sin nombre (la de un forEach, un map…) se
 * reúnen en un grupo, con una entrada por llamada: como las vueltas de un bucle.
 */
function groupCallbacks(node) {
  const out = [];
  const groups = new Map();
  for (const c of node.children) {
    if (c.type === 'fn' && c.anon) {
      let g = groups.get(c.fid);
      if (!g) {
        g = { type: 'group', label: `${c.via || 'función'}(…)`, line: c.line, icon: 'repeat', seg: `g${c.fid}`, tags: [], children: [] };
        groups.set(c.fid, g);
        out.push(g);
      }
      c.type = 'iter';
      c.icon = 'hash';
      c.label = `#${g.children.length}`;
      c.line = null;
      c.seg = `${c.seg}.${g.children.length}`;
      g.children.push(c);
    } else out.push(c);
  }
  node.children = out;
  for (const c of out) groupCallbacks(c);
}

/** Pliega los grupos de un solo hijo, pone claves estables y junta los ids. */
function finish(node, prefix) {
  const seen = new Map();
  node.children = node.children.map((c) => {
    if (c.type !== 'item') {
      // clave: posición en el código y orden entre hermanos iguales (estable entre ejecuciones)
      const k = seen.get(c.seg) || 0;
      seen.set(c.seg, k + 1);
      c.key = `${prefix}/${c.seg}${k ? `~${k}` : ''}`;
      finish(c, c.key);
      if (c.children.length === 1) {
        const only = c.children[0];
        only.tags = [c.label, ...c.tags, ...only.tags];
        // una función plegada: mejor la línea de la llamada (distingue llamadas iguales)
        if (only.line == null || (c.type === 'fn' && c.line != null)) only.line = c.line;
        return only;
      }
    }
    return c;
  });
  if (node.type !== 'item') node.ids = node.children.flatMap((c) => c.ids);
}

const num = (v) => formatNumber(v, 2);

/** Valores de una fila de Detalles, cortos: «120» o «x 40 · y 40». */
function fieldsText(row) {
  const f = row.fields || [];
  if (f.length === 1 && f[0].name === row.label) return num(f[0].v);
  return f.map((x) => `${x.name} ${num(x.v)}`).join(' · ');
}

/**
 * Partes de un objeto, para desplegarlo en el árbol: las filas de Detalles
 * (geometryParams). Un punto que sale de un point() es un enlace a ese punto
 * ({ type: 'link', target }); lo demás, un atributo de solo lectura
 * ({ type: 'attr' }, con «calculado» si no se puede cambiar escribiendo).
 */
export function itemParts(run, itemId) {
  const scene = run && run.scene;
  const item = scene && scene.items.find((it) => it.id === itemId);
  if (!item || item.kind === 'background') return [];
  let rows;
  try {
    rows = geometryParams(item, run).rows;
  } catch {
    return [];
  }
  const points = new Map(scene.items.filter((it) => it.kind === 'point').map((it) => [it.anchors[0]?.ref, it]));
  return rows.map((row) => {
    const key = `${itemId}>${row.key}`;
    // (la posición de un punto es suya: no se enlaza a sí mismo)
    const target = row.ref != null && item.kind !== 'point' ? points.get(row.ref) : null;
    if (target) {
      const info = itemInfo(target, run);
      return { type: 'link', key, target: target.id, label: row.label, name: info.name, detail: info.label, tags: pointTags(target, run), line: info.line, icon: 'link', ids: [target.id], children: [] };
    }
    const calc = (row.fields || []).length > 0 && row.fields.every((f) => !f.editable);
    const reason = (row.fields || []).find((f) => f.reason)?.reason || null;
    return { type: 'attr', key, owner: itemId, label: row.label, name: null, detail: fieldsText(row), tags: calc ? ['calculado'] : [], reason, line: null, icon: 'hash', ids: [itemId], children: [] };
  });
}

/** Claves de los grupos que contienen un objeto (para desplegar hasta él). */
export function pathTo(root, itemId) {
  const path = [];
  const walk = (n) => {
    if (n.itemId === itemId) return true;
    for (const c of n.children) {
      if (walk(c)) {
        if (n.type !== 'root') path.unshift(n.key);
        return true;
      }
    }
    return false;
  };
  return walk(root) ? path : null;
}

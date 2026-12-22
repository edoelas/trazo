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
//
// Una booleana es un nodo con enlaces a sus entradas y sus piezas dentro; sus
// entradas llevan la etiqueta «en Resta» (o la que sea). Las restricciones
// (constraintGroup) se despliegan en enlaces a lo que relacionan, y cada
// objeto enlaza a las restricciones en las que interviene. Un enlace es
// { type: 'link', target (objeto) | consKey (restricción) }: no se despliega.

import { geometryParams } from './params.js';
import { formatNumber } from './edits.js';
import { booleanConsumed, booleanDirectInputs } from './handles.js';
import { constraintList } from './sketch.js';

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

/** Nombre de la booleana de una acción 'consumed' (Resta, Unión…) y su variable. */
function booleanName(run, c) {
  const call = run.calls?.get(run.trace?.[c]?.loc);
  const fn = call && call.callee && call.callee.name;
  return { label: CALL_LABEL[fn] || 'Booleana', name: call && call.__name ? call.__name : null, line: call ? call.loc.start.line : null };
}

/** Enlace a un objeto de la escena. */
function linkTo(run, target, key, label) {
  const info = itemInfo(target, run);
  const tags = target.kind === 'point' ? pointTags(target, run) : [];
  return { type: 'link', key, target: target.id, label, name: info.name, detail: info.label, tags, line: info.line, icon: 'link', ids: [target.id], children: [] };
}

/** Enlaces a las entradas de una booleana (las de dentro de otra booleana, por sus piezas). */
function inputLinks(run, piece, prefix) {
  return booleanDirectInputs(piece, run).map((inp, i) => linkTo(run, inp, `${prefix}>in${i}`, 'entrada'));
}

/**
 * @param {object} run  ejecución: scene, scopes, calls, loops, fns (y, para
 *   las etiquetas de los puntos y las booleanas, trace y sketch)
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

  const bools = new Map(); // acción 'consumed' -> nodo de la booleana (si tiene varias piezas)
  for (const item of scene.items) {
    if (item.guide && item.kind !== 'guide' && item.kind !== 'point') continue;
    const info = itemInfo(item, run);
    // geometría de construcción: se lista (se puede elegir y restringir) con su etiqueta
    const cons = item.kind === 'guide' || item.construction;
    const tags = cons ? ['construcción'] : item.kind === 'point' ? pointTags(item, run) : [];
    if (cons) info.icon = 'construction';
    // entrada de una booleana: ya no se pinta por sí misma
    if (item.consumedBy != null) tags.push(`en ${booleanName(run, item.consumedBy).label}`);
    // sus partes se calculan al desplegarlo (itemParts): lazy
    const leaf = { type: 'item', key: item.id, itemId: item.id, ...info, tags, children: [], ids: [item.id], lazy: item.kind !== 'background' };
    // las piezas de una booleana van juntas, dentro de su nodo, tras los enlaces a sus entradas
    if (item.boolean && item.pieces > 1) {
      const c = booleanConsumed(item, run);
      let g = bools.get(c);
      if (!g) {
        const b = booleanName(run, c);
        g = { type: 'group', label: b.label, name: b.name, line: b.line, icon: 'polygon', seg: `b${c}`, tags: [], children: inputLinks(run, item, `in:${item.id}`) };
        bools.set(c, g);
        scopeNode(item.sc).children.push(g);
      }
      leaf.label = `pieza ${item.piece + 1} de ${item.pieces}`;
      leaf.name = null;
      g.children.push(leaf);
      continue;
    }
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
    if (c.type !== 'item' && c.type !== 'link') {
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
  // (lo que enlaza un grupo no es suyo)
  if (node.type !== 'item') node.ids = node.children.filter((c) => c.type !== 'link').flatMap((c) => c.ids);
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
  // las restricciones en las que interviene
  const cons = (run.sketch && !run.error ? constraintList(run) : [])
    .filter((c) => c.ids.includes(itemId))
    .map((c) => ({ type: 'link', key: `${itemId}>cons:${c.key}`, consKey: c.key, label: 'restricción', name: c.text, detail: c.label, tags: c.ok ? [] : ['no se cumple'], bad: !c.ok, line: c.line, icon: 'link', ids: c.ids, children: [] }));
  // una pieza de una booleana: sus vértices son cortes calculados; importa de qué sale
  // (con varias piezas, las entradas están en el nodo de la booleana)
  if (item.boolean) return [...(item.pieces > 1 ? [] : inputLinks(run, item, itemId)), ...cons];
  let rows;
  try {
    rows = geometryParams(item, run).rows;
  } catch {
    return cons;
  }
  const points = new Map(scene.items.filter((it) => it.kind === 'point').map((it) => [it.anchors[0]?.ref, it]));
  return rows.map((row) => {
    const key = `${itemId}>${row.key}`;
    // (la posición de un punto es suya: no se enlaza a sí mismo)
    const target = row.ref != null && item.kind !== 'point' ? points.get(row.ref) : null;
    if (target) return linkTo(run, target, key, row.label);
    const calc = (row.fields || []).length > 0 && row.fields.every((f) => !f.editable);
    const reason = (row.fields || []).find((f) => f.reason)?.reason || null;
    // (un punto fijo no se calcula: no se puede mover porque es fijo)
    const tag = !calc ? [] : /^Punto fijo/.test(reason || '') ? ['fijo'] : ['calculado'];
    return { type: 'attr', key, owner: itemId, label: row.label, name: null, detail: fieldsText(row), tags: tag, reason, line: null, icon: 'hash', ids: [itemId], children: [] };
  }).concat(cons);
}

/**
 * Grupo «Restricciones» del árbol (null si no hay): una fila por restricción,
 * que se despliega en enlaces a lo que relaciona («a–b → Punto a»…).
 */
export function constraintGroup(run) {
  const list = run && run.sketch && !run.error ? constraintList(run) : [];
  if (!list.length) return null;
  const items = new Map(run.scene.items.map((it) => [it.id, it]));
  const sk = run.sketch;
  const bad = list.filter((c) => !c.ok).length;
  const children = list.map((c) => {
    const key = `cons:${c.key}`;
    const links = [];
    const seen = new Set();
    c.targets.forEach((t, i) =>
      t.ids.forEach((id) => {
        const it = items.get(id);
        if (!it || seen.has(`${t.label}|${id}`)) return;
        seen.add(`${t.label}|${id}`);
        links.push(linkTo(run, it, `${key}>${i}.${links.length}`, t.label));
      }),
    );
    return { type: 'constraint', key, consKey: c.key, label: c.label, name: c.text, detail: c.names, tags: c.ok ? [] : ['no se cumple'], bad: !c.ok, icon: c.icon, line: c.line, ids: c.ids, children: links };
  });
  const free = sk.total == null ? '' : sk.total === 0 ? 'todo definido' : `${sk.total} grado${sk.total === 1 ? '' : 's'} de libertad`;
  return {
    type: 'constraints',
    key: 'cons',
    label: 'Restricciones',
    name: '',
    detail: free,
    tags: bad ? [`${bad} no se cumple${bad === 1 ? '' : 'n'}`] : [],
    bad: bad > 0,
    icon: 'constrain',
    line: null,
    ids: [...new Set(list.flatMap((c) => c.ids))],
    children,
  };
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

// ---- buscar en el árbol ------------------------------------------------------------------

/** Minúsculas y sin tildes: «Línea» y «linea» son lo mismo al buscar. */
const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Lo que se busca de una fila: lo que se lee en ella (etiqueta, nombre, detalle, marcas). */
function searchText(n) {
  return fold([n.label, n.name, n.detail, ...n.tags, n.type === 'constraint' ? 'restriccion' : ''].join(' '));
}

/** Una palabra coincide tal cual o sin su plural («puntos», «restricciones»). */
function termMatches(text, t) {
  if (text.includes(t)) return true;
  if (t.length > 3 && t.endsWith('es') && text.includes(t.slice(0, -2))) return true;
  return t.length > 3 && t.endsWith('s') && text.includes(t.slice(0, -1));
}

/**
 * Filtra el árbol: quedan las filas que tienen todas las palabras buscadas
 * (sin distinguir mayúsculas ni tildes) y los grupos que las contienen, que se
 * despliegan. Una fila que coincide se queda entera (con lo que tenga dentro).
 * Las partes de un objeto y lo que enlaza una restricción no se buscan: el
 * objeto o la restricción ya dicen qué son.
 *
 * Como las marcas de las filas también cuentan, se filtra por tipo: «puntos»,
 * «construcción», «no se cumple», «fijo», «calculado»…
 *
 * @returns {{ root: object, open: Set<string>, hits: Set<string> } | null}
 *   null si no se busca nada; root: copia filtrada (los nodos que coinciden
 *   son los originales); open: grupos que desplegar; hits: filas que coinciden
 */
export function filterTree(root, query) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length || !root) return null;
  const open = new Set();
  const hits = new Set();
  const walk = (n) => {
    const text = searchText(n);
    if (terms.every((t) => termMatches(text, t))) {
      hits.add(n.key);
      return n;
    }
    if (n.type === 'item' || n.type === 'constraint' || n.type === 'link' || n.type === 'attr') return null;
    const kids = n.children.map(walk).filter(Boolean);
    if (!kids.length) return null;
    open.add(n.key);
    return { ...n, children: kids };
  };
  const kids = root.children.map(walk).filter(Boolean);
  return { root: { ...root, children: kids }, open, hits };
}

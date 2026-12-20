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
// perder de dónde viene. Los objetos de la biblioteca (circle, text…) son
// hojas: su interior no se muestra.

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
 * @param {object} run  ejecución: scene, scopes, calls, loops, fns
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
    // los puntos sueltos no se listan (también llevan item.guide); la construcción sí
    if (item.guide && item.kind !== 'guide') continue;
    const info = itemInfo(item, run);
    // geometría de construcción: se lista (se puede elegir y restringir) con su etiqueta
    const cons = item.kind === 'guide' || item.construction;
    const tags = cons ? ['construcción'] : [];
    if (cons) info.icon = 'construction';
    const leaf = { type: 'item', key: item.id, itemId: item.id, ...info, tags, children: [], ids: [item.id] };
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

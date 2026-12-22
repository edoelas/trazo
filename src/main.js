// la fuente de la interfaz y del código (monoespaciada)
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import './style.css';
import { createEditor, editorInput, setTyping, applyOffsetEdits, setErrorMarker, lineRangeDecoration, setEditorAppearance, useLF, monaco } from './editor.js';
import { icon } from './icons.js';
import { escapeHtml } from './html.js';
import { siblings, DEFAULT_MARGIN, apply, contentBounds } from './core/scene.js';
import { previewInfo } from './core/preview.js';
import { resolveOptions, unsetOptions, optionsEdits } from './core/options.js';
import { Runner } from './runner.js';
import { Viewer } from './viewer.js';
import { Inspector } from './inspector.js';
import { exporters, download } from './export/index.js';
import { setStyleLocal, setStyleAtOrigin, constructionEdits, insertStatement, nextName, formatNumber, deleteItemEdits, outerCall, EditNotPossible } from './core/edits.js';
import { REFERENCE } from './api.d.js';
import { constraintKey } from './core/solver.js';
import { itemHandles, handleTargets, handleEdits, anchorTarget, anchorEdits, movablePoints, moveEdits, dragNote, booleanMoveParts } from './core/handles.js';
import { pickAt, availableConstraints, planConstraint, pickLabel, CONSTRAINTS, CONSTRAINT_TOOLS, constraintToolStep, deleteConstraintEdits, booleanEdits, BOOLEAN_OPS } from './core/constraints.js';
import { addGuideLineEdits } from './core/guidelines.js';
import { geometryParams, constraintDims } from './core/params.js';
import { writeBackEdits, solvedLiterals, constraintList, constraintMarks } from './core/sketch.js';
import { EXAMPLE } from './example.js';
import { EXAMPLES } from './examples.js';
import { SceneTree } from './tree-view.js';
import { StylePop } from './style-pop.js';
import { snapTargets } from './core/snap.js';
import { DocStore, fileName, ago } from './docs.js';
import { shareUrl, readShareHash } from './share.js';
const $ = (sel) => document.querySelector(sel);

// localStorage puede no existir o lanzar (p. ej. en un marco aislado)
const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  // false si no se pudo (almacenamiento lleno o no disponible): DocStore avisa
  set(k, v) {
    try {
      localStorage.setItem(k, v);
      return true;
    } catch {
      return false;
    }
  },
  keys() {
    try {
      return Object.keys(localStorage);
    } catch {
      return [];
    }
  },
  remove(k) {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};

// Dibujos guardados en el navegador (varios; el abierto se recuerda)
// los avisos se muestran cuando la página ya está montada (pueden llegar al arrancar)
const docs = new DocStore(store, { onProblem: (text) => queueMicrotask(() => hint(text, { label: 'Entendido', run: () => {} })) });
let currentDoc = docs.init(EXAMPLE);

// ---- estado -------------------------------------------------------------------

let lastRun = null; // última ejecución con código analizable
// por qué no se puede editar desde el visor ahora (null: se puede): un error de
// sintaxis, o una ejecución que no terminó (se ve la imagen anterior, que ya no
// corresponde al código)
let editBlocked = null;
const SYNTAX_BLOCK = 'Corrige el error de sintaxis para editar desde el visor';
const FAILED_BLOCK = 'La última ejecución no terminó: se ve la imagen anterior. Corrige el código para editar desde el visor';
let selectedId = null;
let multiSel = new Set(); // los demás seleccionados (Mayús o Ctrl + clic, marco, Ctrl+A)
let autoRun = true;
let applyingEdit = false;
// Boceto: puntos que el motor debe mover lo menos posible (los que se están
// editando desde el visor o Detalles) y si toca escribir en el código las
// posiciones resueltas (al terminar una edición desde la interfaz)
let solvePin = [];
let moving = null; // figura que se está moviendo entera: { id, pts }
let dragging = false;
let writeBackDue = false;
let pendingEdit = null; // (run) => edits ; se aplica cuando la ejecución está al día
let debounce = null;
let pendingSelect = null; // seleccionar lo creado con una herramienta al terminar la ejecución

// ---- componentes ----------------------------------------------------------------

const editor = createEditor($('#editor'), docs.load(currentDoc));
const model = editor.getModel();
// lo que se escriba desde el visor va al cursor: al abrir, al final del código
editor.setPosition(model.getPositionAt(model.getValue().length));
const selectionDecos = editor.createDecorationsCollection();

// ---- números que ha cambiado el motor -------------------------------------------
// Si las restricciones mandan sobre un número escrito (el ancho de un rect, la x
// de un point) porque lo cambian o lo fijan del todo, el editor lo tacha, pone
// detrás el valor calculado y dice qué restricción manda: cambiarlo ahí no
// tendría efecto (docs/DISENO.md §4.3). Se escribe con la acción rápida (Ctrl+.) o con
// «Escribir los valores resueltos» del menú del editor.
let solvedIds = []; // decoraciones del modelo, en el mismo orden que solvedMarks
let solvedMarks = [];

function markSolved(run) {
  if (run.version !== model.getVersionId()) return; // el código ya cambió: la próxima ejecución las pone
  solvedMarks = solvedLiterals(run);
  solvedIds = model.deltaDecorations(
    solvedIds,
    solvedMarks.map((m) => {
      const a = model.getPositionAt(m.start);
      const b = model.getPositionAt(m.end);
      const range = new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column);
      const common = { hoverMessage: { value: solvedHover(m) }, stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges };
      // ya dice lo que vale (p. ej. tras arrastrar, el motor lo reescribió): solo el recuadro azul
      if (!m.changed) return { range, options: { ...common, inlineClassName: 'solved-same' } };
      return {
        range,
        options: {
          ...common,
          inlineClassName: 'solved-literal',
          after: { content: `→ ${m.text}`, inlineClassName: 'solved-after' },
          // también en la barra de desplazamiento, para verlas en un código largo
          overviewRuler: { color: 'rgba(255, 107, 107, 0.8)', position: monaco.editor.OverviewRulerLane.Right },
        },
      };
    }),
  );
}

function solvedHover(m) {
  const head = `**Vale ${m.text}.** ${m.why}`;
  // el mismo número llega a varias figuras: al cambiarlo, cambian todas
  const shared = m.shared ? `\n\n**Lo usan ${m.shared} figuras** (un bucle o varias llamadas): es un solo número en el código, así que cambian todas. Para cambiar solo una, dale su propio número.` : '';
  if (!m.changed) return `${head}: cambiarlo aquí no tiene efecto; cambia la restricción.${shared}`;
  return `${head}; el código aún dice ${m.was}. Escríbelo con la acción rápida (Ctrl+.).${shared}`;
}

/** Ediciones que escriben los valores calculados que no coinciden, donde están ahora las marcas (i: solo esa). */
function solvedEdits(i = null) {
  const out = [];
  solvedIds.forEach((id, k) => {
    const r = model.getDecorationRange(id);
    if (!r || !solvedMarks[k].changed || (i != null && k !== i)) return;
    out.push({ start: model.getOffsetAt(r.getStartPosition()), end: model.getOffsetAt(r.getEndPosition()), text: solvedMarks[k].text });
  });
  return out;
}

function writeSolved(i = null) {
  const edits = solvedEdits(i);
  if (!edits.length) return;
  editor.pushUndoStop();
  applyEdits(edits, { writing: true });
  editor.pushUndoStop();
}

monaco.languages.registerCodeActionProvider('javascript', {
  provideCodeActions(m, range) {
    const actions = [];
    if (m !== model) return { actions, dispose() {} };
    const cmd = (title, args) => ({ title, kind: 'quickfix', isPreferred: args.length === 1, command: { id: writeSolvedCmd, title, arguments: args } });
    solvedIds.forEach((id, k) => {
      const r = model.getDecorationRange(id);
      if (r && solvedMarks[k].changed && monaco.Range.areIntersectingOrTouching(r, range)) actions.push(cmd(`Escribir el valor resuelto (${solvedMarks[k].text})`, [k]));
    });
    if (actions.length && solvedMarks.filter((x) => x.changed).length > 1) actions.push(cmd('Escribir todos los valores resueltos', []));
    return { actions, dispose() {} };
  },
});
const writeSolvedCmd = editor.addCommand(0, (_ctx, k) => writeSolved(k ?? null));
editor.addAction({
  id: 'trazo.writeSolved',
  label: 'Escribir los valores resueltos por las restricciones',
  contextMenuGroupId: '1_modification',
  run: () => writeSolved(),
});

const runner = new Runner(onResult, { margin: () => settings.margin, dimScale: () => settings.dimScale / 100 });

const viewer = new Viewer($('#viewer'), {
  select: (id, opts = {}) => select(id, { add: !!opts.add }),
  selectBox: (box) => selectBox(box),
  // líneas guía: arrastrar desde una regla escribe guideX / guideY (luego son construcción)
  guideAdd: (axis, v) => guideOp((run) => addGuideLineEdits(axis, v, run, 2, insertOffset())),
  dimSelect: (dm) => dm.cons && selectConstraint(dm.cons),
  consSelect: (key) => selectConstraint(key),
  // cotas de las restricciones: el valor se escribe en su literal del código
  dimEdit: (k, v) => guideOp((run) => {
    const dm = constraintDims(run)[k];
    if (!dm || !dm.edits) throw new EditNotPossible(dm?.reason || 'Esta cota no se puede cambiar desde el visor');
    return dm.edits(v);
  }),
  toolPoints: (tool, n) => updateDrawBar(tool, n),
  pick: (doc) => consPick(doc),
  pickPreview: (doc) => consPreview(doc),
  specHandles: (item) => (lastRun?.scene ? itemHandles(item, lastRun.scene) : []),
  canEdit(item, k) {
    if (editBlocked) return { ok: false, reason: editBlocked };
    try {
      // k: índice de un vértice, o clave de un tirador declarado ('h0', 'h0.2'…)
      if (typeof k === 'string') handleTargets(item, k, lastRun);
      else anchorTarget(item.anchors[k], lastRun);
      return { ok: true };
    } catch (e) {
      if (e instanceof EditNotPossible) return { ok: false, reason: e.message };
      internalError(e, 'preparar la edición');
      return { ok: false, reason: 'Error interno: no se puede editar' };
    }
  },
  dragStart(h) {
    editor.pushUndoStop();
    dragging = true;
    // una coordenada calculada: solo se mueve por la otra, y se dice
    const item = h && lastRun?.scene?.byId.get(h.itemId);
    let note = null;
    try {
      note = item ? dragNote(item, h.anchorIndex, lastRun) : null;
    } catch (e) {
      if (!(e instanceof EditNotPossible)) throw e;
    }
    if (note) hint(note);
  },
  drag(handle, local) {
    schedule((run) => {
      const item = run.scene.byId.get(handle.itemId);
      if (!item) return [];
      if (typeof handle.anchorIndex === 'string') return handleEdits(item, handle.anchorIndex, local, run, 0);
      return anchorEdits(item.anchors[handle.anchorIndex], local, run, 0);
    });
  },
  // mover la figura entera: se comprueba al empezar que todos sus puntos se
  // pueden escribir; luego cada movimiento los desplaza a partir de donde estaban
  moveStart(id) {
    const item = lastRun?.scene?.byId.get(id);
    if (!item || editBlocked) return { ok: false, reason: editBlocked || 'Este objeto ya no existe' };
    if (item.kind === 'background') return { ok: false, reason: 'El fondo no se mueve' };
    // si es de la selección, se mueve toda; si no, solo ella
    const inSel = id === selectedId || multiSel.has(id);
    const items = inSel ? [item, ...selectedItems().filter((it) => it.id !== id)] : [item];
    const parts = [];
    // el resultado de una booleana se mueve moviendo lo mismo todas sus figuras de entrada
    const booleans = items.filter((it) => it.boolean);
    const moved = new Set();
    for (const it of items) {
      if (it.kind === 'background') continue;
      let found;
      try {
        found = it.boolean ? booleanMoveParts(it, lastRun) : [{ item: it, pts: movablePoints(it, lastRun) }];
      } catch (e) {
        if (!(e instanceof EditNotPossible)) throw e;
        const who = e.input ? ` (figura de entrada: ${inspector.title(e.input, lastRun)})` : items.length > 1 ? ` (${inspector.title(it, lastRun)})` : '';
        return { ok: false, reason: e.message + who };
      }
      for (const p of found) {
        if (moved.has(p.item.id)) continue;
        moved.add(p.item.id);
        parts.push({ id: p.item.id, pts: p.pts });
      }
    }
    moving = { id, parts };
    editor.pushUndoStop();
    dragging = true;
    const docs = parts.flatMap((pa) => {
      const it = lastRun.scene.byId.get(pa.id);
      return pa.pts.map((p) => apply(it.matrix, p));
    });
    // el imán atrae los puntos que se ven: los de la booleana, no los de sus entradas
    const shown = booleans.flatMap((it) => (it.anchors || []).map((a) => apply(it.matrix, a)));
    const ref = item.boolean && shown.length ? shown[0] : docs[0];
    const note = parts.map((pa) => pa.pts.note).find(Boolean);
    const what = booleans.length ? ` con sus ${parts.length} figuras de entrada` : parts.length > 1 ? ` ${parts.length} objetos` : '';
    hint(note ? `Moviendo: ${note}` : `Moviendo${what}: Alt desactiva el imán · Ctrl+Z deshace todo el movimiento`);
    return { ok: true, ref, points: [...docs, ...shown], itemIds: [...parts.map((pa) => pa.id), ...booleans.map((it) => it.id)] };
  },
  move(id, d) {
    if (!moving || moving.id !== id) return;
    const { parts } = moving;
    schedule((run) => {
      const all = [];
      for (const pa of parts) {
        const item = run.scene.byId.get(pa.id);
        if (!item) continue;
        // desplazamiento en el documento → en las coordenadas locales del objeto
        const m = item.matrix;
        const det = m[0] * m[3] - m[1] * m[2] || 1;
        const local = { x: (m[3] * d.x - m[2] * d.y) / det, y: (-m[1] * d.x + m[0] * d.y) / det };
        all.push(...moveEdits(item, pa.pts, local, run, 1));
      }
      return uniqueEdits(all);
    });
  },
  dragEnd() {
    moving = null;
    // el último movimiento puede estar pendiente: la parada de deshacer va después
    afterPending(() => {
      dragging = false;
      writeBackDue = true;
      if (runner.idle && lastRun && lastRun.version === model.getVersionId()) writeBack(lastRun);
      editor.pushUndoStop();
    });
  },
  tool(kind, pts) {
    const at = insertOffset();
    const P = (p) => ptExpr(p, at);
    let stmt;
    if (DRAW_TOOLS[kind]?.clicks) {
      stmt = shapeCode(kind, pts);
      if (stmt) insertAtCursor(stmt);
      return;
    }
    if (kind === 'point') stmt = `const ${nextName(model.getValue(), 'p')} = point(${rnd(pts[0].x)}, ${rnd(pts[0].y)});`;
    else if (settings.construction) {
      // geometría de construcción: puntos con nombre y líneas de construcción entre ellos
      let code = model.getValue();
      const lines = [];
      const names = pts.map((p) => {
        const old = ptName(p, at);
        if (old) return old;
        const n = nextName(code, 'p');
        code += ` ${n}`;
        lines.push(`const ${n} = point(${rnd(p.x)}, ${rnd(p.y)});`);
        return n;
      });
      for (let i = 0; i + 1 < names.length; i++) lines.push(`line(${names[i]}, ${names[i + 1]}, ${CONS});`);
      if (kind === 'polygon' && names.length > 2) lines.push(`line(${names[names.length - 1]}, ${names[0]}, ${CONS});`);
      stmt = lines.join('\n');
    } else {
      // Trazo: begin + lineTo… + end() (línea abierta) o close() (polígono)
      const lines = [`begin(${P(pts[0])});`, ...pts.slice(1).map((p) => `lineTo(${P(p)});`), kind === 'polygon' ? 'close();' : 'end();'];
      stmt = lines.join('\n');
    }
    insertAtCursor(stmt);
  },
  status: (t) => hint(t),
  toolPreview: (kind, pts) => shapePreview(kind, pts),
});


// ---- formas dibujadas con clics: vista previa y código ----------------------------------
const rnd = (v) => formatNumber(Math.round(v * 10) / 10);
// lo que se dibuja o inserta en modo Construcción (C)
const CONS = '{ construction: true }';
const STAR_INNER = 0.45;
function regularPts(c, r, n, inner = null) {
  const out = [];
  const m = inner ? n * 2 : n;
  for (let i = 0; i < m; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / m;
    const rr = inner && i % 2 ? r * inner : r;
    out.push({ x: c.x + rr * Math.cos(a), y: c.y + rr * Math.sin(a) });
  }
  return out;
}
function circumcircle(a, b, c) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-9) return null;
  const s = (p) => p.x * p.x + p.y * p.y;
  const x = (s(a) * (b.y - c.y) + s(b) * (c.y - a.y) + s(c) * (a.y - b.y)) / d;
  const y = (s(a) * (c.x - b.x) + s(b) * (a.x - c.x) + s(c) * (b.x - a.x)) / d;
  return { c: { x, y }, r: Math.hypot(a.x - x, a.y - y) };
}
const boxOf = (p, q) => ({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) });
const corners = (b) => [
  { x: b.x, y: b.y },
  { x: b.x + b.w, y: b.y },
  { x: b.x + b.w, y: b.y + b.h },
  { x: b.x, y: b.y + b.h },
];

/** Cómo quedará la forma con los clics dados (el último, el puntero). */
function shapePreview(kind, pts) {
  const [p, q, r] = pts;
  if (!p || !q) return [];
  const dist = Math.hypot(q.x - p.x, q.y - p.y);
  switch (kind) {
    case 'rect':
    case 'roundRect':
    case 'textBox':
      return [{ poly: corners(boxOf(p, q)), closed: true }];
    case 'rectCenter': {
      const w = Math.abs(q.x - p.x);
      const h = Math.abs(q.y - p.y);
      return [{ poly: corners({ x: p.x - w, y: p.y - h, w: 2 * w, h: 2 * h }), closed: true }];
    }
    case 'circle':
      return [{ circle: p, r: dist }, { poly: [p, q] }];
    case 'circleDiam':
      return [{ circle: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, r: dist / 2 }, { poly: [p, q] }];
    case 'circle3': {
      const k = r && circumcircle(p, q, r);
      return k ? [{ circle: k.c, r: k.r }] : [{ poly: pts }];
    }
    case 'ellipse':
      return [{ ellipse: p, rx: Math.abs(q.x - p.x), ry: Math.abs(q.y - p.y) }];
    case 'regularPolygon':
      return [{ poly: regularPts(p, dist, 6), closed: true }];
    case 'star':
      return [{ poly: regularPts(p, dist, 5, STAR_INNER), closed: true }];
    default:
      return [{ poly: pts }];
  }
}

/**
 * Dónde insertaría ahora insertAtCursor (para saber qué variables ya están declaradas antes). Sin
 * cursor puesto (al principio del todo), lo nuevo va al final: encima de lo demás.
 */
function insertOffset() {
  const pos = editor.getPosition();
  return pos ? model.getOffsetAt(pos) : model.getValue().length;
}
/**
 * Un punto marcado con el ratón, escrito en el código: el nombre de la variable
 * si el imán lo pegó a un point(…) con nombre declarado antes de donde se
 * escribe (así lo nuevo queda unido a él); si no, sus números.
 */
function ptName(p, at = insertOffset()) {
  return p && p.snap && p.snap.name && p.snap.at != null && p.snap.at <= at && !editBlocked && lastRun?.version === model.getVersionId() ? p.snap.name : null;
}
const ptExpr = (p, at) => ptName(p, at) || `[${rnd(p.x)}, ${rnd(p.y)}]`;

/** Código de la forma; con Construcción, geometría de apoyo (puntos con nombre y segmentos). */
function shapeCode(kind, pts) {
  const [p, q, r] = pts;
  const at = insertOffset();
  const E = (v) => ptExpr(v, at);
  const code0 = model.getValue();
  let taken = '';
  const name = (base) => {
    const n = nextName(code0 + taken, base);
    taken += ` ${n}`;
    return n;
  };
  const tooSmall = () => {
    hint('La forma es demasiado pequeña: arrastra más lejos el segundo clic');
    return null;
  };
  // puntos con nombre: los que el imán pegó a una variable la reutilizan; los demás, nuevos
  const named = (ps) => {
    const decl = [];
    const ns = ps.map((v) => {
      const old = ptName(v, at);
      if (old) return old;
      const n = name('p');
      decl.push(`const ${n} = point(${rnd(v.x)}, ${rnd(v.y)});`);
      return n;
    });
    return { ns, decl };
  };
  const constrPoly = (ps) => {
    const { ns, decl } = named(ps);
    return [...decl, ...ns.map((n, i) => `line(${n}, ${ns[(i + 1) % ns.length]}, ${CONS});`)].join('\n');
  };
  const C = settings.construction;
  const dist = q ? Math.hypot(q.x - p.x, q.y - p.y) : 0;
  switch (kind) {
    case 'rect':
    case 'roundRect': {
      const b = boxOf(p, q);
      if (b.w < 1 || b.h < 1) return tooSmall();
      if (C) return constrPoly(corners(b));
      // la esquina de arriba a la izquierda es el primer clic si lo es (y puede ser una variable)
      const tl = p.x <= q.x && p.y <= q.y ? E(p) : q.x <= p.x && q.y <= p.y ? E(q) : `[${rnd(b.x)}, ${rnd(b.y)}]`;
      if (kind === 'rect') return `rect(${tl}, ${rnd(b.w)}, ${rnd(b.h)});`;
      return `roundRect(${tl}, ${rnd(b.w)}, ${rnd(b.h)}, ${rnd(Math.min(b.w, b.h) * 0.2)});`;
    }
    case 'rectCenter': {
      const w = Math.abs(q.x - p.x) * 2;
      const h = Math.abs(q.y - p.y) * 2;
      if (w < 1 || h < 1) return tooSmall();
      if (C) return constrPoly(corners({ x: p.x - w / 2, y: p.y - h / 2, w, h }));
      return `rectCenter(${E(p)}, ${rnd(w)}, ${rnd(h)});`;
    }
    case 'circle':
      if (dist < 1) return tooSmall();
    {
      // si el borde cae en un punto con nombre, el radio es la distancia a él: pasa por ese punto aunque se mueva
      const qn = ptName(q, at);
      return `circle(${E(p)}, ${qn ? `distance(${E(p)}, ${qn})` : rnd(dist)}${C ? `, ${CONS}` : ''});`;
    }
    case 'circleDiam': {
      if (dist < 1) return tooSmall();
      const { ns: [a, b], decl } = named([p, q]);
      return [...decl, `circle(midpoint(${a}, ${b}), distance(${a}, ${b}) / 2${C ? `, ${CONS}` : ''});`].join('\n');
    }
    case 'circle3': {
      if (!circumcircle(p, q, r)) {
        hint('Los tres puntos están en línea: no hay círculo que pase por ellos');
        return null;
      }
      const { ns, decl } = named([p, q, r]);
      return [...decl, `circleThrough(${ns.join(', ')}${C ? `, ${CONS}` : ''});`].join('\n');
    }
    case 'ellipse': {
      const rx = Math.abs(q.x - p.x);
      const ry = Math.abs(q.y - p.y);
      if (rx < 1 || ry < 1) return tooSmall();
      return `ellipse(${E(p)}, ${rnd(rx)}, ${rnd(ry)}${C ? `, ${CONS}` : ''});`;
    }
    case 'regularPolygon':
      if (dist < 1) return tooSmall();
      if (C) return constrPoly(regularPts(p, dist, 6));
      return `regularPolygon(${E(p)}, 6, ${rnd(dist)}${C ? `, ${CONS}` : ''});`;
    case 'star':
      if (dist < 1) return tooSmall();
      if (C) return constrPoly(regularPts(p, dist, 5, STAR_INNER));
      return `star(${E(p)}, 5, ${rnd(dist)}, ${rnd(dist * STAR_INNER)}${C ? `, ${CONS}` : ''});`;
    case 'text':
      return `text(${E(p)}, "Texto", { size: 24 });`;
    case 'textBox': {
      const b = boxOf(p, q);
      if (b.w < 10 || b.h < 10) return tooSmall();
      return `textBox([${rnd(b.x)}, ${rnd(b.y)}, ${rnd(b.w)}, ${rnd(b.h)}], "Texto en una caja", { size: 18, align: "center", valign: "middle" });`;
    }
  }
  return null;
}
/**
 * Edición de líneas guía: f(run) devuelve los cambios (o null para solo
 * comprobar). Devuelve { ok, reason } para el visor.
 */
function guideOp(f) {
  try {
    if (editBlocked) throw new EditNotPossible(editBlocked);
    if (!lastRun || !lastRun.scene || lastRun.version !== model.getVersionId()) throw new EditNotPossible('Espera a que termine la ejecución');
    const edits = f(lastRun);
    if (edits && edits.length) {
      editor.pushUndoStop();
      applyEdits(edits);
      editor.pushUndoStop();
    }
    return { ok: true };
  } catch (e) {
    if (e instanceof EditNotPossible) return { ok: false, reason: e.message };
    throw e;
  }
}
// Etiqueta de un tirador: nombre de la variable del point() del que viene
viewer.labels = (item, anchor) => {
  if (!lastRun) return null;
  const loc = anchor && anchor.ref != null ? lastRun.trace[anchor.ref]?.loc : item.kind === 'point' ? item.loc : null;
  const call = loc != null ? lastRun.calls.get(loc) : null;
  return call && !call.__lib ? call.__name ?? null : null; // los nombres internos de la biblioteca no se muestran
};

// Botones Relleno y Trazo: no cambian los objetos (para eso está Detalles), escriben
// fill(), stroke(), dash()… donde está el cursor: el estilo de lo que se dibuje después
const stylePop = new StylePop({
  insert: (code) => insertAtCursor(code),
  changed: () => syncToolbar(),
});

// Un cambio desde el panel de detalles. Mientras se arrastra (phase 'input') llegan muchos: todos
// forman un solo paso de deshacer, que se cierra con el último ('end').
let panelGesture = false;
function panelEdit(phase, fn) {
  if (!panelGesture) {
    editor.pushUndoStop();
    panelGesture = true;
  }
  schedule(fn);
  if (phase === 'end') {
    panelGesture = false;
    afterPending(() => editor.pushUndoStop());
  }
}

const inspector = new Inspector($('#inspector'), {
  jump: (line) => revealLine(line),
  style(item, prop, value, mode, phase) {
    panelEdit(phase, (run) => {
      const cur = run.scene.byId.get(item.id);
      if (!cur) return [];
      if (JSON.stringify(cur.style[prop] ?? null) === JSON.stringify(value ?? null)) return [];
      return mode === 'origin' ? setStyleAtOrigin(cur, prop, value, run) : setStyleLocal(cur, prop, value, run);
    });
  },
  // valor de una restricción (distancia, ángulo): el motor recoloca al momento
  constraintValue(key, v, phase = 'end') {
    panelEdit(phase, (run) => {
      const c = constraintList(run).find((x) => x.key === key);
      if (!c || !c.valueEdit) throw new EditNotPossible(c?.reason || 'Este valor ya no se puede cambiar');
      return c.valueEdit(v);
    });
  },
  constraintDelete: (key) => deleteConstraint(key),
  // cota que manda <-> cota de referencia (measureDistance / measureAngle)
  constraintDriven(key) {
    let driven = false;
    const r = guideOp((run) => {
      const c = constraintList(run).find((x) => x.key === key);
      if (!c || !c.drivenEdit) throw new EditNotPossible('Esta cota se repite en un bucle o una función: cámbiala en el código');
      driven = c.driven;
      return c.drivenEdit();
    });
    hint(r.ok ? (driven ? 'La cota vuelve a mandar (keep…) · Ctrl+Z para deshacer' : 'Ahora es una cota de referencia: solo mide (measure…) · Ctrl+Z para deshacer') : r.reason);
  },
  // cota imprimible: { print: true } en la propia llamada
  constraintPrint(key, on) {
    const r = guideOp((run) => {
      const c = constraintList(run).find((x) => x.key === key);
      if (!c || !c.printEdit) throw new EditNotPossible('Esta cota se repite en un bucle o una función: cámbiala en el código');
      return c.printEdit(on);
    });
    hint(r.ok ? (on ? 'La cota se imprime: sale en el dibujo y en el PNG · Ctrl+Z para deshacer' : 'La cota ya no se imprime · Ctrl+Z para deshacer') : r.reason);
  },
  convert(id, on) {
    const r = guideOp((run) => {
      const cur = run.scene.byId.get(id);
      if (!cur) throw new EditNotPossible('La figura ya no está en el dibujo');
      return constructionEdits(cur, on, run);
    });
    if (!r.ok) inspector.setMessage(r.reason);
    else hint(on ? 'Pasa a construcción: no se pinta y se ve con H · Ctrl+Z para deshacer' : 'Vuelve a pintarse · Ctrl+Z para deshacer');
  },
  // un parámetro geométrico escrito en el panel: el mismo cambio que arrastrar
  geometry(item, key, values, phase = 'end') {
    panelEdit(phase, (run) => {
      const cur = run.scene.byId.get(item.id);
      if (!cur) return [];
      const g = geometryParams(cur, run);
      const row = [...g.rows, ...g.measures].find((r) => r.key === key);
      if (!row || !row.edits) throw new EditNotPossible('Este valor ya no se puede cambiar');
      return row.edits(values);
    });
  },
});

// ---- ejecución ----------------------------------------------------------------------

/** Escribe en los point(x, y) las posiciones que ha calculado el motor. */
function writeBack(run) {
  writeBackDue = false;
  if (!run.sketch || run.error || editBlocked) return;
  const edits = writeBackEdits(run);
  if (!edits.length) return;
  editor.pushUndoStop();
  writeBackMarks.add(model.getAlternativeVersionId());
  applyEdits(edits, { writing: true });
  editor.pushUndoStop();
}
// Ctrl+Z que quita una escritura de posiciones: también deshace la edición que la causó
const writeBackMarks = new Set();

function requestRun(immediate = false) {
  clearTimeout(debounce);
  const go = () => {
    setRunning(true);
    runner.request(model.getValue(), model.getVersionId(), { pin: solvePin });
  };
  if (immediate) go();
  else debounce = setTimeout(go, 250);
}

function onResult(run) {
  setRunning(!runner.idle);
  if (run.syntaxError) {
    editBlocked = SYNTAX_BLOCK;
    setErrorMarker(editor, run.error);
    viewer.editCache.clear();
    viewer.setScene(lastRun?.scene ?? null, { stale: true });
    showConsole([], run.error);
    setStatus(`Error de sintaxis · línea ${run.error.line}`, true);
    pendingEdit = null;
    return;
  }
  editBlocked = null;
  if (!run.scene && lastRun?.scene) {
    // no terminó (tiempo agotado…): se sigue viendo la imagen anterior, pero no
    // se edita sobre ella, porque sus objetos son de otro código. La imagen va
    // con los datos de la ejecución que la hizo (traza, llamadas, tiradores):
    // mezclarla con los de esta daría índices que no le corresponden
    const { scene, trace, calls, hcalls, scopes } = lastRun;
    Object.assign(run, { scene, trace, calls, hcalls, scopes, stale: true });
    editBlocked = FAILED_BLOCK;
  }
  lastRun = run;
  // lo elegido con la herramienta Restricción era de la ejecución anterior
  if (typeof cons !== 'undefined' && cons && cons.picks.length && cons.version !== run.version) consReset();
  const errLine = run.error ? run.error.line ?? run.calls.get(run.error.loc)?.loc.start.line : null;
  setErrorMarker(editor, run.error ? { ...run.error, line: errLine } : null);
  if (run.error) markPane('code');
  viewer.setScene(run.scene, { stale: !!run.stale || (!!run.error && !run.trace.length) });
  viewer.setDims(run.scene && !run.error ? constraintDims(run) : []);
  viewer.setConstraints(run.scene && !run.error ? constraintMarks(run) : {});
  viewer.setSnapTargets(run.scene && run.trace?.length ? snapTargets(run, { guides: settings.showHidden || settings.showConstruction }) : []);
  if (writeBackDue && !dragging && run.version === model.getVersionId()) writeBack(run);
  markSolved(run);
  if (fitNext && run.scene && !run.error) {
    fitNext = false;
    viewer.fit();
  }
  if (selectedId && !run.scene?.byId.has(selectedId)) selectedId = null;
  for (const id of [...multiSel]) if (!run.scene?.byId.has(id)) multiSel.delete(id);
  if (!selectedId) multiSel.clear();
  if (selectedCons && !constraintList(run).some((c) => c.key === selectedCons)) {
    selectedCons = null;
    inspector.consKey = null;
    sceneTree.setConstraint(null);
  }
  viewer.setSelectedDim(selectedCons);
  viewer.setPointDof(new Map((run.sketch?.vars || []).map((v) => [v.op, v.dof])));
  if (pendingSelect && pendingSelect.version === run.version && run.scene) {
    const { start, end } = pendingSelect;
    const created = run.scene.items.filter((it) => {
      const n = run.calls.get(it.userLoc ?? it.loc);
      return n && n.start >= start && n.end <= end;
    });
    if (created.length) {
      selectedId = created[created.length - 1].id;
      openDetails(true);
    }
  }
  if (pendingSelect && pendingSelect.version <= run.version) pendingSelect = null;
  viewer.setSelection(selectedId, [...multiSel]);
  inspector.others = multiSel.size;
  inspector.update(selectedItem(), run);
  sceneTree.update(run);
  sceneTree.setSelection(selectedId, [...multiSel]);
  $('#view-info').textContent = run.scene ? (run.scene.autoSize ? 'tamaño automático' : `${run.scene.width} × ${run.scene.height}`) : '';
  $('#tree-count').textContent = run.scene ? String(run.scene.items.filter((i) => !i.guide && !i.construction && i.kind !== 'guide').length) : '';
  decorateSelection();
  updateHighlightFromCursor();
  updatePreviewBar();
  showConsole(run.logs, run.error ? { ...run.error, line: errLine } : null);
  if (run.error) setStatus(`${run.error.name}: ${run.error.message}${errLine ? ` · línea ${errLine}` : ''}`, true);
  else setStatus(`${run.scene.items.filter((i) => !i.guide).length} objetos · ${run.trace.length} acciones · ${Math.round(run.ms ?? 0)} ms`);
  flushPending();
}

// Ediciones desde el visor/inspector: se calculan sobre la ejecución que
// corresponde exactamente al texto actual; si no está al día, se esperan.
function schedule(fn) {
  pendingEdit = fn;
  flushPending();
}

let afterQueue = [];
function afterPending(fn) {
  afterQueue.push(fn);
  flushPending();
}

function flushPending() {
  const current = lastRun && !editBlocked && runner.idle && lastRun.version === model.getVersionId();
  if (!current) return;
  if (pendingEdit) {
    const fn = pendingEdit;
    pendingEdit = null;
    let edits = [];
    try {
      edits = fn(lastRun) || [];
    } catch (e) {
      if (e instanceof EditNotPossible) {
        inspector.setMessage(e.message);
        hint(e.message);
      } else internalError(e, 'aplicar la edición');
    }
    if (edits.length) {
      applyEdits(edits);
      return; // la nueva ejecución volverá a llamar a flushPending
    }
  }
  const q = afterQueue;
  afterQueue = [];
  q.forEach((f) => f());
}

function applyEdits(edits, { writing = false, pinAt = [] } = {}) {
  if (!writing) {
    // edición desde la interfaz: los puntos libres que toca se quedan donde se ponen
    const pin = [];
    if (lastRun && lastRun.pointVars) {
      for (const id of lastRun.pointVars) {
        const n = lastRun.calls.get(id);
        if (n && edits.some((e) => e.start >= n.start && e.start <= n.end)) pin.push(String(id));
      }
    }
    // pinAt: posiciones (en el código de antes) de otros point(…) que no deben moverse
    for (const at of pinAt) {
      let d = 0;
      for (const e of edits) if (e.start < at && e.end <= at) d += e.text.length - (e.end - e.start);
      pin.push(`@${at + d}`);
    }
    solvePin = pin;
    if (!dragging) writeBackDue = true;
  }
  applyingEdit = true;
  try {
    applyOffsetEdits(editor, edits);
  } finally {
    applyingEdit = false;
  }
}

function insertAtCursor(stmt) {
  const code = model.getValue();
  const offset = insertOffset();
  const ast = !editBlocked && lastRun && lastRun.version === model.getVersionId() ? lastRun.ast : null;
  const edits = insertStatement(ast, code, offset, stmt);
  editor.pushUndoStop();
  applyEdits(edits);
  editor.pushUndoStop();
  // cursor al final de lo insertado: la siguiente inserción irá detrás
  const e = edits[0];
  pendingSelect = { start: e.start, end: e.start + e.text.length, version: model.getVersionId() };
  const end = model.getPositionAt(e.start + e.text.length);
  editor.setPosition(end);
  editor.revealLineInCenterIfOutsideViewport(end.lineNumber);
}

model.onDidChangeContent((ev) => {
  docs.save(currentDoc, model.getValue());
  // código sustituido entero (abrir, setValue): Monaco deja el cursor en 1:1; lo que
  // se escriba desde el visor iría al principio, así que se lleva al final
  if (ev.isFlush) queueMicrotask(() => editor.setPosition(model.getPositionAt(model.getValue().length)));
  if (ev.isUndoing && writeBackMarks.has(model.getAlternativeVersionId())) {
    writeBackMarks.delete(model.getAlternativeVersionId());
    setTimeout(() => editor.trigger('trazo', 'undo', null), 0);
  }
  if (!applyingEdit) {
    // escribiendo: los números de point() son posiciones de partida, no se tocan
    solvePin = [];
    writeBackDue = false;
  }
  if (applyingEdit) requestRun(true);
  else if (autoRun) requestRun(false);
});

// ---- selección y resaltado -----------------------------------------------------------

// Árbol de la escena (encima de los detalles)
const sceneTree = new SceneTree($('#scene-tree'), {
  onSelect: (id, opts = {}) => select(id, { add: !!opts.add }),
  onGroup: (node) => {
    select(null, { keepGroup: true });
    viewer.setHighlight(new Set(node.ids));
    if (node.line) editor.revealLineInCenterIfOutsideViewport(node.line);
    hint(`${node.label}${node.tags.length ? ' · ' + node.tags.join(' · ') : ''}: ${node.ids.length} objetos${node.line ? ` · línea ${node.line}` : ''} (doble clic: ir al código)`);
  },
  onHover: (ids) => (ids ? viewer.setHighlight(new Set(ids)) : updateHighlightFromCursor()),
  onReveal: (line) => revealLine(line),
  onConstraint: (node) => selectConstraint(node.consKey),
  onConstraintDelete: (node) => deleteConstraint(node.consKey),
});

// ---- restricciones del boceto (keep…()) -----------------------------------------------

let selectedCons = null; // clave «id:n» de la restricción elegida

function selectConstraint(key) {
  const c = lastRun ? constraintList(lastRun).find((x) => x.key === key) : null;
  if (!c) return;
  select(null, { keepGroup: true, cons: key });
  selectedCons = key;
  decorateSelection();
  sceneTree.setConstraint(key);
  viewer.setHighlight(new Set(c.ids));
  viewer.setSelectedDim(key);
  inspector.showConstraint(key, lastRun);
  if (isMobile()) markPane('details');
  else openDetails(true);
  if (c.line) editor.revealLineInCenterIfOutsideViewport(c.line);
  hint(`${c.label}${c.text ? ' ' + c.text : ''}: ${c.names}${c.ok ? '' : ' · no se cumple'} · línea ${c.line} (Supr: quitarla)`);
}

/** Ayuda de cada botón de booleanas. */
const BOOL_HELP = {
  union: 'junta las figuras seleccionadas en una',
  subtract: 'a la primera figura seleccionada le quita las demás',
  intersection: 'deja solo lo común a todas las figuras seleccionadas',
  exclude: 'deja lo que cubre un número impar de figuras (quita los solapes)',
};

/**
 * Botones de booleanas: const uN = op(a, b, …) con lo seleccionado, en el
 * orden en que se eligió. Las entradas pasan a construcción y queda
 * seleccionado el resultado.
 */
function runBoolean(op) {
  // en el orden en que se eligieron: el principal es el último (Mayús+clic)
  const sc = lastRun?.scene;
  const items = sc ? [...multiSel, selectedId].map((id) => id && sc.byId.get(id)).filter(Boolean) : [];
  let res = null;
  const r = guideOp((run) => {
    res = booleanEdits(op, items, run, insertOffset());
    return res.edits;
  });
  if (!r.ok) return hint(r.reason);
  // dónde queda la sentencia nueva en el código ya cambiado
  const s = res.stmt;
  let d = 0;
  for (const e of res.edits) if (e !== s && e.start <= s.start) d += e.text.length - (e.end - e.start);
  multiSel.clear();
  pendingSelect = { start: s.start + d, end: s.start + d + s.text.length, version: model.getVersionId() };
  const end = model.getPositionAt(s.start + d + s.text.length);
  editor.setPosition(end);
  editor.revealLineInCenterIfOutsideViewport(end.lineNumber);
  hint(`${BOOLEAN_OPS[op].label}: const ${res.name} = ${op}(…) · las entradas pasan a construcción · Ctrl+Z para deshacer`);
}

function deleteConstraint(key) {
  let label = '';
  const r = guideOp((run) => {
    const c = run.sketch && run.sketch.constraints.find((x) => constraintKey(x) === key);
    if (!c) throw new EditNotPossible('Esa restricción ya no está en el código');
    label = constraintList(run).find((x) => x.key === key)?.label || '';
    return deleteConstraintEdits(run, c);
  });
  if (r.ok) {
    select(null);
    hint(`Restricción quitada${label ? ` (${label})` : ''} · Ctrl+Z para deshacer`);
  } else hint(r.reason);
}

/** Todos los seleccionados: el principal el primero. */
function selectedItems() {
  const sc = lastRun?.scene;
  if (!sc) return [];
  return [selectedId, ...multiSel].map((id) => id && sc.byId.get(id)).filter(Boolean);
}

/** Marco de selección (Mayús + arrastrar en el fondo): añade lo que toca. */
function selectBox(box) {
  const sc = lastRun?.scene;
  if (!sc) return;
  const hit = sc.items.filter((it) => {
    if (it.kind === 'background' || it.kind === 'point' || (it.guide && !(settings.showHidden || settings.showConstruction))) return false;
    const b = it.kind === 'guide' ? null : contentBounds([it]);
    if (!b) return false;
    return b.x <= box.x + box.w && b.x + b.w >= box.x && b.y <= box.y + box.h && b.y + b.h >= box.y;
  });
  if (!hit.length) return hint('El marco no toca ninguna figura');
  selectMany([...selectedItems().map((it) => it.id), ...hit.map((it) => it.id)]);
}

/** Selecciona varios a la vez (el último es el principal). */
function selectMany(ids) {
  ids = [...new Set(ids)];
  if (!ids.length) return select(null);
  const last = ids.pop();
  select(last);
  multiSel = new Set(ids);
  viewer.setSelection(selectedId, [...multiSel]);
  sceneTree.setSelection(selectedId, [...multiSel]);
  inspector.others = multiSel.size;
  inspector.update(selectedItem(), lastRun);
  if (multiSel.size) hint(`${multiSel.size + 1} objetos seleccionados · arrastra uno para moverlos todos, Supr los borra`);
}

/** Cambios sin repetir el mismo tramo (dos objetos de la misma llamada dan el mismo cambio). */
function uniqueEdits(edits) {
  const seen = new Set();
  return edits.filter((e) => {
    const k = `${e.start}:${e.end}:${e.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function selectedItem() {
  return selectedId && lastRun?.scene?.byId.get(selectedId) ? lastRun.scene.byId.get(selectedId) : null;
}

function select(id, { keepGroup = false, cons = null, add = false } = {}) {
  // Mayús/Ctrl: añade a la selección o quita lo que ya estaba (el último elegido es el principal)
  if (add && id && selectedId && !cons) {
    if (id === selectedId) {
      const rest = [...multiSel];
      id = rest.pop() ?? null;
      multiSel = new Set(rest);
    } else if (multiSel.has(id)) {
      multiSel.delete(id);
      id = selectedId;
    } else {
      multiSel.add(selectedId);
    }
  } else multiSel.clear();
  if (!cons && selectedCons) {
    selectedCons = null;
    inspector.consKey = null;
    sceneTree.setConstraint(null);
    viewer.setSelectedDim(null);
    if (!keepGroup) viewer.setHighlight(new Set());
  }
  const changed = id !== selectedId;
  selectedId = id;
  if (!keepGroup) sceneTree.clearGroup();
  sceneTree.setSelection(id, [...multiSel]);
  inspector.setMessage('');
  inspector.others = multiSel.size;
  if (multiSel.size) hint(`${multiSel.size + 1} objetos seleccionados · arrastra uno para moverlos todos, Supr los borra · Mayús+clic añade o quita`);
  if (id && changed) {
    if (isMobile()) markPane('details');
    else openDetails(true);
  }
  viewer.setSelection(id, [...multiSel]);
  inspector.update(selectedItem(), lastRun);
  decorateSelection();
  const item = selectedItem();
  if (item) {
    const line = lastRun.calls.get(item.userLoc ?? item.loc)?.loc.start.line;
    if (line) editor.revealLineInCenterIfOutsideViewport(line);
  }
}

/**
 * Resalta en el código lo elegido: el objeto (la llamada que lo crea y las que
 * llevaron a ella) o la restricción (su keep…() y los puntos que relaciona).
 */
function decorateSelection() {
  const item = selectedItem();
  const cons = selectedCons && lastRun ? constraintList(lastRun).find((c) => c.key === selectedCons) : null;
  if ((!item && !cons) || !lastRun) {
    selectionDecos.clear();
    return;
  }
  const decos = [];
  const node = (loc) => lastRun.calls.get(loc);
  const add = (loc, cls, hover) => {
    const n = node(loc);
    if (n && !n.__lib) decos.push(lineRangeDecoration(n.loc.start.line, n.loc.end.line, cls, hover));
  };
  if (cons) {
    add(cons.raw.id, 'deco-create', 'la restricción seleccionada');
    for (const k of cons.keys) add(lastRun.sketch.vars.find((v) => v.key === k)?.id, 'deco-frame', 'punto al que se aplica la restricción');
    selectionDecos.set(decos);
    return;
  }
  for (const loc of item.stack) add(loc, 'deco-frame', 'llamada que llevó a crear el objeto seleccionado');
  if (item.parts) item.parts.forEach((i) => add(lastRun.trace[i].loc, 'deco-create'));
  add(item.loc, 'deco-create', 'crea el objeto seleccionado');
  selectionDecos.set(decos);
}

function updateHighlightFromCursor() {
  if (!lastRun || !lastRun.scene || editBlocked || lastRun.version !== model.getVersionId() || !editor.hasTextFocus()) {
    // sin cursor en el código: lo que resalte el grupo elegido en el árbol
    viewer.setHighlight(new Set(sceneTree.activeNode?.ids ?? []));
    return;
  }
  const offset = model.getOffsetAt(editor.getPosition());
  const locs = new Set();
  for (const [id, n] of lastRun.calls) if (!n.__lib && n.start <= offset && offset <= n.end) locs.add(id);
  const ids = new Set();
  if (locs.size) {
    for (const item of lastRun.scene.items) {
      if (item.guide) continue;
      const parts = item.parts ? item.parts.map((i) => lastRun.trace[i].loc) : [];
      if (locs.has(item.loc) || item.stack.some((l) => locs.has(l)) || parts.some((l) => locs.has(l))) ids.add(item.id);
    }
  }
  viewer.setHighlight(ids);
}
editor.onDidChangeCursorPosition(updateHighlightFromCursor);
editor.onDidBlurEditorText(updateHighlightFromCursor);
editor.onDidFocusEditorText(updateHighlightFromCursor);

function revealLine(line) {
  if (isMobile()) setPane('code');
  editor.revealLineInCenter(line);
  // la línea queda seleccionada con el cursor al principio: no se desplaza en horizontal
  editor.setSelection(new monaco.Selection(line, model.getLineMaxColumn(line), line, model.getLineFirstNonWhitespaceColumn(line) || 1));
  editor.setScrollLeft(0);
  editor.focus();
}

// ---- consola y estado ----------------------------------------------------------------------

let hintTimer = null;
/** Aviso breve en la barra de estado; `action` ({ label, run }) añade un botón (p. ej. «Recuperar»). */
function hint(text, action) {
  const el = $('#hint');
  // el texto va aparte: si no cabe se recorta (completo al pasar el ratón) y el botón sigue a la vista
  el.textContent = '';
  el.title = text || '';
  if (text) {
    const t = document.createElement('span');
    t.className = 'hint-text';
    t.textContent = text;
    el.append(t);
  }
  if (text && action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-sm hint-act';
    b.textContent = action.label;
    b.addEventListener('click', () => {
      hint('');
      action.run();
    });
    el.append(b);
  }
  clearTimeout(hintTimer);
  if (text) hintTimer = setTimeout(() => ((el.textContent = ''), (el.title = '')), action ? 10000 : 6000);
}

// Un fallo del programa (no del dibujo ni una edición imposible): se avisa en
// la interfaz, no solo en la consola del navegador.
function internalError(e, what) {
  console.error(e);
  hint(`Error interno al ${what}: ${e?.message || e}`, { label: 'Entendido', run: () => {} });
}

function setStatus(text, error = false) {
  const el = $('#status');
  el.textContent = text;
  el.classList.toggle('error', error);
}

function setRunning(on) {
  $('#status').classList.toggle('running', on);
}

function showConsole(logs, error) {
  const el = $('#console');
  const line = (loc) => (loc != null && lastRun ? lastRun.calls.get(loc)?.loc.start.line : null);
  const rows = logs.map((l) => {
    const ln = line(l.loc);
    return `<div class="log ${l.level}">${ln ? `<a class="link" data-line="${ln}">${ln}</a>` : '<span></span>'}<pre>${escapeHtml(l.text)}</pre></div>`;
  });
  if (error) {
    rows.push(
      `<div class="log error">${error.line ? `<a class="link" data-line="${error.line}">${error.line}</a>` : '<span></span>'}<pre>${escapeHtml(
        `${error.name}: ${error.message}`,
      )}</pre></div>`,
    );
  }
  $('#sidebar').classList.toggle('has-logs', rows.length > 0);
  const nWarn = logs.filter((l) => l.level === 'warn').length;
  const nErr = logs.filter((l) => l.level === 'error').length + (error ? 1 : 0);
  const nMsg = logs.length - nWarn - logs.filter((l) => l.level === 'error').length;
  const plural = (n, one, many) => n && `${n} ${n === 1 ? one : many}`;
  const parts = [plural(nErr, 'error', 'errores'), plural(nWarn, 'aviso', 'avisos'), plural(nMsg, 'mensaje', 'mensajes')].filter(Boolean);
  const info = $('#console-info');
  info.textContent = parts.join(' · ');
  info.classList.toggle('has-error', nErr > 0);
  info.classList.toggle('has-warn', !nErr && nWarn > 0);
  el.innerHTML = rows.join('') || '<div class="log muted"><span></span><pre>Consola vacía · escribe aquí con console.log(...)</pre></div>';
  el.scrollTop = el.scrollHeight;
}
$('#console').addEventListener('click', (e) => {
  const a = e.target.closest('[data-line]');
  if (a) revealLine(Number(a.dataset.line));
});

// ---- ajustes (se recuerdan entre visitas) ------------------------------------------------------

const SETTINGS_KEY = 'trazo.settings';
function safeJSON(t) {
  try {
    return JSON.parse(t || '{}') || {};
  } catch {
    return {};
  }
}
const settings = {
  theme: 'system', // dark | light | system
  themeChosen: false, // el tema se eligió a mano en Ajustes (si no, sigue al sistema)
  contrast: false,
  large: false,
  margin: DEFAULT_MARGIN,
  dimScale: 100, // tamaño de las cotas imprimibles, en % del automático (crecen con el dibujo)
  gridSize: 10,
  scale: 2,
  grid: true,
  snap: true,
  snapGeom: true,
  showHidden: false,
  showConstruction: true,
  construction: false,
  dims: true, // cotas de las restricciones en el visor
  rulers: true,
  console: true,
  details: true,
  leftPct: 44,
  detailsW: 320,
  tree: true, // panel Escena abierto
  paneW: {}, // peso de cada panel del lateral en el alto (lo cambian los separadores)
  work: 'both', // qué se ve en el centro: 'code' | 'both' (código y dibujo) | 'view'
  tbHidden: ['insert'], // grupos y botones ocultos de la barra (el menú Insertar sobra con las herramientas)
  variants: {}, // forma elegida en cada botón con desplegable (círculo: centro, tres puntos…)
  ...safeJSON(store.get('trazo.view')), // versión anterior
  ...safeJSON(store.get(SETTINGS_KEY)),
};
// antes el tema por defecto era «oscuro» y se guardaba con cualquier ajuste: si no se eligió, sigue al sistema
if (!settings.themeChosen) settings.theme = 'system';
// antes cada zona se plegaba o maximizaba por separado: ahora, un solo modo
if ('max' in settings || 'minCode' in settings || 'minView' in settings) {
  if (settings.max === 'view' || settings.minCode) settings.work = 'view';
  else if (settings.max === 'code' || settings.minView) settings.work = 'code';
  delete settings.max;
  delete settings.minCode;
  delete settings.minView;
}
if (!['code', 'both', 'view'].includes(settings.work)) settings.work = 'both';
const saveSettings = () => store.set(SETTINGS_KEY, JSON.stringify(settings));

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
function applyAppearance() {
  const dark = settings.theme === 'system' ? systemDark.matches : settings.theme === 'dark';
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  if (settings.contrast) root.dataset.contrast = 'high';
  else delete root.dataset.contrast;
  if (settings.large) root.dataset.size = 'large';
  else delete root.dataset.size;
  setEditorAppearance(editor, { dark, contrast: settings.contrast, large: settings.large });
  // colores del visor a partir de las variables CSS del tema
  const cs = getComputedStyle(root);
  const v = (n) => cs.getPropertyValue(`--v-${n}`).trim();
  viewer.setTheme({
    bg: v('bg'),
    docBorder: v('doc-border'),
    gridMinor: v('grid-minor'),
    gridMajor: v('grid-major'),
    gridAxis: v('grid-axis'),
    accent: v('accent'),
    accentDark: v('accent-dark'),
    highlight: v('highlight'),
    handleFill: v('handle'),
    disabled: v('disabled'),
    labelHalo: v('halo'),
    ruler: v('ruler'),
    rulerFg: v('ruler-fg'),
    rulerLine: v('ruler-line'),
    guideLine: v('guide-line'),
    dim: v('dim'),
    overflow: cs.getPropertyValue('--error').trim(),
    line: Number(v('line')) || 1,
    ui: settings.large ? 1.5 : 1,
  });
}
systemDark.addEventListener('change', () => settings.theme === 'system' && applyAppearance());

// Disposición de escritorio: el espacio de trabajo (una cabecera con los dibujos
// y, debajo, solo el código, código | dibujo o solo el dibujo), el lateral con
// los paneles abiertos y la barra de actividad. En el móvil manda el CSS (pestañas).
// Paneles del lateral, de arriba abajo. Escena, Detalles y Consola se recuerdan
// (settings); la ayuda y los ajustes empiezan cerrados. w: peso por defecto en
// el alto: los abiertos se reparten el lateral en proporción.
const SIDE_PANES = [
  { key: 'tree', el: $('#tree-pane'), w: 1, label: 'la escena' },
  { key: 'details', el: $('#details'), w: 1.7, label: 'los detalles' },
  { key: 'quick', el: $('#quick-help'), w: 2, label: 'la ayuda rápida' },
  { key: 'ref', el: $('#help-ref'), w: 2, label: 'la referencia' },
  { key: 'prefs', el: $('#prefs-pane'), w: 2, label: 'los ajustes' },
  { key: 'console', el: $('#console-pane'), w: 0.6, label: 'la consola' },
];
const extraOpen = { quick: false, ref: false, prefs: false };
const isExtra = (k) => k in extraOpen;
const paneOpen = (k) => (isExtra(k) ? extraOpen[k] : settings[k]);
const paneW = (p) => settings.paneW?.[p.key] ?? p.w;
// un separador encima de cada panel (salvo el primero); se ve si hay otro abierto encima
for (const p of SIDE_PANES.slice(1)) {
  const sp = document.createElement('div');
  sp.id = `split-pane-${p.key}`;
  sp.className = 'splitter h';
  sp.setAttribute('role', 'separator');
  sp.setAttribute('aria-orientation', 'horizontal');
  sp.setAttribute('aria-label', `Redimensionar ${p.label}`);
  p.el.before(sp);
  p.split = sp;
}

function applyLayout() {
  const main = $('main');
  const work = settings.work;
  const side = SIDE_PANES.some((p) => paneOpen(p.key));
  main.style.setProperty('--left', settings.leftPct + '%');
  main.style.setProperty('--details-w', settings.detailsW + 'px');
  const FILL = 'minmax(0, 1fr)';
  const code = work === 'view' ? '0' : work === 'code' ? FILL : 'var(--left)';
  const view = work === 'code' ? '0' : FILL;
  const split = work === 'both' ? 'var(--strong-w)' : '0'; // los separadores son la línea
  main.style.setProperty('--cols', [code, split, view, side ? 'var(--strong-w)' : '0', side ? 'var(--details-w)' : '0', 'var(--act-w)'].join(' '));
  main.dataset.work = work;
  main.classList.toggle('no-side', !side);
  const sb = $('#sidebar');
  let above = false;
  for (const p of SIDE_PANES) {
    const open = paneOpen(p.key);
    p.el.style.setProperty('--w', paneW(p));
    if (isExtra(p.key)) p.el.hidden = !open;
    if (p.split) p.split.hidden = !(open && above);
    above ||= open;
  }
  sb.classList.toggle('has-extra', Object.values(extraOpen).some(Boolean));
  sb.classList.toggle('no-tree', !settings.tree);
  sb.classList.toggle('no-details', !settings.details);
  sb.classList.toggle('no-console', !settings.console);
  for (const b of document.querySelectorAll('#work-mode [data-mode]')) b.setAttribute('aria-checked', String(b.dataset.mode === work));
  requestAnimationFrame(() => sceneTree.render());
  syncToolbar();
}

/** Mostrar u ocultar un panel (Escena, Detalles, Consola). */
function setPanel(key, open) {
  settings[key] = open;
  saveSettings();
  applyLayout();
}

/**
 * Mostrar u ocultar un panel de ayuda o los ajustes ('quick', 'ref', 'prefs').
 * En el móvil se ven en la pestaña Detalles.
 */
function togglePanel(key, show = !extraOpen[key]) {
  const el = SIDE_PANES.find((p) => p.key === key).el;
  const had = el.contains(document.activeElement);
  extraOpen[key] = show;
  if (show && key === 'prefs') syncSettingsPane();
  applyLayout();
  if (show) {
    if (isMobile()) setPane('details');
    // con teclado físico, la referencia se abre lista para buscar
    if (key === 'ref' && matchMedia('(pointer: fine)').matches) $('#ref-search').select();
  } else if (had) document.activeElement?.blur();
}

/** Tras cambiar el tamaño de las zonas, el dibujo se vuelve a encuadrar. */
function relayout() {
  saveSettings();
  applyLayout();
  requestAnimationFrame(() => viewer.fit());
}

/** Qué se ve en el centro: 'code', 'both' o 'view'. */
function setWork(mode) {
  if (settings.work === mode) return;
  settings.work = mode;
  relayout();
  // el editor vuelve a medir su sitio al aparecer
  if (mode !== 'view') requestAnimationFrame(() => editor.layout());
}

function applyViewOptions() {
  viewer.setOptions({
    grid: settings.grid,
    snap: settings.snap,
    snapGeom: settings.snapGeom,
    gridSize: settings.gridSize,
    showHidden: settings.showHidden,
    showConstruction: settings.showConstruction,
    dims: settings.dims,
    rulers: settings.rulers,
  });
  applyLayout();
}

// ---- barra de herramientas ----------------------------------------------------------------------

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl';

const TOOL_HINTS = {
  select: '',
  point: 'Clic en el visor: añade const pN = point(x, y) después de la línea del cursor',
  line: 'Dos clics: añade begin([x1, y1]); lineTo([x2, y2]); end();',
  polyline: 'Clics para los puntos; Intro o doble clic para terminar (pone end()) · Retroceso quita el último · Esc cancela',
  polygon: 'Clics para los vértices; Intro o doble clic para terminar (pone close(), no hace falta volver al primero) · Retroceso quita el último · Esc cancela',
  constrain: 'Elige uno o dos elementos (puntos o lados) y la relación · se escribe una línea keep…() y el motor la cumple · Esc vacía la selección',
};
const TOUCH_HINTS = {
  point: 'Toca el dibujo para añadir un punto · arrastra para mover la vista',
  line: 'Dos toques: begin … lineTo … end()',
  polyline: 'Un toque por punto; «Terminar» o doble toque ponen end()',
  polygon: 'Un toque por vértice; «Terminar» o doble toque ponen close()',
  constrain: 'Toca uno o dos elementos y elige la relación: se escribe una línea keep…()',
};
let currentTool = 'select';
function setTool(tool) {
  if (tool !== 'select' && previewOn) setPreview(false); // dibujar vuelve a la vista de trabajo
  if (tool !== 'select' && isMobile()) setPane('view');
  currentTool = tool;
  viewer.setTool(tool, { clicks: DRAW_TOOLS[tool]?.clicks || 0 });
  if (typeof cons !== 'undefined' && cons) cons.fixed = null;
  consReset();
  syncToolbar();
  hint(isMobile() ? TOUCH_HINTS[tool] ?? TOOL_HINTS[tool] ?? DRAW_TOOLS[tool]?.label : TOOL_HINTS[tool] ?? DRAW_TOOLS[tool]?.label);
}

// Previsualización (Mayús+P): el dibujo exactamente como se exporta. No cambia
// las opciones de la vista: al salir se ve lo mismo que antes de entrar
let previewOn = false;
function setPreview(on) {
  if (on === previewOn) return;
  previewOn = on;
  if (on) {
    if (currentTool !== 'select') setTool('select');
    select(null);
  }
  viewer.setPreview(on);
  $('#preview-bar').hidden = !on;
  document.body.classList.toggle('previewing', on);
  updatePreviewBar();
  syncToolbar();
  hint(on ? 'Previsualización: así se exporta. Arrastra para mover la vista · Mayús+P para volver' : '');
}
function updatePreviewBar() {
  if (!previewOn) return;
  const bar = $('#preview-bar');
  const scene = lastRun?.scene ?? null;
  const opts = resolveOptions(scene, settings);
  const fromSettings = unsetOptions(scene, settings);
  bar.replaceChildren(
    ...previewInfo(scene, { name: docName(), scale: opts.pngScale.value, margin: opts.margin.value, fromSettings: fromSettings.map((o) => o.label) }).map((p) => {
      const el = document.createElement('span');
      el.className = `pv-${p.k}${p.warn ? ' pv-warn' : ''}`;
      el.textContent = p.text;
      return el;
    }),
  );
  // lo que sale de Ajustes, al código: así el dibujo sale igual en cualquier sitio
  if (scene && fromSettings.length) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-sm pv-write';
    b.textContent = 'Escribir en el código';
    b.title = `Escribe options({ … }) con ${fromSettings.map((o) => o.label).join(', ')} de Ajustes`;
    b.addEventListener('click', writeOptionsToCode);
    bar.append(b);
  }
}

/** Escribe en options({ … }) los valores que hoy salen de Ajustes. */
function writeOptionsToCode() {
  const values = {};
  for (const o of unsetOptions(lastRun?.scene ?? null, settings)) values[o.key] = o.value;
  const code = model.getValue();
  const ast = lastRun && lastRun.version === model.getVersionId() ? lastRun.ast : null;
  try {
    const edits = optionsEdits(ast, code, values);
    editor.pushUndoStop();
    applyEdits(edits);
    editor.pushUndoStop();
  } catch (e) {
    if (e instanceof EditNotPossible) setStatus(e.message, true);
    else throw e;
  }
}

const toggleSetting = (key) => () => {
  if (previewOn) setPreview(false); // cambiar la vista es salir de la previsualización
  settings[key] = !settings[key];
  saveSettings();
  applyViewOptions();
};

const NEED_NAME = { point: 'un punto', edge: 'un lado', circle: 'una circunferencia' };

// Componentes de la biblioteca para el grupo «Insertar» de la barra y su menú.
const INSERTS = [
  { id: 'rect', icon: 'toolRect', label: 'Rectángulo', code: ([x, y]) => `rect([${x - 60}, ${y - 40}], 120, 80);` },
  { id: 'roundRect', icon: 'toolRoundRect', label: 'Rectángulo redondeado', code: ([x, y]) => `roundRect([${x - 60}, ${y - 40}], 120, 80, 16);` },
  { id: 'circle', icon: 'toolCircle', label: 'Círculo', code: ([x, y]) => `circle([${x}, ${y}], 50);` },
  { id: 'ellipse', icon: 'toolEllipse', label: 'Elipse', code: ([x, y]) => `ellipse([${x}, ${y}], 70, 40);` },
  { id: 'line', icon: 'toolLine', menuOnly: true, label: 'Línea', code: ([x, y]) => `line([${x - 60}, ${y}], [${x + 60}, ${y}]);` },
  { id: 'polygon', icon: 'toolPolygon', menuOnly: true, label: 'Polígono', code: ([x, y]) => `polygon([[${x - 50}, ${y + 40}], [${x}, ${y - 45}], [${x + 50}, ${y + 40}]]);` },
  { id: 'regularPolygon', icon: 'toolRegularPolygon', label: 'Polígono regular', code: ([x, y]) => `regularPolygon([${x}, ${y}], 6, 50);` },
  { id: 'star', icon: 'toolStar', label: 'Estrella', code: ([x, y]) => `star([${x}, ${y}], 5, 50, 22);` },
  { id: 'text', icon: 'toolText', label: 'Texto', code: ([x, y]) => `text([${x - 60}, ${y}], "Texto", { size: 24 });` },
  { id: 'textBox', icon: 'toolTextBox', label: 'Caja de texto', code: ([x, y]) => `textBox([${x - 80}, ${y - 30}, 160, 60], "Texto en una caja", { size: 18, align: "center", valign: "middle" });` },
  { id: 'point', icon: 'toolPoint', menuOnly: true, label: 'Punto', code: ([x, y], code) => `const ${nextName(code, 'p')} = point(${x}, ${y});` },
];

// Herramientas de dibujo con varias formas de hacer lo mismo (desplegable junto
// al botón). clicks: cuántos clics la terminan (sin él, la herramienta decide:
// polilínea y polígono terminan con doble clic o Intro).
const DRAW_SLOTS = [
  { id: 'line', title: 'Líneas', variants: [
    { id: 'tool-line', tool: 'line', icon: 'toolLine', label: 'Línea', help: 'Dos clics: los extremos', key: 'L' },
    { id: 'tool-polyline', tool: 'polyline', icon: 'toolPolyline', label: 'Varias líneas', help: 'Un clic por punto; doble clic o Intro para terminar', key: 'M' },
    { id: 'tool-polygon', tool: 'polygon', icon: 'toolPolygon', label: 'Polígono', help: 'Un clic por vértice; clic en el primero o Intro para cerrar', key: 'G' },
  ] },
  { id: 'rect', title: 'Rectángulos', variants: [
    { id: 'tool-rect', tool: 'rect', clicks: 2, icon: 'toolRect', label: 'Rectángulo', help: 'Dos esquinas opuestas · rect()', key: 'B' },
    { id: 'tool-rectCenter', tool: 'rectCenter', clicks: 2, icon: 'toolRectCenter', label: 'Rectángulo desde el centro', help: 'El centro y una esquina · rectCenter()' },
    { id: 'tool-roundRect', tool: 'roundRect', clicks: 2, icon: 'toolRoundRect', label: 'Rectángulo redondeado', help: 'Dos esquinas opuestas · roundRect()' },
  ] },
  { id: 'circle', title: 'Círculos', variants: [
    { id: 'tool-circle', tool: 'circle', clicks: 2, icon: 'toolCircle', label: 'Círculo desde el centro', help: 'El centro y un punto del borde · circle()', key: 'O' },
    { id: 'tool-circle3', tool: 'circle3', clicks: 3, icon: 'toolCircle3', label: 'Círculo por tres puntos', help: 'Tres puntos del borde · circleThrough()' },
    { id: 'tool-circleDiam', tool: 'circleDiam', clicks: 2, icon: 'toolCircleDiam', label: 'Círculo por el diámetro', help: 'Los dos extremos de un diámetro' },
    { id: 'tool-ellipse', tool: 'ellipse', clicks: 2, icon: 'toolEllipse', label: 'Elipse', help: 'El centro y una esquina de su caja · ellipse()' },
  ] },
  { id: 'regular', title: 'Polígonos regulares', variants: [
    { id: 'tool-regularPolygon', tool: 'regularPolygon', clicks: 2, icon: 'toolRegularPolygon', label: 'Polígono regular', help: 'El centro y un vértice · regularPolygon()' },
    { id: 'tool-star', tool: 'star', clicks: 2, icon: 'toolStar', label: 'Estrella', help: 'El centro y una punta · star()' },
  ] },
  { id: 'text', title: 'Textos', variants: [
    { id: 'tool-text', tool: 'text', clicks: 1, icon: 'toolText', label: 'Texto', help: 'Un clic donde empieza la línea · text()', key: 'T' },
    { id: 'tool-textBox', tool: 'textBox', clicks: 2, icon: 'toolTextBox', label: 'Caja de texto', help: 'Dos esquinas de la caja · textBox()' },
  ] },
];
for (const slot of DRAW_SLOTS) {
  for (const v of slot.variants) {
    v.slot = slot;
    v.short = v.label;
    v.label = `${v.label}: ${v.help}`;
    v.pressed = () => currentTool === v.tool;
    v.run = () => chooseVariant(slot, v);
  }
}
const DRAW_TOOLS = Object.fromEntries(DRAW_SLOTS.flatMap((s) => s.variants.map((v) => [v.tool, v])));
const slotVariant = (slot) => slot.variants.find((v) => v.id === settings.variants?.[slot.id]) || slot.variants[0];
function chooseVariant(slot, v) {
  if (slotVariant(slot) !== v) {
    settings.variants = { ...settings.variants, [slot.id]: v.id };
    saveSettings();
    renderToolbar();
  }
  setTool(v.tool);
}

// Cada grupo se separa con una línea vertical; `key` es el atajo que se
// muestra en el tooltip, `match` comprueba la tecla pulsada.
const TOOLBAR = [
  { id: 'run', title: 'Ejecutar', items: [
    { id: 'run', icon: 'play', label: 'Ejecutar', key: `${MOD}+Intro`, run: () => requestRun(true) },
    {
      id: 'auto',
      icon: 'lightning',
      label: 'Ejecutar al escribir',
      key: 'Mayús+A',
      match: (e) => e.shiftKey && e.code === 'KeyA',
      pressed: () => autoRun,
      run: () => {
        autoRun = !autoRun;
        syncToolbar();
        if (autoRun) requestRun(true);
      },
    },
  ] },
  { id: 'edit', title: 'Edición', items: [
    { id: 'tool-select', icon: 'cursor', label: 'Seleccionar y arrastrar', key: 'V', pressed: () => currentTool === 'select', run: () => setTool('select') },
    {
      id: 'delete',
      icon: 'trash',
      label: 'Eliminar la selección',
      key: 'Supr',
      match: (e) => (e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey,
      run: () => {
        if (!viewer.undoToolPoint()) deleteSelection(); // dibujando, quita el último punto
      },
    },
  ] },
  // Dibujo: lo básico y la biblioteca estándar juntos. Los botones con flecha
  // tienen otras formas de dibujar lo mismo (el botón recuerda la última).
  { id: 'draw', title: 'Dibujo', items: [
    { id: 'tool-point', icon: 'toolPoint', label: 'Punto: un clic · const pN = point(x, y)', short: 'Punto', key: 'P', pressed: () => currentTool === 'point', run: () => setTool('point') },
    ...DRAW_SLOTS.map((slot) => ({
      id: 'slot-' + slot.id,
      slot,
      short: slot.title,
      get icon() { return slotVariant(slot).icon; },
      get label() { return slotVariant(slot).label; },
      get key() { return slotVariant(slot).key || ''; },
      variants: slot.variants,
      pressed: () => slot.variants.some((v) => v.tool === currentTool),
      run: () => slotVariant(slot).run(),
    })),
    { id: 'tool-construction', icon: 'construction', label: 'Construcción: lo que dibujes será geometría de apoyo ({ construction: true }) que no se pinta y se puede restringir', short: 'Construcción', key: 'C', pressed: () => settings.construction, run: () => {
      settings.construction = !settings.construction;
      if (settings.construction && !settings.showConstruction) settings.showConstruction = true;
      saveSettings();
      applyViewOptions();
      syncToolbar();
      hint(settings.construction ? 'Construcción: lo que dibujes será geometría de apoyo (discontinua, no se pinta)' : 'Construcción desactivada: se dibujan trazos normales');
    } },
    { id: 'insert', icon: 'insert', label: 'Menú Insertar: un componente de la biblioteca en el centro de la vista', short: 'Menú Insertar', key: 'N', pressed: () => !insertMenu.hidden, run: () => toggleInsert() },
  ] },
  // Estilo: ventanitas para elegir relleno y línea (discontinuas, extremos, esquinas, posición)
  { id: 'style', title: 'Estilo', items: [
    { id: 'style-fill', icon: 'fillTool', label: 'Relleno: escribe fill() en el código, el relleno de lo que se dibuje después', short: 'Relleno', pressed: () => stylePop.open && stylePop.kind === 'fill', run: () => stylePop.toggle('fill', document.getElementById('style-fill')) },
    { id: 'style-stroke', icon: 'strokeTool', label: 'Trazo: escribe stroke(), dash()… en el código (color, grosor, discontinuas, extremos, esquinas, posición), la línea de lo que se dibuje después', short: 'Trazo', pressed: () => stylePop.open && stylePop.kind === 'stroke', run: () => stylePop.toggle('stroke', document.getElementById('style-stroke')) },
  ] },
  // Booleanas: combinan las figuras seleccionadas (en Restar, a la primera
  // elegida se le quitan las demás) y escriben const uN = union(a, b)
  { id: 'boolean', title: 'Combinar', items: [
    ...Object.entries(BOOLEAN_OPS).map(([op, b]) => ({
      id: 'bool-' + op,
      icon: 'bool' + op.charAt(0).toUpperCase() + op.slice(1),
      label: `${b.label}: ${BOOL_HELP[op]} · escribe ${op}(a, b)`,
      short: b.label,
      run: () => runBoolean(op),
    })),
  ] },
  // Restricciones, a la derecha del dibujo: un botón por herramienta (decide la
  // relación según se elijan puntos, lados o circunferencias)
  { id: 'constraints', title: 'Restricciones', items: [
    ...Object.entries(CONSTRAINT_TOOLS).map(([k, c]) => ({
      id: 'cons-' + k,
      icon: 'cons' + k.charAt(0).toUpperCase() + k.slice(1),
      label: `${c.label}: ${c.help}`,
      short: c.label,
      pressed: () => currentTool === 'constrain' && cons.fixed === k,
      run: () => setConstraintTool(k),
    })),
  ] },
  { id: 'view', title: 'Vista', items: [
    { id: 'fit', icon: 'fit', label: 'Encuadrar el documento', key: 'F', run: () => viewer.fit() },
    { id: 'opt-grid', icon: 'grid', label: 'Mostrar rejilla', key: 'R', pressed: () => settings.grid, run: toggleSetting('grid') },
    { id: 'opt-snap', icon: 'snap', label: 'Ajustar a la rejilla (Alt lo invierte)', key: 'S', pressed: () => settings.snap, run: toggleSetting('snap') },
    { id: 'opt-snapgeom', icon: 'snapGeom', label: 'Imán a la geometría: vértices, centros, puntos medios y cortes atraen al dibujar y al arrastrar; sobre un punto con nombre se usa su variable (Alt lo desactiva mientras lo pulsas)', short: 'Imán a la geometría', key: 'Mayús+S', match: (e) => e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyS', pressed: () => settings.snapGeom, run: toggleSetting('snapGeom') },
    { id: 'opt-rulers', icon: 'ruler', label: 'Mostrar reglas (arrastra desde ellas para crear líneas guía)', key: 'Mayús+R', match: (e) => e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyR', pressed: () => settings.rulers, run: toggleSetting('rulers') },
    { id: 'opt-dims', icon: 'consDistance', label: 'Mostrar las restricciones en el dibujo: marcas y cotas (clic en una para ver a qué se aplica; en el valor de una cota, para cambiarlo)', short: 'Restricciones en el dibujo', key: 'D', pressed: () => settings.dims, run: toggleSetting('dims') },
    { id: 'opt-hidden', icon: 'eye', label: 'Mostrar geometría oculta (puntos sueltos y construcción)', key: 'H', pressed: () => settings.showHidden, run: toggleSetting('showHidden') },
    { id: 'opt-construction', icon: 'construction', label: 'Ver la geometría de construcción (líneas discontinuas que no se pintan)', short: 'Ver construcción', pressed: () => settings.showConstruction, run: toggleSetting('showConstruction') },
    { id: 'opt-preview', icon: 'preview', label: 'Previsualizar: el dibujo exactamente como se exporta, sin rejilla, reglas, cotas del visor ni construcción (otra vez: vuelve a la vista de antes)', short: 'Previsualizar', key: 'Mayús+P', match: (e) => e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyP', pressed: () => previewOn, run: () => setPreview(!previewOn) },
  ] },
  { id: 'export', title: 'Exportar', items: [{ id: 'export', icon: 'download', label: 'Exportar PNG', key: 'Mayús+E', match: (e) => e.shiftKey && e.code === 'KeyE', run: () => exportImage() }] },
  'spacer',
  // solo en el móvil, que no tiene barra de actividad: en el escritorio están en
  // ella. Siempre visibles (desde Ajustes se vuelve a configurar la barra)
  { id: 'help', title: 'Ayuda y ajustes', mobile: true, items: [
    { id: 'quick', icon: 'help', label: 'Ayuda rápida', key: '?', match: () => false, pressed: () => extraOpen.quick, run: () => togglePanel('quick') },
    { id: 'help', icon: 'book', label: 'Referencia de la API', key: 'F2', match: () => false, pressed: () => extraOpen.ref, run: () => togglePanel('ref') },
    { id: 'settings', icon: 'gear', label: 'Ajustes', key: `${MOD}+,`, match: () => false, pressed: () => extraOpen.prefs, run: () => togglePanel('prefs') },
  ] },
];
// Barra de actividad (borde derecho): paneles y disposición
const ACTIVITY = [
  { id: 'toggle-tree', icon: 'tree', label: 'Escena: árbol de objetos', key: 'E', pressed: () => settings.tree, run: () => (isMobile() ? setPane('details') : setPanel('tree', !settings.tree)) },
  {
    id: 'toggle-details',
    icon: 'details',
    label: 'Detalles del objeto seleccionado',
    key: 'I',
    pressed: () => settings.details,
    run: () => (isMobile() ? setPane(pane === 'details' ? 'view' : 'details') : setPanel('details', !settings.details)),
  },
  {
    id: 'toggle-console',
    icon: 'console',
    label: 'Consola',
    key: `${MOD}+J`,
    match: (e) => (e.ctrlKey || e.metaKey) && e.code === 'KeyJ',
    pressed: () => settings.console,
    run: () => setPanel('console', !settings.console),
  },
  { id: 'toggle-quick', help: true, icon: 'help', label: 'Ayuda rápida', key: '?', match: (e) => e.key === '?', pressed: () => extraOpen.quick, run: () => togglePanel('quick') },
  { id: 'toggle-ref', help: true, icon: 'book', label: 'Referencia de la API', key: 'F2', match: (e) => e.key === 'F2', pressed: () => extraOpen.ref, run: () => togglePanel('ref') },
  { id: 'toggle-prefs', help: true, icon: 'gear', label: 'Ajustes', key: `${MOD}+,`, match: (e) => (e.ctrlKey || e.metaKey) && e.key === ',', pressed: () => extraOpen.prefs, run: () => togglePanel('prefs') },
];
// la barra de arriba, si no cabe, se desplaza en horizontal; la rueda también la mueve
$('#toolbar').addEventListener(
  'wheel',
  (e) => {
    const t = e.currentTarget;
    if (t.scrollWidth <= t.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    t.scrollLeft += e.deltaY;
    e.preventDefault();
  },
  { passive: false },
);
// dos bloques, como los de la barra: los paneles del lateral y la ayuda
const actBtn = (a) => `<button class="icon-btn" id="${a.id}" aria-label="${a.label}" data-tip="${a.label}" data-key="${a.key || ''}" ${a.pressed ? 'aria-pressed="false"' : ''}>${icon(a.icon)}</button>`;
$('#activity').innerHTML = [ACTIVITY.filter((a) => !a.help), ACTIVITY.filter((a) => a.help)].map((g) => `<div class="tb-group">${g.map(actBtn).join('')}</div>`).join('');

// Atajos sin botón propio en las barras: maximizar el dibujo (también en su
// cabecera) y el «+» de las pestañas del código
const EXTRA_ACTIONS = [
  { id: 'work-view', label: 'Solo el dibujo (otra vez: código y dibujo)', key: 'Mayús+F', match: (e) => e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyF', run: () => setWork(settings.work === 'view' ? 'both' : 'view') },
  { id: 'doc-new', label: 'Nuevo dibujo: vacío o a partir de un ejemplo', key: 'Mayús+O', match: (e) => e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyO', run: () => toggleNewMenu() },
];
const ACTIONS = [
  ...TOOLBAR.filter((g) => g !== 'spacer').flatMap((g) => g.items.flatMap((a) => (a.variants ? [a, ...a.variants] : [a]))),
  ...ACTIVITY,
  ...EXTRA_ACTIONS,
];

// La barra se pinta según los ajustes: settings.tbHidden guarda los grupos y
// botones ocultos (así los botones nuevos aparecen sin tocar nada). Los atajos
// funcionan aunque el botón esté oculto.
const tbVisible = (id) => !settings.tbHidden.includes(id);
function renderToolbar(sync = true) {
  const groups = TOOLBAR.map((g) => (g === 'spacer' || g.mobile ? g : { ...g, items: g.items.filter((a) => tbVisible(a.id)) })).filter(
    (g) => g === 'spacer' || g.mobile || (tbVisible(g.id) && g.items.length),
  );
  $('#toolbar').innerHTML =
    '<span class="brand">Traz<b>o</b></span>' +
    groups
      .map((g) => {
        if (g === 'spacer') return '<span class="spacer"></span>';
        return (
          `<div class="tb-group${g.mobile ? ' tb-mobile' : ''}" role="group" aria-label="${g.title}" data-group="${g.id}">${g.items
            .map((a) => {
              const btn = `<button class="icon-btn" id="${a.id}" aria-label="${a.label}" data-tip="${a.label}" data-key="${a.key || ''}" ${
                a.pressed ? 'aria-pressed="false"' : ''
              }>${icon(a.icon)}</button>`;
              if (!a.variants) return btn;
              return `<div class="tb-split">${btn}<button type="button" class="tb-more" data-more="${a.id}" aria-haspopup="menu" aria-expanded="false" aria-label="Otras formas: ${a.short}" data-tip="${a.short}: otras formas de dibujar">${icon('caret')}</button></div>`;
            })
            .join('')}</div>`
        );
      })
      .join('');
  if (sync) syncToolbar();
}
renderToolbar(false); // los menús aún no existen: syncToolbar llega después
$('#toolbar').addEventListener('click', (e) => {
  const more = e.target.closest('[data-more]');
  if (more) {
    toggleVariantMenu(more);
    return;
  }
  const b = e.target.closest('button[id]');
  const a = b && ACTIONS.find((x) => x.id === b.id);
  if (a) a.run();
});

// Desplegable de formas de dibujar (junto a los botones con flecha)
const variantMenu = document.createElement('div');
variantMenu.id = 'variant-menu';
variantMenu.className = 'menu';
variantMenu.setAttribute('role', 'menu');
variantMenu.hidden = true;
document.body.appendChild(variantMenu);
let variantFor = null;
function closeVariantMenu() {
  if (variantMenu.hidden) return;
  variantMenu.hidden = true;
  variantFor?.setAttribute('aria-expanded', 'false');
  variantFor = null;
}
function toggleVariantMenu(btn) {
  if (variantFor === btn) return closeVariantMenu();
  closeVariantMenu();
  const a = ACTIONS.find((x) => x.id === btn.dataset.more);
  if (!a || !a.variants) return;
  const cur = slotVariant(a.slot);
  variantMenu.innerHTML = a.variants
    .map(
      (v) =>
        `<button type="button" class="menu-item" role="menuitemradio" aria-checked="${v === cur}" data-variant="${v.id}">${icon(v.icon)}<b>${v.short}</b><span>${v.help}</span>${v.key ? `<kbd>${v.key}</kbd>` : ''}</button>`,
    )
    .join('');
  variantMenu.hidden = false;
  const r = btn.parentElement.getBoundingClientRect();
  const w = variantMenu.offsetWidth;
  variantMenu.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - w - 4))}px`;
  variantMenu.style.top = `${r.bottom + 4}px`;
  btn.setAttribute('aria-expanded', 'true');
  variantFor = btn;
  variantMenu.querySelector('[aria-checked="true"]')?.focus();
}
variantMenu.addEventListener('click', (e) => {
  const it = e.target.closest('[data-variant]');
  if (!it) return;
  const v = ACTIONS.find((x) => x.id === it.dataset.variant);
  closeVariantMenu();
  v?.run();
});
variantMenu.addEventListener('keydown', (e) => {
  const items = [...variantMenu.querySelectorAll('.menu-item')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    const b = variantFor;
    closeVariantMenu();
    b?.focus();
  }
});
document.addEventListener('pointerdown', (e) => {
  if (!variantMenu.hidden && !variantMenu.contains(e.target) && !e.target.closest('[data-more]')) closeVariantMenu();
});
window.addEventListener('resize', closeVariantMenu);
for (const a of ACTIVITY) $('#' + a.id).addEventListener('click', () => a.run());
document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon)));

function syncToolbar() {
  for (const a of ACTIONS) if (a.pressed) document.getElementById(a.id)?.setAttribute('aria-pressed', String(!!a.pressed()));
}

// Atajos de teclado: fuera de campos de texto y del editor (salvo los que
// llevan Ctrl/⌘, que funcionan en todas partes).
document.addEventListener(
  'keydown',
  (e) => {
    const t = e.target;
    // las pestañas y sus menús tienen sus propias teclas (Supr cierra la pestaña, no borra la figura)
    const typing = t.closest?.('.monaco-editor, input, textarea, select, [contenteditable], #doc-tabs, #new-menu, #tab-menu');
    const mod = e.ctrlKey || e.metaKey;
    // Esc dentro de un panel flotante (también desde su buscador) lo cierra
    const panel = SIDE_PANES.find((p) => isExtra(p.key) && p.el.contains(t));
    if (panel && e.key === 'Escape' && !mod) {
      e.preventDefault();
      e.stopPropagation();
      togglePanel(panel.key, false);
      return;
    }
    if (typing && !mod) return;
    if (document.querySelector('dialog[open]') && !mod) return;
    // Ctrl+A fuera del editor: todas las figuras
    if (mod && !typing && !e.altKey && !e.shiftKey && e.code === 'KeyA') {
      e.preventDefault();
      const ids = (lastRun?.scene?.items || []).filter((it) => !it.guide && it.kind !== 'background' && it.kind !== 'point').map((it) => it.id);
      if (ids.length) selectMany(ids);
      return;
    }
    // deshacer y rehacer también fuera del editor (tras arrastrar en el visor…)
    if (mod && !typing && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      e.preventDefault();
      editor.trigger('trazo', e.code === 'KeyY' || e.shiftKey ? 'redo' : 'undo', null);
      return;
    }
    // herramienta Restricción: Intro aplica, Tab cambia de opción, Esc vacía
    if (currentTool === 'constrain' && !mod && consKey(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const a = ACTIONS.find((x) => (x.match ? x.match(e) : !mod && !e.altKey && !e.shiftKey && x.key && e.key.toUpperCase() === x.key));
    if (!a || a.id === 'run') return; // Ctrl+Intro lo gestiona Monaco
    e.preventDefault();
    e.stopPropagation();
    a.run();
  },
  true,
);
editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => requestRun(true));

// Tooltip con nombre y atajo (ratón y teclado)
const tip = $('#tip');
function showTip(el) {
  tip.querySelector('.tip-label').textContent = el.dataset.tip;
  tip.querySelector('.tip-key').textContent = el.dataset.key || '';
  tip.hidden = false;
  const r = el.getBoundingClientRect();
  const w = tip.offsetWidth;
  if (el.closest('#activity')) {
    // barra de actividad: a la izquierda del botón
    tip.style.left = Math.max(4, r.left - w - 8) + 'px';
    tip.style.top = r.top + r.height / 2 - tip.offsetHeight / 2 + 'px';
    return;
  }
  tip.style.left = Math.max(4, Math.min(window.innerWidth - w - 4, r.left + r.width / 2 - w / 2)) + 'px';
  tip.style.top = r.bottom + 6 + 'px';
}
const hideTip = () => (tip.hidden = true);
document.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return; // en pantallas táctiles no hay «pasar por encima»
  const el = e.target.closest?.('[data-tip]');
  if (el) showTip(el);
  else hideTip();
});
document.addEventListener('focusin', (e) => {
  const el = e.target.closest?.('[data-tip]');
  if (el && el.matches(':focus-visible')) showTip(el);
});
document.addEventListener('focusout', hideTip);
document.addEventListener('pointerdown', hideTip);

// Columna de detalles a la derecha: se abre al seleccionar, se puede cerrar
function openDetails(open) {
  if (settings.details === open) return;
  setPanel('details', open);
}
$('#details-close').addEventListener('click', () => (isMobile() ? setPane('view') : setPanel('details', false)));
$('#tree-close').addEventListener('click', () => setPanel('tree', false));
$('#console-close').addEventListener('click', () => setPanel('console', false));
for (const b of document.querySelectorAll('#work-mode [data-mode]')) b.addEventListener('click', () => setWork(b.dataset.mode));
// flechas dentro del selector (es un grupo de opciones)
$('#work-mode').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const modes = ['code', 'both', 'view'];
  const i = (modes.indexOf(settings.work) + (e.key === 'ArrowRight' ? 1 : 2)) % 3;
  setWork(modes[i]);
  $(`#work-mode [data-mode="${modes[i]}"]`).focus();
  e.preventDefault();
});

// Menú «Insertar»: componentes de la biblioteca listos para usar. Se insertan
// detrás de la línea del cursor, centrados en lo que se ve del dibujo, y quedan
// seleccionados para ajustarlos en el visor o en Detalles.
const insertMenu = $('#insert-menu');
insertMenu.innerHTML = INSERTS.map(
  (it) => `<button type="button" class="menu-item" role="menuitem" data-insert="${it.id}">${icon(it.icon)}<b>${it.label}</b><span>${it.id === 'point' ? 'point' : it.id}()</span></button>`,
).join('');
function toggleInsert(show = insertMenu.hidden) {
  insertMenu.hidden = !show;
  if (show) {
    const btn = document.getElementById('insert') || $('#toolbar');
    const r = btn.getBoundingClientRect();
    insertMenu.style.left = Math.max(8, Math.min(window.innerWidth - insertMenu.offsetWidth - 8, r.left)) + 'px';
    insertMenu.style.top = r.bottom + 6 + 'px';
    insertMenu.querySelector('button').focus();
  }
  syncToolbar();
}
/** Centro de lo que se ve del dibujo, redondeado a 10 (o el del documento). */
function visibleCenter() {
  const c = viewer.canvas.getBoundingClientRect();
  const v = viewer.view;
  if (c.width > 0 && c.height > 0 && v.s > 0) {
    const r10 = (n) => Math.round(n / 10) * 10;
    return [r10((c.width / 2 - v.ox) / v.s), r10((c.height / 2 - v.oy) / v.s)];
  }
  return [200, 200];
}
function insertComponent(id) {
  const it = INSERTS.find((x) => x.id === id);
  if (!it) return;
  toggleInsert(false);
  setTool('select');
  let stmt = it.code(visibleCenter(), model.getValue());
  // en modo Construcción, las figuras se insertan como geometría de apoyo (los textos siempre se pintan)
  if (settings.construction && !['text', 'textBox', 'point'].includes(id)) stmt = stmt.replace(/\);$/, `, ${CONS});`);
  insertAtCursor(stmt);
  if (isMobile()) setPane('view');
  hint(`${it.label} insertado · arrástralo en el visor o cambia sus valores en Detalles`);
}
insertMenu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-insert]');
  if (b) insertComponent(b.dataset.insert);
});
insertMenu.addEventListener('keydown', (e) => {
  const items = [...insertMenu.querySelectorAll('button')];
  const k = items.indexOf(document.activeElement);
  const cols = 2;
  const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
  if (e.key === 'Escape') {
    toggleInsert(false);
    document.getElementById('insert')?.focus();
  } else if (move) {
    e.preventDefault();
    items[(k + move + items.length) % items.length].focus();
  }
  e.stopPropagation();
});
document.addEventListener('pointerdown', (e) => {
  if (!insertMenu.hidden && !e.target.closest('#insert-menu, #insert')) toggleInsert(false);
});

// ---- Dibujos: una pestaña por dibujo y «+» para crear otro -------------------------------------
// Los dibujos se guardan solos en este navegador (docs.js). Cerrar una pestaña
// borra el dibujo; «Recuperar» (en la barra de estado y en el menú «+») lo
// devuelve a su sitio.
let fitNext = false;
const NEW_DOC = ''; // sin size(): el lienzo se ajusta a lo que se dibuje
const docTabs = $('#doc-tabs');
const newBtn = $('#doc-new');
const newMenu = $('#new-menu');
const tabMenu = $('#tab-menu');
const fileInput = document.createElement('input');
fileInput.type = 'file';
fileInput.accept = '.js,.txt,.mjs,text/javascript,text/plain';
fileInput.hidden = true;
document.body.appendChild(fileInput);
let lastClosed = null; // el último dibujo cerrado (con su código), para «Recuperar»
let renaming = null; // id del dibujo cuya pestaña se está renombrando
let tabMenuFor = null; // id del dibujo del menú contextual

function docName() {
  return docs.get(currentDoc)?.name || 'Dibujo';
}
function syncDocName() {
  renderTabs();
  updatePreviewBar();
  document.title = `${docName()} · Trazo`;
}

function renderTabs() {
  docTabs.innerHTML = docs
    .tabs()
    .map((d) => {
      const cur = d.id === currentDoc;
      const name = escapeHtml(d.name);
      const label =
        renaming === d.id
          ? `<input class="dt-input" value="${name}" aria-label="Nombre del dibujo" spellcheck="false">`
          : `<span class="dt-name">${name}</span>`;
      return (
        `<div class="tab doc-tab${cur ? ' cur' : ''}" role="tab" aria-selected="${cur}" tabindex="${cur ? 0 : -1}" data-id="${d.id}" ` +
        `title="${name} · doble clic: renombrar · clic derecho: más opciones"><span class="dt-ico" aria-hidden="true">${icon('bezier')}</span>${label}` +
        `<button type="button" class="icon-btn small dt-close" tabindex="-1" aria-label="Cerrar ${name}" title="Cerrar">${icon('close')}</button></div>`
      );
    })
    .join('');
  const inp = docTabs.querySelector('.dt-input');
  if (inp) {
    inp.focus();
    inp.select();
  } else docTabs.querySelector('.doc-tab.cur')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
const focusCurrentTab = () => docTabs.querySelector('.doc-tab.cur')?.focus();

/** Abre otro dibujo: su código sustituye al del editor (el anterior ya está guardado). */
function openDoc(id) {
  if (!docs.get(id)) return;
  docs.save(currentDoc, model.getValue());
  currentDoc = id;
  docs.setCurrent(id);
  select(null);
  setTool('select');
  solvePin = [];
  writeBackDue = false;
  fitNext = true;
  model.setValue(docs.load(id)); // el historial de deshacer empieza de nuevo
  useLF(model);
  editor.revealLine(1); // el cursor queda al final (ver onDidChangeContent)
  requestRun(true);
  syncDocName();
}

function newDoc() {
  openDoc(docs.create('Dibujo', NEW_DOC));
  editor.setPosition({ lineNumber: model.getLineCount(), column: 1 });
  hint(`Dibujo nuevo «${docName()}»`);
}

function loadExample(id) {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) return;
  // si ya se abrió y no se ha tocado, se vuelve a esa pestaña en vez de repetirla
  const again = docs.pristineExample(ex.id, ex.code);
  openDoc(again ? again.id : docs.create(ex.title, ex.code, { example: ex.id }));
  hint(`Ejemplo «${ex.title}» abierto en una pestaña nueva`);
}

/** Cierra la pestaña: borra el dibujo y abre el de al lado (o uno vacío si era el único). */
function closeDoc(id) {
  const tabs = docs.tabs();
  const i = tabs.findIndex((d) => d.id === id);
  if (i < 0) return;
  lastClosed = docs.remove(id);
  if (id === currentDoc) {
    const next = tabs[i + 1] || tabs[i - 1];
    openDoc(next ? next.id : docs.create('Dibujo', NEW_DOC));
  } else renderTabs();
  hint(`Cerrado «${lastClosed.name}»`, { label: 'Recuperar', run: restoreClosed });
}

function restoreClosed() {
  if (!lastClosed) return;
  const id = docs.restore(lastClosed);
  lastClosed = null;
  openDoc(id);
  hint(`Recuperado «${docName()}»`);
}

function duplicateDoc(id) {
  const n = docs.duplicate(id);
  if (!n) return;
  openDoc(n);
  hint(`Copia «${docName()}» abierta en una pestaña nueva`);
}

function saveDocFile(id = currentDoc) {
  const code = id === currentDoc ? model.getValue() : docs.load(id);
  saveFile(new Blob([code], { type: 'text/javascript' }), fileName(docs.get(id)?.name));
}

async function openDocFile(file) {
  if (!file) return;
  if (file.size > 2e6) return hint('El archivo es demasiado grande para ser un dibujo');
  let text;
  try {
    text = await file.text();
  } catch (e) {
    return hint(`No se pudo leer «${file.name}»: ${e.message}`);
  }
  openDoc(docs.create(file.name.replace(/\.[^.]+$/, '') || 'Dibujo', text));
  hint(`Abierto «${file.name}» en una pestaña nueva`);
}
/** Copia un enlace que lleva dentro el código del dibujo: quien lo abre lo ve en una pestaña nueva. */
async function copyShareLink(id = currentDoc) {
  const code = id === currentDoc ? model.getValue() : docs.load(id);
  const name = docs.get(id)?.name || '';
  let url;
  try {
    url = await shareUrl(location, code, name);
  } catch (e) {
    return hint(`No se pudo crear el enlace: ${e.message}`);
  }
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // sin permiso para el portapapeles: se muestra para copiarlo a mano
    return hint('No se pudo copiar el enlace: cópialo de aquí', { label: 'Ver enlace', run: () => window.prompt('Enlace del dibujo', url) });
  }
  hint(url.length > 8000 ? `Enlace de «${name}» copiado (es muy largo: algunos sitios podrían cortarlo)` : `Enlace de «${name}» copiado: quien lo abra verá el dibujo`);
}

/** Si la página se abrió con un enlace compartido (#code=…), abre ese dibujo en una pestaña nueva. */
async function openShared() {
  let shared;
  try {
    shared = await readShareHash(location.hash);
  } catch (e) {
    history.replaceState(null, '', location.pathname + location.search);
    return hint(e.message);
  }
  if (!shared) return;
  // se quita del # para que recargar no lo abra otra vez
  history.replaceState(null, '', location.pathname + location.search);
  docs.save(currentDoc, model.getValue());
  const again = docs.list().find((d) => docs.load(d.id) === shared.code);
  openDoc(again ? again.id : docs.create(shared.name || 'Compartido', shared.code));
  hint(again ? `«${docName()}» ya estaba abierto` : `Dibujo compartido «${docName()}» abierto en una pestaña nueva`);
}
openShared();
window.addEventListener('hashchange', openShared);

fileInput.addEventListener('change', () => {
  openDocFile(fileInput.files[0]);
  fileInput.value = '';
});
// soltar un .js en la ventana lo abre como dibujo nuevo
window.addEventListener('dragover', (e) => {
  if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  const f = e.dataTransfer?.files?.[0];
  if (!f || !/\.(m?js|txt)$/i.test(f.name)) return;
  e.preventDefault();
  openDocFile(f);
});

// Renombrar en la propia pestaña
function startRename(id) {
  renaming = id;
  renderTabs();
}
function finishRename(save) {
  const inp = docTabs.querySelector('.dt-input');
  if (!renaming || !inp) return;
  if (save) docs.rename(renaming, inp.value);
  renaming = null; // antes de repintar: quitar el campo dispara su focusout
  syncDocName();
  focusCurrentTab();
}

docTabs.addEventListener('click', (e) => {
  const tab = e.target.closest('.doc-tab');
  if (!tab || e.target.closest('.dt-input')) return;
  if (e.target.closest('.dt-close')) closeDoc(tab.dataset.id);
  else if (tab.dataset.id !== currentDoc) openDoc(tab.dataset.id);
});
docTabs.addEventListener('auxclick', (e) => {
  const tab = e.target.closest('.doc-tab');
  if (tab && e.button === 1) closeDoc(tab.dataset.id); // botón central, como en el navegador
});
docTabs.addEventListener('dblclick', (e) => {
  const tab = e.target.closest('.doc-tab');
  if (tab && !e.target.closest('.dt-close, .dt-input')) startRename(tab.dataset.id);
});
docTabs.addEventListener('contextmenu', (e) => {
  const tab = e.target.closest('.doc-tab');
  if (!tab || e.target.closest('.dt-input')) return;
  e.preventDefault();
  const r = tab.getBoundingClientRect();
  // con la tecla de menú no hay posición del puntero: bajo la pestaña
  openTabMenu(tab.dataset.id, e.clientX || r.left, e.clientX ? e.clientY : r.bottom);
});
docTabs.addEventListener('keydown', (e) => {
  if (e.target.closest('.dt-input')) {
    // preventDefault: si no, el mismo Enter llegaría a la pestaña que recibe el foco
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      finishRename(e.key === 'Enter');
    }
    return;
  }
  const tabs = docs.tabs();
  const i = tabs.findIndex((d) => d.id === currentDoc);
  const go = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (go != null) {
    e.preventDefault();
    const t = tabs[Math.max(0, Math.min(tabs.length - 1, go))];
    if (t.id !== currentDoc) openDoc(t.id);
    focusCurrentTab();
  } else if (e.key === 'F2' || e.key === 'Enter') {
    e.preventDefault();
    startRename(currentDoc);
  } else if (e.key === 'Delete') {
    e.preventDefault();
    closeDoc(currentDoc);
    focusCurrentTab();
  }
});
docTabs.addEventListener('focusout', (e) => {
  if (e.target.closest?.('.dt-input')) setTimeout(() => finishRename(true), 0);
});
// la rueda del ratón desplaza las pestañas en horizontal
docTabs.addEventListener(
  'wheel',
  (e) => {
    if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    docTabs.scrollLeft += e.deltaY;
    e.preventDefault();
  },
  { passive: false },
);

// Menús emergentes de las pestañas: «+» (nuevo dibujo) y el contextual
function placeMenu(menu, x, y) {
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4))}px`;
}
function menuKeys(menu, e, close) {
  const items = [...menu.querySelectorAll('button')];
  const k = items.indexOf(document.activeElement);
  if (e.key === 'Escape') {
    e.preventDefault();
    close();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    items[(k + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  }
}

function toggleNewMenu(show = newMenu.hidden) {
  newMenu.hidden = !show;
  newBtn.setAttribute('aria-expanded', String(show));
  if (!show) return;
  closeTabMenu();
  const item = (attrs, title, text) => `<button type="button" class="menu-item" role="menuitem" ${attrs}><b>${title}</b><span>${text}</span></button>`;
  newMenu.innerHTML =
    item('data-new="empty"', 'Vacío', 'Sin código: el lienzo se ajusta a lo que dibujes') +
    '<div class="menu-label sec-title">A partir de un ejemplo</div>' +
    EXAMPLES.map((ex) => item(`data-new="ex:${ex.id}"`, escapeHtml(ex.title), escapeHtml(ex.text))).join('') +
    '<hr class="sep">' +
    item('data-new="file"', 'Abrir un archivo .js…', 'De tu equipo (también puedes soltarlo en la ventana)') +
    (lastClosed ? item('data-new="restore"', `Recuperar «${escapeHtml(lastClosed.name)}»`, 'El último dibujo cerrado') : '');
  const r = newBtn.getBoundingClientRect();
  placeMenu(newMenu, r.left, r.bottom + 4);
  newMenu.querySelector('button').focus();
}
newBtn.addEventListener('click', () => toggleNewMenu());
newMenu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-new]');
  if (!b) return;
  const what = b.dataset.new;
  toggleNewMenu(false);
  if (what === 'empty') newDoc();
  else if (what === 'file') fileInput.click();
  else if (what === 'restore') restoreClosed();
  else loadExample(what.slice(3));
});
newMenu.addEventListener('keydown', (e) =>
  menuKeys(newMenu, e, () => {
    toggleNewMenu(false);
    newBtn.focus();
  }),
);

function openTabMenu(id, x, y) {
  toggleNewMenu(false);
  tabMenuFor = id;
  const item = (act, ico, label) => `<button type="button" class="menu-item" role="menuitem" data-act="${act}">${icon(ico)}<b>${label}</b></button>`;
  tabMenu.innerHTML =
    item('rename', 'pencil', 'Renombrar') + item('dup', 'copy', 'Duplicar') + item('save', 'download', 'Descargar .js') + item('link', 'link', 'Copiar enlace') + '<hr class="sep">' + item('close', 'close', 'Cerrar');
  tabMenu.hidden = false;
  placeMenu(tabMenu, x, y);
  tabMenu.querySelector('button').focus();
}
function closeTabMenu() {
  tabMenu.hidden = true;
  tabMenuFor = null;
}
tabMenu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  const id = tabMenuFor;
  if (!b || !id) return;
  closeTabMenu();
  const act = b.dataset.act;
  if (act === 'rename') startRename(id);
  else if (act === 'dup') duplicateDoc(id);
  else if (act === 'save') saveDocFile(id);
  else if (act === 'link') copyShareLink(id);
  else if (act === 'close') closeDoc(id);
});
tabMenu.addEventListener('keydown', (e) =>
  menuKeys(tabMenu, e, () => {
    closeTabMenu();
    focusCurrentTab();
  }),
);
document.addEventListener('pointerdown', (e) => {
  // el visor no toma el foco: sin esto, Supr tras tocar una figura cerraría la pestaña
  if (docTabs.contains(document.activeElement) && !docTabs.contains(e.target)) document.activeElement.blur();
  if (!newMenu.hidden && !newMenu.contains(e.target) && !newBtn.contains(e.target)) toggleNewMenu(false);
  if (!tabMenu.hidden && !tabMenu.contains(e.target)) closeTabMenu();
});
window.addEventListener('resize', () => {
  toggleNewMenu(false);
  closeTabMenu();
});
syncDocName();

$('#quick-close').addEventListener('click', () => togglePanel('quick', false));
$('#ref-close').addEventListener('click', () => togglePanel('ref', false));
$('#quick-popout').addEventListener('click', () => openHelpWindow($('#quick-help'), 'Ayuda rápida'));
$('#ref-popout').addEventListener('click', () => openHelpWindow($('#help-ref'), 'Referencia de la API'));

/**
 * Abre una copia de un panel de ayuda en una ventana aparte (para tenerla al
 * lado mientras se dibuja). Es una copia estática: con los mismos estilos y
 * tema, sin la búsqueda; la referencia va entera aunque se esté filtrando.
 */
function openHelpWindow(pane, title) {
  const w = window.open('', '_blank', 'popup,width=620,height=800');
  if (!w) {
    hint('El navegador no dejó abrir la ventana: permite las ventanas emergentes de esta página');
    return null;
  }
  const body = pane.querySelector('.pane-body').cloneNode(true);
  for (const el of body.querySelectorAll('.ref-fn, .ref-group, .ref-part')) el.hidden = false;
  body.querySelector('#ref-empty')?.remove();
  for (const el of body.querySelectorAll('[id]')) el.removeAttribute('id');
  body.querySelector('.filtered')?.classList.remove('filtered');
  // estilos: los <style> (desarrollo) y las hojas enlazadas, con su dirección completa
  const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')]
    .map((n) => (n.tagName === 'LINK' ? `<link rel="stylesheet" href="${escapeHtml(n.href)}">` : n.outerHTML))
    .join('');
  const attrs = [...document.documentElement.attributes].map((a) => ` ${a.name}="${escapeHtml(a.value)}"`).join('');
  w.document.open();
  w.document.write(
    `<!DOCTYPE html><html${attrs}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)} · Trazo</title>${styles}</head>` +
      `<body class="help-window"><h1 class="help-window-title">${escapeHtml(title)}</h1>${body.outerHTML}</body></html>`,
  );
  w.document.close();
  return w;
}
$('#prefs-close').addEventListener('click', () => togglePanel('prefs', false));

// Ajustes
const prefsPane = $('#prefs-pane');
/** Pone en el panel de Ajustes los valores actuales. */
function syncSettingsPane() {
  prefsPane.querySelectorAll('[name="theme"]').forEach((r) => r.setAttribute('aria-checked', String(r.value === settings.theme)));
  $('#set-contrast').checked = settings.contrast;
  $('#set-large').checked = settings.large;
  $('#set-margin').value = settings.margin;
  $('#set-dims').value = settings.dimScale;
  $('#set-grid-size').value = String(settings.gridSize);
  $('#set-scale').value = String(settings.scale);
  renderToolbarSettings();
}

// Ajustes de la barra: una casilla por sección y, dentro, una por botón
function renderToolbarSettings() {
  const box = $('#set-toolbar');
  box.innerHTML = TOOLBAR.filter((g) => g !== 'spacer' && !g.mobile)
    .map((g) => {
      const on = tbVisible(g.id);
      return `<div class="tb-config-group" data-tb-group="${g.id}">
        <label class="tb-config-title"><input type="checkbox" data-tb="${g.id}" ${on ? 'checked' : ''} /> ${g.title}</label>
        <div class="tb-config-items">${g.items
          .map(
            (a) =>
              `<label class="tb-config-item" title="${a.label}"><input type="checkbox" data-tb="${a.id}" ${tbVisible(a.id) ? 'checked' : ''} ${!on ? 'disabled' : ''} />${icon(a.icon)}<span>${a.short || a.label.replace(/ \(.*\)$|:.*$/, '')}</span></label>`,
          )
          .join('')}</div>
      </div>`;
    })
    .join('');
}
$('#set-toolbar').addEventListener('change', (e) => {
  const id = e.target.dataset.tb;
  if (!id) return;
  const hidden = new Set(settings.tbHidden);
  if (e.target.checked) hidden.delete(id);
  else hidden.add(id);
  settings.tbHidden = [...hidden];
  saveSettings();
  renderToolbar();
  if (TOOLBAR.some((g) => g.id === id)) renderToolbarSettings(); // activa o desactiva sus botones
});
$('#reset-toolbar').addEventListener('click', () => {
  settings.tbHidden = ['insert'];
  saveSettings();
  renderToolbar();
  renderToolbarSettings();
});
prefsPane.querySelectorAll('[name="theme"]').forEach((r) =>
  r.addEventListener('click', () => {
    settings.theme = r.value;
    settings.themeChosen = true;
    syncSettingsPane();
    applyAppearance();
  }),
);
$('#set-contrast').addEventListener('change', (e) => {
  settings.contrast = e.target.checked;
  saveSettings();
  applyAppearance();
});
$('#set-large').addEventListener('change', (e) => {
  settings.large = e.target.checked;
  saveSettings();
  applyAppearance();
});
$('#set-margin').addEventListener('input', (e) => {
  const m = Number(e.target.value);
  if (!Number.isFinite(m) || m < 0) return;
  settings.margin = m;
  saveSettings();
  // la escena se construye siempre igual (runner): se vuelve a ejecutar con el margen nuevo
  requestRun();
});
$('#set-dims').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  if (!Number.isFinite(v) || v <= 0) return;
  settings.dimScale = v;
  saveSettings();
  requestRun();
});
$('#set-grid-size').addEventListener('change', (e) => {
  settings.gridSize = Number(e.target.value);
  saveSettings();
  applyViewOptions();
});
for (const [id, key] of [
]) {
  $(id).addEventListener('change', (e) => {
    settings[key] = e.target.checked;
    saveSettings();
    applyViewOptions();
  });
}
$('#set-scale').addEventListener('change', (e) => {
  settings.scale = Number(e.target.value);
  saveSettings();
  updatePreviewBar();
});

// Exportar
async function exportImage() {
  const exporter = exporters[0]; // de momento solo PNG
  if (!lastRun?.scene) return;
  try {
    const blob = await exporter.export(lastRun.scene, { scale: resolveOptions(lastRun.scene, settings).pngScale.value });
    await saveFile(blob, `trazo.${exporter.extension}`);
  } catch (e) {
    setStatus(`No se pudo exportar: ${e.message}`, true);
  }
}

// Dentro de claude.ai las descargas pasan por la capacidad "downloads"; si no
// está disponible, una imagen se muestra para guardarla a mano (lo demás se descarga).
async function saveFile(blob, filename) {
  if (!window.claude?.use) {
    download(blob, filename);
    return;
  }
  const downloads = await window.claude.use('downloads').catch(() => null);
  if (downloads) {
    try {
      await downloads.save({ filename, data: blob });
      setStatus(`Guardado ${filename}`);
      return;
    } catch (e) {
      if (e && e.code === 'declined') return;
      if (e && e.code === 'rate_limited') {
        setStatus('Hay otra descarga pendiente: inténtalo de nuevo en un momento', true);
        return;
      }
    }
  }
  if (!blob.type.startsWith('image/')) {
    download(blob, filename);
    return;
  }
  const dlg = $('#export-dialog');
  const img = dlg.querySelector('img');
  if (img.src) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(blob);
  dlg.showModal();
}

// Referencia de la API (F2): generada de las declaraciones y del JSDoc
{
  // en las descripciones, las llamadas como point(x, y) se ven como código
  const prose = (t) => escapeHtml(t).replace(/\b([a-zA-Z][\w.]*\((?:[^()]|\([^()]*\))*\))/g, '<code>$1</code>');
  const entry = (e) => {
    const args = e.params.map((p) => `<span class="${p.optional ? 'opt' : ''}">${escapeHtml(p.optional ? `[${p.name}]` : p.name)}</span>`).join(', ');
    const search = `${e.name} ${e.description} ${e.handles}`.toLowerCase();
    return (
      `<div class="ref-fn" data-search="${escapeHtml(search)}">` +
      `<code class="ref-sig"><b>${escapeHtml(e.name)}</b>(${args})</code>` +
      (e.description ? `<p>${prose(e.description)}</p>` : '') +
      (e.examples.length ? `<pre class="ref-ex">${escapeHtml(e.examples.join('\n'))}</pre>` : '') +
      (e.handles ? `<p class="note ref-handles">Tiradores: ${escapeHtml(e.handles)}</p>` : '') +
      `</div>`
    );
  };
  const group = (g) => `<section class="ref-group"><h3 class="sec-title">${escapeHtml(g.title)}</h3>${g.note ? `<p class="note ref-note">${prose(g.note)}</p>` : ''}${g.entries.map(entry).join('')}</section>`;
  $('#help-body').innerHTML = REFERENCE.map((p) => `<section class="ref-part"><h2>${p.title}</h2><p class="note ref-note">${prose(p.note)}</p>${p.groups.map(group).join('')}</section>`).join('');
  const total = REFERENCE.reduce((n, p) => n + p.groups.reduce((m, g) => m + g.entries.length, 0), 0);
  const count = $('#ref-count');
  count.textContent = `${total} funciones`;
  // buscar: cada palabra tiene que aparecer en el nombre, la descripción o los tiradores
  $('#ref-search').addEventListener('input', (e) => {
    const words = e.target.value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const fn of $('#help-body').querySelectorAll('.ref-fn')) {
      const hit = words.every((w) => fn.dataset.search.includes(w));
      fn.hidden = !hit;
      if (hit) shown++;
    }
    for (const sec of $('#help-body').querySelectorAll('.ref-group, .ref-part')) sec.hidden = !sec.querySelector('.ref-fn:not([hidden])');
    $('#help-body').classList.toggle('filtered', words.length > 0);
    $('#ref-empty').hidden = shown > 0;
    count.textContent = words.length ? `${shown} de ${total}` : `${total} funciones`;
  });
}

applyAppearance();
applyViewOptions();

// Separadores arrastrables (editor | visor | lateral, y escena / detalles / consola)
function splitter(el, onMove) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
    const move = (ev) => {
      onMove(ev);
      applyLayout();
    };
    const up = () => {
      el.classList.remove('dragging');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      saveSettings();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  });
}
splitter($('#split'), (ev) => {
  const r = $('main').getBoundingClientRect();
  // ancho del código: desde el borde exterior de su zona hasta el puntero
  const w = ev.clientX - r.left;
  settings.leftPct = Math.min(75, Math.max(15, (w / r.width) * 100));
});
// doble clic en el separador: mitad y mitad
$('#split').addEventListener('dblclick', () => {
  const m = $('main').getBoundingClientRect();
  const center = ($('.left').getBoundingClientRect().left + $('.right').getBoundingClientRect().right) / 2;
  settings.leftPct = ((center - m.left) / m.width) * 100;
  relayout();
});
splitter($('#split-details'), (ev) => {
  const r = $('main').getBoundingClientRect();
  // desde el puntero hasta la barra de actividad
  settings.detailsW = Math.round(Math.min(r.width * 0.5, Math.max(220, $('#activity').getBoundingClientRect().left - ev.clientX)));
});
// Separadores del lateral: reparten entre los dos paneles que separan el alto
// que ocupan juntos (los demás no cambian)
for (const [i, p] of SIDE_PANES.entries()) {
  if (!p.split) continue;
  splitter(p.split, (ev) => {
    const a = SIDE_PANES.slice(0, i).reverse().find((q) => paneOpen(q.key));
    if (!a) return;
    const ra = a.el.getBoundingClientRect();
    const total = ra.height + p.el.getBoundingClientRect().height;
    const MIN = 60;
    const ha = Math.min(total - MIN, Math.max(MIN, ev.clientY - ra.top - 1));
    const sum = paneW(a) + paneW(p);
    const round = (x) => Math.round(x * 1000) / 1000;
    settings.paneW = { ...settings.paneW, [a.key]: round((sum * ha) / total), [p.key]: round((sum * (total - ha)) / total) };
  });
}

// Eliminar la geometría seleccionada (borra su sentencia del código)
function deleteSelection() {
  if (selectedCons) return deleteConstraint(selectedCons);
  if (multiSel.size) return deleteMany();
  const item = selectedItem();
  if (!item) {
    hint('Selecciona una forma para eliminarla');
    return;
  }
  if (editBlocked || !lastRun || lastRun.version !== model.getVersionId()) {
    hint(editBlocked || 'Espera a que termine la ejecución');
    return;
  }
  let edits;
  try {
    edits = deleteItemEdits(item, lastRun);
  } catch (e) {
    if (e instanceof EditNotPossible) hint(e.message);
    else internalError(e, 'borrar');
    return;
  }
  const outer = outerCall(item, lastRun);
  const n = outer ? 0 : siblings(lastRun.scene, item).length;
  const line = outer ? outer.line : lastRun.calls.get(item.userLoc ?? item.loc)?.loc.start.line;
  editor.pushUndoStop();
  applyEdits(edits);
  editor.pushUndoStop();
  select(null);
  hint(
    outer
      ? `Eliminada la llamada a ${outer.name}() de la línea ${line} (la función se conserva) · Ctrl+Z para deshacer`
      : `Eliminada${edits.length > 1 ? 's las líneas del trazo' : ` la línea ${line}`}${n > 1 ? ` (creaba ${n} objetos)` : ''} · Ctrl+Z para deshacer`,
  );
}

/** Borra todos los seleccionados de una vez (un solo Ctrl+Z los recupera). */
function deleteMany() {
  if (editBlocked || !lastRun || lastRun.version !== model.getVersionId()) {
    hint(editBlocked || 'Espera a que termine la ejecución');
    return;
  }
  const items = selectedItems();
  let edits = [];
  for (const it of items) {
    try {
      edits.push(...deleteItemEdits(it, lastRun));
    } catch (e) {
      if (e instanceof EditNotPossible) hint(`No se puede borrar ${inspector.title(it, lastRun)}: ${e.message}. No se ha borrado nada.`);
      else internalError(e, 'borrar');
      return;
    }
  }
  edits = uniqueEdits(edits).sort((a, b) => a.start - b.start);
  // tramos que se solapan (dos objetos en la misma sentencia): se unen
  const merged = [];
  for (const e of edits) {
    const last = merged[merged.length - 1];
    if (last && e.start < last.end) last.end = Math.max(last.end, e.end);
    else merged.push({ ...e });
  }
  editor.pushUndoStop();
  applyEdits(merged);
  editor.pushUndoStop();
  select(null);
  hint(`Eliminados ${items.length} objetos · Ctrl+Z para deshacer`);
}

// ---- móvil: un panel a la vez (Código / Dibujo / Detalles) ---------------------------------------

function isMobile() {
  return window.matchMedia('(max-width: 760px)').matches;
}
var pane = 'view'; // var: puede consultarse antes de llegar aquí durante el arranque
function setPane(p) {
  if (p !== 'code') setKeyboard(false);
  pane = p;
  $('main').dataset.pane = p;
  if (p === 'details') requestAnimationFrame(() => sceneTree.render());
  for (const b of document.querySelectorAll('#mobile-tabs [data-pane]')) {
    b.setAttribute('aria-pressed', String(b.dataset.pane === p));
    if (b.dataset.pane === p) delete b.dataset.dot;
  }
  hideTip();
}
/** Punto en la pestaña: hay algo nuevo en ese panel (selección, error). */
function markPane(p) {
  if (!isMobile() || p === pane) return;
  const b = document.querySelector(`#mobile-tabs [data-pane="${p}"]`);
  if (b) b.dataset.dot = '';
}
document.querySelector('#mobile-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pane]');
  if (b) setPane(b.dataset.pane);
});
// setPane('view') se llama al final del bloque del teclado: setKeyboard usa vv y fullH, que aún no existen

// ---- teclado en el móvil: se abre y se cierra con un botón ----------------------------------------
// En la pestaña Código el dibujo ocupa la mitad de arriba y el código la de abajo. Tocar el código
// coloca el cursor sin abrir el teclado (campo de solo lectura); el botón lo abre. Con el teclado
// abierto la app se ajusta a la parte visible y el código gana espacio.

var kbdWanted = false;
// var (no let/const): setPane → setKeyboard puede llegar aquí antes durante el arranque, y con
// let/const eso es un ReferenceError en desarrollo (en la compilación minificada no se notaba)
var fullH = 0; // alto visible sin teclado
var vv = window.visualViewport;

function keyboardShown() {
  if (!kbdWanted) return false;
  // sin visualViewport (o en un emulador) no se puede medir: se supone abierto
  return !vv || vv.height < fullH - 120 || !matchMedia('(pointer: coarse)').matches;
}
function setKeyboard(on) {
  const touch = matchMedia('(pointer: coarse)').matches;
  kbdWanted = on;
  const input = touch ? setTyping(editor, on) : editorInput(editor);
  // el teclado solo cambia al volver a enfocar el campo (iOS lo exige dentro del toque)
  if (input && document.activeElement === input) input.blur();
  if (on || input) editor.focus();
  syncKeyboard();
  onViewport();
}
function syncKeyboard() {
  const shown = keyboardShown();
  document.body.classList.toggle('kbd', shown);
  const b = $('#kbd-toggle');
  b.setAttribute('aria-pressed', String(kbdWanted));
  b.setAttribute('aria-label', kbdWanted ? 'Cerrar el teclado' : 'Abrir el teclado');
  b.dataset.tip = b.getAttribute('aria-label');
  if (shown) setTimeout(() => { const pos = editor.getPosition(); if (pos) editor.revealPositionInCenterIfOutsideViewport(pos); }, 60);
}
function onViewport() {
  if (!vv) return;
  if (!kbdWanted || vv.height > fullH) fullH = Math.max(vv.height, kbdWanted ? 0 : vv.height);
  // la app ocupa exactamente la parte visible (iOS no la encoge solo al salir el teclado)
  if (kbdWanted && vv.scale === 1) document.documentElement.style.setProperty('--app-h', `${Math.round(vv.height)}px`);
  else document.documentElement.style.removeProperty('--app-h');
  const wasShown = document.body.classList.contains('kbd');
  // el teclado se cerró con el botón Atrás del sistema
  if (wasShown && kbdWanted && vv.height >= fullH - 120) setKeyboard(false);
  else syncKeyboard();
  if (document.body.classList.contains('kbd')) window.scrollTo(0, 0);
}
if (vv) {
  fullH = vv.height;
  vv.addEventListener('resize', onViewport);
  vv.addEventListener('scroll', onViewport);
  window.addEventListener('orientationchange', () => { fullH = 0; setTimeout(onViewport, 300); });
  onViewport();
}
// pointerdown + preventDefault: el botón no roba el foco al editor
$('#kbd-toggle').addEventListener('pointerdown', (e) => e.preventDefault());
$('#kbd-toggle').addEventListener('click', () => setKeyboard(!kbdWanted));
setPane('view');
editor.onDidBlurEditorText(() => setTimeout(() => {
  if (kbdWanted && !editor.hasTextFocus()) { kbdWanted = false; if (matchMedia('(pointer: coarse)').matches) setTyping(editor, false); syncKeyboard(); }
}, 100));
syncKeyboard();

// ---- barra del trazo en curso: Terminar sin teclado ----------------------------------------------

function updateDrawBar(tool, n) {
  const DRAW_MIN = { line: 2, polyline: 2, polygon: 3 };
  const bar = $('#draw-bar');
  if (!bar) return;
  bar.hidden = !(DRAW_MIN[tool] && n > 0);
  if (bar.hidden) return;
  $('#draw-count').textContent = `${n} punto${n === 1 ? '' : 's'}`;
  $('#draw-finish').hidden = tool === 'line';
  $('#draw-finish').disabled = n < DRAW_MIN[tool];
  $('#draw-finish').textContent = tool === 'polygon' ? 'Terminar · close()' : 'Terminar · end()';
}
$('#draw-undo').addEventListener('click', () => viewer.undoToolPoint());
$('#draw-cancel').addEventListener('click', () => viewer.cancelTool());
$('#draw-finish').addEventListener('click', () => viewer.finishTool());

// ---- herramienta Restricción ------------------------------------------------------------
// Cada relación se escribe como una línea keep…() (ver src/core/constraints.js) y el
// motor de restricciones (src/core/solver.js) coloca los puntos para cumplirla.

var cons = { picks: [], version: null, fixed: null, pending: null };

// Una herramienta de la barra (cons.fixed, ver CONSTRAINT_TOOLS): se eligen los
// elementos que admite y, en cuanto están, se escribe la relación que toca.
function setConstraintTool(tool) {
  if (currentTool === 'constrain' && cons.fixed === tool) return setTool('select'); // segundo clic: la apaga
  setTool('constrain');
  cons.fixed = tool;
  renderCons();
  syncToolbar();
  hint(`${CONSTRAINT_TOOLS[tool].label}: ${CONSTRAINT_TOOLS[tool].help}`);
}
const wantText = (want) => want.map((w) => NEED_NAME[w]).join(' o ');
const NEED_TWO = { point: 'dos puntos', edge: 'dos lados', circle: 'dos circunferencias' };
/** Lo que admite la herramienta antes de elegir nada: «un lado o dos puntos». */
function formsText(tool) {
  const parts = CONSTRAINT_TOOLS[tool].forms.map(([needs]) => {
    // «dos puntos y un lado»: los repetidos, juntos
    const count = new Map();
    for (const x of needs.split('+')) count.set(x, (count.get(x) || 0) + 1);
    return [...count].map(([x, n]) => (n === 2 ? NEED_TWO[x] : NEED_NAME[x])).join(' y ');
  });
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} o ${parts.at(-1)}` : parts[0];
}
/** Qué se puede elegir ahora con la herramienta. */
const nextText = (tool, picks) => (picks.length ? wantText(constraintToolStep(tool, picks).want) : formsText(tool));
const consReady = () => lastRun && lastRun.scene && !editBlocked && runner.idle && lastRun.version === model.getVersionId();
const consRadius = () => ((viewer.touch ? 20 : 9) * (settings.large ? 1.4 : 1)) / viewer.view.s;
const pickShape = (p) => (p.type === 'point' ? { point: p.p.doc } : p.type === 'circle' ? { circle: p.c.c.doc, r: p.c.rDoc } : { a: p.e.a.doc, b: p.e.b.doc });

function consPreview(doc) {
  if (!consReady()) return null;
  const p = pickAt(lastRun, doc, consRadius(), { guides: settings.showHidden || settings.showConstruction });
  return p ? pickShape(p) : null;
}

function consPick(doc) {
  if (!consReady()) {
    hint(editBlocked || 'Espera a que termine la ejecución');
    return;
  }
  const p = pickAt(lastRun, doc, consRadius(), { guides: settings.showHidden || settings.showConstruction });
  if (!p) {
    hint('Ahí no hay ningún punto ni lado');
    return;
  }
  const tool = cons.fixed;
  if (cons.version !== lastRun.version || (!tool && cons.picks.length >= 2)) {
    cons.picks = [];
    cons.pending = null;
  }
  if (tool) {
    // otro clic en el mismo lado: lo que ya valía (su longitud)
    if (cons.pending && sameEdge(p, cons.picks[cons.picks.length - 1])) return consChoose(cons.pending);
    // con una herramienta, solo vale lo que admite: decide la relación al completarse
    const next = constraintToolStep(tool, [...cons.picks, p]);
    if (!next.kind && !next.want.length) {
      hint(`${CONSTRAINT_TOOLS[tool].label}: elige ${nextText(tool, cons.picks)}`);
      return;
    }
    cons.picks.push(p);
    cons.version = lastRun.version;
    if (next.kind && !next.want) return consChoose(next.kind);
    // ya vale (un lado: su longitud) pero admite más: se aplica con Enter, otro clic en él o el botón
    cons.pending = next.kind || null;
    renderCons();
    return;
  }
  cons.picks.push(p);
  cons.version = lastRun.version;
  renderCons();
}

/** Escribe la restricción elegida en el código; el motor decide qué se mueve (Ctrl+Z la quita). */
function consChoose(kind) {
  if (!consReady() || cons.version !== lastRun.version) return consStale();
  let plan;
  try {
    plan = planConstraint(kind, cons.picks, lastRun, { at: insertOffset() })[0];
  } catch (e) {
    if (!(e instanceof EditNotPossible)) throw e;
    hint(e.message);
    inspector.setMessage(e.message);
    renderCons();
    return;
  }
  editor.pushUndoStop();
  applyEdits(plan.edits, { pinAt: consLeaders(kind, cons.picks) });
  editor.pushUndoStop();
  // el cursor, tras la línea nueva: lo siguiente se escribe detrás
  if (plan.stmt) {
    const e = plan.stmt;
    const shift = plan.edits.reduce((s, x) => (x !== e && x.start < e.start ? s + x.text.length - (x.end - x.start) : s), 0);
    editor.setPosition(model.getPositionAt(e.start + shift + e.text.length));
  }
  const moved = plan.movedAfter ? ` · va detrás de la línea ${plan.movedAfter}: el cursor estaba antes de lo que usa` : '';
  hint(`${CONSTRAINTS[kind].label}: ${plan.desc.charAt(0).toLowerCase() + plan.desc.slice(1)}${moved} · Ctrl+Z para deshacer`);
  consReset();
}

function consStale() {
  hint('El código ha cambiado: vuelve a elegir');
  consReset();
}

// Al aplicar una restricción, lo que manda se queda quieto y se adapta lo demás,
// como en un CAD: el punto que se pone sobre una recta o una circunferencia, o el
// segundo elemento elegido. Devuelve dónde empiezan los point(…) que mandan.
function consLeaders(kind, picks) {
  if (picks.length < 2) return [];
  const pointFirst = CONSTRAINTS[kind].needs.startsWith('point+') && CONSTRAINTS[kind].needs !== 'point+point';
  const leaders = pointFirst ? picks.filter((p) => p.type !== 'point') : [picks[0]];
  const pts = leaders.flatMap((p) => (p.type === 'point' ? [p.p] : p.type === 'circle' ? [p.c.c] : [p.e.a, p.e.b]));
  return pts.map((p) => (p.src.type === 'name' && p.src.decl.init ? p.src.decl.init.start : null)).filter((x) => x != null);
}

function consReset() {
  if (typeof cons === 'undefined') return;
  cons.picks = [];
  cons.pending = null;
  renderCons();
}

/** ¿Son el mismo lado? (para el segundo clic que confirma su longitud) */
function sameEdge(p, q) {
  if (!p || !q || p.type !== 'edge' || q.type !== 'edge') return false;
  const eq = (u, v) => Math.abs(u.x - v.x) < 1e-6 && Math.abs(u.y - v.y) < 1e-6;
  return (eq(p.e.a, q.e.a) && eq(p.e.b, q.e.b)) || (eq(p.e.a, q.e.b) && eq(p.e.b, q.e.a));
}

function consKey(e) {
  if (e.key === 'Enter' && cons.pending) {
    consChoose(cons.pending);
    return true;
  }
  if (e.key === 'Escape' && cons.picks.length) {
    consReset();
    return true;
  }
  return false;
}

function renderCons() {
  const bar = $('#cons-bar');
  if (!bar) return;
  bar.hidden = currentTool !== 'constrain';
  const text = $('#cons-text');
  const acts = $('#cons-actions');
  const btn = (label, act) => `<button type="button" class="btn" data-cons="${act}">${label}</button>`;
  let overlay = null;
  if (!bar.hidden && lastRun) {
    const names = cons.picks.map((p) => escapeHtml(pickLabel(p, lastRun)));
    if (cons.fixed) {
      const n = cons.picks.length;
      text.innerHTML =
        `<b>${escapeHtml(CONSTRAINT_TOOLS[cons.fixed].label)}</b> · ` +
        names.map((nm, i) => `<b>${i + 1}.</b> ${nm} · `).join('') +
        (cons.pending ? `Enter o clic otra vez en el lado: <b>${escapeHtml(CONSTRAINTS[cons.pending].label.toLowerCase())}</b> · o elige ` : 'elige ') +
        escapeHtml(nextText(cons.fixed, cons.picks));
      acts.innerHTML = (cons.pending ? btn(CONSTRAINTS[cons.pending].label, `k:${cons.pending}`) : '') + (n ? btn('Vaciar', 'cancel') : '');
      overlay = n ? { picks: cons.picks.map(pickShape) } : null;
    } else if (cons.picks.length) {
      const kinds = availableConstraints(cons.picks, lastRun);
      text.innerHTML = names.map((n, i) => `<b>${i ? '2.' : '1.'}</b> ${n}`).join(' ') + (cons.picks.length < 2 ? ' · elige otro elemento' + (kinds.length ? ' o:' : '') : kinds.length ? ' ·' : ' · no hay ninguna relación para estos dos');
      acts.innerHTML = kinds.map((k) => btn(CONSTRAINTS[k].label, `k:${k}`)).join('') + btn('Vaciar', 'cancel');
      overlay = { picks: cons.picks.map(pickShape) };
    } else {
      text.textContent = 'Elige un punto o un lado';
      acts.innerHTML = '';
    }
  }
  viewer.setOverlay(overlay);
}
$('#cons-bar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cons]');
  if (!b) return;
  const a = b.dataset.cons;
  if (a === 'cancel') consReset();
  else if (a.startsWith('k:')) consChoose(a.slice(2));
});

// Para depurar y para los tests de extremo a extremo
window.__trazo = { editor, viewer, get run() { return lastRun; }, select, setPane, setKeyboard, get keyboard() { return kbdWanted; }, get cons() { return cons; } };

requestRun(true);

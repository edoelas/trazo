// la fuente de la interfaz y del código (monoespaciada)
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import './style.css';
import { createEditor, applyOffsetEdits, setErrorMarker, lineRangeDecoration, setEditorAppearance, monaco } from './editor.js';
import { icon } from './icons.js';
import { siblings, apply, contentBounds } from './core/scene.js';
import { previewInfo } from './core/preview.js';
import { resolveOptions, unsetOptions, optionsEdits } from './core/options.js';
import { Runner } from './runner.js';
import { Viewer } from './viewer.js';
import { Inspector } from './inspector.js';
import { exporters, download } from './export/index.js';
import { setStyleLocal, setStyleAtOrigin, constructionEdits, insertStatement, deleteItemEdits, outerCall, EditNotPossible } from './core/edits.js';
import { REFERENCE } from './api.d.js';
import { constraintKey } from './core/solver.js';
import { itemHandles, handleTargets, handleEdits, anchorTarget, anchorEdits, movablePoints, moveEdits, dragNote, booleanMoveParts } from './core/handles.js';
import { CONSTRAINT_TOOLS, deleteConstraintEdits, booleanEdits, BOOLEAN_OPS, nameFigureEdits, drawBinder } from './core/constraints.js';
import { addGuideLineEdits } from './core/guidelines.js';
import { geometryParams, constraintDims } from './core/params.js';
import { writeBackEdits, constraintList, constraintMarks } from './core/sketch.js';
import { EXAMPLE } from './example.js';
import { SceneTree } from './tree-view.js';
import { StylePop } from './style-pop.js';
import { snapTargets, snapCurves } from './core/snap.js';
import { DocStore } from './docs.js';
import { readPalette, viewerTheme } from './palette.js';
import { drawCode, shapePreview } from './ui/draw-code.js';
import { installKeys, keysHelpHtml, conflicts } from './ui/keys.js';
import { initDocTabs } from './ui/doc-tabs.js';
import { initConstraintTool } from './ui/constraint-tool.js';
import { initShapeBuilder } from './ui/shape-builder.js';
import { initSolved } from './ui/solved.js';
import { initStatus } from './ui/status.js';
import { initToolbar } from './ui/toolbar.js';
import { initInsertMenu } from './ui/insert-menu.js';
import { initPrefs } from './ui/prefs.js';
import { openHelpWindow } from './ui/help-window.js';
import { initMobile, isMobile } from './ui/mobile.js';
import { initReference } from './ui/reference.js';
import { initLayout } from './ui/layout.js';
import { TOOL_HINTS, TOUCH_HINTS, DRAW_SLOTS } from './ui/tools.js';
import { loadSettings, saveSettingsTo } from './ui/settings.js';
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
const startDoc = docs.init(EXAMPLE);

// ---- estado -------------------------------------------------------------------

let palette = readPalette(); // colores del tema activo (palette.js)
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

const editor = createEditor($('#editor'), docs.load(startDoc));
const model = editor.getModel();
// lo que se escriba desde el visor va al cursor: al abrir, al final del código
editor.setPosition(model.getPositionAt(model.getValue().length));
const selectionDecos = editor.createDecorationsCollection();

// Lo que comparten las partes de la interfaz (src/ui/): cada una recibe app en
// su init y no importa nada de main.js. El estado vivo va con getters; las
// acciones, envueltas (algunas se definen más abajo).
const app = {
  docs,
  store,
  editor,
  model,
  /** Lo seleccionado, en el orden en que se eligió (el principal es el último: Mayús+clic). */
  selectionOrder: () => selectionOrder(),
  /** Quita la selección (las asas y Detalles estorban al elegir regiones). */
  clearSelection: () => select(null),
  /** Escribe una booleana: make(run) da { edits, name, stmt } (ver booleanEdits). */
  writeBoolean: (make, label) => writeBoolean(make, label),
  get lastRun() {
    return lastRun;
  },
  get settings() {
    return settings;
  },
  get palette() {
    return palette;
  },
  hint: (text, action) => hint(text, action),
  saveFile: (blob, name) => saveFile(blob, name),
  requestRun: (immediate) => requestRun(immediate),
  updatePreviewBar: () => updatePreviewBar(),
  // al abrir otro dibujo: nada elegido, la herramienta Seleccionar y el motor sin puntos fijados
  resetForDoc() {
    select(null);
    setTool('select');
    solvePin = [];
    writeBackDue = false;
  },
  fitOnNextRun() {
    fitNext = true;
  },
  get viewer() {
    return viewer;
  },
  get inspector() {
    return inspector;
  },
  get editBlocked() {
    return editBlocked;
  },
  /** Si se puede editar desde la interfaz: hay una ejecución terminada que corresponde al código. */
  editReady: () => !!(lastRun && lastRun.scene && !editBlocked && runner.idle && lastRun.version === model.getVersionId()),
  get currentTool() {
    return currentTool;
  },
  setTool: (tool) => setTool(tool),
  syncToolbar: () => syncToolbar(),
  insertOffset: () => insertOffset(),
  applyEdits: (edits, opts) => applyEdits(edits, opts),
  revealLine: (line) => revealLine(line),
  saveSettings: () => saveSettings(),
  insertAtCursor: (stmt) => insertAtCursor(stmt),
  isMobile: () => isMobile(),
  setPane: (p) => setPane(p),
  applyAppearance: () => applyAppearance(),
  applyViewOptions: () => applyViewOptions(),
  renderToolbarSettings: () => toolbar.renderSettings(),
  get sceneTree() {
    return sceneTree;
  },
  syncSettingsPane: () => syncSettingsPane(),
};

// barra de estado y consola (ui/status.js)
const { hint, internalError, setStatus, setRunning, showConsole } = initStatus(app);

// móvil: un panel a la vez, el teclado y la barra del trazo en curso (ui/mobile.js)
const mobile = initMobile(app);
const { setPane, markPane, setKeyboard, updateDrawBar } = mobile;

// herramienta Restricción (ui/constraint-tool.js)
const consTool = initConstraintTool(app);
const cons = consTool.state;

// herramienta Construir formas (ui/shape-builder.js)
const shapeTool = initShapeBuilder(app);

// ---- números que ha cambiado el motor (ui/solved.js) -------------------------------------
const solved = initSolved(app);

const runner = new Runner(onResult, { margin: () => settings.margin, dimScale: () => settings.dimScale / 100 });

const viewer = new Viewer($('#viewer'), {
  select: (id, opts = {}) => select(id, { add: !!opts.add }),
  selectBox: (box) => selectBox(box),
  // líneas guía: arrastrar desde una regla escribe guideX / guideY (luego son construcción)
  guideAdd: (axis, v) => guideOp((run) => addGuideLineEdits(axis, v, run, 2, insertOffset())),
  dimSelect: (dm) => dm.cons && selectConstraint(dm.cons),
  // el número de un ángulo, arrastrado a otro sector: se reescribe el orden de sus lados
  dimSide(k, su, sv) {
    let changed = false;
    const r = guideOp((run) => {
      const dm = constraintDims(run)[k];
      if (!dm || !dm.sideEdits) throw new EditNotPossible('Esta cota no se puede cambiar de lado');
      const edits = dm.sideEdits(su, sv);
      changed = edits.length > 0;
      return edits;
    });
    return { ...r, changed };
  },
  consSelect: (key) => selectConstraint(key),
  // cotas de las restricciones: el valor se escribe en su literal del código
  dimEdit: (k, v) => guideOp((run) => {
    const dm = constraintDims(run)[k];
    if (!dm || !dm.edits) throw new EditNotPossible(dm?.reason || 'Esta cota no se puede cambiar desde el visor');
    return dm.edits(v);
  }),
  toolPoints: (tool, n) => updateDrawBar(tool, n),
  pick: (doc) => consTool.pick(doc),
  pickPreview: (doc) => consTool.preview(doc),
  shapes: { down: (doc, alt) => shapeTool.down(doc, alt), paint: (doc) => shapeTool.paint(doc), up: () => shapeTool.up(), hover: (doc) => shapeTool.hover(doc) },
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
    // clics pegados a la geometría: el mismo punto, o uno nuevo con su keepOnLine (Alt: nada)
    const run = !editBlocked && lastRun?.scene && lastRun.version === model.getVersionId() ? lastRun : null;
    const bind = run ? drawBinder(run, at) : null;
    const nameOf = (p, o = {}) => (!o.only && ptName(p, at)) || (bind ? bind.point(p, o) : null);
    const r = drawCode(kind, pts, { code: model.getValue(), construction: settings.construction, nameOf, name: bind ? bind.name : null });
    if (r.error) return hint(r.error);
    if (!bind || bind.empty) {
      if (r.code) insertAtCursor(r.code);
      return;
    }
    writeDrawn(bind, r.code);
  },
  status: (t) => hint(t),
  toolPreview: (kind, pts) => shapePreview(kind, pts),
});


// ---- formas dibujadas con clics (el código lo escribe ui/draw-code.js) -----------------------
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
  // el arreglo de una restricción que no se puede cumplir: escribir el número que se calcula
  constraintFix(key) {
    let label = '';
    const r = guideOp((run) => {
      const c = constraintList(run).find((x) => x.key === key);
      if (!c || !c.fix) throw new EditNotPossible('Esta restricción ya no tiene arreglo: cámbiala en el código');
      label = c.fix.label;
      return c.fix.edits();
    });
    hint(r.ok ? `${label}: hecho; ahora el motor lo puede cambiar · Ctrl+Z para deshacer` : r.reason);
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
  if (cons.picks.length && cons.version !== run.version) consTool.reset();
  const errLine = run.error ? run.error.line ?? run.calls.get(run.error.loc)?.loc.start.line : null;
  setErrorMarker(editor, run.error ? { ...run.error, line: errLine } : null);
  if (run.error) markPane('code');
  viewer.setScene(run.scene, { stale: !!run.stale || (!!run.error && !run.trace.length) });
  viewer.setDims(run.scene && !run.error ? constraintDims(run) : []);
  viewer.setConstraints(run.scene && !run.error ? constraintMarks(run) : {});
  if (currentTool === 'shapes') shapeTool.render(); // las regiones, con las figuras de esta ejecución
  const guides = settings.showHidden || settings.showConstruction;
  viewer.setSnapTargets(run.scene && run.trace?.length ? snapTargets(run, { guides }) : [], run.scene && run.trace?.length ? snapCurves(run, { guides }) : []);
  if (writeBackDue && !dragging && run.version === model.getVersionId()) writeBack(run);
  solved.mark(run);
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
  docs.save(tabs.current, model.getValue());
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
  onSelectMany: (ids) => selectMany(ids),
  onName: (id) => nameItem(id),
  onDelete: (id) => {
    select(id);
    deleteSelection();
  },
}, { search: $('#tree-search'), menu: $('#tree-menu') });

/** «Ponerle nombre» (menú del árbol): rect(…) pasa a const r1 = rect(…). */
function nameItem(id) {
  let name = '';
  const r = guideOp((run) => {
    const item = run.scene.byId.get(id);
    if (!item) throw new EditNotPossible('Ese objeto ya no está');
    const res = nameFigureEdits(item, run);
    name = res.name;
    return res.edits;
  });
  hint(r.ok ? `Ahora se llama ${name} · Ctrl+Z para deshacer` : r.reason);
}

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
  const items = selectionOrder();
  writeBoolean((run) => booleanEdits(op, items, run, insertOffset()), BOOLEAN_OPS[op].label);
}

/** Lo seleccionado, en el orden en que se eligió: el principal es el último (Mayús+clic). */
function selectionOrder() {
  const sc = lastRun?.scene;
  return sc ? [...multiSel, selectedId].map((id) => id && sc.byId.get(id)).filter(Boolean) : [];
}

/**
 * Escribe una booleana (make(run) da { edits, name, stmt }) y deja el cursor
 * detrás y el resultado seleccionado. Devuelve lo que dice la barra de estado
 * si se ha escrito; si no, null (y la barra dice por qué).
 */
/** Lo dibujado con puntos pegados a la geometría (drawBinder): un solo paso de deshacer. */
function writeDrawn(bind, code) {
  let res = null;
  const r = guideOp(() => (res = bind.finish(code)).edits);
  if (!r.ok) return hint(r.reason);
  const s = res.stmt;
  let d = 0;
  for (const e of res.edits) if (e !== s && e.start <= s.start) d += e.text.length - (e.end - e.start);
  pendingSelect = { start: s.start + d, end: s.start + d + s.text.length, version: model.getVersionId() };
  const end = model.getPositionAt(s.start + d + s.text.length);
  editor.setPosition(end);
  editor.revealLineInCenterIfOutsideViewport(end.lineNumber);
  const keeps = bind.keeps.map((k) => k.replace(/;$/, ''));
  const where = res.movedAfter ? ` · va en la línea ${res.movedAfter + 1}, detrás de lo que usa` : '';
  if (keeps.length) hint(`+ ${keeps.join(' · ')}${where} · Alt al dibujar no la crea · Ctrl+Z para deshacer`);
  else if (where) hint(`Unido a los puntos del dibujo${where}`);
}

function writeBoolean(make, label) {
  let res = null;
  const r = guideOp((run) => {
    res = make(run);
    return res.edits;
  });
  if (!r.ok) {
    hint(r.reason);
    return null;
  }
  // dónde queda la sentencia nueva en el código ya cambiado
  const s = res.stmt;
  let d = 0;
  for (const e of res.edits) if (e !== s && e.start <= s.start) d += e.text.length - (e.end - e.start);
  multiSel.clear();
  pendingSelect = { start: s.start + d, end: s.start + d + s.text.length, version: model.getVersionId() };
  const end = model.getPositionAt(s.start + d + s.text.length);
  editor.setPosition(end);
  editor.revealLineInCenterIfOutsideViewport(end.lineNumber);
  const text = `${label}: ${s.text.trim().replace(/;$/, '')} · las entradas pasan a construcción · Ctrl+Z para deshacer`;
  hint(text);
  return text;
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
    sceneTree.setCursor(null);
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
  sceneTree.setCursor(ids);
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

// ---- ajustes (se recuerdan entre visitas) ------------------------------------------------------

const settings = loadSettings(store);
const saveSettings = () => saveSettingsTo(store, settings);

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
function applyAppearance() {
  const dark = settings.theme === 'system' ? systemDark.matches : settings.theme === 'dark';
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  if (settings.contrast) root.dataset.contrast = 'high';
  else delete root.dataset.contrast;
  if (settings.large) root.dataset.size = 'large';
  else delete root.dataset.size;
  // una sola paleta: el editor y el visor leen las variables CSS del tema
  palette = readPalette(root);
  setEditorAppearance(editor, { dark, contrast: settings.contrast, large: settings.large, palette });
  viewer.setTheme(viewerTheme(palette, settings.large ? 1.5 : 1));
}
systemDark.addEventListener('change', () => settings.theme === 'system' && applyAppearance());

// disposición: paneles del lateral, qué se ve en el centro y separadores (ui/layout.js)
const layout = initLayout(app);
const { extraOpen, applyLayout, setPanel, togglePanel, relayout, setWork, openDetails } = layout;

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


let currentTool = 'select';
function setTool(tool) {
  if (tool !== 'select' && previewOn) setPreview(false); // dibujar vuelve a la vista de trabajo
  if (tool !== 'select' && isMobile()) setPane('view');
  currentTool = tool;
  viewer.setTool(tool, { clicks: DRAW_TOOLS[tool]?.clicks || 0 });
  cons.fixed = null;
  consTool.reset();
  shapeTool.reset();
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


// las variantes de cada botón con desplegable (ui/tools.js), listas para la barra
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
// Exportar: el botón exporta en el último formato elegido (como los de dibujo)
const EXPORT_SLOT = { id: 'export', title: 'Exportar', more: 'Exportar: otros formatos', variants: [
  { id: 'export-png', format: 'png', icon: 'download', label: 'PNG', help: 'Imagen, a la escala de Ajustes o de options({ pngScale })' },
  { id: 'export-svg', format: 'svg', icon: 'download', label: 'SVG', help: 'Vectorial, 1 px = 1 px; las letras como contornos' },
  { id: 'export-pdf', format: 'pdf', icon: 'download', label: 'PDF', help: 'Vectorial, 1 px = 0,75 pt (96 ppp); las letras como contornos' },
] };
for (const v of EXPORT_SLOT.variants) {
  v.slot = EXPORT_SLOT;
  v.short = v.label;
  v.label = `Exportar ${v.label}: ${v.help}`;
  v.run = () => {
    if (slotVariant(EXPORT_SLOT) !== v) {
      settings.variants = { ...settings.variants, export: v.id };
      saveSettings();
      toolbar.render();
    }
    exportImage(v.format);
  };
}
function chooseVariant(slot, v) {
  if (slotVariant(slot) !== v) {
    settings.variants = { ...settings.variants, [slot.id]: v.id };
    saveSettings();
    toolbar.render();
  }
  setTool(v.tool);
}

// Cada grupo se separa con una línea vertical; `key` es el atajo (ui/keys.js),
// que también sale en el tooltip y en la ayuda rápida.
const TOOLBAR = [
  { id: 'run', title: 'Ejecutar', items: [
    { id: 'run', icon: 'play', label: 'Ejecutar', key: 'Ctrl+Intro', zone: 'all', run: () => requestRun(true) },
    {
      id: 'auto',
      icon: 'lightning',
      label: 'Ejecutar al escribir',
      key: 'Mayús+A',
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
      also: ['Retroceso'],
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
      dispatch: false,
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
    { id: 'insert', icon: 'insert', label: 'Menú Insertar: un componente de la biblioteca en el centro de la vista', short: 'Menú Insertar', key: 'N', pressed: () => insertMenu.open, run: () => insertMenu.toggle() },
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
    { id: 'bool-build', icon: 'boolBuild', label: 'Construir formas: con dos o más figuras seleccionadas, clic en las regiones con las que te quedas (arrastra para varias; Alt+clic quita) · Intro escribe la booleana más corta', short: 'Construir formas', pressed: () => currentTool === 'shapes', run: () => shapeTool.start() },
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
      run: () => consTool.start(k),
    })),
  ] },
  { id: 'view', title: 'Vista', items: [
    { id: 'fit', icon: 'fit', label: 'Encuadrar el documento', key: 'F', run: () => viewer.fit() },
    { id: 'opt-grid', icon: 'grid', label: 'Mostrar rejilla', key: 'R', pressed: () => settings.grid, run: toggleSetting('grid') },
    { id: 'opt-snap', icon: 'snap', label: 'Ajustar a la rejilla (Alt lo invierte)', key: 'S', pressed: () => settings.snap, run: toggleSetting('snap') },
    { id: 'opt-snapgeom', icon: 'snapGeom', label: 'Imán a la geometría: vértices, centros, puntos medios y cortes atraen al dibujar y al arrastrar; al dibujar, sobre un punto se usa ese punto y sobre un lado o una circunferencia se crea keepOnLine o keepOnCircle (Alt lo desactiva mientras lo pulsas)', short: 'Imán a la geometría', key: 'Mayús+S', pressed: () => settings.snapGeom, run: toggleSetting('snapGeom') },
    { id: 'opt-rulers', icon: 'ruler', label: 'Mostrar reglas (arrastra desde ellas para crear líneas guía)', key: 'Mayús+R', pressed: () => settings.rulers, run: toggleSetting('rulers') },
    { id: 'opt-dims', icon: 'consDistance', label: 'Mostrar las restricciones en el dibujo: marcas y cotas (clic en una para ver a qué se aplica; en el valor de una cota, para cambiarlo)', short: 'Restricciones en el dibujo', key: 'D', pressed: () => settings.dims, run: toggleSetting('dims') },
    { id: 'opt-hidden', icon: 'eye', label: 'Mostrar geometría oculta (puntos sueltos y construcción)', key: 'H', pressed: () => settings.showHidden, run: toggleSetting('showHidden') },
    { id: 'opt-construction', icon: 'construction', label: 'Ver la geometría de construcción (líneas discontinuas que no se pintan)', short: 'Ver construcción', pressed: () => settings.showConstruction, run: toggleSetting('showConstruction') },
    { id: 'opt-preview', icon: 'preview', label: 'Previsualizar: el dibujo exactamente como se exporta, sin rejilla, reglas, cotas del visor ni construcción (otra vez: vuelve a la vista de antes)', short: 'Previsualizar', key: 'Mayús+P', pressed: () => previewOn, run: () => setPreview(!previewOn) },
  ] },
  { id: 'export', title: 'Exportar', items: [{
    id: 'export',
    slot: EXPORT_SLOT,
    short: 'Exportar',
    icon: 'download',
    get label() { return `Exportar ${slotVariant(EXPORT_SLOT).short}`; },
    key: 'Mayús+E',
    variants: EXPORT_SLOT.variants,
    run: () => exportImage(slotVariant(EXPORT_SLOT).format),
  }] },
  'spacer',
  // solo en el móvil, que no tiene barra de actividad: en el escritorio están en
  // ella. Siempre visibles (desde Ajustes se vuelve a configurar la barra)
  { id: 'help', title: 'Ayuda y ajustes', mobile: true, items: [
    { id: 'quick', icon: 'help', label: 'Ayuda rápida', key: '?', dispatch: false, pressed: () => extraOpen.quick, run: () => togglePanel('quick') },
    { id: 'help', icon: 'book', label: 'Referencia de la API', key: 'F2', dispatch: false, pressed: () => extraOpen.ref, run: () => togglePanel('ref') },
    { id: 'settings', icon: 'gear', label: 'Ajustes', key: 'Ctrl+,', dispatch: false, pressed: () => extraOpen.prefs, run: () => togglePanel('prefs') },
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
    run: () => (isMobile() ? setPane(mobile.pane === 'details' ? 'view' : 'details') : setPanel('details', !settings.details)),
  },
  {
    id: 'toggle-console',
    icon: 'console',
    label: 'Consola',
    key: 'Ctrl+J',
    zone: 'all',
    pressed: () => settings.console,
    run: () => setPanel('console', !settings.console),
  },
  { id: 'toggle-quick', help: true, icon: 'help', label: 'Ayuda rápida', key: '?', pressed: () => extraOpen.quick, run: () => togglePanel('quick') },
  { id: 'toggle-ref', help: true, icon: 'book', label: 'Referencia de la API', key: 'F2', pressed: () => extraOpen.ref, run: () => togglePanel('ref') },
  { id: 'toggle-prefs', help: true, icon: 'gear', label: 'Ajustes', key: 'Ctrl+,', zone: 'all', pressed: () => extraOpen.prefs, run: () => togglePanel('prefs') },
];
// Atajos sin botón propio en las barras: maximizar el dibujo (también en su
// cabecera) y el «+» de las pestañas del código
const EXTRA_ACTIONS = [
  { id: 'work-view', group: 'Paneles', label: 'Solo el dibujo (otra vez: código y dibujo)', key: 'Mayús+F', run: () => setWork(settings.work === 'view' ? 'both' : 'view') },
  { id: 'doc-new', group: 'Dibujos', label: 'Nuevo dibujo: vacío o a partir de un ejemplo', key: 'Mayús+O', run: () => tabs.toggleNewMenu() },
];
// las barras (ui/toolbar.js): pintarlas, sus desplegables, los tooltips y su sección de Ajustes
const toolbar = initToolbar(app, { groups: TOOLBAR, activity: ACTIVITY, extra: EXTRA_ACTIONS, slotVariant });
const ACTIONS = toolbar.actions;
document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
function syncToolbar() {
  toolbar.sync();
}

// Atajos de teclado: la tabla (ui/keys.js) junta los de los botones y los que
// no tienen botón. Las letras solas, fuera del código y de los campos de texto;
// con Ctrl/⌘, en todas partes salvo los que el editor ya usa (docs/DISENO.md §7).
const floatingPanel = () => layout.openExtra({ focused: true });
const KEYS_EXTRA = [
  { id: 'select-all', group: 'Seleccionar y editar', key: 'Ctrl+A', label: 'Seleccionar todas las figuras', run: () => {
    const ids = (lastRun?.scene?.items || []).filter((it) => !it.guide && it.kind !== 'background' && it.kind !== 'point').map((it) => it.id);
    if (ids.length) selectMany(ids);
  } },
  // deshacer y rehacer también fuera del editor (tras arrastrar en el visor…); en él, los suyos
  { id: 'undo', group: 'Seleccionar y editar', key: 'Ctrl+Z', label: 'Deshacer, también lo hecho desde el dibujo', run: () => editor.trigger('trazo', 'undo', null) },
  { id: 'redo', group: 'Seleccionar y editar', key: 'Ctrl+Mayús+Z', also: ['Ctrl+Y'], label: 'Rehacer', run: () => editor.trigger('trazo', 'redo', null) },
  // Intro: aplica la restricción propuesta o termina varias líneas / polígono
  { id: 'enter', group: 'Seleccionar y editar', key: 'Intro', label: 'Terminar la figura de varios puntos, aplicar la restricción propuesta o escribir las formas construidas', when: () => (currentTool === 'constrain' && !!cons.pending) || currentTool === 'shapes' || viewer.toolPts.length > 0, run: () => {
    if (currentTool === 'constrain') consTool.choose(cons.pending);
    else if (currentTool === 'shapes') shapeTool.write();
    else viewer.finishTool();
  } },
  // Esc cierra de dentro hacia fuera: menús y ventanitas, el panel flotante, los puntos elegidos, la herramienta, la selección
  { id: 'close-panel', key: 'Esc', zone: 'all', when: () => !!floatingPanel(), run: () => togglePanel(floatingPanel().key, false) },
  { id: 'escape', group: 'Seleccionar y editar', key: 'Esc', label: 'Cerrar la ventanita o el panel flotante, cancelar lo que se está dibujando, volver a Seleccionar o deseleccionar', run: () => {
    const open = layout.openExtra();
    if (stylePop.open) stylePop.close();
    else if (insertMenu.open) insertMenu.toggle(false);
    else if (toolbar.variantOpen) toolbar.closeVariantMenu();
    else if (open) togglePanel(open.key, false);
    else if (currentTool === 'constrain' && cons.picks.length) consTool.reset();
    else if (currentTool === 'shapes' && shapeTool.state.sigs.size) shapeTool.clear();
    else if (viewer.toolPts.length) viewer.cancelTool();
    else if (currentTool !== 'select') setTool('select');
    else select(null);
  } },
  // del código al dibujo (y vuelta) sin ratón, para usar las letras
  { id: 'focus-swap', group: 'Paneles', key: 'Ctrl+Mayús+D', zone: 'all', label: 'Ir del código al dibujo, y del dibujo al código', run: () => {
    if (document.activeElement?.closest?.('.monaco-editor')) {
      if (isMobile()) setPane('view');
      viewer.canvas.focus();
      hint('El foco está en el dibujo: ya funcionan las letras (V, P, R…) · Ctrl+Mayús+D vuelve al código');
    } else {
      if (isMobile()) setPane('code');
      editor.focus();
    }
  } },
];
const KEYMAP = [...ACTIONS.filter((a) => a.key && a.dispatch !== false).map((a) => ({ ...a, label: a.short || a.label })), ...KEYS_EXTRA];
installKeys(() => KEYMAP);
$('#quick-keys').innerHTML = keysHelpHtml(KEYMAP);

// menú Insertar (ui/insert-menu.js)
const insertMenu = initInsertMenu(app);

// ---- Dibujos: una pestaña por dibujo (ui/doc-tabs.js) ----------------------------------------
let fitNext = false;
const tabs = initDocTabs(app, startDoc);
const docName = () => tabs.docName();
// «Abrir en una ventana nueva» (ui/help-window.js)
const popout = (pane, title) => openHelpWindow(pane, title) || hint('El navegador no dejó abrir la ventana: permite las ventanas emergentes de esta página');
$('#quick-popout').addEventListener('click', () => popout($('#quick-help'), 'Ayuda rápida'));
$('#ref-popout').addEventListener('click', () => popout($('#help-ref'), 'Referencia de la API'));


// panel de Ajustes (ui/prefs.js)
const prefs = initPrefs(app);
function syncSettingsPane() {
  prefs.sync();
}

// Exportar
async function exportImage(format = 'png') {
  const exporter = exporters.find((e) => e.id === format) || exporters[0];
  if (!lastRun?.scene) return;
  try {
    // la escala solo es del PNG; el SVG y el PDF son vectoriales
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

// Referencia de la API (F2, ui/reference.js)
initReference(REFERENCE);

applyAppearance();
applyViewOptions();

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

// Para depurar y para los tests de extremo a extremo
window.__trazo = { editor, viewer, get run() { return lastRun; }, select, setPane, setKeyboard, get keyboard() { return mobile.keyboard; }, get cons() { return cons; }, keyConflicts: () => conflicts(KEYMAP), get tool() { return currentTool; } };

requestRun(true);

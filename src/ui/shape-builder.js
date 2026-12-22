// Herramienta Construir formas (modo booleano inteligente): con dos o más
// figuras cerradas elegidas, el visor las parte en regiones; clic (o arrastrar
// por encima) se queda con una región, Alt+clic la quita, y otro clic en una
// elegida también. Intro escribe lo elegido como una booleana, la expresión
// más corta (core/regions.js); Esc vacía o sale.
import { EditNotPossible } from '../core/edits.js';
import { booleanEdits } from '../core/constraints.js';
import { regionAt, regionsExpr, exprCode, MAX_REGION_SHAPES } from '../core/regions.js';

/**
 * Monta la herramienta. De app usa: lastRun, editReady(), editBlocked, viewer,
 * currentTool, setTool(tool), hint(text), clearSelection(), selectionOrder() (lo seleccionado,
 * en el orden en que se eligió), insertOffset() y writeBoolean(build, label).
 */
export function initShapeBuilder(app) {
  // ids: las figuras (en el orden de la selección); sigs: las regiones elegidas;
  // hover: la región bajo el puntero; painting: al arrastrar, si se añade o se quita
  const state = { ids: [], sigs: new Set(), hover: 0, painting: null };

  const items = () => {
    const sc = app.lastRun?.scene;
    return sc ? state.ids.map((id) => sc.byId.get(id)) : [];
  };

  function start() {
    if (app.currentTool === 'shapes') return app.setTool('select'); // segundo clic: la apaga
    if (!app.editReady()) return app.hint(app.editBlocked || 'Espera a que termine la ejecución');
    const run = app.lastRun;
    const sel = app.selectionOrder();
    if (sel.length < 2) return app.hint('Construir formas: elige antes dos o más figuras cerradas (Mayús+clic añade a la selección)');
    if (sel.length > MAX_REGION_SHAPES) return app.hint(`Construir formas: como mucho ${MAX_REGION_SHAPES} figuras a la vez`);
    try {
      booleanEdits('union', sel, run); // las mismas comprobaciones que los botones Combinar
    } catch (e) {
      if (!(e instanceof EditNotPossible)) throw e;
      return app.hint(e.message);
    }
    app.setTool('shapes');
    state.ids = sel.map((it) => it.id);
    app.clearSelection();
    state.sigs.clear();
    state.hover = 0;
    render();
  }

  /** Si las figuras siguen en el dibujo (el código ha podido cambiar). */
  function alive() {
    if (items().every(Boolean)) return true;
    app.hint('Las figuras han cambiado en el código: vuelve a elegirlas');
    app.setTool('select');
    return false;
  }

  function hover(doc) {
    if (!alive()) return;
    const s = regionAt(items(), doc);
    if (s !== state.hover) {
      state.hover = s;
      render();
    }
  }

  /** Clic: se queda con la región (o la quita si ya estaba, o con Alt). Arrastrar sigue igual. */
  function down(doc, alt) {
    if (!alive()) return;
    const s = regionAt(items(), doc);
    if (!s) {
      state.painting = null;
      return app.hint('Ahí no hay ninguna de las figuras: elige una región de dentro');
    }
    state.painting = alt || state.sigs.has(s) ? 'remove' : 'add';
    paint(doc);
  }

  function paint(doc) {
    if (!state.painting || !alive()) return;
    const s = regionAt(items(), doc);
    if (!s) return;
    if (state.painting === 'add') state.sigs.add(s);
    else state.sigs.delete(s);
    state.hover = s;
    render();
  }

  const up = () => (state.painting = null);

  /** La expresión de lo elegido y su código con los nombres que ya tienen (para la barra de estado). */
  function current() {
    const e = regionsExpr(state.ids.length, [...state.sigs]);
    if (!e) return null;
    let text = null;
    try {
      text = booleanEdits('union', items(), app.lastRun, null, (refs) => exprCode(e, refs)).stmt.text.trim();
    } catch (err) {
      if (!(err instanceof EditNotPossible)) throw err;
    }
    return { e, text };
  }

  function write() {
    if (!alive()) return;
    const cur = current();
    if (!cur) return app.hint('Construir formas: elige antes alguna región (clic en ella)');
    if (cur.e.v != null) return app.hint('Lo elegido es una de las figuras tal cual: no hace falta combinar nada');
    const sel = items();
    const done = app.writeBoolean((run) => booleanEdits('union', sel, run, app.insertOffset(), (refs) => exprCode(cur.e, refs)), 'Construir formas');
    if (done) {
      app.setTool('select');
      app.hint(done); // cambiar de herramienta borra la barra de estado
    }
  }

  function clear() {
    state.sigs.clear();
    render();
  }

  function reset() {
    state.ids = [];
    state.sigs.clear();
    state.hover = 0;
    state.painting = null;
    app.viewer.setRegions(null);
  }

  function render() {
    if (app.currentTool !== 'shapes') return app.viewer.setRegions(null);
    app.viewer.setRegions({ items: items(), sigs: [...state.sigs], hover: state.hover });
    const n = state.sigs.size;
    if (!n) return app.hint('Construir formas: clic en las regiones con las que te quedas (arrastra para varias; Alt+clic quita) · Intro escribe · Esc sale');
    const cur = current();
    app.hint(`Construir formas: ${n === 1 ? '1 región' : `${n} regiones`} · ${cur?.text ? cur.text.replace(/;$/, '') : ''} · Intro lo escribe · Esc vacía`);
  }

  return { state, start, hover, down, paint, up, write, clear, reset, render };
}

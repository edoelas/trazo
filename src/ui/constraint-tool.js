// Herramienta Restricción: un botón de la barra por relación (ver CONSTRAINT_TOOLS
// en core/constraints.js). Se eligen en el dibujo los puntos, lados o
// circunferencias que admite y se escribe una línea keep…(); el motor de
// restricciones (core/solver.js) coloca los puntos para cumplirla.
import { escapeHtml } from '../html.js';
import { EditNotPossible } from '../core/edits.js';
import { pickAt, availableConstraints, planConstraint, pickLabel, CONSTRAINTS, CONSTRAINT_TOOLS, constraintToolStep } from '../core/constraints.js';

const NEED_NAME = { point: 'un punto', edge: 'un lado', circle: 'una circunferencia' };
const NEED_TWO = { point: 'dos puntos', edge: 'dos lados', circle: 'dos circunferencias' };
const wantText = (want) => want.map((w) => NEED_NAME[w]).join(' o ');

/** Lo que admite la herramienta antes de elegir nada: «un lado o dos puntos». */
export function formsText(tool) {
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
const pickShape = (p) => (p.type === 'point' ? { point: p.p.doc } : p.type === 'circle' ? { circle: p.c.c.doc, r: p.c.rDoc } : { a: p.e.a.doc, b: p.e.b.doc });

/** ¿Son el mismo lado? (para el segundo clic que confirma su longitud) */
function sameEdge(p, q) {
  if (!p || !q || p.type !== 'edge' || q.type !== 'edge') return false;
  const eq = (u, v) => Math.abs(u.x - v.x) < 1e-6 && Math.abs(u.y - v.y) < 1e-6;
  return (eq(p.e.a, q.e.a) && eq(p.e.b, q.e.b)) || (eq(p.e.a, q.e.b) && eq(p.e.b, q.e.a));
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

/**
 * Monta la herramienta. De app usa: lastRun, editReady(), editBlocked, viewer,
 * settings, currentTool, setTool(tool), syncToolbar(), hint(text), inspector,
 * editor, model, insertOffset() y applyEdits(edits, opts).
 */
export function initConstraintTool(app) {
  const $ = (sel) => document.querySelector(sel);
  // picks: lo elegido; version: la ejecución en la que se eligió; fixed: la
  // herramienta de la barra; pending: la relación que ya vale y se aplica con Intro
  const state = { picks: [], version: null, fixed: null, pending: null };
  const radius = () => ((app.viewer.touch ? 20 : 9) * (app.settings.large ? 1.4 : 1)) / app.viewer.view.s;
  const guides = () => app.settings.showHidden || app.settings.showConstruction;

  // Una herramienta de la barra: se eligen los elementos que admite y, en cuanto
  // están, se escribe la relación que toca.
  function start(tool) {
    if (app.currentTool === 'constrain' && state.fixed === tool) return app.setTool('select'); // segundo clic: la apaga
    app.setTool('constrain');
    state.fixed = tool;
    render();
    app.syncToolbar();
    app.hint(`${CONSTRAINT_TOOLS[tool].label}: ${CONSTRAINT_TOOLS[tool].help}`);
  }

  /** Lo que se elegiría con el puntero ahí (para resaltarlo). */
  function preview(doc) {
    if (!app.editReady()) return null;
    const p = pickAt(app.lastRun, doc, radius(), { guides: guides() });
    return p ? pickShape(p) : null;
  }

  function pick(doc) {
    const run = app.lastRun;
    if (!app.editReady()) {
      app.hint(app.editBlocked || 'Espera a que termine la ejecución');
      return;
    }
    const p = pickAt(run, doc, radius(), { guides: guides() });
    if (!p) {
      app.hint('Ahí no hay ningún punto ni lado');
      return;
    }
    const tool = state.fixed;
    if (state.version !== run.version || (!tool && state.picks.length >= 2)) {
      state.picks = [];
      state.pending = null;
    }
    if (tool) {
      // otro clic en el mismo lado: lo que ya valía (su longitud)
      if (state.pending && sameEdge(p, state.picks[state.picks.length - 1])) return choose(state.pending);
      // con una herramienta, solo vale lo que admite: decide la relación al completarse
      const next = constraintToolStep(tool, [...state.picks, p]);
      if (!next.kind && !next.want.length) {
        app.hint(`${CONSTRAINT_TOOLS[tool].label}: elige ${nextText(tool, state.picks)}`);
        return;
      }
      state.picks.push(p);
      state.version = run.version;
      if (next.kind && !next.want) return choose(next.kind);
      // ya vale (un lado: su longitud) pero admite más: se aplica con Intro, otro clic en él o el botón
      state.pending = next.kind || null;
      render();
      return;
    }
    state.picks.push(p);
    state.version = run.version;
    render();
  }

  /** Escribe la restricción elegida en el código; el motor decide qué se mueve (Ctrl+Z la quita). */
  function choose(kind) {
    const run = app.lastRun;
    if (!app.editReady() || state.version !== run.version) {
      app.hint('El código ha cambiado: vuelve a elegir');
      return reset();
    }
    let plan;
    try {
      plan = planConstraint(kind, state.picks, run, { at: app.insertOffset() })[0];
    } catch (e) {
      if (!(e instanceof EditNotPossible)) throw e;
      app.hint(e.message);
      app.inspector.setMessage(e.message);
      render();
      return;
    }
    const { editor, model } = app;
    editor.pushUndoStop();
    app.applyEdits(plan.edits, { pinAt: consLeaders(kind, state.picks) });
    editor.pushUndoStop();
    // el cursor, tras la línea nueva: lo siguiente se escribe detrás
    if (plan.stmt) {
      const e = plan.stmt;
      const shift = plan.edits.reduce((s, x) => (x !== e && x.start < e.start ? s + x.text.length - (x.end - x.start) : s), 0);
      editor.setPosition(model.getPositionAt(e.start + shift + e.text.length));
    }
    const moved = plan.movedAfter ? ` · va detrás de la línea ${plan.movedAfter}: el cursor estaba antes de lo que usa` : '';
    app.hint(`${CONSTRAINTS[kind].label}: ${plan.desc.charAt(0).toLowerCase() + plan.desc.slice(1)}${moved} · Ctrl+Z para deshacer`);
    reset();
  }

  function reset() {
    state.picks = [];
    state.pending = null;
    render();
  }

  /** La barra de la herramienta (lo elegido, qué falta, los botones) y lo resaltado en el dibujo. */
  function render() {
    const bar = $('#cons-bar');
    if (!bar) return;
    bar.hidden = app.currentTool !== 'constrain';
    const text = $('#cons-text');
    const acts = $('#cons-actions');
    const btn = (label, act) => `<button type="button" class="btn" data-cons="${act}">${label}</button>`;
    const run = app.lastRun;
    let overlay = null;
    if (!bar.hidden && run) {
      const names = state.picks.map((p) => escapeHtml(pickLabel(p, run)));
      if (state.fixed) {
        const n = state.picks.length;
        text.innerHTML =
          `<b>${escapeHtml(CONSTRAINT_TOOLS[state.fixed].label)}</b> · ` +
          names.map((nm, i) => `<b>${i + 1}.</b> ${nm} · `).join('') +
          (state.pending ? `Enter o clic otra vez en el lado: <b>${escapeHtml(CONSTRAINTS[state.pending].label.toLowerCase())}</b> · o elige ` : 'elige ') +
          escapeHtml(nextText(state.fixed, state.picks));
        acts.innerHTML = (state.pending ? btn(CONSTRAINTS[state.pending].label, `k:${state.pending}`) : '') + (n ? btn('Vaciar', 'cancel') : '');
        overlay = n ? { picks: state.picks.map(pickShape) } : null;
      } else if (state.picks.length) {
        const kinds = availableConstraints(state.picks, run);
        text.innerHTML =
          names.map((nm, i) => `<b>${i ? '2.' : '1.'}</b> ${nm}`).join(' ') +
          (state.picks.length < 2 ? ' · elige otro elemento' + (kinds.length ? ' o:' : '') : kinds.length ? ' ·' : ' · no hay ninguna relación para estos dos');
        acts.innerHTML = kinds.map((k) => btn(CONSTRAINTS[k].label, `k:${k}`)).join('') + btn('Vaciar', 'cancel');
        overlay = { picks: state.picks.map(pickShape) };
      } else {
        text.textContent = 'Elige un punto o un lado';
        acts.innerHTML = '';
      }
    }
    app.viewer.setOverlay(overlay);
  }

  $('#cons-bar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cons]');
    if (!b) return;
    const a = b.dataset.cons;
    if (a === 'cancel') reset();
    else if (a.startsWith('k:')) choose(a.slice(2));
  });

  return { state, start, preview, pick, choose, reset, render };
}

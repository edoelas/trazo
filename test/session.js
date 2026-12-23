// Simulador de una sesión de la aplicación, sin navegador: ejecuta el código
// como el runner, aplica las ediciones del visor como main.js (arrastrar un
// tirador paso a paso, mover una figura entera, cambiar una cota, añadir o
// quitar una restricción) y, al soltar, escribe las posiciones resueltas en el
// código (writeBackEdits). Mientras se arrastra, los puntos que toca la edición
// se fijan para el motor (pin), como hace applyEdits.
//
// Tras cada paso se comprueba lo que debe cumplirse siempre (sin errores, el
// boceto estable, las restricciones cumplidas) y se mide cuánto salta cada
// punto: con pasos cortos, un salto grande es que el motor ha cambiado de
// solución (el dibujo «se da la vuelta»), que es el fallo típico.
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene, apply } from '../src/core/scene.js';
import { attachHandles, anchorEdits, handleEdits, movablePoints, moveEdits, booleanMoveParts } from '../src/core/handles.js';
import { applyEdits, EditNotPossible } from '../src/core/edits.js';
import { writeBackEdits, constraintList } from '../src/core/sketch.js';
import { constraintDims } from '../src/core/params.js';
import { pickAt, planConstraint, deleteConstraintEdits } from '../src/core/constraints.js';

/** Ejecuta como el runner; pin: ids de point(…) que el motor debe mover lo menos posible. */
export function execute(code, pin = []) {
  let ins;
  try {
    ins = compile(code);
  } catch (e) {
    return { code, error: { message: e.message }, logs: [] };
  }
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs, pin }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code), pin });
  const error = userError(res.error, ins.lib);
  const scene = res.trace && !error ? attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls) : null;
  return { ...ins, code, trace: res.trace, logs: res.logs, error, scene, hcalls: res.hcalls, sketch: res.sketch, pointVars: ins.pointVars };
}

const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

/** Posiciones de todo lo que se ve: cada vértice de cada objeto, en el documento. */
function positions(run) {
  const out = new Map();
  if (!run.scene) return out;
  for (const it of run.scene.items) {
    if (it.kind === 'background') continue;
    (it.anchors || []).forEach((a, k) => out.set(`${it.id}#${k}`, apply(it.matrix, a)));
  }
  return out;
}

export class Session {
  /**
   * @param {string} code
   * @param {{ unmet?: boolean, settle?: boolean }} opts  unmet: se espera alguna
   *   restricción sin cumplir (no se comprueba que se cumplan); settle (por
   *   defecto): se empieza con las posiciones resueltas ya escritas en el código,
   *   como queda tras cualquier edición en la aplicación
   */
  constructor(code, { unmet = false, settle = true } = {}) {
    this.unmet = unmet;
    this.pin = [];
    this.log = []; // pasos: { what, jump, run }
    this.run = execute(code);
    this._check('inicio');
    if (settle) this.release();
    this.log = [];
  }

  get code() {
    return this.run.code;
  }

  // ---- buscar cosas -----------------------------------------------------------------

  /** El objeto que dibuja la variable `name` (un point(…) o una figura con nombre). */
  item(name) {
    const run = this.run;
    const found = run.scene.items.find((it) => it.kind !== 'background' && run.calls.get(it.userLoc ?? it.loc)?.__name === name && !it.guide);
    const it = found || run.scene.items.find((it) => run.calls.get(it.userLoc ?? it.loc)?.__name === name);
    if (!it) throw new Error(`No hay ningún objeto «${name}»`);
    return it;
  }

  /** Posición resuelta del punto `name`, o del vértice k de la figura `name`. */
  pt(name, k = 0) {
    const it = this.item(name);
    return apply(it.matrix, it.anchors[k]);
  }

  /** Las restricciones del boceto: [{ kind, ok, residual }]. */
  get constraints() {
    return this.run.sketch ? this.run.sketch.constraints : [];
  }

  // ---- interacciones ------------------------------------------------------------------

  /**
   * Arrastra el punto `name` (o el vértice k de la figura `name`) hasta `to`,
   * en `steps` pasos en línea recta (o por los puntos de `path`), y lo suelta.
   * @returns {Session}
   */
  drag(name, to, { k = 0, steps = 8, path = null, release = true } = {}) {
    const from = this.pt(name, k);
    const route = path || Array.from({ length: steps }, (_, i) => ({ x: from.x + ((to[0] ?? to.x) - from.x) * ((i + 1) / steps), y: from.y + ((to[1] ?? to.y) - from.y) * ((i + 1) / steps) }));
    for (const p of route) {
      const target = Array.isArray(p) ? { x: p[0], y: p[1] } : p;
      this._edit(`arrastrar ${name}${k ? `[${k}]` : ''} a (${target.x.toFixed(1)}, ${target.y.toFixed(1)})`, (run) => {
        const it = this.item(name);
        const local = toLocal(it.matrix, target);
        return anchorEdits(it.anchors[k], local, run, 0);
      });
    }
    if (release) this.release();
    return this;
  }

  /** Arrastra un tirador declarado de una figura ('h0', 'h0.2'…). */
  dragHandle(name, key, to, { steps = 8 } = {}) {
    const it0 = this.item(name);
    const h = it0.handles?.find((x) => x.key === key);
    if (!h) throw new Error(`«${name}» no tiene el tirador ${key}`);
    const from = apply(it0.matrix, h);
    for (let i = 1; i <= steps; i++) {
      const target = { x: from.x + (to[0] - from.x) * (i / steps), y: from.y + (to[1] - from.y) * (i / steps) };
      this._edit(`tirador ${key} de ${name}`, (run) => {
        const it = this.item(name);
        return handleEdits(it, key, toLocal(it.matrix, target), run, 0);
      });
    }
    return this.release();
  }

  /** Mueve la figura `name` entera d = [dx, dy], en `steps` pasos, y la suelta. */
  move(name, d, { steps = 8 } = {}) {
    const it0 = this.item(name);
    const parts = it0.boolean ? booleanMoveParts(it0, this.run) : [{ item: it0, pts: movablePoints(it0, this.run) }];
    const ids = parts.map((p) => ({ id: p.item.id, pts: p.pts }));
    for (let i = 1; i <= steps; i++) {
      const dd = { x: (d[0] * i) / steps, y: (d[1] * i) / steps };
      this._edit(`mover ${name} (${dd.x.toFixed(1)}, ${dd.y.toFixed(1)})`, (run) => {
        const all = [];
        for (const pa of ids) {
          const item = run.scene.byId.get(pa.id);
          if (!item) continue;
          const m = item.matrix;
          const det = m[0] * m[3] - m[1] * m[2] || 1;
          const local = { x: (m[3] * dd.x - m[2] * dd.y) / det, y: (-m[1] * dd.x + m[0] * dd.y) / det };
          all.push(...moveEdits(item, pa.pts, local, run, 1));
        }
        const seen = new Set();
        return all.filter((e) => {
          const key = `${e.start}:${e.end}:${e.text}`;
          return !seen.has(key) && seen.add(key);
        });
      });
    }
    return this.release();
  }

  /** Cambia la cota i (constraintDims) a v, en `steps` pasos (como arrastrar su número). */
  dim(i, v, { steps = 1 } = {}) {
    const v0 = constraintDims(this.run)[i].value;
    for (let s = 1; s <= steps; s++) {
      const val = v0 + ((v - v0) * s) / steps;
      this._edit(`cota ${i} = ${val.toFixed(2)}`, (run) => {
        const dm = constraintDims(run)[i];
        if (!dm || !dm.edits) throw new EditNotPossible(dm?.reason || 'Esa cota no se cambia');
        return dm.edits(Math.round(val * 100) / 100);
      });
    }
    return this.release();
  }

  /** Añade una restricción eligiendo con el ratón: kind de CONSTRAINTS y los clics [[x, y], …]. */
  constrain(kind, clicks, { plan = 0 } = {}) {
    this._edit(`restricción ${kind}`, (run) => {
      const picks = clicks.map(([x, y]) => {
        const p = pickAt(run, { x, y }, 6);
        if (!p) throw new Error(`No hay nada que elegir en (${x}, ${y})`);
        return p;
      });
      return planConstraint(kind, picks, run)[plan].edits;
    });
    return this.release();
  }

  /** Quita la restricción i del boceto. */
  unconstrain(i) {
    this._edit(`quitar restricción ${i}`, (run) => deleteConstraintEdits(run, run.sketch.constraints[i]));
    return this.release();
  }

  /** Escribe en el editor: el código entero nuevo (el motor parte de esos números, sin pin). */
  type(code) {
    this.pin = [];
    const prev = this.run;
    this.run = execute(code);
    this._check('escribir', prev);
    return this;
  }

  /**
   * Suelta: escribe en el código los números que ha cambiado el motor (con el
   * mismo pin, como la aplicación). Luego, el código escrito tiene que
   * reproducir el dibujo al abrirlo de nuevo (sin pin): si no, al recargar la
   * página el dibujo cambiaría.
   */
  release() {
    const edits = writeBackEdits(this.run);
    if (edits.length) {
      const prev = this.run;
      this.run = execute(applyEdits(this.run.code, edits), this.pin);
      this._check('soltar (escribir posiciones)', prev);
    }
    this.pin = [];
    const again = execute(this.run.code);
    const a = positions(this.run);
    const b = positions(again);
    let worst = 0;
    for (const [k, p] of a) if (b.has(k)) worst = Math.max(worst, dist(p, b.get(k)));
    this.reopenDrift = Math.max(this.reopenDrift || 0, worst);
    if (worst > 0.5) throw new Error(`Al abrir otra vez el código escrito, el dibujo cambia (${worst.toFixed(2)} px)\n${this.run.code}`);
    return this;
  }

  /** El salto más grande de un punto en un paso (desde `from`, índice en el registro). */
  maxJump(from = 0) {
    return Math.max(0, ...this.log.slice(from).map((s) => s.jump));
  }

  // ---- internos -----------------------------------------------------------------------

  _edit(what, f) {
    const run = this.run;
    const edits = f(run) || [];
    if (!edits.length) return;
    // los point(…) que toca la edición se quedan donde se ponen (applyEdits de main.js)
    const pin = [];
    for (const id of run.pointVars || []) {
      const n = run.calls.get(id);
      if (n && edits.some((e) => e.start >= n.start && e.start <= n.end)) pin.push(String(id));
    }
    this.pin = pin;
    this.run = execute(applyEdits(run.code, edits), pin);
    this._check(what, run);
  }

  _check(what, prev = null) {
    const run = this.run;
    const fail = (msg) => {
      throw new Error(`${what}: ${msg}\n--- código ---\n${run.code}`);
    };
    if (run.error) fail(`error: ${run.error.message}`);
    if (run.sketch && run.sketch.unstable) fail('el boceto no se estabiliza');
    if (run.sketch && !this.unmet) {
      const bad = constraintList(run).filter((c) => !c.ok);
      if (bad.length) fail(`no se cumple: ${bad.map((c) => `${c.label} (línea ${c.line})`).join(', ')}`);
    }
    let jump = 0;
    let who = null;
    if (prev) {
      const a = positions(prev);
      for (const [k, p] of positions(run)) {
        if (!a.has(k)) continue;
        const d = dist(p, a.get(k));
        if (d > jump) {
          jump = d;
          who = k;
        }
      }
    }
    this.log.push({ what, jump, who, run });
  }
}

function toLocal(m, p) {
  const det = m[0] * m[3] - m[1] * m[2] || 1;
  const x = p.x - m[4];
  const y = p.y - m[5];
  return { x: (m[3] * x - m[2] * y) / det, y: (-m[1] * x + m[0] * y) / det };
}

/** Ángulo de p alrededor de c, en grados (0: a la derecha; positivo: hacia abajo). */
export const angleOf = (c, p) => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;
export { dist };

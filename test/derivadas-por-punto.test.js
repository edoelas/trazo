// Un punto sin derivadas (un vértice de booleana cuyo origen no se sabe, o el
// cruce de dos curvas casi tangentes) se queda quieto él solo en esa pasada:
// los demás siguen con sus derivadas exactas (docs/MOTOR.md §10.1).
import { describe, it, expect, vi } from 'vitest';

// las booleanas, sin orígenes: sus vértices no llevan derivadas
let noOrigins = false;
vi.mock('../src/core/boolean.js', async (orig) => {
  const m = await orig();
  const strip = (r) => ({ pieces: r.pieces.map((pc) => ({ contours: pc.contours.map((c) => c.map(({ type, p, c1, c2 }) => (type === 'C' ? { type, c1, c2, p } : { type, p }))) })) });
  return { ...m, booleanOp: (...a) => (noOrigins ? strip(m.booleanOp(...a)) : m.booleanOp(...a)) };
});

import { compile, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';

function solve(code) {
  const ins = compile(code);
  return runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) }).sketch;
}

// una restricción sobre un punto calculado a mano (solo la ven las derivadas
// duales) y otra sobre un vértice de una booleana
const CODE = `const a = point(0, 0);
const q = point(a.x + 10, 0);
const o = point(100, 0, { fixed: true });
keepDistance(q, o, 50);
const p = point(200, 0), c = point(300, 30);
const u = subtract(rect(p, 100, 60), circle(c, 40));
const f = point(260, 140, { fixed: true });
keepDistance(u.pieces[0].points[1], f, 100);`;

describe('derivadas por punto', () => {
  it('con todos los orígenes, se cumplen las dos', () => {
    noOrigins = false;
    const s = solve(CODE);
    expect(s.dualFallbacks).toBe(0);
    expect(s.constraints.map((k) => k.ok)).toEqual([true, true]);
  });

  it('un vértice sin derivadas se queda quieto él solo: la otra restricción se cumple igual', () => {
    noOrigins = true;
    const s = solve(CODE);
    noOrigins = false;
    // antes: el dibujo entero volvía a figureUnknowns, que no ve a.x + 10
    expect(s.dualFallbacks).toBe(0);
    expect(s.dualFixed).toBeGreaterThan(0);
    expect(s.constraints[0].ok).toBe(true);
    expect(s.constraints[1].ok).toBe(false); // ese vértice no se ha podido mover
  });
});

describe('sin derivadas', () => {
  // la ejecución dual se va por otro lado (Array.prototype.includes.call no se
  // reescribe: compara el Dual por identidad), así que no se usan sus derivadas
  const CODE2 = `const a = point(10, 0);
const w = Array.prototype.includes.call([10], a.x) ? 30 : 1;
const q = point(a.x + w, 0);
const o = point(0, 0, { fixed: true });
keepDistance(q, o, 120);`;

  it('los puntos calculados se quedan quietos y la restricción dice cuál y por qué', async () => {
    const { buildScene } = await import('../src/core/scene.js');
    const { attachHandles } = await import('../src/core/handles.js');
    const { constraintList } = await import('../src/core/sketch.js');
    const ins = compile(CODE2);
    const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(CODE2) });
    const sk = res.sketch;
    expect(sk.dualFallbacks).toBeGreaterThan(0);
    expect(sk.constraints[0].ok).toBe(false);
    // q no se ha movido: sigue en (40, 0)
    expect(res.consts[0].x).toBe(40);
    expect(Object.values(sk.noGrad)).toEqual([expect.stringContaining('otro camino')]);
    const run = { ...ins, code: CODE2, trace: res.trace, scene: attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls), hcalls: res.hcalls, sketch: sk };
    const [c] = constraintList(run);
    expect(c.reason).toMatch(/^q no se ha podido mover: la ejecución con derivadas sigue otro camino/);
  });

  it('sin programa dual, igual: solo se mueven los puntos libres', () => {
    const ins = compile(CODE2);
    const sk = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId }).sketch;
    expect(sk.constraints[0].ok).toBe(false);
    expect(Object.values(sk.noGrad)).toEqual([expect.stringContaining('no se ha podido preparar')]);
  });
});

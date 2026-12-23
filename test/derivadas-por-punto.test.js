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

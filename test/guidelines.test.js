import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles, movablePoints, moveEdits, itemHandles } from '../src/core/handles.js';
import { applyEdits, deleteItemEdits } from '../src/core/edits.js';
import { addGuideLineEdits } from '../src/core/guidelines.js';
import { pickAt, planConstraint } from '../src/core/constraints.js';

function exec(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
  const error = userError(res.error, ins.lib);
  const scene = attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
  return { ...ins, code, trace: res.trace, error, scene, hcalls: res.hcalls, sketch: res.sketch };
}
const guides = (r) => r.scene.items.filter((i) => i.kind === 'guide');

describe('líneas guía: geometría de construcción', () => {
  it('guideX / guideY son rectas de construcción: no se pintan ni cuentan para el tamaño', () => {
    const r = exec('guideX(100);\nguideY(50.5);\nline([0, 0], [10, 10]);');
    expect(r.error).toBeNull();
    const g = guides(r);
    expect(g.map((i) => [i.shape, i.a.x, i.a.y, i.b.x, i.b.y])).toEqual([
      ['line', 100, 0, 100, 1],
      ['line', 0, 50.5, 1, 50.5],
    ]);
    expect(r.scene.bounds).toEqual(exec('line([0, 0], [10, 10]);').scene.bounds);
  });

  it('validan su argumento', () => {
    expect(exec('guideX("a");').error).not.toBeNull();
  });

  it('devuelven una recta que sirve para las restricciones', () => {
    const r = exec('const g = guideX(100);\nconst p = point(40, 30);\nkeepOnLine(p, g);\npoint(p.x, p.y);');
    expect(r.error).toBeNull();
    const pt = r.scene.items.filter((i) => i.kind === 'point').pop();
    expect(pt.x).toBeCloseTo(100, 6);
  });

  it('moverla entera cambia su número (no tiene tirador de punto)', () => {
    const r = exec('guideX(100);\nguideY(40);\n');
    const [gx, gy] = guides(r);
    expect(itemHandles(gx, r.scene)).toEqual([]);
    let pts = movablePoints(gx, r);
    expect(applyEdits(r.code, moveEdits(gx, pts, { x: 25.5, y: 10 }, r, 1))).toBe('guideX(125.5);\nguideY(40);\n');
    pts = movablePoints(gy, r);
    expect(applyEdits(r.code, moveEdits(gy, pts, { x: 25, y: -15 }, r, 1))).toBe('guideX(100);\nguideY(25);\n');
  });

  it('la herramienta de restricciones la elige como recta (y le da nombre)', () => {
    const code = 'guideX(100);\nconst p = point(40, 30);\n';
    const r = exec(code);
    const picks = [pickAt(r, { x: 40, y: 30 }, 6), pickAt(r, { x: 100, y: 200 }, 6, { guides: true })];
    expect(picks.map((p) => p && p.type)).toEqual(['point', 'edge']);
    const [plan] = planConstraint('onLine', picks, r, { at: code.length });
    expect(applyEdits(code, plan.edits)).toBe('const g1 = guideX(100);\nconst p = point(40, 30);\nkeepOnLine(p, g1);\n');
  });

  it('una guía calculada no se mueve, y se explica', () => {
    const r = exec('const w = 500;\nguideX(w / 2);\n');
    expect(() => movablePoints(guides(r)[0], r)).toThrow(/se calcula|No se puede mover/);
  });

  it('se borra como cualquier objeto', () => {
    const r = exec('size(300, 200);\nguideX(100);\nline([0, 0], [10, 10]);\n');
    expect(applyEdits(r.code, deleteItemEdits(guides(r)[0], r))).toBe('size(300, 200);\nline([0, 0], [10, 10]);\n');
  });

  it('crear desde la regla: donde está el cursor (sin cursor, al final)', () => {
    const r = exec('size(300, 200);\nline([0, 0], [10, 10]);\n');
    expect(applyEdits(r.code, addGuideLineEdits('x', 120, r, 2, r.code.indexOf('line')))).toBe('size(300, 200);\nguideX(120);\nline([0, 0], [10, 10]);\n');
    expect(applyEdits(r.code, addGuideLineEdits('y', 7.25, r))).toBe('size(300, 200);\nline([0, 0], [10, 10]);\nguideY(7.25);\n');
    const e = exec('');
    expect(applyEdits(e.code, addGuideLineEdits('x', 3, e))).toBe('guideX(3);\n');
  });
});

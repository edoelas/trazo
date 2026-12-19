import { describe, it, expect } from 'vitest';
import { compile, userError } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles, anchorEdits, handleEdits } from '../src/core/handles.js';
import { applyEdits } from '../src/core/edits.js';
import { candidates, pickAt, availableConstraints, planConstraint, deleteConstraintEdits, constraintToolStep } from '../src/core/constraints.js';
import { constraintDims } from '../src/core/params.js';

function exec(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  const error = userError(res.error, ins.lib);
  const scene = attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
  return { ...ins, code, trace: res.trace, logs: res.logs, error, scene, hcalls: res.hcalls, sketch: res.sketch };
}

const pick = (r, x, y) => pickAt(r, { x, y }, 6);
/** Aplica el primer plan y vuelve a ejecutar */
function applyFirst(r, kind, picks, k = 0) {
  const plans = planConstraint(kind, picks, r);
  const code = applyEdits(r.code, plans[k].edits);
  const r2 = exec(code);
  expect(r2.error).toBeNull();
  return { plans, code, r2 };
}
const pathPts = (r) => r.scene.items.filter((i) => i.kind === 'path').map((i) => i.segs.filter((s) => s.p).map((s) => [Math.round(s.p.x * 1000) / 1000, Math.round(s.p.y * 1000) / 1000]));

describe('restricciones: elegir', () => {
  it('puntos con prioridad sobre lados; lados de polígonos, line() y trazos', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(100, 0);\nline(a, b);\npolygon([[0, 100], [100, 100], [50, 150]]);\nbegin([200, 0]);\nlineTo([300, 0]);\nend();');
    expect(pick(r, 1, 1)).toMatchObject({ type: 'point' });
    expect(pick(r, 1, 1).p.src.name).toBe('a');
    expect(pick(r, 50, 2)).toMatchObject({ type: 'edge' });
    expect(pick(r, 50, 2).e.entity).toBe(null);
    expect(pick(r, 50, 101).type).toBe('edge');
    expect(pick(r, 75, 125).type).toBe('edge'); // lado del cierre del triángulo
    expect(pick(r, 250, 1).type).toBe('edge');
    expect(pick(r, 500, 500)).toBeNull();
    expect(candidates(r).edges).toHaveLength(5);
  });

  it('qué restricciones admite cada selección', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(100, 0);\nline(a, b);\nline([0, 50], [100, 60]);');
    const e1 = pick(r, 50, 0);
    const e2 = pick(r, 50, 55);
    const pa = pick(r, 0, 0);
    expect(availableConstraints([e1], r)).toEqual(['horizontal', 'vertical']);
    expect(availableConstraints([e1, e2], r)).toEqual(['parallel', 'perpendicular', 'distanceLines', 'angle', 'equal']);
    expect(availableConstraints([pa, e2], r)).toEqual(['online', 'distanceLine']);
    expect(availableConstraints([e2, pa], r)).toEqual(['online', 'distanceLine']);
    expect(availableConstraints([pa, pick(r, 100, 0)], r)).toEqual(['coincident', 'alignH', 'alignV', 'distance']);
    expect(availableConstraints([pa], r)).toEqual(['fixed']); // libre: nada que liberar, pero se puede fijar
  });
});

describe('restricciones: se escriben como keep…()', () => {
  const at = (r, name) => {
    const v = r.sketch.vars.find((x) => r.calls.get(x.id).__name === name);
    return { x: v.x, y: v.y };
  };
  const close = (a, b, tol = 1e-3) => Math.abs(a - b) < tol;

  it('horizontal sobre un lado: una línea nueva detrás de la definición', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(100, 10);\nline(a, b);\ncircle(b, 5);');
    const { code, r2 } = applyFirst(r, 'horizontal', [pick(r, 50, 5)]);
    expect(code).toBe('const a = point(0, 0);\nconst b = point(100, 10);\nkeepHorizontal([a, b]);\nline(a, b);\ncircle(b, 5);');
    expect(close(at(r2, 'a').y, at(r2, 'b').y)).toBe(true);
  });

  it('los [x, y] escritos en la llamada reciben nombre; un lado con nombre se usa por su nombre', () => {
    const r = exec('const s = line([0, 50], [100, 60]);');
    const { code, r2 } = applyFirst(r, 'horizontal', [pick(r, 50, 55)]);
    expect(code).toBe('const p1 = point(0, 50);\nconst p2 = point(100, 60);\nconst s = line(p1, p2);\nkeepHorizontal(s);');
    expect(close(at(r2, 'p1').y, at(r2, 'p2').y)).toBe(true);
  });

  it('distancia y ángulo usan el valor medido: no se mueve nada', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(100, 0);\nconst c = point(100, 0);\nconst d = point(150, 50);\nline(a, b);\nline(c, d);');
    const { code, r2 } = applyFirst(r, 'angle', [pick(r, 50, 0), pick(r, 140, 40)]);
    expect(code).toContain('const d = point(150, 50);\nkeepAngle([a, b], [c, d], 45);');
    expect(at(r2, 'd')).toEqual({ x: 150, y: 50 });
    // cambiar el valor: el motor gira el lado
    const r3 = exec(code.replace(', 45);', ', 90);'));
    const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((n) => at(r3, n));
    const deg = ((Math.atan2(D.y - C.y, D.x - C.x) - Math.atan2(B.y - A.y, B.x - A.x)) * 180) / Math.PI;
    expect(close(deg, 90, 1e-2)).toBe(true);
  });

  it('cada herramienta decide la relación según lo elegido', () => {
    const P = { type: 'point' };
    const E = { type: 'edge' };
    const C = { type: 'circle' };
    expect(constraintToolStep('horizontal', []).want.sort()).toEqual(['edge', 'point']);
    expect(constraintToolStep('horizontal', [E])).toEqual({ kind: 'horizontal' });
    expect(constraintToolStep('horizontal', [P])).toEqual({ want: ['point'] });
    expect(constraintToolStep('horizontal', [P, P])).toEqual({ kind: 'alignH' });
    expect(constraintToolStep('vertical', [P, P])).toEqual({ kind: 'alignV' });
    expect(constraintToolStep('horizontal', [C]).want).toEqual([]); // no vale
    expect(constraintToolStep('horizontal', [P, E]).want).toEqual([]);
    expect(constraintToolStep('coincident', [P]).want.sort()).toEqual(['circle', 'edge', 'point']);
    expect(constraintToolStep('coincident', [E, P])).toEqual({ kind: 'online' });
    expect(constraintToolStep('coincident', [P, C])).toEqual({ kind: 'onCircle' });
    expect(constraintToolStep('distance', [E]).want.sort()).toEqual(['edge', 'point']);
    expect(constraintToolStep('distance', [P, P])).toEqual({ kind: 'distance' });
    expect(constraintToolStep('distance', [E, P])).toEqual({ kind: 'distanceLine' });
    expect(constraintToolStep('distance', [E, E])).toEqual({ kind: 'distanceLines' });
  });

  it('distancia entre dos lados: quedan paralelos a esa distancia', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(200, 0);\nline(a, b);\nconst c = point(0, 80);\nconst d = point(200, 100);\nline(c, d);');
    const { code, r2 } = applyFirst(r, 'distanceLines', [pick(r, 100, 0), pick(r, 100, 90)]);
    expect(code).toContain('keepDistance([a, b], [c, d], 90);');
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((n) => r2.sketch.vars.find((v) => r2.calls.get(v.id).__name === n));
    // distancia (con signo) de cada extremo del segundo lado a la recta del primero
    const dist = (p) => ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
    expect(dist(c)).toBeCloseTo(90, 1);
    expect(dist(d)).toBeCloseTo(90, 1);
    const dims = constraintDims(r2);
    expect(dims).toHaveLength(1);
    expect(dims[0]).toMatchObject({ kind: 'linear', value: 90 });
  });

  it('distancia entre centros de circunferencias y de un punto a un lado', () => {
    const r = exec('const c1 = point(100, 100);\ncircle(c1, 20);\ncircle(point(160, 100), 20);\nconst a = point(0, 200);\nconst b = point(200, 200);\nline(a, b);\nconst q = point(50, 150);');
    const { code } = applyFirst(r, 'distance', [pick(r, 100, 100), pick(r, 160, 100)]);
    expect(code).toContain('const p1 = point(160, 100);\ncircle(p1, 20);');
    expect(code).toContain('keepDistance(c1, p1, 60);');
    const r4 = exec('const a = point(0, 200);\nconst b = point(200, 200);\nline(a, b);\nconst q = point(50, 150);');
    const { code: c2 } = applyFirst(r4, 'distanceLine', [pick(r4, 50, 150), pick(r4, 100, 200)]);
    expect(c2).toContain('const q = point(50, 150);\nkeepDistance(q, [a, b], 50);');
  });

  it('paralela, perpendicular, sobre la recta, coincidentes y misma altura', () => {
    const base = 'const a = point(0, 0);\nconst b = point(100, 0);\nline(a, b);\nconst c = point(0, 50);\nconst d = point(90, 70);\nline(c, d);';
    let r = exec(base);
    let { code, r2 } = applyFirst(r, 'parallel', [pick(r, 50, 0), pick(r, 45, 60)]);
    expect(code).toContain('keepParallel([a, b], [c, d]);');
    {
      const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((n) => at(r2, n));
      expect(close((B.x - A.x) * (D.y - C.y) - (B.y - A.y) * (D.x - C.x), 0, 1e-2)).toBe(true);
    }
    ({ code } = applyFirst(r, 'perpendicular', [pick(r, 50, 0), pick(r, 45, 60)]));
    expect(code).toContain('keepPerpendicular([a, b], [c, d]);');
    ({ code } = applyFirst(r, 'online', [pick(r, 0, 50), pick(r, 50, 0)]));
    expect(code).toContain('keepOnLine(c, [a, b]);');
    ({ code } = applyFirst(r, 'coincident', [pick(r, 0, 0), pick(r, 0, 50)]));
    expect(code).toContain('keepCoincident(a, c);');
    ({ code } = applyFirst(r, 'alignH', [pick(r, 100, 0), pick(r, 90, 70)]));
    expect(code).toContain('keepHorizontal(b, d);');
  });

  it('un punto calculado no se restringe: el motivo dice qué hacer', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(100, 0);\nconst m = midpoint(a, b);\nline(m, [50, 80]);');
    expect(() => planConstraint('vertical', [pick(r, 50, 40)], r)).toThrow(/m se calcula a partir de otros puntos/);
  });

  it('liberar quita las restricciones del punto; también se borra una sola', () => {
    const code = 'const a = point(0, 0, { fixed: true });\nconst b = point(100, 10);\nkeepHorizontal(a, b);\nkeepDistance(a, b, 80);\ncircle(b, 3);';
    const r = exec(code);
    const bx = at(r, 'b').x;
    const { code: c2 } = applyFirst(r, 'free', [pick(r, bx, 0)]);
    expect(c2).toBe('const a = point(0, 0, { fixed: true });\nconst b = point(100, 10);\ncircle(b, 3);');
    expect(applyEdits(code, deleteConstraintEdits(r, r.sketch.constraints[1]))).toBe(code.replace('keepDistance(a, b, 80);\n', ''));
  });

  it('un vértice deslizante se arrastra desde el polígono que lo usa', () => {
    const code = 'const a = point(0, 0);\nconst b = point(100, 0);\nconst c = pointOn(lineThrough(a, b), 50);\npolygon([a, c, [50, 80]]);';
    const r = exec(code);
    const poly = r.scene.items.find((i) => i.kind === 'path');
    expect(applyEdits(code, handleEdits(poly, 'h0.1', { x: 70, y: 30 }, r))).toContain('pointOn(lineThrough(a, b), 70)');
  });

  it('point(400, c.y) se arrastra cambiando solo la x', () => {
    const code = 'const c = point(0, 50);\nconst d = point(400, c.y);\nbegin(c);\nlineTo(d);\nend();';
    const r = exec(code);
    const path = r.scene.items.find((i) => i.kind === 'path');
    expect(applyEdits(code, anchorEdits(path.anchors[1], { x: 300, y: 90 }, r))).toBe(code.replace('400', '300'));
  });

  it('elementos con distinta transformación no se relacionan', () => {
    const r = exec('line([0, 0], [100, 0]);\ntranslate(0, 200);\nline([0, 0], [100, 30]);');
    expect(() => planConstraint('parallel', [pick(r, 50, 0), pick(r, 50, 215)], r)).toThrow(/sistemas de coordenadas/);
  });
});


describe('restricciones: fijo', () => {
  it('fijo: el punto no se arrastra ni se puede mover con restricciones', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(100, 30);\nline(a, b);');
    const { code, r2 } = applyFirst(r, 'fixed', [pick(r, 100, 30)]);
    expect(code).toContain('const b = point(100, 30, { fixed: true });');
    const pb = r2.scene.items.find((i) => i.kind === 'point' && i.x === 100);
    expect(() => anchorEdits(pb.anchors[0], { x: 0, y: 0 }, r2)).toThrow(/fijo/);
    // con una restricción, el motor mueve a (b es fijo)
    const { r2: r3 } = applyFirst(r2, 'horizontal', [pick(r2, 50, 15)]);
    const pts = r3.sketch.vars.map((v) => [v.x, v.y]);
    expect(pts[1]).toEqual([100, 30]);
    expect(Math.abs(pts[0][1] - 30)).toBeLessThan(1e-3);
    // «Fijo» otra vez lo suelta
    const { code: code2 } = applyFirst(r2, 'fixed', [pick(r2, 100, 30)]);
    expect(code2).toContain('const b = point(100, 30);');
  });

  it('fijo sobre un [x, y] escrito en la llamada: recibe nombre', () => {
    const r = exec('polygon([[0, 0], [100, 0], [50, 80]]);');
    const { code } = applyFirst(r, 'fixed', [pick(r, 50, 80)]);
    expect(code).toBe('const p1 = point(50, 80, { fixed: true });\npolygon([[0, 0], [100, 0], p1]);');
  });

  it('point(x, y, opciones) solo admite { fixed }', () => {
    expect(exec('point(1, 2, { fixed: true });').error).toBeNull();
    expect(String(exec('point(1, 2, { fijo: true });').error.message)).toMatch(/fixed/);
  });
});

describe('cotas de las restricciones', () => {
  const CODE = 'const a = point(0, 0);\nconst b = point(100, 0);\nconst d = pointOn(angledLine(lineThrough(a, b), b, -40), 50);\nconst c2 = pointOn(circleAround(a, 80), 90);\nconst q = pointOn(offset(lineThrough(a, b), 30), 10);\nconst k = 2;\nconst z = pointOn(circleAround(b, k * 10), 0);';
  it('distancia, distancia a la recta y ángulo, con su geometría', () => {
    const r = exec(CODE);
    const dims = constraintDims(r);
    expect(dims.map((d) => [d.kind, d.text, d.editable])).toEqual([
      ['angle', '40°', true],
      ['linear', '80', true],
      ['linear', '30', true],
      ['linear', '20', false],
    ]);
    const [ang, dist, off] = dims;
    expect(ang.c).toEqual({ x: 100, y: 0 });
    expect(ang.a1 - ang.a0).toBeCloseTo((-40 * Math.PI) / 180);
    expect(dist.b.x).toBeCloseTo(0);
    expect(dist.b.y).toBeCloseTo(80);
    expect(off.a.x).toBeCloseTo(10);
    expect(off.a.y).toBeCloseTo(0); // pie sobre la recta de referencia
    expect(Math.hypot(off.b.x - off.a.x, off.b.y - off.a.y)).toBeCloseTo(30);
    expect(dims[3].reason).toMatch(/línea 7/);
  });
  it('editar la cota escribe el literal y conserva el signo', () => {
    const r = exec(CODE);
    const code = applyEdits(r.code, constraintDims(r)[0].edits(25));
    expect(code).toContain('angledLine(lineThrough(a, b), b, -25), 50)');
  });
  it('dentro de bucles no hay cotas', () => {
    const r = exec('const a = point(0, 0);\nfor (let i = 0; i < 3; i++) pointOn(circleAround(a, 10 + i), 0);');
    expect(constraintDims(r)).toEqual([]);
  });
});

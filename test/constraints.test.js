import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles, anchorEdits, handleEdits } from '../src/core/handles.js';
import { applyEdits, mergeInserts } from '../src/core/edits.js';
import { candidates, pickAt, availableConstraints, planConstraint, deleteConstraintEdits, constraintToolStep, pickLabel } from '../src/core/constraints.js';
import { constraintDims } from '../src/core/params.js';
import { constraintList, writeBackEdits, solvedLiterals } from '../src/core/sketch.js';

function exec(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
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
    expect(availableConstraints([e1], r)).toEqual(['horizontal', 'vertical', 'edgeLength']);
    expect(availableConstraints([e1, e2], r)).toEqual(['parallel', 'perpendicular', 'distanceLines', 'angle', 'equal']);
    expect(availableConstraints([pa, e2], r)).toEqual(['onLine', 'distanceLine', 'midpoint']);
    expect(availableConstraints([e2, pa], r)).toEqual(['onLine', 'distanceLine', 'midpoint']);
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
    // cada lado, desde el cruce (100, 0) hacia su segmento: la esquina que se ve, 135°
    expect(code).toContain('const d = point(150, 50);\nkeepAngle([c, d], [b, a], 135);');
    expect(at(r2, 'd')).toEqual({ x: 150, y: 50 });
    // cambiar el valor: el motor gira el lado
    const r3 = exec(code.replace(', 135);', ', 90);'));
    const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((n) => at(r3, n));
    const deg = ((Math.atan2(A.y - B.y, A.x - B.x) - Math.atan2(D.y - C.y, D.x - C.x)) * 180) / Math.PI;
    expect(close(((deg % 360) + 360) % 360, 90, 1e-2)).toBe(true);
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
    expect(constraintToolStep('coincident', [E, P])).toEqual({ kind: 'onLine' });
    expect(constraintToolStep('coincident', [P, C])).toEqual({ kind: 'onCircle' });
    // un lado ya vale (su longitud), pero también admite otro elemento
    const one = constraintToolStep('distance', [E]);
    expect(one.kind).toBe('edgeLength');
    expect(one.want.sort()).toEqual(['edge', 'point']);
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
    ({ code } = applyFirst(r, 'onLine', [pick(r, 0, 50), pick(r, 50, 0)]));
    expect(code).toContain('keepOnLine(c, [a, b]);');
    ({ code } = applyFirst(r, 'coincident', [pick(r, 0, 0), pick(r, 0, 50)]));
    expect(code).toContain('keepCoincident(a, c);');
    ({ code } = applyFirst(r, 'alignH', [pick(r, 100, 0), pick(r, 90, 70)]));
    expect(code).toContain('keepHorizontal(b, d);');
  });

  it('un punto calculado se restringe por su nombre: el motor mueve aquello de lo que sale', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(100, 0);\nconst m = midpoint(a, b);\nline(m, [70, 80]);');
    const { code } = applyFirst(r, 'vertical', [pick(r, 60, 40)]);
    expect(code).toMatch(/keepVertical\(\[m, p\d\]\);/);
    const r2 = exec(code);
    expect(r2.sketch.constraints.every((c) => c.ok)).toBe(true);
  });

  it('liberar quita las restricciones del punto; también se borra una sola', () => {
    const code = 'const a = point(0, 0, { fixed: true });\nconst b = point(100, 10);\nkeepHorizontal(a, b);\nkeepDistance(a, b, 80);\ncircle(b, 3);';
    const r = exec(code);
    const bx = at(r, 'b').x;
    const { code: c2 } = applyFirst(r, 'free', [pick(r, bx, 0)]);
    // b se queda donde lo tenían las restricciones (80, 0): se escribe antes de quitarlas
    expect(c2).toBe('const a = point(0, 0, { fixed: true });\nconst b = point(80, 0);\ncircle(b, 3);');
    expect(applyEdits(code, deleteConstraintEdits(r, r.sketch.constraints[1]))).toBe(code.replace('keepDistance(a, b, 80);\n', '').replace('point(100, 10)', 'point(80, 0)'));
    // sobre un código ya resuelto, solo se va la línea
    const solved = code.replace('point(100, 10)', 'point(80, 0)');
    const rs = exec(solved);
    expect(applyEdits(solved, deleteConstraintEdits(rs, rs.sketch.constraints[1]))).toBe(solved.replace('keepDistance(a, b, 80);\n', ''));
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
  const CODE = 'const a = point(0, 0);\nconst b = point(100, 0);\nconst d = pointOn(angledLine(lineThrough(a, b), b, -40), 50);\nconst c2 = pointOn(circle(a, 80, { construction: true }), 90);\nconst q = pointOn(offset(lineThrough(a, b), 30), 10);\nconst k = 2;\nconst z = pointOn(circle(b, k * 10, { construction: true }), 0);';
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
    const r = exec('const a = point(0, 0);\nfor (let i = 0; i < 3; i++) pointOn(circle(a, 10 + i, { construction: true }), 0);');
    expect(constraintDims(r)).toEqual([]);
  });
});

describe('restricciones nuevas y cotas de referencia', () => {
  const at = (r, name) => {
    const v = r.sketch.vars.find((x) => r.calls.get(x.id).__name === name);
    return { x: v.x, y: v.y };
  };

  it('tangente: lado y circunferencia, y dos circunferencias', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(200, 0);\nline(a, b);\nconst c = point(100, 50);\nconst k = circle(c, 30);');
    const { code, r2 } = applyFirst(r, 'tangent', [pick(r, 50, 0), pick(r, 130, 50)]);
    expect(code).toContain('keepTangent([a, b], k);');
    const A = at(r2, 'a');
    const B = at(r2, 'b');
    const C = at(r2, 'c');
    const d = Math.abs((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x)) / Math.hypot(B.x - A.x, B.y - A.y);
    expect(d).toBeCloseTo(30, 2);
    const r3 = exec('const c1 = point(0, 0);\nconst k1 = circle(c1, 40);\nconst c2 = point(100, 0);\nconst k2 = circle(c2, 20);');
    const { code: t2, r2: r4 } = applyFirst(r3, 'tangentCircles', [pick(r3, 40, 0), pick(r3, 120, 0)]);
    expect(t2).toContain('keepTangent(k1, k2);');
    const p = at(r4, 'c1');
    const q = at(r4, 'c2');
    expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeCloseTo(60, 2);
  });

  it('concéntricas, punto medio y simétricos', () => {
    const r = exec('const c1 = point(0, 0);\nconst k1 = circle(c1, 40);\nconst c2 = point(10, 5);\nconst k2 = circle(c2, 20);');
    const { code, r2 } = applyFirst(r, 'concentric', [pick(r, 40, 0), pick(r, 30, 5)]);
    expect(code).toContain('keepConcentric(k1, k2);');
    expect(at(r2, 'c1').x).toBeCloseTo(at(r2, 'c2').x, 3);
    const m = exec('const a = point(0, 0);\nconst b = point(100, 0);\nline(a, b);\nconst p = point(40, 30);');
    const { code: mc, r2: m2 } = applyFirst(m, 'midpoint', [pick(m, 40, 30), pick(m, 80, 0)]);
    expect(mc).toContain('keepMidpoint(p, [a, b]);');
    const [A, B, P] = ['a', 'b', 'p'].map((n) => at(m2, n));
    expect(P.x).toBeCloseTo((A.x + B.x) / 2, 3);
    expect(P.y).toBeCloseTo((A.y + B.y) / 2, 3);
    const s = exec('const a = point(100, 0);\nconst b = point(100, 200);\nline(a, b);\nconst p = point(40, 50);\nconst q = point(150, 60);');
    expect(constraintToolStep('symmetric', [pick(s, 40, 50), pick(s, 100, 100)])).toEqual({ want: ['point'] });
    const { code: sc, r2: s2 } = applyFirst(s, 'symmetric', [pick(s, 40, 50), pick(s, 100, 100), pick(s, 150, 60)]);
    expect(sc).toContain('keepSymmetric(p, q, [a, b]);');
    const [p2, q2] = [at(s2, 'p'), at(s2, 'q')];
    // el punto medio, sobre el eje; pq, perpendicular al eje
    const [ea, eb] = [at(s2, 'a'), at(s2, 'b')];
    const ux = eb.x - ea.x;
    const uy = eb.y - ea.y;
    const mx = (p2.x + q2.x) / 2;
    const my = (p2.y + q2.y) / 2;
    expect((ux * (my - ea.y) - uy * (mx - ea.x)) / Math.hypot(ux, uy)).toBeCloseTo(0, 2);
    expect((ux * (q2.x - p2.x) + uy * (q2.y - p2.y)) / Math.hypot(ux, uy)).toBeCloseTo(0, 2);
    expect(availableConstraints([pick(s, 40, 50), pick(s, 100, 100), pick(s, 150, 60)], s)).toEqual(['symmetric']);
  });

  it('una cota que sobra se escribe como cota de referencia y solo mide', () => {
    // el lado ya tiene longitud fija (los dos extremos fijos): la distancia sobra
    const r = exec('const a = point(0, 0, { fixed: true });\nconst b = point(100, 0, { fixed: true });\nline(a, b);');
    const { code, r2 } = applyFirst(r, 'distance', [pick(r, 0, 0), pick(r, 100, 0)]);
    expect(code).toContain('measureDistance(a, b);');
    const dims = constraintDims(r2);
    expect(dims[0]).toMatchObject({ value: 100, driven: true, editable: false, text: '(100)' });
    // con restricciones: horizontal + distancia + otra distancia igual sobra
    const t = exec('const a = point(0, 0, { fixed: true });\nconst b = point(100, 0);\nline(a, b);\nkeepHorizontal([a, b]);\nkeepDistance(a, b, 100);');
    const { code: c2, r2: t2 } = applyFirst(t, 'distance', [pick(t, 0, 0), pick(t, 100, 0)]);
    expect(c2).toContain('measureDistance(a, b);');
    expect(t2.sketch.constraints.every((c) => c.ok)).toBe(true);
    // sin restricciones de más: manda
    const f = exec('const a = point(0, 0);\nconst b = point(100, 0);\nline(a, b);');
    expect(applyFirst(f, 'distance', [pick(f, 0, 0), pick(f, 100, 0)]).code).toContain('keepDistance(a, b, 100);');
  });

  it('pasar una cota a referencia y al revés', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(120, 0);\nkeepDistance(a, b, 120);');
    const [c] = constraintList(r);
    expect(c.driven).toBe(false);
    const code = applyEdits(r.code, c.drivenEdit());
    expect(code).toContain('measureDistance(a, b);');
    const r2 = exec(code);
    const [d] = constraintList(r2);
    expect(d).toMatchObject({ driven: true, value: 120, valueEdit: null });
    expect(applyEdits(code, d.drivenEdit())).toContain('keepDistance(a, b, 120);');
  });
});

describe('geometría de las figuras (fase 1)', () => {
  const at = (r, name) => {
    const v = r.sketch.vars.find((x) => r.calls.get(x.id).__name === name);
    return { x: v.x, y: v.y };
  };

  it('las figuras devuelven sus puntos y sus lados', () => {
    const r = exec('const r = rect([10, 20], 100, 50);\nconsole.log(r.points.length, r.sides.length, r.points[2].x, r.points[2].y, r.sides[1].kind);\nconst e = ellipse([0, 0], 30, 20);\nconsole.log(e.points.length, e.sides.length, e.sides[0].kind);\nconst t = (begin([0, 0]), lineTo([10, 0]), end());\nconsole.log(t.points.length, t.sides.length, t.closed);');
    expect(r.error).toBeNull();
    expect(r.logs.map((l) => l.text)).toEqual(['4 4 110 70 "segment"', '4 4 "curve"', '2 1 false']);
  });

  it('se eligen todas las esquinas y todos los lados de un rect, no solo su tirador', () => {
    const r = exec('rect([0, 0], 100, 50);');
    const c = candidates(r);
    expect(c.points).toHaveLength(4);
    expect(c.edges).toHaveLength(4);
    expect(pick(r, 0, 0).p.src.type).toBe('literal'); // la esquina p: el [x, y] escrito
    expect(pick(r, 100, 50).p.src).toMatchObject({ type: 'geom', index: 2 });
    expect(pick(r, 100, 25)).toMatchObject({ type: 'edge' });
    expect(pick(r, 100, 25).e.side).toBe(1);
  });

  it('polígono regular y estrella: sus vértices, sus lados y el centro', () => {
    const r = exec('regularPolygon([100, 100], 6, 50);');
    const c = candidates(r);
    expect(c.points).toHaveLength(7);
    expect(c.edges).toHaveLength(6);
    expect(pick(r, 100, 100).p.src.type).toBe('literal'); // el centro
    expect(pick(r, 100, 50).p.src).toMatchObject({ type: 'geom', index: 0 });
  });

  it('la altura de un rect se acota desde el visor y manda (fase 2)', () => {
    const r = exec('rect([0, 0], 100, 50);');
    const { code, r2 } = applyFirst(r, 'distance', [pick(r, 100, 0), pick(r, 100, 50)]);
    expect(code).toBe('const r1 = rect([0, 0], 100, 50);\nkeepDistance(r1.points[1], r1.points[2], 50);');
    const [d] = constraintList(r2);
    expect(d).toMatchObject({ driven: false, value: 50, ok: true });
    expect(d.names).toBe('r1.points[1] · r1.points[2]');
    // una segunda cota del mismo alto ya sobra: se escribe de referencia
    const again = applyFirst(r2, 'distance', [pick(r2, 100, 0), pick(r2, 100, 50)]);
    expect(again.code).toContain('measureDistance(r1.points[1], r1.points[2]);');
  });

  it('si la figura no se puede mover, la cota es de referencia', () => {
    // medidas calculadas: el motor no las puede cambiar
    const r = exec('const w = 50 * 2;\nconst h = 25 * 2;\nrect([0, 0], w, h);');
    const { code } = applyFirst(r, 'distance', [pick(r, 100, 0), pick(r, 100, 50)]);
    expect(code).toContain('measureDistance(r1.points[1], r1.points[2]);');
  });

  it('una constante escrita con un número que solo es medida se puede restringir', () => {
    const r = exec('const w = 100;\nconst h = 50;\nrect([0, 0], w, h);');
    const { code } = applyFirst(r, 'distance', [pick(r, 100, 0), pick(r, 100, 50)]);
    expect(code).toContain('keepDistance(r1.points[1], r1.points[2], 50);');
  });

  it('un lado de un rect sirve de referencia para un punto libre', () => {
    const r = exec('const r = rect([0, 0], 100, 50);\nconst p = point(130, 20);');
    const { code, r2 } = applyFirst(r, 'onLine', [pick(r, 130, 20), pick(r, 100, 30)]);
    expect(code).toContain('keepOnLine(p, r.sides[1]);');
    expect(at(r2, 'p').x).toBeCloseTo(100, 3);
    expect(constraintList(r2)[0].ok).toBe(true);
  });

  it('los puntos de una figura se mueven con el punto libre del que sale', () => {
    const r = exec('const p = point(0, 0);\nrect(p, 100, 50);');
    const { code } = applyFirst(r, 'distance', [pick(r, 0, 0), pick(r, 100, 50)]);
    expect(code).toContain('keepDistance(p, r1.points[2], 112);');
    // prefiere mover el punto: la esquina llega al punto fijo y el rect no cambia de tamaño
    const w = exec('const p = point(0, 0);\nconst r = rect(p, 100, 50);\nconst a = point(200, 100, { fixed: true });\nkeepCoincident(r.points[2], a);');
    expect(w.error).toBeNull();
    expect(constraintList(w)[0].ok).toBe(true);
    const p = w.sketch.vars.find((v) => !v.fixed);
    expect([p.x, p.y].map((v) => Math.round(v * 1000) / 1000)).toEqual([100, 50]);
    expect(w.sketch.numbers.every((n) => n.x === n.x0)).toBe(true);
    // si mover el punto no sirve, cambian las medidas
    const m = exec('const p = point(0, 0);\nconst r = rect(p, 100, 50);\nkeepDistance(p, r.points[2], 200);');
    expect(constraintList(m)[0].ok).toBe(true);
    const [ancho, alto] = m.sketch.numbers.map((n) => n.x);
    expect(Math.hypot(ancho, alto)).toBeCloseTo(200, 3);
  });

  it('un lado curvo no vale como lado de una restricción', () => {
    const r = exec('const e = ellipse([0, 0], 30, 20);\nkeepHorizontal(e.sides[0]);');
    expect(r.error.message).toMatch(/tramo curvo/);
  });
});

describe('números de las figuras como incógnitas (fase 2)', () => {
  // los números que el motor ha cambiado: [escrito, resuelto]
  const nums = (r) => r.sketch.numbers.filter((n) => n.x !== n.x0).map((n) => [n.x0, Math.round(n.x * 1000) / 1000]);
  const at = (r, name) => r.sketch.vars.find((v) => r.calls.get(v.id)?.__name === name);

  it('acotar el alto de un rect cambia su alto', () => {
    const r = exec('const r = rect([0, 0], 100, 50);\nkeepDistance(r.points[1], r.points[2], 80);');
    expect(r.error).toBeNull();
    expect(constraintList(r)[0].ok).toBe(true);
    expect(nums(r)).toEqual([[50, 80]]);
    expect(pathPts(r)[0]).toEqual([[0, 0], [100, 0], [100, 80], [0, 80]]);
  });

  it('sigue el número a través de una función del usuario', () => {
    const r = exec('function tarjeta(p, alto) { return rect(p, 30, alto); }\nconst t = tarjeta([0, 0], 20);\nkeepDistance(t.points[1], t.points[2], 45);');
    expect(constraintList(r)[0].ok).toBe(true);
    expect(nums(r)).toEqual([[20, 45]]);
  });

  it('un número calculado no se cambia', () => {
    const r = exec('const h = 10;\nconst r = rect([0, 0], 30, h * 2);\nkeepDistance(r.points[1], r.points[2], 45);');
    expect(nums(r)).toEqual([]);
    expect(constraintList(r)[0].ok).toBe(false);
  });

  it('prefiere mover puntos: solo cambia la medida que hace falta', () => {
    const r = exec('const r = rect([0, 0], 100, 50);\nconst p = point(130, 20);\nkeepOnLine(p, r.sides[1]);\nkeepDistance(r.points[1], r.points[2], 80);');
    expect(constraintList(r).map((c) => c.ok)).toEqual([true, true]);
    expect(at(r, 'p').x).toBeCloseTo(100, 3);
    expect(nums(r)).toEqual([[50, 80]]); // el ancho no se toca
  });

  it('un número escrito una vez es uno solo, aunque se use en un bucle', () => {
    const r = exec('const rs = [];\nfor (let i = 0; i < 3; i++) rs.push(rect([i * 50, 0], 30, 20));\nkeepDistance(rs[0].points[1], rs[0].points[2], 40);');
    expect(constraintList(r)[0].ok).toBe(true);
    expect(nums(r)).toEqual([[20, 40]]);
    expect(pathPts(r).map((p) => p[2][1])).toEqual([40, 40, 40]);
  });
});

describe('los números resueltos se escriben en el código (fase 2)', () => {
  /** Escribe lo resuelto, vuelve a ejecutar y comprueba que ya no hay nada que escribir. */
  function writeBack(code) {
    const r = exec(code);
    const out = applyEdits(code, writeBackEdits(r));
    const r2 = exec(out);
    expect(r2.error).toBeNull();
    expect(writeBackEdits(r2)).toEqual([]);
    return { out, r2 };
  }

  it('el alto de un rect', () => {
    const { out, r2 } = writeBack('const r = rect([0, 0], 100, 50);\nkeepDistance(r.points[1], r.points[2], 80);');
    expect(out).toBe('const r = rect([0, 0], 100, 80);\nkeepDistance(r.points[1], r.points[2], 80);');
    expect(constraintList(r2)[0].ok).toBe(true);
  });

  it('en la llamada a la función del usuario', () => {
    const { out } = writeBack('function tarjeta(p, alto) { return rect(p, 30, alto); }\nconst t = tarjeta([0, 0], 20);\nkeepDistance(t.points[1], t.points[2], 45);');
    expect(out).toContain('const t = tarjeta([0, 0], 45);');
    expect(out).toContain('return rect(p, 30, alto);');
  });

  it('un número de un bucle se escribe una vez', () => {
    const { out } = writeBack('const rs = [];\nfor (let i = 0; i < 3; i++) rs.push(rect([i * 50, 0], 30, 20));\nkeepDistance(rs[0].points[1], rs[0].points[2], 40);');
    expect(out).toContain('rect([i * 50, 0], 30, 40)');
  });

  it('una medida calculada explica por qué no cambia', () => {
    const r = exec('const h = 10;\nconst r = rect([0, 0], 30, h * 2);\nkeepDistance(r.points[1], r.points[2], 45);');
    const [c] = constraintList(r);
    expect(c.ok).toBe(false);
    expect(c.reason).toBe('La medida «alto» de rect() (línea 2) se calcula: el motor solo puede cambiar números escritos. «Escribir el número» pone su valor (20) en lugar de la cuenta');
    expect(writeBackEdits(r)).toEqual([]);
  });

  it('«Escribir el número» cambia la cuenta por su valor y el motor ya la cumple', () => {
    const code = 'const p1 = point(0, 0);\nlet d = 2 * 16;\nconst r1 = rect(p1, d, 100);\nkeepDistance(p1, r1.points[1], 100);';
    const [c] = constraintList(exec(code));
    expect(c.ok).toBe(false);
    expect(c.fix.label).toBe('Escribir el número');
    const fixed = applyEdits(code, c.fix.edits());
    expect(fixed).toContain('const r1 = rect(p1, 32, 100);');
    expect(fixed).toContain('let d = 2 * 16;'); // la variable no se toca
    const r2 = exec(fixed);
    expect(constraintList(r2)[0].ok).toBe(true);
    expect(applyEdits(fixed, writeBackEdits(r2))).toContain('rect(p1, 100, 100)');
  });

  it('dos medidas calculadas: las dos a la vez', () => {
    const code = 'const k = 3;\nconst r = rect([0, 0], k * 10, k * 20);\nkeepDistance(r.points[0], r.points[2], 100);';
    const [c] = constraintList(exec(code));
    expect(c.fix.label).toBe('Escribir los números');
    expect(applyEdits(code, c.fix.edits())).toContain('rect([0, 0], 30, 60)');
  });

  it('en un bucle o en una función no hay arreglo: solo el motivo', () => {
    const loop = 'const p = point(0, 0);\nfor (let i = 1; i < 2; i++) {\n  const r = rect(p, i * 30, 50);\n  keepDistance(p, r.points[1], 100);\n}';
    const [c] = constraintList(exec(loop));
    expect(c.ok).toBe(false);
    expect(c.fix).toBeNull();
    expect(c.reason).toMatch(/«ancho» de rect\(\) \(línea 3\) se calcula: el motor solo puede cambiar números escritos$/);
    const fn = 'const p = point(0, 0);\nfunction caja(w) {\n  return rect(p, w * 2, 50);\n}\nconst r = caja(15);\nkeepDistance(p, r.points[1], 100);';
    expect(constraintList(exec(fn))[0].fix).toBeNull();
  });

  it('las medidas cuentan como grados de libertad', () => {
    const r = exec('const r = rect([0, 0], 100, 50);\nkeepDistance(r.points[1], r.points[2], 80);');
    expect(r.sketch.numbers.map((n) => [n.x0, n.dof])).toEqual([[100, 1], [50, 0]]);
    expect(r.sketch.total).toBe(1);
  });
});

describe('ediciones que caen en el mismo sitio', () => {
  it('dar nombre a la esquina escrita y a la figura a la vez', () => {
    // la esquina [100, 80] recibe nombre (const p1 = …) y el rect también (const r1 = …),
    // las dos al principio de la misma línea: el editor tiene que escribir lo mismo que applyEdits
    const r = exec('rect([100, 80], 300, 170);');
    const [plan] = planConstraint('distance', [pick(r, 100, 80), pick(r, 400, 80)], r);
    const merged = mergeInserts(plan.edits);
    const starts = merged.map((e) => e.start);
    expect(new Set(starts).size).toBe(starts.length);
    const want = 'const p1 = point(100, 80);\nconst r1 = rect(p1, 300, 170);\nkeepDistance(p1, r1.points[1], 300);';
    expect(applyEdits(r.code, plan.edits)).toBe(want);
    // aplicadas en el orden de la lista, una tras otra en su sitio (como hace el editor)
    let out = r.code;
    let shift = 0;
    for (const e of [...merged].sort((a, b) => a.start - b.start)) {
      out = out.slice(0, e.start + shift) + e.text + out.slice(e.end + shift);
      shift += e.text.length - (e.end - e.start);
    }
    expect(out).toBe(want);
    const r2 = exec(want);
    expect(constraintList(r2)[0].ok).toBe(true);
  });
});

describe('números que mandan las restricciones (marcas del editor)', () => {
  it('una medida que fija una restricción: valor calculado y qué restricción la fija', () => {
    const code = 'const p1 = point(132, 72);\nconst r1 = rect(p1, 300, 151);\nkeepDistance(p1, r1.points[1], 200);';
    const marks = solvedLiterals(exec(code));
    // el alto (151) queda libre: no se marca
    expect(marks).toEqual([{ start: code.indexOf('300'), end: code.indexOf('300') + 3, text: '200', value: 200, was: 300, changed: true, determined: true, why: 'Lo fija keepDistance() de la línea 3', shared: 0 }]);
  });

  it('una vez escrito sigue marcado, porque lo fija la restricción', () => {
    const code = 'const p1 = point(132, 72);\nconst r1 = rect(p1, 200, 151);\nkeepDistance(p1, r1.points[1], 200);';
    const r = exec(code);
    expect(solvedLiterals(r).map((m) => [m.was, m.text, m.changed, m.determined])).toEqual([[200, '200', false, true]]);
    expect(writeBackEdits(r)).toEqual([]);
  });

  it('las coordenadas de un punto, con varias restricciones', () => {
    const code = 'const a = point(0, 0, { fixed: true });\nconst b = point(50, 10);\nkeepDistance(a, b, 100);\nkeepHorizontal(a, b);';
    const marks = solvedLiterals(exec(code));
    expect(marks.map((m) => [m.was, m.value, m.changed, m.why])).toEqual([
      [50, 100, true, 'Lo fijan las restricciones de las líneas 3 y 4'],
      [10, 0, true, 'Lo fijan las restricciones de las líneas 3 y 4'],
    ]);
    // escrito lo calculado, siguen marcadas pero ya coinciden
    const after = solvedLiterals(exec(applyEdits(code, writeBackEdits(exec(code)))));
    expect(after.map((m) => [m.was, m.changed, m.determined])).toEqual([[100, false, true], [0, false, true]]);
  });

  it('un número que cambia sin quedar fijado también se marca', () => {
    // la diagonal cambia el ancho y el alto, pero les deja un grado de libertad
    const marks = solvedLiterals(exec('const r = rect([0, 0], 100, 50);\nkeepDistance(r.points[0], r.points[2], 200);'));
    expect(marks.map((m) => [m.was, m.changed, m.determined, m.why])).toEqual([
      [100, true, false, 'Lo cambia keepDistance() de la línea 2'],
      [50, true, false, 'Lo cambia keepDistance() de la línea 2'],
    ]);
  });

  it('un número libre no se marca', () => {
    const marks = solvedLiterals(exec('const r = rect([0, 0], 100, 50);\nkeepDistance(r.points[1], r.points[2], 50);'));
    expect(marks.map((m) => [m.was, m.changed, m.determined])).toEqual([[50, false, true]]); // el ancho (100) no
  });
});

describe('longitud de un lado (Distancia con un solo lado)', () => {
  it('un lado de un rect: sus dos esquinas', () => {
    const r = exec('rect([0, 0], 100, 50);');
    const { code, r2 } = applyFirst(r, 'edgeLength', [pick(r, 100, 25)]);
    expect(code).toBe('const r1 = rect([0, 0], 100, 50);\nkeepDistance(r1.points[1], r1.points[2], 50);');
    expect(constraintList(r2)[0]).toMatchObject({ driven: false, value: 50, ok: true });
    // otra vez el mismo lado: ya sobra, va de referencia
    const again = applyFirst(r2, 'edgeLength', [pick(r2, 100, 25)]);
    expect(again.code).toContain('measureDistance(r1.points[1], r1.points[2]);');
  });

  it('una línea entre dos puntos con nombre', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(30, 40);\nline(a, b);');
    const { code, r2 } = applyFirst(r, 'edgeLength', [pick(r, 15, 20)]);
    expect(code).toContain('keepDistance(a, b, 50);');
    expect(constraintList(r2)[0].ok).toBe(true);
  });
});

describe('la restricción se escribe donde está el cursor', () => {
  const code = 'const a = point(0, 0);\nconst b = point(100, 0);\ncircle([50, 150], 10);\n';
  it('en el cursor, si lo que usa ya está definido antes', () => {
    const r = exec(code);
    const [plan] = planConstraint('distance', [pick(r, 0, 0), pick(r, 100, 0)], r, { at: code.length });
    expect(applyEdits(r.code, plan.edits)).toBe('const a = point(0, 0);\nconst b = point(100, 0);\ncircle([50, 150], 10);\nkeepDistance(a, b, 100);\n');
    expect(plan.movedAfter).toBeNull();
    expect(plan.edits).toContain(plan.stmt);
  });
  it('con el cursor antes de lo que usa, detrás de su última definición (y lo dice)', () => {
    const r = exec(code);
    const [plan] = planConstraint('distance', [pick(r, 0, 0), pick(r, 100, 0)], r, { at: 0 });
    expect(applyEdits(r.code, plan.edits)).toBe('const a = point(0, 0);\nconst b = point(100, 0);\nkeepDistance(a, b, 100);\ncircle([50, 150], 10);\n');
    expect(plan.movedAfter).toBe(2);
  });
});

describe('números compartidos y radios (marcas del editor)', () => {
  it('un número que usan varias figuras lo dice: cambiarlo cambia todas', () => {
    const code = 'for (let i = 0; i < 3; i++) {\n  const r = rect([i * 200, 0], 100, 50);\n  if (i === 0) keepDistance(r.points[0], r.points[1], 150);\n}';
    const [m] = solvedLiterals(exec(code));
    expect([m.was, m.value, m.shared]).toEqual([100, 150, 3]);
    // con su propio número, no
    const solo = solvedLiterals(exec('const r = rect([0, 0], 100, 50);\nkeepDistance(r.points[0], r.points[1], 150);'));
    expect(solo[0].shared).toBe(0);
  });

  it('el radio que cambia una restricción se marca, con la restricción que lo manda', () => {
    const code = 'const c = point(100, 100, { fixed: true });\nconst p = point(160, 180, { fixed: true });\nkeepOnCircle(p, circle(c, 30));';
    const marks = solvedLiterals(exec(code));
    expect(marks.map((m) => [m.was, m.value, m.determined, m.why])).toEqual([[30, 100, true, 'Lo fija keepOnCircle() de la línea 3']]);
    expect(applyEdits(code, writeBackEdits(exec(code)))).toContain('circle(c, 100)');
  });
});

describe('cómo se llama lo elegido', () => {
  const label = (code, x, y) => {
    const r = exec(code);
    expect(r.error).toBeNull();
    return pickLabel(pick(r, x, y), r);
  };
  it('puntos: por su nombre, como punto de una figura o con sus números', () => {
    expect(label('const a = point(0, 0);\nconst b = point(100, 0);\nline(a, b);', 0, 0)).toBe('punto a');
    expect(label('const r = rect([0, 0], 100, 50);', 100, 50)).toBe('punto r.points[2]');
    expect(label('rect([0, 0], 100, 50);', 100, 50)).toBe('punto 3 de rect()'); // sin «punto punto»
    expect(label('polygon([[0, 0], [100, 0], [50, 80]]);', 100, 0)).toBe('punto [100, 0] (línea 1)');
  });
  it('lados: line(a, b), lado de una figura con nombre o sin él, y trazo', () => {
    expect(label('const a = point(0, 0);\nconst b = point(100, 0);\nline(a, b);', 50, 0)).toBe('line(a, b)');
    expect(label('const r = rect([0, 0], 100, 50);', 50, 0)).toBe('lado r.sides[0]');
    expect(label('polygon([[0, 0], [100, 0], [50, 80]]);', 50, 0)).toBe('lado 1 de polygon()');
    expect(label('begin([0, 0]);\nlineTo([100, 0]);\nend();', 50, 0)).toBe('lado del trazo');
  });
  it('circunferencias: por su nombre o por su centro', () => {
    const r = exec('const o = point(0, 0);\nconst k = circle(o, 50);\ncircle([200, 0], 30);');
    expect(candidates(r).circles.map((c) => pickLabel({ type: 'circle', c }, r))).toEqual(['circunferencia k', 'circunferencia de centro [200, 0] (línea 3)']);
  });
});

describe('fijar un punto que no se escribe con números', () => {
  const plan = (code, x, y) => {
    const r = exec(code);
    expect(r.error).toBeNull();
    return () => planConstraint('fixed', [pick(r, x, y)], r);
  };
  it('si depende de otros puntos, lo dice', () => {
    expect(plan('const a = point(0, 0);\nconst b = point(100, 0);\nconst c = pointOn(lineThrough(a, b), 50);\npolygon([a, c, [50, 80]]);', 50, 0)).toThrow(/c ya depende de otros puntos/);
  });
  it('si se calcula dentro de un bucle, también', () => {
    expect(plan('for (let i = 0; i < 1; i++) polygon([[0, 0], [100, 0], [50, 80]]);', 100, 0)).toThrow(/se calcula: no se puede fijar/);
  });
});

describe('cruces de las entradas de una booleana (fase 4b)', () => {
  const G = { guides: true };
  const pickG = (r, x, y) => pickAt(r, { x, y }, 6, G);
  const src = 'const p = point(0, 0);\nconst r1 = rect(p, 100, 60);\nconst c = point(100, 30);\nconst k1 = circle(c, 40);\nconst u1 = subtract(r1, k1);\nconst q = point(40, 120);\n';

  it('se eligen y se escriben intersectionPoint(lado, circunferencia, i)', () => {
    const r = exec(src);
    const xs = candidates(r, G).points.filter((p) => p.src.type === 'crossing');
    // el lado de arriba (y = 0) y el de abajo (y = 60) cortan la circunferencia dentro del rect
    expect(xs.map((p) => [Math.round(p.doc.x * 10) / 10, Math.round(p.doc.y * 10) / 10]).sort()).toEqual([
      [73.5, 0],
      [73.5, 60],
    ]);
    const x = pickG(r, 73.5, 0);
    expect(x.p.src.type).toBe('crossing');
    expect(pickLabel(x, r)).toBe('punto cruce de r1.sides[0] y k1');
    const { code, r2 } = applyFirst(r, 'distance', [x, pickG(r, 40, 120)]);
    expect(code).toContain('keepDistance(intersectionPoint(r1.sides[0], k1, 0), q, 125);');
    expect(constraintList(r2)[0].ok).toBe(true);
  });

  it('el índice es el del corte elegido (lado de abajo: el otro corte de la circunferencia)', () => {
    const r = exec(src);
    const x = pickG(r, 73.5, 60);
    const { code } = applyFirst(r, 'coincident', [x, pickG(r, 40, 120)]);
    // se mueve: el centro c o el rect, hasta que el corte toque q
    expect(code).toMatch(/keepCoincident\(intersectionPoint\(r1\.sides\[2\], k1, [01]\), q\);/);
    const run = exec(code);
    const [c] = constraintList(run);
    expect(c.ok).toBe(true);
  });

  it('lado con lado: un cruce por par, sin índice; no se fijan; sin booleana no hay', () => {
    const r = exec('const r1 = rect([0, 0], 100, 60);\nconst r2 = rect([50, 30], 100, 60);\nconst u = union(r1, r2);\nconst q = point(200, 30);\n');
    const xs = candidates(r, G).points.filter((p) => p.src.type === 'crossing');
    expect(xs.length).toBe(2);
    expect(availableConstraints([{ type: 'point', p: xs[0] }], r)).not.toContain('fixed');
    const x = pickG(r, 100, 30);
    const { code } = applyFirst(r, 'alignH', [x, pickG(r, 200, 30)]);
    expect(code).toContain('keepHorizontal(intersectionPoint(r1.sides[1], r2.sides[0]), q);');
    const sin = exec('const r1 = rect([0, 0], 100, 60);\nconst r2 = rect([50, 30], 100, 60);\n');
    expect(candidates(sin, G).points.some((p) => p.src.type === 'crossing')).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
import { execute } from './session.js';
import { constraintMarks, constraintList } from '../src/core/sketch.js';

// Marcas de las restricciones sin cota en el visor: dónde va cada icono (at) y
// hacia dónde se aparta (n), y lo que relaciona cada restricción (refs). Los
// puntos son fijos y las restricciones ya se cumplen: nada se mueve.
const FIX = (n, x, y) => `const ${n} = point(${x}, ${y}, { fixed: true });\n`;
const BASE = FIX('a', 0, 0) + FIX('b', 100, 0) + 'line(a, b);\n';

function marks(code) {
  const r = execute(code);
  expect(r.error).toBeNull();
  return { ...constraintMarks(r), list: constraintList(r) };
}
const near = (p, x, y) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};

describe('marcas de las restricciones', () => {
  it('horizontal entre dos puntos: en el centro, apartada por la normal', () => {
    const { marks: m } = marks(BASE + 'keepHorizontal(a, b);');
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ label: 'Horizontal', line: 4, bad: false });
    near(m[0].at, 50, 0);
    near(m[0].n, 0, -1);
  });

  it('con un lado: una marca en el centro de cada lado', () => {
    const { marks: m } = marks(BASE + FIX('c', 0, 50) + FIX('d', 100, 50) + 'keepParallel([a, b], [c, d]);');
    expect(m.map((x) => x.label)).toEqual(['Paralelas', 'Paralelas']);
    near(m[0].at, 50, 0);
    near(m[1].at, 50, 50);
  });

  it('punto medio: en el punto, apartada del lado', () => {
    const { marks: m } = marks(BASE + 'const m = point(50, 0);\nkeepMidpoint(m, [a, b]);');
    expect(m).toHaveLength(1);
    near(m[0].at, 50, 0);
    near(m[0].n, 0, -1);
  });

  it('concéntricas: en el centro, arriba a la derecha', () => {
    const { marks: m } = marks(FIX('o', 50, 50) + 'const k1 = circle(o, 20);\nconst k2 = circle(o, 40);\nkeepConcentric(k1, k2);');
    expect(m).toHaveLength(1);
    near(m[0].at, 50, 50);
    near(m[0].n, Math.SQRT1_2, -Math.SQRT1_2);
  });

  it('tangente a una recta: en el punto de contacto, hacia fuera', () => {
    const { marks: m } = marks(BASE + FIX('o', 50, 30) + 'const k = circle(o, 30);\nkeepTangent([a, b], k);');
    expect(m).toHaveLength(1);
    near(m[0].at, 50, 0);
    near(m[0].n, 0, -1);
  });

  it('tangentes dos circunferencias: en el punto de contacto, hacia la otra', () => {
    const { marks: m } = marks(FIX('o1', 200, 0) + FIX('o2', 280, 0) + 'const k1 = circle(o1, 30);\nconst k2 = circle(o2, 50);\nkeepTangent(k1, k2);');
    expect(m).toHaveLength(1);
    near(m[0].at, 230, 0);
    near(m[0].n, -1, 0);
  });

  it('simétricos: una en cada punto, por fuera del eje', () => {
    const { marks: m } = marks(BASE + FIX('p', 40, -20) + FIX('q', 40, 20) + 'keepSymmetric(p, q, [a, b]);');
    expect(m).toHaveLength(2);
    near(m[0].at, 40, -20);
    near(m[0].n, 0, -1);
    near(m[1].at, 40, 20);
    near(m[1].n, 0, 1);
  });

  it('un punto sobre una recta: junto al punto', () => {
    const { marks: m } = marks(BASE + 'const p = point(30, 0);\nkeepOnLine(p, [a, b]);');
    expect(m).toHaveLength(1);
    near(m[0].at, 30, 0);
    near(m[0].n, Math.SQRT1_2, -Math.SQRT1_2);
  });

  it('las cotas no llevan marca, pero sí lo que relacionan', () => {
    const { marks: m, refs, list } = marks(BASE + FIX('c', 0, 80) + 'keepDistance(a, b, 100);\nkeepAngle([a, b], [a, c], 90);');
    expect(m).toEqual([]);
    const [dist, ang] = list.map((c) => refs.get(c.key));
    expect(dist.pts.map((p) => [p.x, p.y])).toEqual([[0, 0], [100, 0]]);
    expect(ang.segs).toHaveLength(2);
  });

  it('una que no se cumple sale marcada (bad)', () => {
    const { marks: m } = marks(BASE + 'keepVertical(a, b);');
    expect(m[0].bad).toBe(true);
  });

  it('refs de una circunferencia: su centro y su radio', () => {
    const { refs, list } = marks(BASE + FIX('o', 50, 30) + 'const k = circle(o, 30);\nkeepTangent([a, b], k);');
    const g = refs.get(list[0].key);
    expect(g.segs).toHaveLength(1);
    expect(g.circles).toHaveLength(1);
    near(g.circles[0].c, 50, 30);
    expect(Math.abs(g.circles[0].r)).toBeCloseTo(30);
  });
});

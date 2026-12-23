import { describe, it, expect } from 'vitest';
import { solveSketch, pointScalarKey, varsAfter } from '../src/core/solver.js';

const ref = (key) => ({ type: 'p', key });
const distance = (a, b, value) => ({ kind: 'distance', refs: [ref(a), ref(b)], value });
const horizontal = (a, b) => ({ kind: 'horizontal', refs: [ref(a), ref(b)] });

describe('motor: incógnitas numéricas', () => {
  it('un punto libre son dos incógnitas con nombre', () => {
    expect(pointScalarKey('7:0', 'x')).toBe('7:0.x');
    const sol = solveSketch(
      [
        { key: 'o', x: 0, y: 0, fixed: true },
        { key: 'a', x: 40, y: 0 },
      ],
      [distance('o', 'a', 100)],
    );
    expect(sol.positions.a[0]).toBeCloseTo(100, 6);
    expect(sol.positions.a[1]).toBeCloseTo(0, 6);
    expect(sol.values).toEqual({});
    expect(sol.dof.a).toBe(1);
  });

  it('mueve un número suelto del que depende un punto', () => {
    // la esquina de un rectángulo con el lado izquierdo fijo: x = 30 + (ancho − 30)
    const sol = solveSketch(
      [
        { key: 'o', x: 0, y: 0, fixed: true },
        { key: 'c', x: 30, y: 0, depends: { x: [['ancho', 1]] } },
      ],
      [distance('o', 'c', 100)],
      { scalars: [{ key: 'ancho', value: 30 }] },
    );
    expect(sol.ok).toEqual([true]);
    expect(sol.values.ancho).toBeCloseTo(100, 6);
    expect(sol.positions).toEqual({}); // el punto calculado no se escribe: se escribe el número
    expect(sol.scalarDof.ancho).toBe(0);
    expect(sol.dof.c).toBe(0);
    expect(sol.total).toBe(0);
  });

  it('cuenta el grado de libertad que les queda a los números', () => {
    // la esquina depende del ancho (x) y del alto (y); una distancia deja uno libre
    const sol = solveSketch(
      [
        { key: 'o', x: 0, y: 0, fixed: true },
        { key: 'c', x: 30, y: 20, depends: { x: [['ancho', 1]], y: [['alto', 1]] } },
      ],
      [distance('o', 'c', 50)],
      { scalars: [{ key: 'ancho', value: 30 }, { key: 'alto', value: 20 }] },
    );
    expect(sol.ok).toEqual([true]);
    expect(Math.hypot(sol.values.ancho, sol.values.alto)).toBeCloseTo(50, 5);
    expect(sol.scalarDof).toEqual({ ancho: 1, alto: 1 });
    expect(sol.dof.c).toBe(1);
    expect(sol.total).toBe(1);
  });

  it('un número suelto que no usa nadie sigue libre', () => {
    const sol = solveSketch(
      [
        { key: 'o', x: 0, y: 0, fixed: true },
        { key: 'a', x: 40, y: 0 },
      ],
      [distance('o', 'a', 100)],
      { scalars: [{ key: 'radio', value: 5 }] },
    );
    expect(sol.values).toEqual({});
    expect(sol.scalarDof.radio).toBe(1);
    expect(sol.total).toBe(2); // el giro de a y el radio
  });

  it('un número fijo no se mueve', () => {
    const sol = solveSketch(
      [
        { key: 'o', x: 0, y: 0, fixed: true },
        { key: 'c', x: 30, y: 0, depends: { x: [['ancho', 1]] } },
      ],
      [distance('o', 'c', 100)],
      { scalars: [{ key: 'ancho', value: 30, fixed: true }] },
    );
    expect(sol.ok).toEqual([false]);
    expect(sol.values).toEqual({});
    expect(sol.scalarDof.ancho).toBe(0);
  });

  it('un punto puede depender de las coordenadas de un punto libre', () => {
    // g está 20 a la derecha de a (como un punto que calcula una figura)
    const sol = solveSketch(
      [
        { key: 'o', x: 0, y: 0, fixed: true },
        { key: 'a', x: 10, y: 30 },
        { key: 'g', x: 30, y: 30, depends: { x: [[pointScalarKey('a', 'x'), 1]], y: [[pointScalarKey('a', 'y'), 1]] } },
      ],
      [horizontal('o', 'g'), distance('o', 'g', 50)],
    );
    expect(sol.ok).toEqual([true, true]);
    const [ax, ay] = sol.positions.a;
    expect(ay).toBeCloseTo(0, 6);
    expect(Math.abs(ax + 20)).toBeCloseTo(50, 5);
    expect(sol.dof.a).toBe(0);
  });

  it('el punto arrastrado también pesa en sus incógnitas', () => {
    // dos puntos libres a una distancia: se mueve sobre todo el que no se arrastra
    const vars = [
      { key: 'a', x: 0, y: 0 },
      { key: 'b', x: 50, y: 0 },
    ];
    const sol = solveSketch(vars, [distance('a', 'b', 100)], { pin: ['a'] });
    expect(sol.ok).toEqual([true]);
    expect(Math.abs(sol.positions.a[0])).toBeLessThan(1);
    expect(sol.positions.b[0]).toBeGreaterThan(99);
  });
});

describe('motor: grados de libertad', () => {
  // o fijo; a y b libres; a a 100 de o y en su horizontal; b suelto
  const vars = () => [
    { key: 'o', x: 0, y: 0, fixed: true },
    { key: 'a', x: 100, y: 0 },
    { key: 'b', x: 50, y: 50 },
  ];
  const eqs = [distance('o', 'a', 100), horizontal('o', 'a')];

  it('dan lo mismo con menos ecuaciones que incógnitas que con más (JJᵀ o JᵀJ)', () => {
    const few = solveSketch(vars(), eqs); // 2 ecuaciones, 4 incógnitas
    const many = solveSketch(vars(), [...eqs, ...eqs, ...eqs]); // 6 ecuaciones (repetidas)
    expect(few.dof).toEqual({ o: 0, a: 0, b: 2 });
    expect(few.total).toBe(2);
    expect(many.dof).toEqual(few.dof);
    expect(many.total).toBe(few.total);
  });

  it('se cuentan con más de 240 incógnitas si hay pocas ecuaciones', () => {
    // una cadena en zigzag de 130 puntos: el primero fijo y cada uno a 50 del anterior
    const N = 130;
    const chain = Array.from({ length: N }, (_, i) => ({ key: `p${i}`, x: i * 40, y: (i % 2) * 30, fixed: i === 0 }));
    const links = chain.slice(1).map((v, i) => distance(`p${i}`, v.key, 50));
    const sol = solveSketch(chain, links); // 258 incógnitas, 129 ecuaciones
    expect(sol.ok.every(Boolean)).toBe(true);
    expect(sol.total).toBe(2 * (N - 1) - (N - 1));
    expect(sol.dof.p1).toBe(1); // gira alrededor de p0
    expect(sol.dof.p2).toBe(2);
  });

  it('con muchas incógnitas y muchas ecuaciones no se cuentan', () => {
    const N = 250;
    const chain = Array.from({ length: N }, (_, i) => ({ key: `p${i}`, x: i * 40, y: 0, fixed: i === 0 }));
    const links = chain.slice(1).map((v, i) => distance(`p${i}`, v.key, 40));
    const sol = solveSketch(chain, links); // 498 incógnitas, 249 ecuaciones
    expect(sol.total).toBeNull();
    expect(sol.dof.p1).toBeNull();
  });

  it('con dof: false resuelve igual y no los cuenta', () => {
    const start = [...vars(), { key: 'c', x: 40, y: 30 }];
    const cons = [...eqs, distance('a', 'c', 80)];
    const with_ = solveSketch(start, cons);
    const without = solveSketch(start, cons, { dof: false });
    expect(without.positions).toEqual(with_.positions);
    expect(without.ok).toEqual(with_.ok);
    expect(without.dof).toBeNull();
    expect(without.total).toBeNull();
  });
});

describe('motor: seguir desde lo resuelto', () => {
  // la esquina de un rectángulo: c = p + (ancho, 0), con ancho 30
  const vars = () => [
    { key: 'o', x: 0, y: 0, fixed: true },
    { key: 'p', x: 0, y: 0 },
    { key: 'c', x: 30, y: 0, depends: { x: [['p.x', 1], ['ancho', 1]], y: [['p.y', 1]] } },
  ];

  it('varsAfter mueve los puntos que dependen de los que se han movido', () => {
    const next = varsAfter(vars(), { p: [70, 5] });
    expect(next.find((v) => v.key === 'p')).toMatchObject({ x: 70, y: 5 });
    expect(next.find((v) => v.key === 'c')).toMatchObject({ x: 100, y: 5 });
    expect(next.find((v) => v.key === 'o')).toMatchObject({ x: 0, y: 0 });
  });

  it('resolver otra vez con las medidas parte de lo que consiguieron los puntos', () => {
    const cons = [distance('o', 'c', 100)];
    const scalars = [{ key: 'ancho', value: 30 }];
    const points = solveSketch(vars(), cons); // sin el ancho: mueve p
    expect(points.converged).toBe(true);
    const all = solveSketch(varsAfter(vars(), points.positions), cons, { scalars });
    // ya se cumple: no cambia nada (si c volviera a x = 30, movería p y el ancho)
    expect(all.positions.p[0]).toBeCloseTo(points.positions.p[0], 9);
    expect(all.positions.p[1]).toBeCloseTo(points.positions.p[1], 9);
    expect(all.values.ancho).toBeCloseTo(30, 9);
  });
});

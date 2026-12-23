import { describe, it, expect } from 'vitest';
import { signedDistance, lineEntity, circleEntity, curveCrossings, crossingPoints } from '../src/core/geom.js';

describe('geometría básica común', () => {
  it('distancia con signo de un punto a una recta', () => {
    // recta y = 0, de (0, 0) a (10, 0): un lado positivo, el otro negativo
    expect(signedDistance(0, 0, 10, 0, 3, 4)).toBe(4);
    expect(signedDistance(0, 0, 10, 0, 3, -4)).toBe(-4);
    // invertir la recta cambia el signo, no el valor
    expect(signedDistance(10, 0, 0, 0, 3, 4)).toBe(-4);
    // la recta sigue más allá del segmento
    expect(signedDistance(0, 0, 10, 0, 50, 2)).toBe(2);
    // recta oblicua: (0,0)-(1,1), punto (1,0) a √2/2
    expect(Math.abs(signedDistance(0, 0, 1, 1, 1, 0))).toBeCloseTo(Math.SQRT1_2, 12);
  });
  it('con los dos puntos de la recta iguales da 0, no NaN', () => {
    expect(signedDistance(5, 5, 5, 5, 9, 9)).toBe(0);
  });
});

describe('cruces (el cálculo común de la biblioteca, el imán y Restringir)', () => {
  const P = (x, y) => ({ x, y });
  const seg = (a, b, kind = 'segment') => lineEntity(P(...a), P(...b), kind);
  const circ = (c, r) => circleEntity(P(...c), r);
  const near = (q, x, y) => expect([q.x, q.y].map((v) => Math.round(v * 1e9) / 1e9)).toEqual([x, y]);

  it('dos rectas: un sitio, null si cae fuera del tramo o son paralelas', () => {
    near(curveCrossings(seg([0, 0], [10, 0]), seg([5, -5], [5, 5]))[0], 5, 0);
    expect(curveCrossings(seg([0, 0], [10, 0]), seg([20, -5], [20, 5]))).toEqual([null]);
    // la recta y la semirrecta siguen más allá
    near(curveCrossings(seg([0, 0], [10, 0], 'line'), seg([20, -5], [20, 5]))[0], 20, 0);
    near(curveCrossings(seg([0, 0], [10, 0], 'ray'), seg([20, -5], [20, 5]))[0], 20, 0);
    expect(curveCrossings(seg([0, 0], [10, 0], 'ray'), seg([-20, -5], [-20, 5]))).toEqual([null]);
    expect(curveCrossings(seg([0, 0], [10, 0], 'line'), seg([0, 5], [10, 5], 'line'))).toEqual([null]);
  });

  it('recta y circunferencia: el sitio va por el orden sobre la recta entera, en cualquier orden', () => {
    const l = seg([-100, 0], [100, 0]);
    const c = circ([0, 0], 50);
    const [p0, p1] = curveCrossings(l, c);
    near(p0, -50, 0);
    near(p1, 50, 0);
    expect(curveCrossings(c, l)).toEqual([p0, p1]);
    // un segmento que solo llega a uno deja el otro sitio vacío: el índice no salta
    const [q0, q1] = curveCrossings(seg([0, 0], [100, 0]), c);
    expect(q0).toBeNull();
    near(q1, 50, 0);
  });

  it('dos circunferencias: p0 a la izquierda de la línea de centros, p1 a la derecha', () => {
    const [p0, p1] = curveCrossings(circ([0, 0], 50), circ([60, 0], 50));
    near(p0, 30, 40);
    near(p1, 30, -40);
    // al revés, se cambian
    const [q0, q1] = curveCrossings(circ([60, 0], 50), circ([0, 0], 50));
    near(q0, 30, -40);
    near(q1, 30, 40);
    expect(curveCrossings(circ([0, 0], 10), circ([100, 0], 10))).toEqual([null, null]);
    expect(curveCrossings(circ([0, 0], 10), circ([0, 0], 10))).toEqual([null, null]);
  });

  it('tangentes: los dos sitios dan el mismo punto y la lista tiene uno', () => {
    const [p0, p1] = curveCrossings(circ([0, 0], 30), circ([60, 0], 30));
    expect(p0).toEqual(p1);
    expect(crossingPoints(circ([0, 0], 30), circ([60, 0], 30))).toHaveLength(1);
    expect(crossingPoints(seg([-100, 50], [100, 50]), circ([0, 0], 50))).toHaveLength(1);
    // un poco separadas por el redondeo (1e-10) siguen tocándose
    expect(crossingPoints(circ([0, 0], 30), circ([60 + 1e-10, 0], 30))).toHaveLength(1);
  });

  it('un lado de longitud cero no corta nada (antes daba NaN)', () => {
    expect(curveCrossings(seg([5, 5], [5, 5], 'line'), circ([0, 0], 50))).toEqual([null, null]);
    expect(curveCrossings(seg([5, 5], [5, 5]), seg([0, 0], [10, 10]))).toEqual([null]);
  });
});

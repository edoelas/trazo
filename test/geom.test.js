import { describe, it, expect } from 'vitest';
import { signedDistance } from '../src/core/geom.js';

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

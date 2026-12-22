import { describe, it, expect } from 'vitest';
import { execute } from './session.js';
import { regionsExpr, exprCode, exprCost, exprSignatures, regionAt, insideItem, MAX_REGION_SHAPES } from '../src/core/regions.js';

const NAMES = ['a', 'b', 'c', 'd', 'e', 'f'];
/** Código de la expresión para unas firmas escritas como letras: 'a' = solo dentro de a, 'ab' = de a y b. */
function code(n, regions) {
  const sigs = regions.map((r) => [...r].reduce((s, ch) => s | (1 << NAMES.indexOf(ch)), 0));
  const e = regionsExpr(n, sigs);
  return e && exprCode(e, NAMES);
}

describe('construir formas: de las regiones elegidas al código', () => {
  it('con dos figuras, las siete elecciones dan la orden de siempre', () => {
    expect(code(2, ['a'])).toBe('subtract(a, b)');
    expect(code(2, ['b'])).toBe('subtract(b, a)');
    expect(code(2, ['ab'])).toBe('intersection(a, b)');
    expect(code(2, ['a', 'ab'])).toBe('a');
    expect(code(2, ['b', 'ab'])).toBe('b');
    expect(code(2, ['a', 'b'])).toBe('exclude(a, b)');
    expect(code(2, ['a', 'b', 'ab'])).toBe('union(a, b)');
    expect(code(2, [])).toBeNull();
  });

  it('saca factor común: lo que se resta en todos y lo que se interseca en todos', () => {
    // a y b, sin nada de c
    expect(code(3, ['a', 'b', 'ab'])).toBe('subtract(union(a, b), c)');
    // lo de a que toca a b o a c
    expect(code(3, ['ab', 'ac', 'abc'])).toBe('intersection(a, union(b, c))');
    // las tres juntas, sin el centro común
    expect(code(3, ['a', 'b', 'c', 'ab', 'ac', 'bc'])).toBe('subtract(union(a, b, c), intersection(a, b, c))');
  });

  it('reconoce exclude, también de un grupo de las figuras', () => {
    expect(code(3, ['a', 'b', 'c', 'abc'])).toBe('exclude(a, b, c)');
    // exclude(a, b) y c da igual
    expect(code(3, ['a', 'b', 'ac', 'bc'])).toBe('exclude(a, b)');
  });

  it('a igual tamaño, empieza por la primera figura (de ella sale el estilo)', () => {
    expect(code(2, ['a', 'b', 'ab'])).toBe('union(a, b)');
    expect(code(3, ['a', 'ab', 'ac', 'abc', 'b', 'bc'])).toMatch(/^union\(a, b\)$|^subtract\(union\(a, b\)/);
  });

  it('cubre exactamente lo elegido: todas las elecciones con tres figuras', () => {
    const all = (1 << 7) - 1; // 7 firmas posibles (sin la de fuera de todas)
    for (let pick = 1; pick <= all; pick++) {
      const sigs = [1, 2, 3, 4, 5, 6, 7].filter((s, k) => pick & (1 << k));
      const e = regionsExpr(3, sigs);
      expect(exprSignatures(3, e)).toEqual(sigs);
      // nunca más larga que la unión de las regiones tal cual
      const flat = 1 + 5 * sigs.length; // union de los términos tal cual: subtract(intersection(…), …), como mucho 5 con tres figuras
      expect(exprCost(e)).toBeLessThanOrEqual(flat);
    }
  });

  it('cubre exactamente lo elegido: elecciones al azar con cuatro y cinco figuras', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (const [n, runs] of [[4, 30], [5, 10]]) {
      for (let k = 0; k < runs; k++) {
        const sigs = [];
        for (let s = 1; s < 1 << n; s++) if (rnd() < 0.4) sigs.push(s);
        if (!sigs.length) continue;
        expect(exprSignatures(n, regionsExpr(n, sigs))).toEqual(sigs);
      }
    }
  });

  it('con el máximo de figuras sigue siendo inmediato', () => {
    const n = MAX_REGION_SHAPES;
    const sigs = [];
    for (let s = 1; s < 1 << n; s++) if (s % 3 !== 0) sigs.push(s);
    const t = performance.now();
    const e = regionsExpr(n, sigs);
    expect(performance.now() - t).toBeLessThan(1000);
    expect(exprSignatures(n, e)).toEqual(sigs);
    expect(() => regionsExpr(n + 1, [1])).toThrow();
  });
});

describe('construir formas: en qué región cae un punto', () => {
  const shapes = (code) => {
    const r = execute(code);
    expect(r.error).toBeNull();
    return r.scene.items.filter((i) => i.kind === 'path' && !i.guide && !i.construction);
  };

  it('dentro y fuera, con curvas y transformaciones', () => {
    const [a, b] = shapes('rect([0, 0], 100, 60);\ntranslate(200, 0);\ncircle([0, 30], 40);');
    expect(insideItem(a, { x: 50, y: 30 })).toBe(true);
    expect(insideItem(a, { x: 150, y: 30 })).toBe(false);
    expect(insideItem(b, { x: 200, y: 30 })).toBe(true);
    expect(insideItem(b, { x: 200 + 38, y: 30 })).toBe(true); // casi en el borde de la curva
    expect(insideItem(b, { x: 200 + 30, y: 30 + 30 })).toBe(false); // fuera, en la «esquina»
  });

  it('la firma: un bit por figura, en el orden dado', () => {
    const [a, b] = shapes('rect([0, 0], 100, 60);\ncircle([100, 30], 40);');
    expect(regionAt([a, b], { x: 20, y: 30 })).toBe(0b01);
    expect(regionAt([a, b], { x: 130, y: 30 })).toBe(0b10);
    expect(regionAt([a, b], { x: 90, y: 30 })).toBe(0b11);
    expect(regionAt([a, b], { x: 300, y: 300 })).toBe(0);
    expect(regionAt([b, a], { x: 20, y: 30 })).toBe(0b10);
  });

  it('el agujero de una figura queda fuera de ella', () => {
    const r = execute('const a = rect([0, 0], 100, 100);\nconst b = rect([30, 30], 40, 40);\nsubtract(a, b);');
    const [piece] = r.scene.items.filter((i) => i.boolean);
    expect(insideItem(piece, { x: 10, y: 10 })).toBe(true);
    expect(insideItem(piece, { x: 50, y: 50 })).toBe(false);
  });
});

describe('construir formas: la expresión es la más corta posible', () => {
  /**
   * Coste mínimo de cada elección de regiones con n figuras, por fuerza bruta
   * (programación dinámica sobre las 2^(2^n − 1) funciones): figuras (1) y
   * union / intersection / exclude / subtract con cualquier número de argumentos
   * (la llamada, 1, o 2 si es exclude, más lo que cuestan). Es la cota que no
   * se puede mejorar.
   */
  function optimum(n) {
    const S = (1 << n) - 1; // firmas 1..S; una función es un conjunto de firmas (bit s-1)
    const F = 1 << S;
    const best = new Array(F).fill(Infinity);
    for (let i = 0; i < n; i++) {
      let f = 0;
      for (let s = 1; s <= S; s++) if (s & (1 << i)) f |= 1 << (s - 1);
      best[f] = 1;
    }
    for (let changed = true; changed; ) {
      changed = false;
      // listas de argumentos (sin la llamada): lo mejor para que su unión / intersección / paridad dé f
      const lists = (combine, unit) => {
        const L = best.slice();
        for (let again = true; again; ) {
          again = false;
          for (let a = 0; a < F; a++) {
            if (L[a] === Infinity) continue;
            for (let b = 0; b < F; b++) {
              if (best[b] === Infinity) continue;
              const f = combine(a, b);
              if (L[a] + best[b] < L[f]) {
                L[f] = L[a] + best[b];
                again = true;
              }
            }
          }
        }
        void unit;
        return L;
      };
      const U = lists((a, b) => a | b);
      const I = lists((a, b) => a & b);
      const X = lists((a, b) => a ^ b);
      const set = (f, c) => {
        if (c < best[f]) {
          best[f] = c;
          changed = true;
        }
      };
      for (let a = 0; a < F; a++) {
        if (best[a] === Infinity) continue;
        for (let b = 0; b < F; b++) {
          if (best[b] === Infinity) continue;
          // dos o más argumentos: la lista a (ya con uno o más) más b
          set(a | b, 1 + U[a] + best[b]);
          set(a & b, 1 + I[a] + best[b]);
          set(a ^ b, 2 + X[a] + best[b]);
          set(a & ~b, 1 + best[a] + U[b]); // subtract(a, …lo que da b)
        }
      }
    }
    return best;
  }

  it('con tres figuras, las 127 elecciones salen con el coste mínimo (exclude cuenta doble)', () => {
    const n = 3;
    const best = optimum(n);
    const worse = [];
    for (let f = 1; f < 1 << 7; f++) {
      const sigs = [1, 2, 3, 4, 5, 6, 7].filter((s) => f & (1 << (s - 1)));
      const e = regionsExpr(n, sigs);
      if (exprCost(e) > best[f]) worse.push(`${sigs.join(',')}: ${exprCode(e, NAMES)} (${exprCost(e)} > ${best[f]})`);
    }
    expect(worse).toEqual([]);
  });

  it('con dos figuras, también', () => {
    const best = optimum(2);
    for (let f = 1; f < 8; f++) {
      const sigs = [1, 2, 3].filter((s) => f & (1 << (s - 1)));
      expect(exprCost(regionsExpr(2, sigs))).toBe(best[f]);
    }
  });
});

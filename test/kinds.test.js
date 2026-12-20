// Fichas de restricción (src/core/kinds.js): un tipo nuevo tiene que estar
// completo en todos los sitios que lo usan. Si falta algo, estos tests dicen qué.
import { describe, it, expect } from 'vitest';
import { CONSTRAINT_KINDS, kindMeasure } from '../src/core/kinds.js';
import { CONSTRAINTS, CONSTRAINT_TOOLS } from '../src/core/constraints.js';
import { createRuntime } from '../src/core/runtime.js';
import { API_DTS } from '../src/api.d.js';
import { icon } from '../src/icons.js';

const kinds = Object.entries(CONSTRAINT_KINDS);
const api = createRuntime().api;

describe('fichas de restricción: cada tipo está completo', () => {
  it.each(kinds)('%s: ecuación, etiqueta, icono, función y declaración', (name, k) => {
    expect(typeof k.residual).toBe('function');
    expect(k.label).toBeTruthy();
    expect(() => icon(k.icon)).not.toThrow();
    for (const fn of [k.fn, k.measureFn].filter(Boolean)) {
      expect(typeof api[fn], `${fn}() en el runtime`).toBe('function');
      expect(API_DTS, `${fn}() declarada en api.d.js`).toContain(`declare function ${fn}(`);
    }
  });

  it.each(kinds)('%s: alguna forma de la interfaz la escribe', (name) => {
    expect(Object.values(CONSTRAINTS).some((f) => f.kind === name)).toBe(true);
  });

  it('las que tienen valor dicen en qué argumento va, cómo se miden y su cota de referencia', () => {
    for (const [name, k] of kinds) {
      const parts = [k.valueArg != null, !!k.measure, !!k.measureFn];
      expect(parts.every(Boolean) || !parts.some(Boolean), name).toBe(true);
    }
  });

  it('cada forma escribe un tipo que existe (salvo Fijo y Liberar, que son acciones)', () => {
    for (const [name, f] of Object.entries(CONSTRAINTS)) {
      if (f.action) expect(f.kind, name).toBeUndefined();
      else expect(CONSTRAINT_KINDS[f.kind], name).toBeTruthy();
    }
  });

  it('cada herramienta tiene ayuda y usa formas que existen, con lo que piden', () => {
    const used = new Set();
    for (const [name, t] of Object.entries(CONSTRAINT_TOOLS)) {
      expect(t.help, name).toBeTruthy();
      for (const [needs, form] of t.forms) {
        expect(CONSTRAINTS[form], `${name} → ${form}`).toBeTruthy();
        expect(CONSTRAINTS[form].needs, `${name} → ${form}`).toBe(needs);
        used.add(form);
      }
    }
    // y ninguna forma queda sin herramienta
    expect(Object.keys(CONSTRAINTS).filter((f) => !used.has(f))).toEqual([]);
  });
});

describe('medida de una cota', () => {
  const pos = { a: [0, 0], b: [3, 4], c: [10, 0], d: [10, 5], e: [20, 0] };
  const P = (k) => pos[k] ?? null;
  it('distancia entre puntos, de un punto a un lado y entre lados (desde el punto medio)', () => {
    expect(kindMeasure({ kind: 'distance', refs: [{ type: 'p', key: 'a' }, { type: 'p', key: 'b' }] }, P)).toBe(5);
    expect(kindMeasure({ kind: 'distance', refs: [{ type: 'p', key: 'b' }, { type: 'l', a: 'a', b: 'c' }] }, P)).toBe(4);
    expect(kindMeasure({ kind: 'distance', refs: [{ type: 'l', a: 'a', b: 'e' }, { type: 'l', a: 'b', b: 'd' }] }, P)).toBe(4.5);
  });
  it('ángulo del primer lado al segundo, en grados', () => {
    expect(kindMeasure({ kind: 'angle', refs: [{ type: 'l', a: 'a', b: 'c' }, { type: 'l', a: 'c', b: 'd' }] }, P)).toBe(90);
  });
  it('null si falta un punto o el tipo no mide nada', () => {
    expect(kindMeasure({ kind: 'distance', refs: [{ type: 'p', key: 'a' }, { type: 'p', key: 'z' }] }, P)).toBeNull();
    expect(kindMeasure({ kind: 'parallel', refs: [{ type: 'l', a: 'a', b: 'c' }, { type: 'l', a: 'b', b: 'd' }] }, P)).toBeNull();
  });
});

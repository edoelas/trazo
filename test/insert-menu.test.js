import { describe, it, expect } from 'vitest';
import { insertCode, visibleCenter } from '../src/ui/insert-menu.js';
import { INSERTS, DRAW_SLOTS } from '../src/ui/tools.js';

describe('menú Insertar', () => {
  it('centra el componente en lo que se ve, redondeado a 10', () => {
    expect(visibleCenter({ width: 400, height: 300 }, { s: 2, ox: 0, oy: 0 })).toEqual([100, 80]);
    expect(visibleCenter({ width: 0, height: 0 }, { s: 1, ox: 0, oy: 0 })).toEqual([200, 200]);
  });

  it('escribe el componente; en Construcción, como geometría de apoyo salvo textos y puntos', () => {
    expect(insertCode('circle', [100, 80], '', false)).toBe('circle([100, 80], 50);');
    expect(insertCode('circle', [100, 80], '', true)).toBe('circle([100, 80], 50, { construction: true });');
    expect(insertCode('text', [100, 80], '', true)).not.toMatch(/construction/);
    expect(insertCode('point', [1, 2], 'const p1 = 0;', true)).toBe('const p2 = point(1, 2);');
    expect(insertCode('nada', [0, 0], '', false)).toBeNull();
  });

  it('los ids del catálogo no se repiten', () => {
    const ids = [...INSERTS.map((i) => 'ins-' + i.id), ...DRAW_SLOTS.flatMap((s) => s.variants.map((v) => v.id))];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

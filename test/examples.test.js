import { describe, it, expect } from 'vitest';
import { EXAMPLES } from '../src/examples.js';
import { compile, userError } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';

describe('ejemplos', () => {
  for (const ex of EXAMPLES) {
    it(`«${ex.title}» se ejecuta sin errores`, () => {
      const ins = compile(ex.code);
      const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
      expect(userError(res.error, ins.lib)).toBeNull();
      expect(buildScene(res.trace, { lib: ins.lib.ids }).items.length).toBeGreaterThan(5);
    });
  }
});

import { API_DTS, STD_NAMES } from '../src/api.d.js';

describe('documentación de la biblioteca (JSDoc)', () => {
  it('genera declaraciones para el autocompletado', () => {
    expect(API_DTS).toContain('declare function circle(c: PointLike, r: number, estilo?: Style): void;');
    expect(API_DTS).toContain('declare function lerp(a: number | PointLike, b: number | PointLike, t: number): any;');
    expect(API_DTS).not.toContain('declare function _punto');
  });
  it('genera la referencia por módulos', () => {
    const formas = STD_NAMES.find(([t]) => t === 'Formas')[1];
    expect(formas).toContain('circle(c, r, [estilo])  — Círculo de centro c y radio r.  ⟡ c (punto) · r (radio)');
  });
});

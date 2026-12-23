import { describe, it, expect } from 'vitest';
import { EXAMPLES } from '../src/examples.js';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';

describe('ejemplos', () => {
  for (const ex of EXAMPLES) {
    it(`«${ex.title}» se ejecuta sin errores`, () => {
      const ins = compile(ex.code);
      const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(ex.code) });
      expect(userError(res.error, ins.lib)).toBeNull();
      expect(buildScene(res.trace, { lib: ins.lib.ids }).items.length).toBeGreaterThan(5);
      // sin avisos en la consola y, si es un boceto, con todas las restricciones cumplidas
      // (Texto enseña a propósito el aviso de un texto que no cabe)
      const warns = res.logs.filter((l) => l.level !== 'log').map((l) => l.text);
      expect(ex.id === 'texto' ? warns.filter((w) => !/no cabe/.test(w)) : warns).toEqual([]);
      if (res.sketch) {
        expect(res.sketch.unstable).toBe(false);
        expect(res.sketch.constraints.filter((c) => !c.ok).map((c) => c.kind)).toEqual([]);
      }
    });
  }

  it('van de menos a más: el primero es Primeros pasos y el último, el que lo junta todo', () => {
    expect(EXAMPLES[0].id).toBe('primeros');
    expect(EXAMPLES.at(-1).id).toBe('montanas');
    expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length);
  });

  it('cada parte importante de la API sale en algún ejemplo', () => {
    const all = EXAMPLES.map((e) => e.code).join('\n');
    const used = (name) => new RegExp(`\\b${name}\\(`).test(all);
    const must = ['size', 'background', 'options', 'fill', 'stroke', 'strokeWidth', 'dash', 'lineCap', 'lineJoin', 'push', 'pop', 'translate', 'rotate', 'scale',
      'begin', 'lineTo', 'curveTo', 'end', 'close', 'union', 'subtract', 'intersection', 'exclude', 'point', 'keepDistance', 'keepAngle', 'keepHorizontal',
      'keepVertical', 'keepPerpendicular', 'keepOnLine', 'keepOnCircle', 'keepEqual', 'keepMidpoint', 'keepSymmetric', 'measureDistance', 'textBox', 'text',
      'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'regularPolygon', 'star', 'roundRect', 'line', 'rgb', 'hsl', 'random', 'pick', 'lerp', 'polar',
      'parallel', 'perpendicular', 'intersectionPoint', 'midpoint', 'circleThrough', 'tangents'];
    expect(must.filter((n) => !used(n))).toEqual([]);
  });
});

import { API_DTS, REFERENCE, signature, coreGroups } from '../src/api.d.js';

describe('documentación de la biblioteca (JSDoc)', () => {
  it('genera declaraciones para el autocompletado', () => {
    expect(API_DTS).toContain('declare function circle(c: PointLike, r: number, estilo?: Style): void;');
    expect(API_DTS).toContain('declare function lerp(a: number | PointLike, b: number | PointLike, t: number): any;');
    expect(API_DTS).not.toContain('declare function _punto');
  });
  it('genera la referencia por módulos', () => {
    const formas = REFERENCE[1].groups.find((g) => g.title === 'Formas').entries;
    const circle = formas.find((e) => e.name === 'circle');
    expect(signature(circle)).toBe('circle(c, r, [estilo])');
    expect(circle.description).toBe('Círculo de centro c y radio r.');
    expect(circle.handles).toBe('c (punto) · r (radio)');
  });
  it('la referencia del núcleo sale de las declaraciones: no se olvida ninguna función', () => {
    const declared = [...API_DTS.matchAll(/^declare function (\w+)/gm)].map((m) => m[1]);
    const listed = REFERENCE.flatMap((p) => p.groups.flatMap((g) => g.entries.map((e) => e.name)));
    expect(declared.filter((n) => !listed.includes(n))).toEqual([]);
    const cons = REFERENCE[0].groups.find((g) => g.title === 'Restricciones');
    expect(cons.note).toMatch(/boceto/);
    expect(cons.entries.map(signature)).toContain('keepDistance(a, b, distancia, [opciones])');
    expect(REFERENCE.flatMap((p) => p.groups).every((g) => g.entries.length)).toBe(true);
  });
  it('lee grupos, notas, descripciones y ejemplos de las declaraciones', () => {
    const dts = '/** No es de ninguna. */\ninterface P {}\n// ## Uno\n// Nota\n// que sigue.\n/**\n * Hace algo.\n * @example f(1)\n */\ndeclare function f(a: number, b?: { x?: number, y: number }): void;';
    expect(coreGroups(dts)).toEqual([
      { title: 'Uno', note: 'Nota que sigue.', entries: [{ name: 'f', params: [{ name: 'a', optional: false }, { name: 'b', optional: true }], description: 'Hace algo.', examples: ['f(1)'], handles: '' }] },
    ]);
  });
});

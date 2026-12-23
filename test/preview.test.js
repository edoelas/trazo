import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { previewInfo, outsideCount } from '../src/core/preview.js';

function scene(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
  expect(userError(res.error, ins.lib)).toBeNull();
  return buildScene(res.trace, { lib: ins.lib.ids, margin: 20 });
}
const texts = (s, o = {}) => previewInfo(s, { name: 'Plano', scale: 2, margin: 20, ...o }).map((p) => p.text);

describe('previsualización: datos del dibujo exportado', () => {
  it('tamaño fijo: nombre, lienzo, píxeles del PNG y de dónde sale el tamaño', () => {
    expect(texts(scene('size(400, 250);\ncircle([100, 100], 50);'))).toEqual(['Plano', '400 × 250', 'PNG ×2: 800 × 500 px', 'tamaño fijo, de size()']);
  });

  it('avisa de los objetos que se salen del lienzo (también en parte)', () => {
    const s = scene('size(400, 250);\ncircle([380, 200], 50);\ncircle([100, 100], 20);\nrect([-10, 10], 30, 30);\nline([0, 0], [400, 0]);');
    expect(outsideCount(s)).toBe(2); // la línea justo en el borde no cuenta
    expect(previewInfo(s, { name: 'x', scale: 1, margin: 20 }).at(-1)).toEqual({ k: 'outside', text: '2 objetos se salen del lienzo', warn: true });
  });

  it('tamaño automático: el contenido (con su trazo) más el margen; nada queda fuera', () => {
    const s = scene('circle([100, 100], 50);');
    expect(texts(s, { scale: 1 })).toEqual(['Plano', '142 × 142', 'PNG ×1: 142 × 142 px', 'tamaño automático: el contenido + 20 de margen']);
    expect(outsideCount(s)).toBe(0);
  });

  it('sin dibujo: lo dice', () => {
    expect(previewInfo(null, { name: 'x', scale: 1, margin: 20 }).at(-1)).toMatchObject({ k: 'none', warn: true });
  });
});

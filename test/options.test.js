import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachPrintDims, PRINT_DIM_REF } from '../src/core/printdims.js';
import { applyEdits, EditNotPossible } from '../src/core/edits.js';
import { resolveOptions, unsetOptions, optionsEdits } from '../src/core/options.js';
import { previewInfo } from '../src/core/preview.js';

const SETTINGS = { margin: 20, dimScale: 100, scale: 2 };

function exec(code, margin = 20, factor = 1) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
  const error = userError(res.error, ins.lib);
  const scene = error ? null : buildScene(res.trace, { lib: ins.lib.ids, margin });
  const run = { ...ins, code, error, scene, trace: res.trace, hcalls: res.hcalls, sketch: res.sketch };
  if (scene) attachPrintDims(run, margin, factor);
  return run;
}

describe('options(): lo que cambia la imagen, escrito en el código', () => {
  it('el margen del código manda sobre el de Ajustes', () => {
    const r = exec('options({ margin: 0 });\nrect([100, 50], 200, 100, { stroke: null });', 40);
    expect(r.scene.options).toEqual({ margin: 0 });
    expect(r.scene.bounds).toEqual({ x: 100, y: 50, w: 200, h: 100 });
    // sin options(), el de Ajustes
    expect(exec('rect([100, 50], 200, 100, { stroke: null });', 40).scene.bounds.w).toBe(280);
  });

  it('dimScale del código manda sobre el factor de Ajustes', () => {
    const dim = 'const a = point(0, 0);\nconst b = point(400, 0);\nline(a, b);\nkeepDistance(a, b, 400, { print: true });';
    const k = exec(dim, 20, 3).scene.printDims[0].k;
    const kc = exec('options({ dimScale: 1.5 });\n' + dim, 20, 3).scene.printDims[0].k;
    expect(kc / k).toBeCloseTo(1.5 / 3);
    expect(kc).toBeCloseTo((401 / PRINT_DIM_REF) * 1.5, 2);
  });

  it('valida las opciones con mensajes claros', () => {
    expect(exec('options(2);').error.message).toMatch(/options\(\) espera un objeto/);
    expect(exec('options({ margen: 2 });').error.message).toMatch(/opción desconocida «margen»/);
    expect(exec('options({ margin: -1 });').error.message).toMatch(/margin no puede ser negativo/);
    expect(exec('options({ dimScale: 0 });').error.message).toMatch(/dimScale debe ser mayor que 0/);
    expect(exec('options({ pngScale: 40 });').error.message).toMatch(/pngScale no puede pasar de 16/);
  });

  it('varias llamadas se suman; la última manda', () => {
    const r = exec('options({ margin: 5, pngScale: 4 });\noptions({ margin: 8 });\ncircle([0, 0], 10);');
    expect(r.scene.options).toEqual({ margin: 8, pngScale: 4 });
  });

  it('resolveOptions dice de dónde sale cada valor', () => {
    const r = exec('options({ pngScale: 4 });\ncircle([0, 0], 10);');
    expect(resolveOptions(r.scene, SETTINGS)).toEqual({
      margin: { value: 20, from: 'settings' },
      dimScale: { value: 1, from: 'settings' },
      pngScale: { value: 4, from: 'code' },
    });
  });
});

describe('options(): solo cuenta lo que cambia la imagen', () => {
  const keys = (code) => unsetOptions(exec(code).scene, SETTINGS).map((o) => o.key);
  it('el margen, sin size(); las cotas, si hay imprimibles; la escala del PNG, siempre', () => {
    expect(keys('circle([0, 0], 10);')).toEqual(['margin', 'pngScale']);
    expect(keys('size(100, 100);\ncircle([0, 0], 10);')).toEqual(['pngScale']);
    expect(keys('const a = point(0, 0);\nconst b = point(50, 0);\nline(a, b);\nkeepDistance(a, b, 50, { print: true });')).toEqual(['margin', 'dimScale', 'pngScale']);
    expect(keys('options({ margin: 1, pngScale: 1 });\ncircle([0, 0], 10);')).toEqual([]);
  });
});

describe('options(): escribir en el código lo que sale de Ajustes', () => {
  const write = (code, values) => applyEdits(code, optionsEdits(exec(code).ast, code, values));

  it('sin options(), una llamada delante de la primera sentencia (los comentarios de arriba se quedan)', () => {
    const out = write('// Mi dibujo\ncircle([0, 0], 10);\n', { margin: 20, dimScale: 1, pngScale: 2 });
    expect(out).toBe('// Mi dibujo\noptions({ margin: 20, dimScale: 1, pngScale: 2 });\ncircle([0, 0], 10);\n');
    // y ya no falta nada
    expect(Object.values(resolveOptions(exec(out).scene, SETTINGS)).every((o) => o.from === 'code')).toBe(true);
  });

  it('con options(), se añade lo que falta a su objeto', () => {
    expect(write('options({ pngScale: 4 });\ncircle([0, 0], 10);', { margin: 12.5 })).toBe('options({ pngScale: 4, margin: 12.5 });\ncircle([0, 0], 10);');
    expect(write('options({});\ncircle([0, 0], 10);', { margin: 3 })).toBe('options({ margin: 3 });\ncircle([0, 0], 10);');
  });

  it('unas opciones calculadas no se tocan', () => {
    const code = 'const o = { margin: 2 };\noptions(o);\ncircle([0, 0], 10);';
    expect(() => optionsEdits(exec(code).ast, code, { pngScale: 2 })).toThrow(EditNotPossible);
  });
});

describe('options(): la previsualización avisa de lo que sale de Ajustes', () => {
  it('nombra las opciones que faltan', () => {
    const scene = exec('circle([0, 0], 10);').scene;
    const parts = previewInfo(scene, { name: 'd', scale: 2, margin: 20, fromSettings: ['margen', 'cotas'] });
    expect(parts.find((p) => p.k === 'settings')).toMatchObject({ warn: true, text: expect.stringMatching(/^margen, cotas: de Ajustes/) });
    expect(previewInfo(scene, { name: 'd', scale: 2, margin: 20 }).some((p) => p.k === 'settings')).toBe(false);
  });
});

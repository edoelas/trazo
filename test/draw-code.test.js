import { describe, it, expect } from 'vitest';
import { drawCode, shapePreview } from '../src/ui/draw-code.js';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';

function execute(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
  return { error: userError(res.error, ins.lib), items: res.error ? [] : buildScene(res.trace, { lib: ins.lib.ids }).items };
}

const P = (x, y, name) => ({ x, y, ...(name ? { name } : {}) });
const nameOf = (p) => p.name || null;

describe('drawCode: el código de lo dibujado con clics', () => {
  it('un punto toma el primer nombre libre', () => {
    expect(drawCode('point', [P(10, 20)], { code: 'const p1 = point(0, 0);' }).code).toBe('const p2 = point(10, 20);');
  });

  it('línea, varias líneas y polígono son trazos; con el imán usan la variable', () => {
    expect(drawCode('line', [P(0, 0), P(10, 5)]).code).toBe('begin([0, 0]);\nlineTo([10, 5]);\nend();');
    expect(drawCode('polygon', [P(0, 0, 'a'), P(10, 0), P(5, 8)], { nameOf }).code).toBe('begin(a);\nlineTo([10, 0]);\nlineTo([5, 8]);\nclose();');
  });

  it('en Construcción, puntos con nombre y segmentos (cerrados en el polígono)', () => {
    const r = drawCode('polygon', [P(0, 0, 'a'), P(10, 0), P(5, 8)], { construction: true, nameOf, code: 'const p1 = 0;' });
    expect(r.code.split('\n')).toEqual([
      'const p2 = point(10, 0);',
      'const p3 = point(5, 8);',
      'line(a, p2, { construction: true });',
      'line(p2, p3, { construction: true });',
      'line(p3, a, { construction: true });',
    ]);
    expect(drawCode('polyline', [P(0, 0), P(10, 0)], { construction: true }).code).not.toMatch(/line\(p2, p1/);
  });

  it('rectángulo: la esquina de arriba a la izquierda, sea cual sea el orden de los clics', () => {
    expect(drawCode('rect', [P(10, 10), P(50, 30)]).code).toBe('rect([10, 10], 40, 20);');
    expect(drawCode('rect', [P(50, 30, 'q'), P(10, 10, 'p')], { nameOf }).code).toBe('rect(p, 40, 20);');
    expect(drawCode('rect', [P(50, 10), P(10, 30)]).code).toBe('rect([10, 10], 40, 20);');
    expect(drawCode('roundRect', [P(0, 0), P(50, 30)]).code).toBe('roundRect([0, 0], 50, 30, 6);');
  });

  it('un círculo que acaba en un punto con nombre pasa por él', () => {
    expect(drawCode('circle', [P(0, 0), P(3, 4)]).code).toBe('circle([0, 0], 5);');
    expect(drawCode('circle', [P(0, 0, 'c'), P(3, 4, 'b')], { nameOf }).code).toBe('circle(c, distance(c, b));');
  });

  it('demasiado pequeño o tres puntos en línea: un aviso y nada de código', () => {
    expect(drawCode('rect', [P(0, 0), P(0.5, 20)])).toEqual({ error: expect.stringMatching(/demasiado pequeña/) });
    expect(drawCode('circle3', [P(0, 0), P(1, 1), P(2, 2)])).toEqual({ error: expect.stringMatching(/en línea/) });
    expect(drawCode('textBox', [P(0, 0), P(5, 50)]).error).toBeTruthy();
  });

  it('todas las herramientas escriben código que se ejecuta sin errores, también en Construcción', () => {
    const pts3 = [P(20, 20), P(80, 60), P(30, 90)];
    const kinds = ['point', 'line', 'polyline', 'polygon', 'rect', 'rectCenter', 'roundRect', 'circle', 'circleDiam', 'circle3', 'ellipse', 'regularPolygon', 'star', 'text', 'textBox'];
    for (const construction of [false, true]) {
      for (const k of kinds) {
        const r = drawCode(k, pts3, { construction });
        expect(r.code, k).toBeTruthy();
        const run = execute(r.code);
        expect(run.error, `${k}${construction ? ' (construcción)' : ''}: ${r.code}`).toBeNull();
        expect(run.items.length, k).toBeGreaterThan(0);
      }
    }
  });
});

describe('shapePreview: la forma mientras se dibuja', () => {
  it('sin el segundo punto no hay nada que enseñar', () => {
    expect(shapePreview('rect', [P(0, 0)])).toEqual([]);
  });
  it('rectángulo desde el centro y estrella', () => {
    expect(shapePreview('rectCenter', [P(10, 10), P(15, 12)])[0].poly).toEqual([P(5, 8), P(15, 8), P(15, 12), P(5, 12)]);
    expect(shapePreview('star', [P(0, 0), P(0, 10)])[0].poly).toHaveLength(10);
  });
});

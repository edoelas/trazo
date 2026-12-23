import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles, movablePoints, moveEdits } from '../src/core/handles.js';
import { applyEdits } from '../src/core/edits.js';

function exec(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code), pin: [] });
  const error = userError(res.error, ins.lib);
  const scene = res.trace ? attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls) : null;
  return { ...ins, code, trace: res.trace, error, scene, hcalls: res.hcalls, sketch: res.sketch };
}
const shape = (r, i = 0) => r.scene.items.filter((it) => !it.guide)[i];
const move = (code, dx, dy, i = 0) => {
  const r = exec(code);
  const it = shape(r, i);
  return applyEdits(code, moveEdits(it, movablePoints(it, r), { x: dx, y: dy }, r));
};

describe('mover la figura entera', () => {
  it('rect: la esquina, no el tamaño', () => {
    expect(move('rect([10, 20], 40, 30);', 5, -5)).toBe('rect([15, 15], 40, 30);');
  });
  it('circle: el centro', () => {
    expect(move('circle([100, 100], 30);', 10, 0)).toBe('circle([110, 100], 30);');
  });
  it('polígono: todos los vértices', () => {
    expect(move('polygon([[0, 0], [10, 0], [5, 8]]);', 1, 2)).toBe('polygon([[1, 2], [11, 2], [6, 10]]);');
  });
  it('trazo a mano con curva: vértices y controles', () => {
    expect(move('begin([0, 0]);\ncurveTo([10, -10], [20, -10], [30, 0]);\nend();', 2, 3)).toBe('begin([2, 3]);\ncurveTo([12, -7], [22, -7], [32, 3]);\nend();');
  });
  it('línea entre puntos con nombre: mueve los puntos', () => {
    expect(move('const a = point(0, 0);\nconst b = point(50, 0);\nline(a, b);', 10, 10)).toBe('const a = point(10, 10);\nconst b = point(60, 10);\nline(a, b);');
  });
  it('un punto repetido se cambia una vez', () => {
    expect(move('const a = point(0, 0);\nbegin(a);\nlineTo([10, 0]);\nlineTo(a);\nend();', 1, 1)).toBe('const a = point(1, 1);\nbegin(a);\nlineTo([11, 1]);\nlineTo(a);\nend();');
  });
  it('si un vértice se calcula, no se mueve nada y se dice por qué', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(50, 0);\npolygon([a, b, midpoint(a, [0, 50])]);');
    expect(() => movablePoints(shape(r), r)).toThrow(/No se puede mover entera/);
  });
});

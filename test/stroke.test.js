import { describe, it, expect } from 'vitest';
import { createRuntime } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { compile, userError } from '../src/core/program.js';
import { attachHandles } from '../src/core/handles.js';
import { buildScene, contentBounds } from '../src/core/scene.js';
import { setStyleAtOrigin, setStyleLocal, describeOrigin, applyEdits } from '../src/core/edits.js';

function exec(code) {
  const ins = compile(code);
  const rt = createRuntime({ fonts: FONTS });
  const res = rt.run(ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  const error = userError(res.error, ins.lib);
  const scene = res.trace ? attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls) : null;
  return { ...ins, code, trace: res.trace, error, scene, hcalls: res.hcalls };
}
const shapes = (r) => r.scene.items.filter((it) => !it.guide);

describe('estilo de línea', () => {
  it('valores por defecto: continua, redondeada y centrada', () => {
    const s = shapes(exec('rect([0, 0], 10, 10);'))[0].style;
    expect(s.dash).toBeNull();
    expect(s.lineCap).toBe('round');
    expect(s.lineJoin).toBe('round');
    expect(s.strokeAlign).toBe('center');
  });
  it('estado global y estilo propio', () => {
    const r = exec('dash([3, 2, 3]);\nlineJoin("bevel");\nrect([0, 0], 10, 10);\nrect([20, 0], 10, 10, { dash: null, lineCap: "square", strokeAlign: "inside" });\nstrokeAlign("outside");\ncircle([0, 0], 5);');
    expect(r.error).toBeNull();
    const [a, b, c] = shapes(r);
    expect(a.style.dash).toEqual([3, 2, 3]);
    expect(a.style.lineJoin).toBe('bevel');
    expect(b.style.dash).toBeNull();
    expect(b.style.lineCap).toBe('square');
    expect(b.style.strokeAlign).toBe('inside');
    expect(c.style.strokeAlign).toBe('outside');
    expect(a.from.dash.via).toBe('call');
    expect(b.from.dash.via).toBe('opts');
  });
  it('push/pop guardan la línea', () => {
    const r = exec('push();\ndash([1, 1]);\nrect([0, 0], 10, 10);\npop();\nrect([0, 0], 10, 10);');
    const [a, b] = shapes(r);
    expect(a.style.dash).toEqual([1, 1]);
    expect(b.style.dash).toBeNull();
  });
  it('dash vacío o null: continua', () => {
    expect(shapes(exec('dash([]);\nrect([0, 0], 10, 10);'))[0].style.dash).toBeNull();
  });
  it('errores claros', () => {
    expect(exec('dash([3, -1]);').error.message).toMatch(/dash\(\)\[1\]/);
    expect(exec('dash([0, 0]);').error.message).toMatch(/mayor que 0/);
    expect(exec('dash(3);').error.message).toMatch(/lista/);
    expect(exec('lineJoin("square");').error.message).toMatch(/'miter', 'round', 'bevel'/);
    expect(exec('rect([0, 0], 1, 1, { strokeAlign: "left" });').error.message).toMatch(/strokeAlign/);
  });
  it('la caja incluye la línea por fuera y no la de dentro', () => {
    const b = (code) => contentBounds(shapes(exec(code)));
    expect(b('strokeWidth(4);\nrect([0, 0], 10, 10);').x).toBeCloseTo(-2);
    expect(b('strokeWidth(4);\nstrokeAlign("outside");\nrect([0, 0], 10, 10);').x).toBeCloseTo(-4);
    expect(b('strokeWidth(4);\nstrokeAlign("inside");\nrect([0, 0], 10, 10);').x).toBeCloseTo(0);
    // una línea abierta no tiene dentro ni fuera
    expect(b('strokeWidth(4);\nstrokeAlign("inside");\nline([0, 0], [10, 0]);').x).toBeCloseTo(-2);
  });
  it('se escribe desde el visor: propio y en el origen', () => {
    const r = exec('dash([3, 2]);\nrect([0, 0], 10, 10);');
    const it = shapes(r)[0];
    expect(applyEdits(r.code, setStyleAtOrigin(it, 'dash', [4, 1, 1, 1], r))).toBe('dash([4, 1, 1, 1]);\nrect([0, 0], 10, 10);');
    expect(applyEdits(r.code, setStyleAtOrigin(it, 'dash', null, r))).toBe('dash(null);\nrect([0, 0], 10, 10);');
    expect(applyEdits(r.code, setStyleLocal(it, 'lineJoin', 'miter', r))).toBe('dash([3, 2]);\nrect([0, 0], 10, 10, { lineJoin: "miter" });');
    expect(applyEdits(r.code, setStyleLocal(it, 'dash', [1, 2], r))).toBe('dash([3, 2]);\nrect([0, 0], 10, 10, { dash: [1, 2] });');
    // sin llamada global: el origen no existe, solo el estilo propio
    expect(describeOrigin(it, 'strokeAlign', r).possible).toBe(false);
  });
  it('una lista calculada no se pisa en el origen', () => {
    const r = exec('const d = [3, 2];\ndash(d);\nrect([0, 0], 10, 10);');
    expect(describeOrigin(shapes(r)[0], 'dash', r).possible).toBe(false);
  });
  it('textBox acepta la línea', () => {
    const r = exec('textBox([0, 0], "Hola", { stroke: "red", dash: [2, 1], strokeAlign: "outside" });');
    expect(r.error).toBeNull();
    expect(shapes(r)[0].style.dash).toEqual([2, 1]);
  });
});

import { dashPattern } from '../src/render/canvas.js';
describe('dashPattern', () => {
  it('escala por el grosor', () => {
    expect(dashPattern([3, 2], 2)).toEqual([6, 4]);
    expect(dashPattern([0, 2], 3, 'round')).toEqual([0, 6]);
  });
  it('con extremo cortado, los puntos de longitud 0 se ven (cuadrados de un grosor)', () => {
    expect(dashPattern([0, 2], 2, 'butt')).toEqual([2, 2]);
    expect(dashPattern([6, 2, 0, 2], 1, 'butt')).toEqual([6, 2, 1, 1]);
    expect(dashPattern([0, 0.5], 1, 'butt')).toEqual([1, 0]);
    expect(dashPattern([0, 2, 3], 1, 'butt')).toEqual([1, 1, 3, 0, 2, 3]);
  });
});

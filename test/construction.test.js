import { describe, it, expect } from 'vitest';
import { compile, userError } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles } from '../src/core/handles.js';
import { buildTree } from '../src/core/tree.js';
import { snapTargets } from '../src/core/snap.js';
import { candidates } from '../src/core/constraints.js';
import { renderScene } from '../src/render/canvas.js';

function exec(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  const error = userError(res.error, ins.lib);
  const scene = res.error ? null : attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
  return { ...ins, code, trace: res.trace, error, scene, hcalls: res.hcalls, scopes: res.scopes, sketch: res.sketch };
}
const paths = (r) => r.scene.items.filter((i) => i.kind === 'path');
/** Lo que pinta renderScene: las llamadas a fill y stroke de un contexto falso. */
function painted(scene) {
  const calls = [];
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...a) => calls.push(k)), set: (t, k, v) => ((t[k] = v), true) });
  renderScene(ctx, scene);
  return calls.filter((k) => k === 'fill' || k === 'stroke').length;
}

describe('construcción: una propiedad del estilo de cualquier figura', () => {
  it('{ construction: true }: el trazo no se pinta, pero conserva su figura y su estilo', () => {
    const r = exec('const r = rect([0, 0], 100, 50, { construction: true, fill: "red" });\nconsole.log(r.points.length, r.sides.length);');
    expect(r.error).toBeNull();
    const [p] = paths(r);
    expect(p.construction).toBe(true);
    expect(p.style.fill).toBe('red'); // al volver a trazo recupera su aspecto
    expect(painted(r.scene)).toBe(0);
  });

  it('la orden global construction() vale para lo que viene después y se guarda con push()/pop()', () => {
    const r = exec('construction(true);\nrect([0, 0], 10, 10);\npush();\nconstruction(false);\nstar([50, 50], 5, 20, 10);\npop();\npolygon([[0, 0], [10, 0], [5, 8]]);\nconstruction(false);\ncircle([0, 0], 5);');
    expect(paths(r).map((p) => !!p.construction)).toEqual([true, false, true, false]);
  });

  it('no cuenta para el tamaño automático', () => {
    const a = exec('circle([100, 100], 20);');
    const b = exec('circle([100, 100], 20);\nrect([-300, -300], 900, 900, { construction: true });');
    expect(b.scene.bounds).toEqual(a.scene.bounds);
  });

  it('se restringe como cualquier figura', () => {
    const r = exec('const g = rect([0, 0], 100, 50, { construction: true });\nconst p = point(30, 80);\nkeepOnLine(p, g.sides[2]);');
    expect(r.error).toBeNull();
    expect(r.sketch.constraints[0].ok).toBe(true);
    expect(r.sketch.vars[0].y).toBeCloseTo(50, 4);
  });

  it('los textos no pueden ser de construcción: error claro; la orden global no los toca', () => {
    expect(exec('textBox([0, 0], "hola", { construction: true });').error.message).toMatch(/los textos no pueden ser de construcción/);
    const r = exec('construction(true);\ntextBox([0, 0], "hola");');
    expect(r.error).toBeNull();
    expect(r.scene.items.find((i) => i.kind === 'text').construction).toBeUndefined();
  });

  it('valores mal escritos: true o false', () => {
    expect(exec('construction(1);').error.message).toMatch(/construction\(\) debe ser true o false/);
    expect(exec('rect([0, 0], 10, 10, { construction: "sí" });').error.message).toMatch(/construction debe ser true o false/);
  });

  it('en el árbol sale con su etiqueta; el imán y las restricciones la usan solo si se ve', () => {
    const r = exec('rect([0, 0], 100, 50, { construction: true });');
    const leaf = buildTree(r).children[0];
    expect(leaf.tags).toEqual(['construcción']);
    expect(leaf.icon).toBe('construction');
    expect(snapTargets(r, { guides: false }).filter((t) => t.kind === 'vertex')).toHaveLength(0);
    expect(snapTargets({ ...r }, { guides: true }).filter((t) => t.kind === 'vertex').length).toBeGreaterThanOrEqual(4);
    expect(candidates({ ...r }, { guides: true }).edges.length).toBe(4);
  });
});

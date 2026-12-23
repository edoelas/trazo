import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles } from '../src/core/handles.js';
import { snapTargets, nearestTarget } from '../src/core/snap.js';

function exec(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code), pin: [] });
  const error = userError(res.error, ins.lib);
  const scene = res.trace ? attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls) : null;
  return { ...ins, code, trace: res.trace, error, scene, hcalls: res.hcalls, sketch: res.sketch };
}
const find = (ts, x, y) => ts.find((t) => Math.abs(t.x - x) < 1e-6 && Math.abs(t.y - y) < 1e-6);

describe('imán a la geometría', () => {
  it('vértices, puntos con nombre, centros, medios y cortes', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(100, 0);\nline(a, b);\nrect([20, -30], 40, 40);\ncircle([200, 0], 50);\n');
    expect(r.error).toBeNull();
    const ts = snapTargets(r);
    expect(find(ts, 0, 0)).toMatchObject({ kind: 'point', name: 'a' });
    expect(find(ts, 50, 0)).toMatchObject({ kind: 'midpoint' });
    expect(find(ts, 60, 10)).toMatchObject({ kind: 'vertex' }); // esquina del rect
    expect(find(ts, 200, 0)).toMatchObject({ kind: 'center' });
    expect(find(ts, 20, 0)).toMatchObject({ kind: 'intersection' }); // la línea corta el rect
    expect(find(ts, 150, 0)).toBeTruthy(); // cuadrante del círculo
    expect(find(ts, 0, 0).at).toBe(r.code.indexOf(';') + 1);
  });
  it('un punto dentro de una función no ofrece su nombre', () => {
    const r = exec('function f() {\n  const q = point(10, 10);\n  line(q, [50, 50]);\n}\nf();\n');
    expect(find(snapTargets(r), 10, 10).name).toBeUndefined();
  });
  it('corte de segmento con circunferencia', () => {
    const r = exec('circle([0, 0], 50);\nline([-100, 0], [100, 0]);\n');
    expect(find(snapTargets(r), 50, 0)).toBeTruthy();
    expect(find(snapTargets(r), -50, 0)).toBeTruthy();
  });
  it('encuentra los mismos cortes que intersectionPoints (el mismo cálculo)', () => {
    // dos circunferencias que se tocan, separadas 1e-10 por el redondeo:
    // intersectionPoints da el punto de contacto (geom.test.js); antes el
    // imán, con sus propias tolerancias, no lo ofrecía
    // (en diagonal: el contacto, (18, 24), no es un cuadrante de ninguna)
    const r = exec('const c1 = circle([0, 0], 30);\nconst c2 = circle([36, 48.0000000001], 30);\n');
    expect(r.error).toBeNull();
    const t = find(snapTargets(r), 18, 24);
    expect(t?.kind).toBe('intersection');
  });
  it('el más cercano, con preferencia por los vértices', () => {
    const ts = [
      { x: 0, y: 0, kind: 'midpoint' },
      { x: 1, y: 0, kind: 'vertex' },
    ];
    expect(nearestTarget(ts, { x: 0.4, y: 0 }, 5).kind).toBe('vertex');
    expect(nearestTarget(ts, { x: 50, y: 0 }, 5)).toBeNull();
  });
});
describe('punto medio con nombre', () => {
  it('entre dos puntos con nombre se escribe midpoint(a, b)', () => {
    const r = exec('const a = point(0, 0);\nconst b = point(100, 0);\nline(a, b);\n');
    expect(find(snapTargets(r), 50, 0)).toMatchObject({ kind: 'midpoint', name: 'midpoint(a, b)' });
  });
});

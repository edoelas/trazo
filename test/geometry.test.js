import { describe, it, expect } from 'vitest';
import { compile, userError } from '../src/core/program.js';
import { createRuntime } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles, itemHandles, handleEdits, handleTargets, HANDLE_SPECS, parseHandleSpecs } from '../src/core/handles.js';
import { applyEdits, EditNotPossible } from '../src/core/edits.js';
import { STD_DOCS, API_DTS } from '../src/api.d.js';

function exec(code) {
  const ins = compile(code);
  const rt = createRuntime({ fonts: FONTS });
  const res = rt.run(ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  const error = userError(res.error, ins.lib);
  const scene = attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
  return { ...ins, code, trace: res.trace, logs: res.logs, error, scene, hcalls: res.hcalls };
}

const near = (p, x, y) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};
const log = (code) => {
  const r = exec(code);
  expect(r.error).toBeNull();
  return r.logs.map((l) => JSON.parse(l.text.replace(/^point\((.*), (.*)\)$/, '{"x":$1,"y":$2}')));
};
const shapes = (r) => r.scene.items.filter((i) => i.kind === 'path');

describe('geometría: construcciones', () => {
  it('punto medio, proyección y simétrico', () => {
    const [m, p, s] = log(`
      const l = lineThrough([0, 0], [10, 0]);
      console.log(midpoint([0, 0], [10, 4]));
      console.log(project([3, 7], l));
      console.log(mirror([3, 7], l));`);
    near(m, 5, 2);
    near(p, 3, 0);
    near(s, 3, -7);
  });

  it('paralela y perpendicular pasan por el punto', () => {
    const r = exec(`
      const base = line([0, 0], [100, 50], { construction: true });
      const par = parallel(base, [0, 100]);
      const per = perpendicular(base, [100, 50]);
      console.log(intersectionPoint(par, per));`);
    expect(r.error).toBeNull();
    const q = JSON.parse(r.logs[0].text.replace(/^point\((.*), (.*)\)$/, '{"x":$1,"y":$2}'));
    // la perpendicular por (100,50) a una recta de pendiente 1/2 corta a la paralela por (0,100)
    // (100,50) + t(-50,100) = (0,100) + s(100,50)  ->  t = 0.8, (60, 130)
    near(q, 60, 130);
  });

  it('los segmentos solo se cortan dentro de su tramo; las rectas, siempre', () => {
    const [a, b] = log(`
      console.log(intersectionPoints(line([0, 0], [10, 0], { construction: true }), line([20, -5], [20, 5], { construction: true })).length);
      console.log(intersectionPoints(lineThrough([0, 0], [10, 0]), line([20, -5], [20, 5], { construction: true })).length);`);
    expect(a).toBe(0);
    expect(b).toBe(1);
  });

  it('recta y circunferencia, dos circunferencias, tangentes', () => {
    const r = exec(`
      const c = circle([0, 0], 10);
      const ps = intersectionPoints(lineThrough([-20, 0], [20, 0]), c);
      console.log(ps.length, ps[0].x, ps[1].x);
      const qs = intersectionPoints(c, circle([10, 0], 10));
      console.log(qs.length, qs[0].x);
      const ts = tangents(c, [20, 0]);
      console.log(ts.length, Math.hypot(ts[0].b.x, ts[0].b.y));`);
    expect(r.error).toBeNull();
    expect(r.logs[0].text).toBe('2 -10 10');
    expect(r.logs[1].text).toBe('2 5');
    const [n, d] = r.logs[2].text.split(' ').map(Number);
    expect(n).toBe(2);
    expect(d).toBeCloseTo(10, 6);
  });

  it('intersectionPoint(e1, e2, i): el corte i es siempre el mismo', () => {
    const r = exec(`
      const c = circle([0, 0], 10);
      const seg = line([-20, 0], [5, 0], { construction: true });
      console.log(JSON.stringify([intersectionPoint(seg, c, 0)?.x, intersectionPoint(seg, c, 1), intersectionPoint(seg, c)?.x]));
      const s2 = line([0, 0], [20, 0], { construction: true });
      console.log(JSON.stringify([intersectionPoint(s2, c, 0), intersectionPoint(s2, c, 1)?.x, intersectionPoint(s2, c)?.x]));
      const k2 = circle([30, 0], 5);
      console.log(JSON.stringify([intersectionPoint(c, k2, 0), intersectionPoint(c, k2, 1)]));`);
    expect(r.error).toBeNull();
    // el segmento de -20 a 5 solo pasa por el corte de la izquierda: el 1 (x = 10) no existe
    expect(r.logs[0].text).toBe('"[-10,null,-10]"');
    // de 0 a 20: el 0 (x = -10) cae fuera y da null; sin i, el primero que haya
    expect(r.logs[1].text).toBe('"[null,10,10]"');
    expect(r.logs[2].text).toBe('"[null,null]"');
    expect(exec('intersectionPoint(lineThrough([0, 0], [1, 0]), lineThrough([0, 0], [0, 1]), 1);').error.message).toMatch(/dos rectas solo se cortan en un punto/);
    expect(exec('intersectionPoint(lineThrough([0, 0], [1, 0]), circle([0, 0], 5), 2);').error.message).toMatch(/i es 0 o 1/);
  });

  it('circunferencia por tres puntos y mediatriz', () => {
    const r = exec(`
      const k = circleThrough([0, 0], [10, 0], [0, 10]);
      console.log(k.c.x, k.c.y, k.r);
      const m = bisector([0, 0], [10, 0]);
      console.log(m.a.x, m.a.y);`);
    expect(r.error).toBeNull();
    const [x, y, rad] = r.logs[0].text.split(' ').map(Number);
    expect(x).toBeCloseTo(5);
    expect(y).toBeCloseTo(5);
    expect(rad).toBeCloseTo(Math.SQRT2 * 5);
    expect(r.logs[1].text).toBe('5 0');
  });

  it('errores claros, situados en la línea del usuario', () => {
    const r = exec('const a = 1;\nparallel([0, 0], [1, 1]);');
    expect(r.error.message).toMatch(/parallel\(\): l debe ser un segmento/);
    expect(r.calls.get(r.error.loc).loc.start.line).toBe(2);
    expect(exec('circleThrough([0,0],[1,1],[2,2]);').error.message).toMatch(/alineados/);
  });

  it('la geometría de construcción no se pinta ni cuenta para el tamaño', () => {
    const r = exec('line([0, 0], [1000, 0], { construction: true });\nlineThrough([0, 0], [1, 1]);\ncircleThrough([0, -500], [500, 0], [0, 500], { construction: true });\ncircle([0, 0], 10);');
    const guides = r.scene.items.filter((i) => i.kind === 'guide');
    expect(guides.map((g) => g.shape)).toEqual(['line']);
    expect(guides.every((g) => g.guide)).toBe(true);
    expect(r.scene.items.filter((i) => i.construction).length).toBe(2);
    expect(r.scene.bounds.w).toBeLessThan(100);
  });

  it('las formas que dibujan devuelven su entidad', () => {
    const r = exec('const s = line([0, 0], [10, 0]);\nconst c = circle([5, 5], 3);\nconsole.log(s.kind, c.kind, c.r);');
    expect(r.logs[0].text).toBe('"segment" "circle" 3');
  });
});

describe('tiradores declarados', () => {
  it('se leen del JSDoc de la biblioteca', () => {
    expect(HANDLE_SPECS.circle.handles.map((h) => h.kind)).toEqual(['point', 'radius']);
    expect(HANDLE_SPECS.polygon.handles[0].kind).toBe('points');
    expect(HANDLE_SPECS.rect.handles[1]).toMatchObject({ kind: 'size', params: ['ancho', 'alto'] });
    expect(() => parseHandleSpecs('/**\n * @handle z\n */\nfunction f(a) {}')).toThrow(/parámetro desconocido/);
    expect(() => parseHandleSpecs('/**\n * @handle a spin a\n */\nfunction f(a) {}')).toThrow(/tipo desconocido/);
  });

  it('se registran solo las llamadas escritas por el usuario', () => {
    const r = exec('circle([100, 100], 40);\nfunction sol(c) { circle(c, 10); }\nsol([0, 0]);');
    // circle -> ellipse (dentro de la biblioteca) no se registra
    expect(r.hcalls.map((h) => h.fn)).toEqual(['circle', 'circle']);
    expect(shapes(r).every((s) => s.handleCall != null)).toBe(true);
  });

  it('una función del usuario con el mismo nombre no tiene tiradores', () => {
    const r = exec('function circle(c, r) { begin(c); lineTo([c[0] + r, c[1]]); end(); }\ncircle([0, 0], 10);');
    expect(r.hcalls).toHaveLength(0);
  });

  it('círculo: centro y radio', () => {
    const r = exec('const sol = point(100, 80);\ncircle(sol, 40);');
    const item = shapes(r)[0];
    const hs = itemHandles(item, r.scene);
    expect(hs.map((h) => [h.key, h.x, h.y, h.kind])).toEqual([
      ['h0', 100, 80, 'point'],
      ['h1', 140, 80, 'value'],
    ]);
    // el centro es point(): se edita su llamada
    let out = applyEdits(r.code, handleEdits(item, 'h0', { x: 120, y: 90 }, r));
    expect(out).toBe('const sol = point(120, 90);\ncircle(sol, 40);');
    // el radio: distancia del centro al tirador
    out = applyEdits(r.code, handleEdits(item, 'h1', { x: 100, y: 140 }, r));
    expect(out).toBe('const sol = point(100, 80);\ncircle(sol, 60);');
  });

  it('rectángulo: esquina y tamaño; elipse: radios por separado', () => {
    let r = exec('rect([10, 20], 100, 50);');
    let item = shapes(r)[0];
    expect(itemHandles(item, r.scene).map((h) => [h.x, h.y])).toEqual([[10, 20], [110, 70]]);
    expect(applyEdits(r.code, handleEdits(item, 'h1', { x: 60, y: 120 }, r))).toBe('rect([10, 20], 50, 100);');
    expect(applyEdits(r.code, handleEdits(item, 'h0', { x: 0, y: 0 }, r))).toBe('rect([0, 0], 100, 50);');
    r = exec('ellipse([0, 0], 30, 10);');
    item = shapes(r)[0];
    expect(itemHandles(item, r.scene).map((h) => [h.x, h.y])).toEqual([[0, 0], [30, 0], [0, 10]]);
    expect(applyEdits(r.code, handleEdits(item, 'h2', { x: 5, y: -25 }, r))).toBe('ellipse([0, 0], 30, 25);');
  });

  it('estrella: el radio interior usa el ángulo declarado', () => {
    const r = exec('star([0, 0], 4, 40, 20);');
    const hs = itemHandles(shapes(r)[0], r.scene);
    // -90 + 180/4 = -45°
    expect(hs[2].x).toBeCloseTo(20 * Math.cos(-Math.PI / 4));
    expect(hs[2].y).toBeCloseTo(20 * Math.sin(-Math.PI / 4));
  });

  it('polígono: cada [x, y] de la lista se arrastra', () => {
    const r = exec('const v = point(50, 0);\npolygon([[0, 0], v, [50, 50]]);');
    const item = shapes(r)[0];
    expect(itemHandles(item, r.scene).map((h) => h.key)).toEqual(['h0.0', 'h0.1', 'h0.2']);
    expect(applyEdits(r.code, handleEdits(item, 'h0.2', { x: 60, y: 70 }, r))).toBe('const v = point(50, 0);\npolygon([[0, 0], v, [60, 70]]);');
    expect(applyEdits(r.code, handleEdits(item, 'h0.1', { x: 55, y: 5 }, r))).toBe('const v = point(55, 5);\npolygon([[0, 0], v, [50, 50]]);');
  });

  it('a través de funciones del usuario: se edita el argumento de su llamada', () => {
    const r = exec('function sol(c, r) {\n  circle(c, r);\n}\nsol([10, 10], 5);');
    const item = shapes(r)[0];
    expect(applyEdits(r.code, handleEdits(item, 'h1', { x: 10, y: 30 }, r))).toBe('function sol(c, r) {\n  circle(c, r);\n}\nsol([10, 10], 20);');
  });

  it('valores calculados: el tirador no se puede arrastrar, con explicación', () => {
    const r = exec('const k = 2;\ncircle([0, 0], 10 * k);\ncircle(midpoint([0, 0], [10, 0]), 3);');
    const [a, b] = shapes(r);
    expect(() => handleTargets(a, 'h1', r)).toThrow(EditNotPossible);
    expect(() => handleTargets(a, 'h1', r)).toThrow(/r \(circle\) se calcula/);
    expect(() => handleTargets(b, 'h0', r)).toThrow(/midpoint\(\)/);
  });

  it('construcciones: la guía muestra los tiradores de su llamada', () => {
    const r = exec('const p = point(0, 100);\nconst g = parallel(line([0, 0], [10, 0], { construction: true }), p);');
    const par = r.scene.items.filter((i) => i.kind === 'guide')[0];
    const hs = itemHandles(par, r.scene);
    expect(hs.map((h) => [h.x, h.y, h.label])).toEqual([[0, 100, 'p']]);
    expect(applyEdits(r.code, handleEdits(par, 'h0', { x: 5, y: 90 }, r))).toBe('const p = point(5, 90);\nconst g = parallel(line([0, 0], [10, 0], { construction: true }), p);');
  });
});

describe('documentación', () => {
  it('la referencia y los tipos incluyen la geometría y los tiradores', () => {
    const geo = STD_DOCS.find((m) => m.id === 'geometria');
    expect(geo.functions.map((f) => f.name)).toEqual(
      expect.arrayContaining(['lineThrough', 'ray', 'circleThrough', 'midpoint', 'parallel', 'perpendicular', 'bisector', 'project', 'mirror', 'intersectionPoints', 'intersectionPoint', 'tangents']),
    );
    // el segmento y la circunferencia de apoyo son line() y circle() con { construction: true }
    expect(geo.functions.map((f) => f.name)).not.toContain('segment');
    expect(geo.functions.map((f) => f.name)).not.toContain('circleAround');
    // intersection es la booleana: los cortes son intersectionPoint(s)
    expect(geo.functions.map((f) => f.name)).not.toContain('intersect');
    expect(geo.functions.map((f) => f.name)).not.toContain('intersections');
    const circle = STD_DOCS.flatMap((m) => m.functions).find((f) => f.name === 'circle');
    expect(circle.handles).toBe('c (punto) · r (radio)');
    expect(circle.doc).not.toMatch(/@handle/);
    expect(API_DTS).toMatch(/interface Circle/);
    expect(API_DTS).toMatch(/declare function parallel\(l: LineLike, p: PointLike\): Line;/);
  });
});

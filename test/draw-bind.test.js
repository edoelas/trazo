// Dibujar pegado a la geometría: un clic en un punto que ya existe usa ese
// punto; uno sobre un lado o una circunferencia crea el punto con keepOnLine
// o keepOnCircle (como hace el visor: imán → drawCode → drawBinder).
import { describe, it, expect } from 'vitest';
import { execute } from './session.js';
import { drawCode } from '../src/ui/draw-code.js';
import { drawBinder } from '../src/core/constraints.js';
import { snapTargets, snapCurves, nearestTarget, drawSnap } from '../src/core/snap.js';
import { applyEdits, insertStatement } from '../src/core/edits.js';
import { constraintList } from '../src/core/sketch.js';

const RADIUS = 6;
/** Un clic en (x, y) con el imán, como lo da el visor al dibujar (alt: sin imán). */
function click(run, x, y, alt = false, guides = false) {
  const doc = { x, y };
  if (alt) return doc;
  return drawSnap(nearestTarget(snapTargets(run, { guides }), doc, RADIUS), snapCurves(run, { guides }), doc, RADIUS) || doc;
}
/** Lo que escribe la herramienta kind con esos clics, con el cursor en at (por defecto, al final). */
function draw(code, kind, clicks, { at = code.length, construction = false, guides = false } = {}) {
  const run = execute(code);
  const pts = clicks.map(([x, y, alt]) => click(run, x, y, alt, guides));
  const bind = drawBinder(run, at);
  const r = drawCode(kind, pts, { code, construction, nameOf: (p, o) => bind.point(p, o), name: bind.name });
  if (bind.empty) return { code: applyEdits(code, insertStatement(run.ast, code, at, r.code)), keeps: [] };
  return { code: applyEdits(code, bind.finish(r.code).edits), keeps: bind.keeps };
}

/** Primer punto del último trazo al ejecutar code (donde empieza lo dibujado). */
function start(code) {
  const run = execute(code);
  expect(run.error).toBeNull();
  const it = run.scene.items.filter((i) => i.kind === 'path').at(-1);
  const p = it.segs[0].p;
  return { x: Math.round(p.x * 1e6) / 1e6, y: Math.round(p.y * 1e6) / 1e6 };
}

describe('dibujar sobre la geometría', () => {
  it('una línea que empieza en la esquina de un rect usa r1.points[i] y le da nombre', () => {
    const { code } = draw('const p = point(0, 0);\nrect(p, 100, 50);\n', 'line', [
      [100, 0],
      [200, 80],
    ]);
    expect(code).toBe('const p = point(0, 0);\nconst r1 = rect(p, 100, 50);\nbegin(r1.points[1]);\nlineTo([200, 80]);\nend();\n');
    expect(execute(code).error).toBeNull();
  });

  it('un vértice escrito como [x, y] pasa a ser un point con nombre, compartido', () => {
    const { code } = draw('begin([0, 0]);\nlineTo([100, 0]);\nend();\n', 'line', [
      [100, 0],
      [100, 80],
    ]);
    expect(code).toContain('const p1 = point(100, 0);');
    expect(code).toContain('lineTo(p1);');
    expect(code).toContain('begin(p1);\nlineTo([100, 80]);');
  });

  it('un clic sobre un lado crea el punto y keepOnLine', () => {
    const { code, keeps } = draw('const p = point(0, 0);\nconst r = rect(p, 100, 50);\n', 'line', [
      [40, 52],
      [40, 120],
    ]);
    expect(keeps).toEqual(['keepOnLine(p1, r.sides[2]);']);
    expect(code).toBe('const p = point(0, 0);\nconst r = rect(p, 100, 50);\nconst p1 = point(40, 50);\nbegin(p1);\nlineTo([40, 120]);\nend();\nkeepOnLine(p1, r.sides[2]);\n');
    const run = execute(code);
    expect(run.error).toBeNull();
    expect(constraintList(run).every((c) => c.ok)).toBe(true);
  });

  it('sobre una circunferencia, keepOnCircle; la herramienta Punto también', () => {
    const { code } = draw('const c = point(100, 100);\nconst k = circle(c, 40);\n', 'point', [[129, 129]]);
    expect(code).toBe('const c = point(100, 100);\nconst k = circle(c, 40);\nconst p1 = point(128.3, 128.3);\nkeepOnCircle(p1, k);\n');
    expect(constraintList(execute(code))[0].ok).toBe(true);
    // en uno de los vértices del trazo de la circunferencia, también
    expect(draw('const c = point(100, 100);\nconst k = circle(c, 40);\n', 'point', [[141, 101]]).code).toContain('const p1 = point(140, 100);\nkeepOnCircle(p1, k);');
  });

  it('con Alt no se pega a nada: los números de siempre', () => {
    const { code, keeps } = draw('const p = point(0, 0);\nconst r = rect(p, 100, 50);\n', 'line', [
      [40, 52, true],
      [40, 120, true],
    ]);
    expect(keeps).toEqual([]);
    expect(code).toContain('begin([40, 52]);');
  });

  it('el punto con nombre se usa tal cual, sin restricción', () => {
    const { code, keeps } = draw('const a = point(10, 10);\n', 'line', [
      [11, 9],
      [80, 80],
    ]);
    expect(keeps).toEqual([]);
    expect(code).toBe('const a = point(10, 10);\nbegin(a);\nlineTo([80, 80]);\nend();\n');
  });

  it('con el cursor antes de lo que usa, va detrás', () => {
    const src = 'const p = point(0, 0);\n\nconst r = rect(p, 100, 50);\n';
    const { code } = draw(src, 'line', [
      [40, 52],
      [40, 120],
    ], { at: src.indexOf('\n\n') + 1 });
    expect(code.indexOf('keepOnLine')).toBeGreaterThan(code.indexOf('const r = rect'));
    expect(execute(code).error).toBeNull();
  });

  it('si el lado no se puede escribir (figura en un bucle), el clic queda en sus números', () => {
    const { code, keeps } = draw('for (let i = 0; i < 1; i++) rect([0, 0], 100, 50);\n', 'line', [
      [40, 52],
      [40, 120],
    ]);
    expect(keeps).toEqual([]);
    expect(code).toContain('begin([40, 50]);');
  });

  it('en un cruce de las entradas de una booleana, usa intersectionPoint', () => {
    const { code } = draw('const r1 = rect([0, 0], 100, 60);\nconst r2 = rect([50, 30], 100, 60);\nconst u = union(r1, r2);\n', 'line', [
      [101, 31],
      [200, 200],
    ], { guides: true });
    expect(code).toContain('begin(intersectionPoint(r1.sides[1], r2.sides[0]));\nlineTo([200, 200]);');
    expect(execute(code).error).toBeNull();
  });

  it('en el cruce de dos lados con nombre, usa intersectionPoint y sigue al cruce', () => {
    const { code } = draw('const a = line([0, 0], [100, 100]);\nconst b = line([0, 100], [100, 0]);\n', 'line', [
      [50, 51],
      [200, 200],
    ]);
    expect(code).toBe('const a = line([0, 0], [100, 100]);\nconst b = line([0, 100], [100, 0]);\nbegin(intersectionPoint(a, b));\nlineTo([200, 200]);\nend();\n');
    // si se mueve un lado, la línea empieza en el cruce nuevo
    expect(start(code.replace('[100, 0]', '[100, 50]'))).toEqual({ x: 66.666667, y: 66.666667 });
  });

  it('dos line() sin nombre lo reciben (const s1 = line(…))', () => {
    const { code } = draw('line([0, 0], [100, 100]);\nline([0, 100], [100, 0]);\n', 'line', [
      [50, 49],
      [200, 200],
    ]);
    expect(code).toContain('const s1 = line([0, 0], [100, 100]);\nconst s2 = line([0, 100], [100, 0]);\nbegin(intersectionPoint(s1, s2));');
    expect(start(code)).toEqual({ x: 50, y: 50 });
  });

  it('lado de una figura y circunferencia: el índice es el del corte elegido', () => {
    const base = 'const c = point(100, 30);\nconst r1 = rect([0, 0], 100, 60);\nconst k = circle(c, 20);\n';
    const { code } = draw(base, 'line', [
      [101, 50],
      [200, 200],
    ]);
    expect(code).toContain('begin(intersectionPoint(r1.sides[1], k, 1));');
    expect(start(code)).toEqual({ x: 100, y: 50 });
    // con un radio mayor, sigue siendo el corte de abajo
    expect(start(code.replace('circle(c, 20)', 'circle(c, 30)'))).toEqual({ x: 100, y: 60 });
    const { code: top } = draw(base, 'line', [
      [100, 10],
      [200, 200],
    ]);
    expect(top).toContain('begin(intersectionPoint(r1.sides[1], k, 0));');
  });

  it('un trazo a mano se escribe con lineThrough (intersectionPoint no admite [a, b])', () => {
    const { code } = draw('begin([0, 0]);\nlineTo([100, 100]);\nend();\nbegin([0, 100]);\nlineTo([100, 0]);\nend();\n', 'line', [
      [50, 50],
      [200, 200],
    ]);
    expect(code).toMatch(/begin\(intersectionPoint\(lineThrough\(p\d, p\d\), lineThrough\(p\d, p\d\)\)\);/);
    expect(start(code)).toEqual({ x: 50, y: 50 });
  });

  it('con Alt, en un cruce, escribe los números', () => {
    const { code } = draw('const a = line([0, 0], [100, 100]);\nconst b = line([0, 100], [100, 0]);\n', 'line', [
      [50, 50, true],
      [200, 200],
    ]);
    expect(code).toContain('begin([50, 50]);');
  });

  it('en Construcción, el punto del lado se reutiliza en los segmentos', () => {
    const { code } = draw('const p = point(0, 0);\nconst r = rect(p, 100, 50);\n', 'line', [
      [40, 52],
      [40, 120],
    ], { construction: true });
    expect(code).toContain('const p1 = point(40, 50);\nconst p2 = point(40, 120);\nline(p1, p2, { construction: true });\nkeepOnLine(p1, r.sides[2]);');
  });
});

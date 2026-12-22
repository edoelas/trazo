import { describe, it, expect } from 'vitest';
import { compile, userError } from '../src/core/program.js';
import { createRuntime } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles, handleEdits } from '../src/core/handles.js';
import { applyEdits } from '../src/core/edits.js';
import { geometryParams } from '../src/core/params.js';

function exec(code) {
  const ins = compile(code);
  const rt = createRuntime({ fonts: FONTS });
  const res = rt.run(ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  const error = userError(res.error, ins.lib);
  const scene = attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
  return { ...ins, code, trace: res.trace, error, scene, hcalls: res.hcalls };
}
const shapes = (r) => r.scene.items.filter((i) => i.kind !== 'background' && i.kind !== 'guide');
const row = (g, key) => [...g.rows, ...g.measures, ...g.info].find((r) => r.key === key);

describe('parámetros geométricos del panel', () => {
  it('reconoce el tipo de forma', () => {
    const r = exec(
      'line([0, 0], [10, 0]);\ncircle([50, 50], 10);\npolygon([[0, 0], [10, 0], [5, 9]]);\nbegin([0, 0]);\nlineTo([5, 5]);\nlineTo([9, 0]);\nend();\nbegin([0, 0]);\nlineTo([5, 5]);\nend();\nrect([0, 0], 4, 4);',
    );
    expect(shapes(r).map((it) => geometryParams(it, r).type)).toEqual(['line', 'circle', 'polygon', 'polyline', 'line', 'rect']);
  });

  it('línea: longitud y ángulo editables mueven b', () => {
    const r = exec('line([0, 0], [30, 40]);');
    const g = geometryParams(shapes(r)[0], r);
    expect(row(g, 'm.len').fields[0].v).toBe(50);
    expect(applyEdits(r.code, row(g, 'm.len').edits([100]))).toBe('line([0, 0], [60, 80]);');
    expect(applyEdits(r.code, row(g, 'm.ang').edits([0]))).toBe('line([0, 0], [50, 0]);');
  });

  it('línea con b calculado: medidas bloqueadas con motivo', () => {
    const r = exec('const a = point(0, 0);\nline(a, [a.x + 10, 0]);');
    const g = geometryParams(shapes(r).find((it) => it.kind === 'path'), r);
    expect(row(g, 'm.len').edits).toBeNull();
    expect(row(g, 'm.len').fields[0].reason).toMatch(/extremos/);
  });

  it('circunferencia: el diámetro escribe el radio; perímetro y área son calculados', () => {
    const r = exec('circle([50, 50], 10);');
    const g = geometryParams(shapes(r)[0], r);
    expect(applyEdits(r.code, row(g, 'm.diam').edits([30]))).toBe('circle([50, 50], 15);');
    expect(row(g, 'm.area').fields[0].editable).toBe(false);
  });

  it('argumentos sin tirador (lados) se editan como número entero', () => {
    const r = exec('regularPolygon([50, 50], 6, 20);');
    const g = geometryParams(shapes(r)[0], r);
    const lados = g.rows.find((x) => x.label === 'lados');
    expect(lados.fields[0]).toMatchObject({ v: 6, editable: true, step: 1, min: 3 });
    expect(applyEdits(r.code, lados.edits([8]))).toBe('regularPolygon([50, 50], 8, 20);');
  });

  it('polígono: vértices, perímetro y área', () => {
    const r = exec('polygon([[0, 0], [10, 0], [10, 10], [0, 10]]);');
    const g = geometryParams(shapes(r)[0], r);
    expect(g.rows.map((x) => x.label)).toEqual(['punto 1', 'punto 2', 'punto 3', 'punto 4']);
    expect(row(g, 'm.per').fields[0].v).toBe(40);
    expect(row(g, 'm.area').fields[0].v).toBe(100);
  });

  it('transformaciones: fila de solo lectura con la línea de cada una', () => {
    const r = exec('push();\ntranslate(10, 0);\nrotate(45);\nrect([0, 0], 4, 4);\npop();');
    const t = row(geometryParams(shapes(r)[0], r), 'transform');
    expect(t.transform.map((x) => x.text)).toEqual(['translate(10, 0)', 'rotate(45)']);
    expect(t.transform.map((x) => x.line)).toEqual([2, 3]);
  });
});

describe('roundRect', () => {
  it('es un rectángulo con tiradores de esquina, tamaño y radio', () => {
    const r = exec('roundRect([10, 20], 100, 50, 10);');
    expect(r.error).toBeFalsy();
    const it = shapes(r)[0];
    expect(it.closed).toBe(true);
    const g = geometryParams(it, r);
    expect(g.type).toBe('rect');
    expect(g.fn).toBe('roundRect');
    // 4 lados rectos y 4 curvas
    expect(it.segs.filter((s) => s.type === 'C').length).toBe(4);
    const b = it.segs.flatMap((s) => (s.p ? [s.p] : []));
    expect(Math.min(...b.map((p) => p.x))).toBeCloseTo(10);
    expect(Math.max(...b.map((p) => p.y))).toBeCloseTo(70);
  });

  it('arrastrar el tirador del radio cambia el número', () => {
    const r = exec('roundRect([10, 20], 100, 50, 10);');
    const it = shapes(r)[0];
    expect(applyEdits(r.code, handleEdits(it, 'h2', { x: 40, y: 20 }, r))).toBe('roundRect([10, 20], 100, 50, 30);');
  });

  it('radios distintos por esquina; 0 deja la esquina en punta', () => {
    const r = exec('roundRect([0, 0], 100, 50, [20, 0, 10, 0]);');
    expect(r.error).toBeFalsy();
    expect(shapes(r)[0].segs.filter((s) => s.type === 'C').length).toBe(2);
  });

  it('los radios que no caben se reducen a la vez', () => {
    const r = exec('roundRect([0, 0], 100, 40, 50);');
    const ys = shapes(r)[0].segs.flatMap((s) => (s.p ? [s.p.y] : []));
    expect(Math.max(...ys)).toBeCloseTo(40);
    expect(r.error).toBeFalsy();
  });

  it('avisa si el radio no es válido', () => {
    const r = exec('roundRect([0, 0], 100, 40, [1, 2]);');
    expect(String(r.error?.message || r.error)).toMatch(/roundRect\(\): radio/);
  });
});

describe('rectCenter', () => {
  it('dibuja el rectángulo centrado y su tirador de tamaño no mueve el centro', () => {
    const r = exec('rectCenter([100, 50], 80, 40);');
    expect(r.error).toBeNull();
    const it = shapes(r)[0];
    const xs = it.segs.filter((s) => s.p).map((s) => s.p.x);
    expect(Math.min(...xs)).toBeCloseTo(60);
    expect(Math.max(...xs)).toBeCloseTo(140);
    // el tirador del tamaño está en la esquina (centro + medio tamaño); al moverlo, el tamaño es el doble
    expect(applyEdits(r.code, handleEdits(it, 'h1', { x: 160, y: 80 }, r))).toBe('rectCenter([100, 50], 120, 60);');
  });
});

describe('un punto colocado con pointOn()', () => {
  const CODE = 'const a = point(0, 0);\nconst b = point(100, 0);\nconst c = pointOn(circle(a, 80, { construction: true }), 90);\npolygon([a, b, c]);\nconst k = 2;\nconst d = pointOn(offset(lineThrough(a, b), k * 15), 10);';
  const onItems = (r) => r.scene.items.filter((it) => it.handleCall != null && r.scene.hcalls[it.handleCall].fn === 'pointOn');

  it('sus valores llevan el nombre de lo que miden y se escriben en el código', () => {
    const r = exec(CODE);
    const g = geometryParams(onItems(r)[0], r);
    expect(g.rows.map((x) => [x.key, x.label])).toEqual([
      ['c.circle', 'distancia'],
      ['h0', 'ángulo'],
    ]);
    expect(g.rows[0].fields[0]).toMatchObject({ v: 80, editable: true, min: 0 });
    expect(applyEdits(CODE, g.rows[0].edits([120]))).toContain('pointOn(circle(a, 120, { construction: true }), 90)');
  });

  it('un valor calculado se ve, pero solo se cambia en el editor', () => {
    const r = exec(CODE);
    const g = geometryParams(onItems(r)[1], r);
    expect(g.rows.map((x) => x.label)).toEqual(['distancia', 'posición']);
    expect(g.rows[0].fields[0]).toMatchObject({ editable: false });
    expect(g.rows[0].fields[0].reason).toMatch(/línea 6/);
    expect(g.rows[0].edits).toBeNull();
  });

  it('como vértice de otra figura: no se mueve a mano y lleva debajo sus valores', () => {
    const r = exec(CODE);
    const poly = shapes(r).find((it) => it.kind === 'path' && r.scene.hcalls[it.handleCall]?.fn === 'polygon');
    const g = geometryParams(poly, r);
    const v3 = g.rows.find((x) => x.key === 'h0.2');
    expect(v3.fields.every((f) => !f.editable && /Punto deslizante: lo coloca pointOn\(\)/.test(f.reason))).toBe(true);
    expect(g.rows.map((x) => x.label).slice(3)).toEqual(['punto 3 · distancia', 'punto 3 · ángulo']);
  });
});

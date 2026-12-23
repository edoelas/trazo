// Botones de booleanas del visor: escriben const uN = op(a, b, …) con las
// figuras elegidas, dándoles nombre si no lo tienen.
import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles, booleanInputs, booleanMoveParts, movablePoints, moveEdits } from '../src/core/handles.js';
import { apply } from '../src/core/scene.js';
import { applyEdits } from '../src/core/edits.js';
import { booleanEdits, nameFigureEdits } from '../src/core/constraints.js';
import { regionsExpr, exprCode } from '../src/core/regions.js';

function exec(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
  const error = userError(res.error, ins.lib);
  const scene = res.error ? null : attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
  return { ...ins, code, trace: res.trace, error, scene, hcalls: res.hcalls };
}
const figs = (r) => r.scene.items.filter((i) => i.kind === 'path' && !i.boolean);
const pieces = (r) => r.scene.items.filter((i) => i.boolean);
const write = (op, items, r, at) => applyEdits(r.code, booleanEdits(op, items, r, at).edits);

describe('booleanas desde el visor', () => {
  it('con nombre: escribe la operación detrás de la última entrada', () => {
    const r = exec('const a = rect([0, 0], 100, 100);\nconst b = circle([100, 50], 30);\n');
    const code = write('subtract', figs(r), r);
    expect(code).toBe('const a = rect([0, 0], 100, 100);\nconst b = circle([100, 50], 30);\nconst u1 = subtract(a, b);\n');
    const r2 = exec(code);
    expect(r2.error).toBeNull();
    expect(pieces(r2)).toHaveLength(1);
    expect(figs(r2).every((i) => i.construction)).toBe(true);
  });

  it('el orden es el de la selección (en subtract importa)', () => {
    const r = exec('const a = rect([0, 0], 100, 100);\nconst b = circle([100, 50], 30);\n');
    const [a, b] = figs(r);
    expect(write('subtract', [b, a], r)).toContain('const u1 = subtract(b, a);');
    // sin nombre: se numeran en el orden del código, no en el de la selección
    const s = exec('rect([0, 0], 100, 100);\nrect([50, 50], 100, 100);\n');
    const [p, q] = figs(s);
    expect(write('subtract', [q, p], s)).toBe('const r1 = rect([0, 0], 100, 100);\nconst r2 = rect([50, 50], 100, 100);\nconst u1 = subtract(r2, r1);\n');
  });

  it('sin nombre: se lo da (const r1 = rect(…), const k1 = circle(…))', () => {
    const r = exec('rect([0, 0], 100, 100);\ncircle([100, 50], 30);\n');
    const code = write('union', figs(r), r);
    expect(code).toBe('const r1 = rect([0, 0], 100, 100);\nconst k1 = circle([100, 50], 30);\nconst u1 = union(r1, k1);\n');
    expect(exec(code).error).toBeNull();
  });

  it('en el cursor si desde ahí se ven las entradas', () => {
    const src = 'const a = rect([0, 0], 100, 100);\nconst b = rect([50, 50], 100, 100);\n\nfill("red");\n';
    const r = exec(src);
    const at = src.indexOf('fill');
    expect(write('intersection', figs(r), r, at)).toBe('const a = rect([0, 0], 100, 100);\nconst b = rect([50, 50], 100, 100);\n\nconst u1 = intersection(a, b);\nfill("red");\n');
    // con el cursor antes de b: detrás de b
    expect(write('intersection', figs(r), r, 0)).toContain('const b = rect([50, 50], 100, 100);\nconst u1 = intersection(a, b);');
  });

  it('una pieza de otra booleana se escribe u.pieces[i] si hay varias', () => {
    const r = exec('const u = subtract(rect([0, 0], 300, 60), rect([130, -10], 40, 80));\nconst c = circle([150, 30], 50);\n');
    const [p0] = pieces(r);
    const c = figs(r).find((i) => !i.construction);
    const code = write('union', [p0, c], r);
    expect(code).toContain('const u1 = union(u.pieces[0], c);');
    expect(exec(code).error).toBeNull();
  });

  it('una pieza única se escribe con el nombre de la booleana', () => {
    const r = exec('const u = subtract(rect([0, 0], 100, 100), circle([50, 50], 20));\nconst c = circle([100, 100], 30);\n');
    const items = [pieces(r)[0], figs(r).find((i) => !i.construction)];
    expect(write('exclude', items, r)).toContain('const u1 = exclude(u, c);');
  });

  it('errores: textos, líneas abiertas, una sola figura, dentro de un bucle', () => {
    const r = exec('const a = rect([0, 0], 100, 100);\nconst t = text([0, 200], "Hola");\nconst l = line([0, 0], [50, 50]);\n');
    const [a] = figs(r).filter((i) => i.closed);
    const txt = r.scene.items.find((i) => i.kind === 'text');
    const open = figs(r).find((i) => !i.closed);
    expect(() => booleanEdits('union', [a, txt], r)).toThrow(/textos no se combinan/);
    expect(() => booleanEdits('union', [a, open], r)).toThrow(/línea abierta/);
    expect(() => booleanEdits('union', [a], r)).toThrow(/al menos dos figuras/);
    expect(() => booleanEdits('union', [a, a], r)).toThrow(/al menos dos figuras/);
    const loop = exec('for (let i = 0; i < 2; i++) rect([i * 50, 0], 40, 40);\n');
    expect(() => booleanEdits('union', figs(loop), loop)).toThrow(/función o un bucle/);
  });
});

// Mover el resultado de una booleana: como hace el visor, se mueven lo mismo
// todas sus figuras de entrada (d en el documento, pasado a lo local de cada una)
function moveBoolean(r, item, d) {
  const all = [];
  for (const { item: inp, pts } of booleanMoveParts(item, r)) {
    const m = inp.matrix;
    const det = m[0] * m[3] - m[1] * m[2] || 1;
    const local = { x: (m[3] * d.x - m[2] * d.y) / det, y: (-m[1] * d.x + m[0] * d.y) / det };
    all.push(...moveEdits(inp, pts, local, r, 9)); // sin redondear: se comprueba la cuenta
  }
  const seen = new Set();
  return applyEdits(r.code, all.filter((e) => !seen.has(`${e.start}:${e.end}`) && seen.add(`${e.start}:${e.end}`)));
}
const docPts = (it) => it.anchors.map((a) => apply(it.matrix, a));
function expectShifted(before, after, d) {
  // el corte puede empezar por otro vértice: se comparan los puntos ordenados
  const key = (p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`;
  const a = docPts(before).map((p) => key({ x: p.x + d.x, y: p.y + d.y })).sort();
  const b = docPts(after).map(key).sort();
  expect(b).toEqual(a);
}

describe('mover el resultado de una booleana', () => {
  it('sus entradas son las figuras del código, también las de booleanas anidadas, sin repetir', () => {
    const r = exec('const a = rect([0, 0], 100, 100);\nconst b = circle([100, 50], 30);\nconst c = rect([20, 20], 10, 10);\nconst u = subtract(union(a, b), c);\n');
    expect(r.error).toBeNull();
    const [res] = pieces(r).filter((p) => !p.construction);
    expect(booleanInputs(res, r).map((i) => i.id).sort()).toEqual(figs(r).map((i) => i.id).sort());
    expect(booleanInputs(figs(r)[0], r)).toEqual([]);
  });

  it('mover todas las entradas desplaza el resultado lo mismo (anidadas, con translate y con un bucle)', () => {
    const cases = [
      'const a = rect([0, 0], 100, 100);\nconst b = circle([100, 50], 30);\nsubtract(a, b);\n',
      'const a = rect([0, 0], 100, 100);\nconst b = circle([100, 50], 30);\nconst c = rect([20, 20], 10, 10);\nsubtract(union(a, b), c);\n',
      'push();\ntranslate(200, 50);\nrotate(30);\nconst a = rect([0, 0], 80, 60);\npop();\nconst b = circle([230, 80], 25);\nunion(a, b);\n',
    ];
    for (const code of cases) {
      const r = exec(code);
      expect(r.error, code).toBeNull();
      const res = pieces(r).find((p) => !p.construction);
      const d = { x: 17, y: -9 };
      const r2 = exec(moveBoolean(r, res, d));
      expect(r2.error, code).toBeNull();
      expectShifted(res, pieces(r2).find((p) => p.piece === res.piece && !p.construction), d);
    }
  });

  it('si una entrada solo va en un eje (coordenada calculada), todas van así, con aviso', () => {
    const r = exec('const hs = [];\nfor (let i = 0; i < 3; i++) hs.push(circle([40 + i * 50, 50], 15));\nsubtract(rect([0, 0], 200, 100), ...hs);\n');
    const res = pieces(r)[0];
    const parts = booleanMoveParts(res, r);
    expect(parts).toHaveLength(4);
    expect(parts.every((p) => p.pts.axis === 'y' && /vertical/.test(p.pts.note))).toBe(true);
    const r2 = exec(moveBoolean(r, res, { x: 17, y: -9 }));
    expectShifted(res, pieces(r2)[0], { x: 0, y: -9 });
  });

  it('si una entrada no se puede mover, se dice cuál', () => {
    const r = exec('const w = 100;\nconst a = rect([0, 0], w, w);\nconst b = circle([w, w / 2], 30);\nsubtract(a, b);\n');
    let err = null;
    try {
      booleanMoveParts(pieces(r)[0], r);
    } catch (e) {
      err = e;
    }
    expect(err?.message).toMatch(/No se puede mover/);
    expect(figs(r)).toContain(err.input);
  });
});

describe('ponerle nombre a un objeto desde el árbol', () => {
  const name = (r, item) => applyEdits(r.code, nameFigureEdits(item, r).edits);

  it('const r1 = … delante de la llamada, con el prefijo de su tipo', () => {
    const r = exec('rect([0, 0], 100, 100);\nconst r1 = rect([0, 0], 5, 5);\ncircle([0, 0], 10);\npoint(3, 4);\n');
    const [a, , c] = r.scene.items.filter((i) => i.kind === 'path');
    expect(name(r, a)).toBe('const r2 = rect([0, 0], 100, 100);\nconst r1 = rect([0, 0], 5, 5);\ncircle([0, 0], 10);\npoint(3, 4);\n');
    expect(nameFigureEdits(c, r).name).toBe('k1');
    expect(nameFigureEdits(r.scene.items.find((i) => i.kind === 'point'), r).name).toBe('p1');
  });

  it('una pieza de una booleana nombra la booleana', () => {
    const r = exec('const a = rect([0, 0], 100, 100);\nconst b = rect([40, -10], 20, 120);\nsubtract(a, b);\n');
    expect(pieces(r)).toHaveLength(2);
    expect(name(r, pieces(r)[1])).toContain('const u1 = subtract(a, b);');
  });

  it('no se puede: ya tiene nombre, dentro de un bucle o parte de otra expresión', () => {
    const r = exec('const a = rect([0, 0], 10, 10);\nfor (let i = 0; i < 2; i++) circle([i * 20, 0], 5);\nconst t = [rect([0, 0], 1, 1)];\n');
    const [a, c, , t] = r.scene.items.filter((i) => i.kind === 'path');
    expect(() => nameFigureEdits(a, r)).toThrow('Ya se llama a');
    expect(() => nameFigureEdits(c, r)).toThrow('bucle');
    expect(() => nameFigureEdits(t, r)).toThrow('otra expresión');
  });
});

describe('Construir formas: de las regiones elegidas al código', () => {
  const src = 'rect([0, 0], 100, 100);\ncircle([100, 50], 40);\nconst c = rect([80, 0], 40, 30);\n';
  // escribe la booleana más corta que da las regiones de las firmas sigs
  const build = (r, sigs) => {
    const items = figs(r);
    const e = regionsExpr(items.length, sigs);
    return booleanEdits('union', items, r, null, (refs) => exprCode(e, refs));
  };

  it('nombra las figuras y escribe la expresión con sus nombres', () => {
    const r = exec(src);
    // la unión de las dos primeras menos la tercera: firmas con bit 0 o 1, sin el 2
    const s = build(r, [0b001, 0b010, 0b011]);
    const code = applyEdits(r.code, s.edits);
    expect(code).toBe('const r1 = rect([0, 0], 100, 100);\nconst k1 = circle([100, 50], 40);\nconst c = rect([80, 0], 40, 30);\nconst u1 = subtract(union(r1, k1), c);\n');
    expect(s.stmt.text.trim()).toBe('const u1 = subtract(union(r1, k1), c);');
    const r2 = exec(code);
    expect(r2.error).toBeNull();
    expect(figs(r2).every((i) => i.construction)).toBe(true);
    // el resultado ocupa lo elegido: dentro de r1, fuera de c
    expect(pieces(r2).length).toBeGreaterThan(0);
  });

  it('una figura repetida en la selección no se puede construir', () => {
    const r = exec(src);
    const [a, b] = figs(r);
    expect(() => booleanEdits('union', [a, b, a], r, null, (refs) => refs.join(' + '))).toThrow(/figura repetida/);
  });
});

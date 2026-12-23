// Operaciones booleanas en la API: union, subtract, intersection y exclude.
// Las entradas pasan a construcción y el resultado son sus piezas.
import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene, contentBounds } from '../src/core/scene.js';
import { attachHandles } from '../src/core/handles.js';
import { buildTree } from '../src/core/tree.js';
import { setStyleLocal, constructionEdits, applyEdits, EditNotPossible } from '../src/core/edits.js';

function exec(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
  const error = userError(res.error, ins.lib);
  const scene = res.error ? null : attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
  return { ...ins, code, trace: res.trace, error, scene, logs: res.logs, hcalls: res.hcalls, scopes: res.scopes, sketch: res.sketch };
}
const pieces = (r) => r.scene.items.filter((i) => i.boolean);
const inputs = (r) => r.scene.items.filter((i) => i.kind === 'path' && !i.boolean);
const log = (r) => r.logs.map((l) => l.text);

describe('booleanas en la API', () => {
  it('subtract: las entradas pasan a construcción y el resultado es una pieza con su agujero', () => {
    const r = exec('const placa = rect([0, 0], 100, 100);\nconst taladro = circle([50, 50], 20);\nconst u = subtract(placa, taladro);\nconsole.log(u.kind, u.pieces.length, u.pieces[0].kind, u.pieces[0].closed);');
    expect(r.error).toBeNull();
    expect(log(r)).toEqual(['"pieces" 1 "figure" true']);
    expect(inputs(r).every((i) => i.construction && i.consumedBy != null)).toBe(true);
    const [p] = pieces(r);
    expect([p.boolean, p.contours, !!p.construction]).toEqual(['subtract', 2, false]);
    // no cuenta lo que ya no se pinta: el tamaño es el de la pieza
    expect(contentBounds(r.scene.items)).toEqual({ x: -0.5, y: -0.5, w: 101, h: 101 });
  });

  it('varias piezas: un objeto por pieza, y el código no cambia si cambia cuántas hay', () => {
    const code = (w) => `const u = subtract(rect([0, 0], 300, 60), rect([130, -10], ${w}, 80));\nconsole.log(u.pieces.length);\nfor (const p of u.pieces) console.log(p.points.length);`;
    const two = exec(code(40));
    expect(log(two)).toEqual(['2', '4', '4']);
    expect(pieces(two).map((p) => [p.piece, p.pieces])).toEqual([[0, 2], [1, 2]]);
    const one = exec(code(200));
    expect(log(one)).toEqual(['1', '4']);
  });

  it('union, intersection y exclude; con más de dos figuras', () => {
    const area = (r) => r.scene.items.filter((i) => i.boolean).length;
    expect(area(exec('union(rect([0, 0], 10, 10), rect([5, 0], 10, 10), rect([50, 0], 10, 10));'))).toBe(2);
    expect(area(exec('intersection(rect([0, 0], 10, 10), rect([5, 5], 10, 10));'))).toBe(1);
    expect(area(exec('exclude(rect([0, 0], 10, 10), rect([5, 5], 10, 10));'))).toBe(2);
  });

  it('se encadenan: el resultado de una booleana es entrada de otra', () => {
    const r = exec('const a = rect([0, 0], 100, 100);\nconst b = circle([100, 50], 30);\nconst c = rect([40, 40], 20, 20);\nsubtract(union(a, b), c);');
    expect(r.error).toBeNull();
    const ps = pieces(r);
    expect(ps.map((p) => [p.boolean, !!p.construction])).toEqual([['union', true], ['subtract', false]]);
  });

  it('estilo: el de la primera entrada, o el suyo como último argumento', () => {
    // el estilo activo en la línea de la booleana (yellow) no cuenta: manda la primera entrada
    const r = exec('fill("blue");\nconst a = rect([0, 0], 10, 10, { fill: "green" });\nconst b = rect([5, 0], 10, 10);\nfill("yellow");\nunion(a, b);\nconst c = rect([50, 0], 10, 10);\nconst d = rect([55, 0], 10, 10);\nunion(c, d, { fill: "red" });');
    expect(pieces(r).map((p) => p.style.fill)).toEqual(['green', 'red']);
    expect(inputs(r)[0].style.fill).toBe('green'); // las entradas conservan su estilo
  });

  it('hereda el estilo completo de la primera entrada, también el trazo', () => {
    const r = exec('const a = rect([0, 0], 100, 60, { fill: "tomato", stroke: "navy", strokeWidth: 3, dash: [4, 2] });\nconst b = circle([100, 30], 40, { fill: "gold" });\nsubtract(a, b);');
    const [p] = pieces(r);
    expect(p.style).toMatchObject({ fill: 'tomato', stroke: 'navy', strokeWidth: 3, dash: [4, 2] });
    // con un estilo en la llamada, solo cambia lo que dice
    const r2 = exec('const a = rect([0, 0], 100, 60, { fill: "tomato", stroke: "navy" });\nconst b = circle([100, 30], 40);\nunion(a, b, { fill: "teal" });');
    expect(pieces(r2)[0].style).toMatchObject({ fill: 'teal', stroke: 'navy' });
  });

  it('el origen del color es el de la primera entrada: cambiarlo ahí cambia los dos', () => {
    const code = 'fill("tomato");\nconst a = rect([0, 0], 100, 60);\nconst b = circle([100, 30], 40);\nunion(a, b);';
    const r = exec(code);
    const [p] = pieces(r);
    expect(p.style.fill).toBe('tomato');
    expect(r.trace[p.from.fill.op].loc).toBe(r.trace[inputs(r)[0].from.fill.op].loc); // los dos, del fill() de la línea 1
  });

  it('construcción no se hereda; las booleanas anidadas heredan de su primera entrada', () => {
    const r = exec('const a = rect([0, 0], 100, 60, { fill: "tomato", construction: true });\nconst b = circle([100, 30], 40);\nunion(a, b);');
    expect(pieces(r)[0].style.construction).toBe(false);
    expect(pieces(r)[0].construction).toBeFalsy();
    expect(pieces(r)[0].style.fill).toBe('tomato');
    const r2 = exec('const a = rect([0, 0], 100, 60, { fill: "tomato" });\nconst b = circle([100, 30], 40, { fill: "gold" });\nconst u = union(a, b);\nconst c = rect([20, 20], 20, 20, { fill: "navy" });\nsubtract(u, c);');
    expect(pieces(r2).map((p) => p.style.fill)).toEqual(['tomato', 'tomato']);
  });

  it('circle y circleThrough también son figuras', () => {
    const r = exec('union(circle([0, 0], 20), circleThrough([30, 0], [50, 20], [30, 40]));');
    expect(r.error).toBeNull();
    expect(pieces(r)).toHaveLength(1);
  });

  it('con transformaciones distintas, se calcula en las coordenadas de la llamada', () => {
    const r = exec('push();\ntranslate(100, 0);\nconst a = rect([0, 0], 50, 50);\npop();\nconst b = rect([125, 0], 50, 50);\ntranslate(0, 10);\nintersection(a, b);');
    const [p] = pieces(r);
    expect(p.matrix).toEqual([1, 0, 0, 1, 0, 10]);
    const xs = p.segs.filter((s) => s.p).map((s) => s.p.x);
    const ys = p.segs.filter((s) => s.p).map((s) => s.p.y);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([125, 150, -10, 40]);
  });

  it('A − A no deja piezas, pero las entradas siguen siendo de construcción', () => {
    const r = exec('const a = rect([0, 0], 10, 10);\nconst u = subtract(a, a);\nconsole.log(u.pieces.length);');
    expect(log(r)).toEqual(['0']);
    expect(pieces(r)).toHaveLength(0);
    expect(inputs(r)[0].construction).toBe(true);
  });

  it('errores claros: textos, líneas abiertas, una sola figura, otra cosa', () => {
    expect(exec('union(rect([0, 0], 10, 10), textBox([0, 0, 50, 20], "hola"));').error.message).toMatch(/texto: los textos no se combinan/);
    expect(exec('union(rect([0, 0], 10, 10), line([0, 0], [10, 10]));').error.message).toMatch(/línea abierta/);
    expect(exec('union(rect([0, 0], 10, 10));').error.message).toMatch(/al menos dos figuras/);
    expect(exec('subtract(rect([0, 0], 10, 10), 5);').error.message).toMatch(/la figura 2 debe ser una figura cerrada/);
    expect(exec('union(rect([0, 0], 10, 10), rect([5, 5], 10, 10), { relleno: "red" });').error.message).toMatch(/relleno/);
  });

  it('el árbol: Resta, y con varias piezas, cuál es cada una', () => {
    const r = exec('const u = subtract(rect([0, 0], 300, 60), rect([130, -10], 40, 80));');
    const root = buildTree(r);
    const show = (n) => n.label + (n.name ? ' ' + n.name : '') + (n.tags.length ? ` [${n.tags.join(' ')}]` : '');
    // las entradas, de construcción y «en Resta»; las piezas, dentro de la booleana
    expect(root.children.map(show)).toEqual(['Rectángulo [construcción en Resta]', 'Rectángulo [construcción en Resta]', 'Resta u']);
    expect(root.children[2].children.filter((c) => c.type === 'item').map(show)).toEqual(['pieza 1 de 2', 'pieza 2 de 2']);
    // con una sola pieza, la booleana es el propio objeto
    expect(buildTree(exec('const u = subtract(rect([0, 0], 300, 60), rect([0, 0], 40, 40));')).children.map(show).at(-1)).toBe('Resta u');
  });
});

describe('booleanas desde el visor', () => {
  it('«Solo este objeto» escribe el estilo en la llamada a la booleana', () => {
    const code = 'const a = rect([0, 0], 10, 10);\nconst b = rect([5, 0], 10, 10);\nunion(a, b);';
    const r = exec(code);
    expect(applyEdits(code, setStyleLocal(pieces(r)[0], 'fill', '#ff0000', r))).toBe(code.replace('union(a, b)', 'union(a, b, { fill: "#ff0000" })'));
    const code2 = code.replace('union(a, b)', 'union(a, b, { stroke: null })');
    const r2 = exec(code2);
    expect(applyEdits(code2, setStyleLocal(pieces(r2)[0], 'fill', '#ff0000', r2))).toBe(code.replace('union(a, b)', 'union(a, b, { stroke: null, fill: "#ff0000" })'));
  });

  it('una entrada no pasa a trazo mientras la use la booleana', () => {
    const code = 'const a = rect([0, 0], 10, 10);\nconst b = rect([5, 0], 10, 10);\nunion(a, b);';
    const r = exec(code);
    expect(() => constructionEdits(inputs(r)[0], false, r)).toThrow(EditNotPossible);
    expect(() => constructionEdits(inputs(r)[0], false, r)).toThrow(/union\(\) \(línea 3\)/);
  });

  it('el resultado sí pasa a construcción (en su estilo)', () => {
    const code = 'const a = rect([0, 0], 10, 10);\nconst b = rect([5, 0], 10, 10);\nunion(a, b);';
    const r = exec(code);
    expect(applyEdits(code, constructionEdits(pieces(r)[0], true, r))).toBe(code.replace('union(a, b)', 'union(a, b, { construction: true })'));
  });
});

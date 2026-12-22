import { describe, it, expect } from 'vitest';
import { compile } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import { buildScene } from '../src/core/scene.js';
import { buildTree, pathTo, itemParts } from '../src/core/tree.js';
import { attachHandles } from '../src/core/handles.js';
import { EXAMPLES } from '../src/examples.js';
import FONTS from '../src/fonts/metrics.json';

function tree(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  if (res.error) throw new Error(res.error.message);
  const scene = attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
  const run = { ...ins, code, trace: res.trace, scene, scopes: res.scopes, sketch: res.sketch, hcalls: res.hcalls };
  return { root: buildTree(run), scene, res, run };
}
/** Árbol como texto: «etiqueta [etiquetas]» con sangría. */
const show = (n, d = 0) =>
  n.children.map((c) => '  '.repeat(d) + c.label + (c.name ? ' ' + c.name : '') + (c.tags.length ? ` [${c.tags.join(' ')}]` : '') + '\n' + show(c, d + 1)).join('');

/** Partes de un objeto como texto: «↪ etiqueta: nombre [etiquetas]» o «etiqueta valores [etiquetas]». */
const parts = (run, id) =>
  itemParts(run, id).map((p) => (p.type === 'link' ? `↪ ${p.label}: ${p.detail} ${p.name}` : `${p.label} ${p.detail}`) + (p.tags.length ? ` [${p.tags.join(' ')}]` : ''));
const itemOf = (r, label) => r.scene.items.find((it) => buildTree(r.run).children.find((c) => c.label === label)?.itemId === it.id);

describe('árbol de la escena: las partes de cada objeto', () => {
  it('una línea entre dos puntos declarados: enlaces a los dos', () => {
    const r = tree('const a = point(0, 0, { fixed: true });\nconst b = point(100, 0);\nline(a, b);');
    const ps = itemParts(r.run, itemOf(r, 'Línea').id);
    expect(ps.map((p) => p.type)).toEqual(['link', 'link']);
    expect(parts(r.run, itemOf(r, 'Línea').id)).toEqual(['↪ a: Punto a [fijo]', '↪ b: Punto b']);
    // el enlace lleva al punto: su objeto, su línea y lo que se resalta
    const pa = r.scene.items.find((it) => it.kind === 'point' && buildTree(r.run).children[0].itemId === it.id);
    expect(ps[0]).toMatchObject({ target: pa.id, ids: [pa.id], line: 1 });
  });

  it('lo que no es un punto declarado, como atributos: escritos o calculados', () => {
    const r = tree('const k = 3;\nrect([10, 20], 100, 50);\ncircle([0, 0], k * 2);');
    expect(parts(r.run, itemOf(r, 'Rectángulo').id)).toEqual(['p x 10 · y 20', 'tamaño ancho 100 · alto 50']);
    const c = parts(r.run, itemOf(r, 'Circunferencia').id);
    expect(c).toContain('r 6 [calculado]');
  });

  it('un punto enseña su posición; un trazo, sus vértices (y enlaza los que son puntos)', () => {
    const r = tree('const a = point(5, 6);\nbegin(a);\nlineTo([50, 0]);\nclose();');
    expect(parts(r.run, itemOf(r, 'Punto').id)).toEqual(['Posición x 5 · y 6']);
    expect(parts(r.run, itemOf(r, 'Forma').id)).toEqual(['↪ vértice 1: Punto a', 'vértice 2 x 50 · y 0']);
  });

  it('un objeto que no existe, o el fondo, no tienen partes', () => {
    const r = tree('background("red");');
    expect(itemParts(r.run, 'nada')).toEqual([]);
    expect(itemParts(r.run, r.scene.items[0].id)).toEqual([]);
    expect(buildTree(r.run).children[0].lazy).toBe(false);
  });
});

describe('árbol de la escena', () => {
  it('los objetos del nivel superior son hojas de la raíz, en orden de dibujo', () => {
    const { root } = tree('background("white");\nconst a = circle([0, 0], 5);\nrect([0, 0], 4, 4);');
    expect(show(root)).toBe('Fondo\nCircunferencia a\nRectángulo\n');
    expect(root.ids).toHaveLength(3);
  });

  it('la geometría de construcción se lista con su etiqueta', () => {
    const { root } = tree('const a = point(0, 0);\nline(a, [10, 0], { construction: true });\nguideX(50);\nrect([0, 0], 4, 4);');
    expect(show(root)).toBe('Punto a\nLínea [construcción]\nGuía vertical [construcción]\nRectángulo\n');
  });

  it('los puntos declarados salen donde se declaran, con lo que les deja el motor; los de la biblioteca, «calculado»', () => {
    const { root } = tree('const a = point(0, 0, { fixed: true });\nconst b = point(100, 10);\nconst c = point(50, 50);\nkeepHorizontal(a, b);\nkeepDistance(a, b, 100);\nconst m = midpoint(a, c);\nline(a, b);');
    expect(show(root)).toBe('Punto a [fijo]\nPunto b [definido]\nPunto c [2 GDL]\nPunto medio m [calculado]\nLínea\n');
    // sin restricciones, sin grados de libertad que contar
    expect(show(tree('const p = point(1, 2);').root)).toBe('Punto p\n');
  });

  it('funciones, bucles y vueltas; un grupo de un solo hijo se pliega en una etiqueta', () => {
    const { root } = tree(`function fila(y) {
  for (let i = 0; i < 2; i++) circle([i * 10, y], 3);
}
function marco() { rect([0, 0], 100, 100); }
fila(0);
fila(20);
marco();`);
    // fila() solo contiene el bucle: se pliega en él (etiqueta fila())
    expect(show(root)).toBe('for [fila()]\n  Circunferencia [#0]\n  Circunferencia [#1]\nfor [fila()]\n  Circunferencia [#0]\n  Circunferencia [#1]\nRectángulo [marco()]\n');
    // una función plegada lleva la línea de su llamada: distingue fila(0) de fila(20)
    expect(root.children.map((c) => c.line)).toEqual([5, 6, 7]);
  });

  it('las llamadas de una función pasada a forEach se agrupan como vueltas', () => {
    const { root } = tree('[1, 2, 3].forEach((v) => { circle([v, 0], 1); rect([v, 0], 1, 1); });');
    expect(show(root)).toBe('forEach(…)\n  #0\n    Circunferencia\n    Rectángulo\n  #1\n    Circunferencia\n    Rectángulo\n  #2\n    Circunferencia\n    Rectángulo\n');
    expect(root.children[0].ids).toHaveLength(6);
  });

  it('el interior de la biblioteca no aparece: text() es una hoja', () => {
    const { root } = tree('text([10, 20], "Hola");\nstar([0, 0], 5, 10, 4);');
    expect(show(root)).toBe('Texto\nEstrella\n');
    expect(root.children[0].detail).toBe('«Hola»');
  });

  it('los iconos de un texto aparecen con el nombre de su función', () => {
    const { root } = tree('textBox([0, 0], "a {:m:}", { markup: true, icons: { m: { draw: (c) => rect(c, c.w, c.h) } } });');
    expect(show(root)).toBe('Texto\nRectángulo [m()]\n');
  });

  it('las claves son estables entre ejecuciones y pathTo despliega hasta un objeto', () => {
    const code = 'function f() { for (const x of [1, 2]) circle([x, 0], 1); }\nf();\nf();';
    const a = tree(code);
    const b = tree(code.replace('[x, 0]', '[x, 5]'));
    const keys = (n) => [n.key, ...n.children.flatMap(keys)];
    expect(keys(b.root)).toEqual(keys(a.root));
    const last = a.scene.items[a.scene.items.length - 1];
    const path = pathTo(a.root, last.id);
    expect(path).toEqual([a.root.children[1].key]);
  });

  it('una excepción capturada no descoloca los ámbitos', () => {
    const { root } = tree('function mal() { circle([0, 0], 1); throw new Error("x"); }\ntry { mal(); } catch (e) {}\nrect([0, 0], 1, 1);');
    expect(show(root)).toBe('Circunferencia [mal()]\nRectángulo\n');
  });

  it('funciona con todos los ejemplos', () => {
    for (const ex of EXAMPLES) {
      const { root, scene } = tree(ex.code);
      expect(root.ids.length, ex.id).toBe(scene.items.filter((i) => !i.guide || i.kind === 'guide' || i.kind === 'point').length);
      // todas sus partes se calculan sin errores
      for (const id of root.ids) expect(() => itemParts(tree(ex.code).run, id)).not.toThrow();
    }
  });
});

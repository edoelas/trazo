import { describe, it, expect } from 'vitest';
import { compile } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import { buildScene } from '../src/core/scene.js';
import { buildTree, pathTo } from '../src/core/tree.js';
import { EXAMPLES } from '../src/examples.js';
import FONTS from '../src/fonts/metrics.json';

function tree(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  if (res.error) throw new Error(res.error.message);
  const scene = buildScene(res.trace, { lib: ins.lib.ids });
  return { root: buildTree({ scene, scopes: res.scopes, calls: ins.calls, loops: ins.loops, fns: ins.fns }), scene, res };
}
/** Árbol como texto: «etiqueta [etiquetas]» con sangría. */
const show = (n, d = 0) =>
  n.children.map((c) => '  '.repeat(d) + c.label + (c.name ? ' ' + c.name : '') + (c.tags.length ? ` [${c.tags.join(' ')}]` : '') + '\n' + show(c, d + 1)).join('');

describe('árbol de la escena', () => {
  it('los objetos del nivel superior son hojas de la raíz, en orden de dibujo', () => {
    const { root } = tree('background("white");\nconst a = circle([0, 0], 5);\nrect([0, 0], 4, 4);');
    expect(show(root)).toBe('Fondo\nCircunferencia a\nRectángulo\n');
    expect(root.ids).toHaveLength(3);
  });

  it('la geometría de construcción se lista con su etiqueta (los puntos sueltos no)', () => {
    const { root } = tree('const a = point(0, 0);\nline(a, [10, 0], { construction: true });\nguideX(50);\nrect([0, 0], 4, 4);');
    expect(show(root)).toBe('Línea [construcción]\nGuía vertical [construcción]\nRectángulo\n');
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
      expect(root.ids.length, ex.id).toBe(scene.items.filter((i) => !i.guide || i.kind === 'guide').length);
    }
  });
});

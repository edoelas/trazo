import { describe, it, expect } from 'vitest';
import { compile, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import { buildScene } from '../src/core/scene.js';
import { buildTree, pathTo, itemParts, constraintGroup, filterTree } from '../src/core/tree.js';
import { attachHandles } from '../src/core/handles.js';
import { EXAMPLES } from '../src/examples.js';
import FONTS from '../src/fonts/metrics.json';

function tree(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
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
    // la de un punto fijo no se calcula: es fija
    const f = tree('const a = point(5, 6, { fixed: true });');
    expect(parts(f.run, itemOf(f, 'Punto').id)).toEqual(['Posición x 5 · y 6 [fijo]']);
    expect(parts(r.run, itemOf(r, 'Forma').id)).toEqual(['↪ vértice 1: Punto a', 'vértice 2 x 50 · y 0']);
  });

  it('un objeto que no existe, o el fondo, no tienen partes', () => {
    const r = tree('background("red");');
    expect(itemParts(r.run, 'nada')).toEqual([]);
    expect(itemParts(r.run, r.scene.items[0].id)).toEqual([]);
    expect(buildTree(r.run).children[0].lazy).toBe(false);
  });
});

/** Un nodo y sus hijos como texto (los enlaces, «↪ etiqueta → destino»). */
const showNode = (n, d = 0) =>
  n.children
    .map((c) => '  '.repeat(d) + (c.type === 'link' ? `↪ ${c.label} → ${c.detail}${c.name ? ' ' + c.name : ''}` : c.label + (c.name ? ' ' + c.name : '')) + (c.tags.length ? ` [${c.tags.join(' ')}]` : '') + '\n' + showNode(c, d + 1))
    .join('');

describe('árbol de la escena: booleanas', () => {
  it('las piezas de una booleana van dentro de su nodo, tras los enlaces a sus entradas; las entradas, «en Resta»', () => {
    const r = tree('const barra = rect([0, 30], 200, 20);\nconst a = rect([60, 0], 20, 80);\nconst u = subtract(barra, a);');
    expect(showNode(r.root)).toBe('Rectángulo barra [construcción en Resta]\nRectángulo a [construcción en Resta]\nResta u\n  ↪ entrada → Rectángulo barra\n  ↪ entrada → Rectángulo a\n  pieza 1 de 2\n  pieza 2 de 2\n');
    // elegir el nodo de la booleana resalta sus piezas, no sus entradas
    const g = r.root.children[2];
    expect(g.ids).toHaveLength(2);
    expect(g.ids.every((id) => r.scene.items.find((it) => it.id === id).boolean)).toBe(true);
    // las piezas se encuentran para desplegar hasta ellas
    expect(pathTo(r.root, g.ids[1])).toEqual([g.key]);
  });

  it('una booleana de una sola pieza enlaza a sus entradas al desplegarla (sin sus vértices calculados)', () => {
    const r = tree('const a = circle([0, 0], 10);\nconst b = circle([10, 0], 10);\nconst u = union(a, b);');
    const node = r.root.children.find((c) => c.label === 'Unión');
    expect(itemParts(r.run, node.itemId).map((p) => `${p.label} → ${p.detail} ${p.name}`)).toEqual(['entrada → Circunferencia a', 'entrada → Circunferencia b']);
  });

  it('una booleana dentro de otra: enlaza a sus piezas', () => {
    const r = tree('const a = circle([0, 0], 10);\nconst b = circle([10, 0], 10);\nconst c = rect([0, 0], 5, 5);\nconst d = subtract(union(a, b), c);');
    const d = r.root.children.find((x) => x.label === 'Resta');
    const parts = itemParts(r.run, d.itemId);
    expect(parts.map((p) => p.detail)).toEqual(['Unión', 'Rectángulo']);
    expect(r.scene.items.find((it) => it.id === parts[0].target).boolean).toBe('union');
  });
});

describe('árbol de la escena: restricciones', () => {
  const code = 'const a = point(0, 0, { fixed: true });\nconst b = point(100, 10);\nconst r = rect([0, 50], 40, 20);\nkeepHorizontal(a, b);\nkeepDistance(a, b, 100);\nkeepDistance(r.points[0], r.points[1], 60);\nline(a, b);';

  it('cada restricción se despliega en enlaces a lo que relaciona', () => {
    const r = tree(code);
    const g = constraintGroup(r.run);
    expect(g.label).toBe('Restricciones');
    expect(showNode(g)).toBe(
      'Horizontal\n  ↪ a → Punto a [fijo]\n  ↪ b → Punto b [definido]\nDistancia 100\n  ↪ a → Punto a [fijo]\n  ↪ b → Punto b [definido]\nDistancia 60\n  ↪ r.points[0] → Rectángulo r\n  ↪ r.points[1] → Rectángulo r\n',
    );
    expect(constraintGroup(tree('circle([0, 0], 5);').run)).toBeNull();
  });

  it('cada objeto enlaza a las restricciones en las que interviene', () => {
    const r = tree(code);
    const pa = r.root.children.find((c) => c.label === 'Punto' && c.name === 'a');
    const links = itemParts(r.run, pa.itemId).filter((p) => p.consKey);
    expect(links.map((p) => `${p.label} → ${p.detail}${p.name ? ' ' + p.name : ''}`)).toEqual(['restricción → Horizontal', 'restricción → Distancia 100']);
    const rect = r.root.children.find((c) => c.label === 'Rectángulo');
    expect(itemParts(r.run, rect.itemId).filter((p) => p.consKey).map((p) => p.detail)).toEqual(['Distancia']);
  });

  it('una restricción que no se cumple lo dice también en el enlace', () => {
    const r = tree('const a = point(0, 0, { fixed: true });\nconst b = point(100, 0, { fixed: true });\nline(a, b);\nkeepDistance(a, b, 50);');
    const pa = r.root.children.find((c) => c.name === 'a');
    const [l] = itemParts(r.run, pa.itemId).filter((p) => p.consKey);
    expect(l.tags).toEqual(['no se cumple']);
    expect(l.bad).toBe(true);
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

describe('árbol de la escena: buscar', () => {
  /** Filas que se verían con el filtro (todo lo que deja, desplegado). */
  const found = (root, q) => {
    const f = filterTree(root, q);
    return f ? show(f.root) : null;
  };

  it('quedan las filas que coinciden y los grupos que las contienen, desplegados', () => {
    const { root } = tree('function casa() { rect([0, 0], 10, 10); circle([5, 5], 2); }\ncasa();\ncasa();\nconst p = point(1, 2);');
    const f = filterTree(root, 'circ');
    expect(show(f.root)).toBe('casa()\n  Circunferencia\ncasa()\n  Circunferencia\n');
    expect(f.open.size).toBe(2);
    expect(f.hits.size).toBe(2);
    // sin tildes ni mayúsculas, y por nombre
    expect(found(root, 'CÍRCULO')).toBe('');
    expect(found(root, 'circunferéncia')).toContain('Circunferencia');
    expect(found(root, 'p')).toContain('Punto p');
  });

  it('por tipo: los plurales y las marcas también cuentan', () => {
    const { root } = tree('const a = point(0, 0, { fixed: true });\nconst b = point(100, 0);\nline(a, b);\nrect([0, 0], 5, 5, { construction: true });');
    expect(found(root, 'puntos')).toBe('Punto a [fijo]\nPunto b\n');
    expect(found(root, 'fijo')).toBe('Punto a [fijo]\n');
    expect(found(root, 'construcciones')).toBe('Rectángulo [construcción]\n');
    // todas las palabras tienen que estar
    expect(found(root, 'punto fijo')).toBe('Punto a [fijo]\n');
    expect(found(root, 'punto rect')).toBe('');
  });

  it('sin nada que buscar no se filtra', () => {
    const { root } = tree('rect([0, 0], 5, 5);');
    expect(filterTree(root, '  ')).toBeNull();
  });
});

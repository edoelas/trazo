// Figuras de varios contornos: un solo objeto cuyo borde son varias líneas
// cerradas (piezas separadas o agujeros). Hoy solo las crea la orden interna
// __shape (la usarán las booleanas): aquí se ejecuta código sin instrumentar.
import { describe, it, expect } from 'vitest';
import { compile } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene, contentBounds } from '../src/core/scene.js';
import { figureShape } from '../src/core/figure.js';
import { resolveAnchor, EditNotPossible } from '../src/core/edits.js';
import { geometryParams } from '../src/core/params.js';
import { candidates } from '../src/core/constraints.js';
import { snapTargets } from '../src/core/snap.js';

const LIB = compile('').lib;
function raw(code) {
  const res = runSketch({ fonts: FONTS, pointVars: [], numArgs: {} }, code, { lib: LIB.code, userStart: LIB.nextId });
  const scene = res.error ? null : buildScene(res.trace, { lib: LIB.ids });
  return { error: res.error, logs: res.logs, trace: res.trace, scene, calls: new Map(), code };
}
const sq = (x, y, s, cw = true) => {
  const P = cw ? [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] : [[x, y], [x, y + s], [x + s, y + s], [x + s, y]];
  return `[${P.map((p, i) => `{ type: "${i ? 'L' : 'M'}", p: [${p}] }`).join(', ')}]`;
};
// un cuadrado de 100 con un agujero de 50 (en sentido contrario)
const RING = `__shape([${sq(0, 0, 100)}, ${sq(25, 25, 50, false)}], { fill: "red" })`;

describe('figureShape: contorno a contorno', () => {
  it('cada M empieza un contorno que se cierra sobre sí mismo', () => {
    const pts = [[0, 0], [10, 0], [10, 10], [0, 10], [2, 2], [2, 8], [8, 8]].map(([x, y]) => ({ x, y }));
    const { n, keep, sides, contours } = figureShape(pts, ['M', 'L', 'L', 'L', 'M', 'L', 'L'], true);
    expect([n, contours]).toEqual([7, 2]);
    expect(keep).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(sides.map((s) => [s.a, s.b])).toEqual([[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 4]]);
  });

  it('el punto de cierre repetido (una curva que vuelve al inicio) no cuenta, en cada contorno', () => {
    const pts = [[0, 0], [10, 0], [0, 0], [20, 20], [30, 20], [20, 20]].map(([x, y]) => ({ x, y }));
    const { keep, sides } = figureShape(pts, ['M', 'C', 'C', 'M', 'C', 'C'], true);
    expect(keep).toEqual([0, 1, 3, 4]);
    expect(sides.map((s) => [s.a, s.b, s.curve])).toEqual([[0, 1, true], [1, 0, true], [2, 3, true], [3, 2, true]]);
  });

  it('con un solo contorno, igual que antes', () => {
    const pts = [[0, 0], [10, 0], [10, 10]].map(([x, y]) => ({ x, y }));
    expect(figureShape(pts, ['M', 'L', 'L'], false)).toEqual({ n: 3, keep: [0, 1, 2], sides: [{ a: 0, b: 1, curve: false }, { a: 1, b: 2, curve: false }], contours: 1 });
  });
});

describe('figuras de varios contornos', () => {
  it('son un solo objeto: un M … Z por contorno, con su estilo', () => {
    const r = raw(RING + ';');
    expect(r.error).toBeNull();
    const items = r.scene.items.filter((i) => i.kind === 'path');
    expect(items).toHaveLength(1);
    const [it0] = items;
    expect(it0.segs.map((s) => s.type).join('')).toBe('MLLLZMLLLZ');
    expect([it0.closed, it0.contours, it0.style.fill]).toEqual([true, 2, 'red']);
  });

  it('devuelven la figura: sus puntos y sus lados, sin lado entre contornos', () => {
    const r = raw(`const f = ${RING};\nconsole.log(f.points.length, f.sides.length, f.sides[3].b.x, f.sides[3].b.y, f.sides[7].b.x, f.sides[7].b.y);`);
    expect(r.error).toBeNull();
    // el lado 3 cierra el exterior en (0, 0); el 7 cierra el agujero en (25, 25)
    expect(r.logs[0].text).toBe('8 8 0 0 25 25');
  });

  it('el tamaño automático cuenta todos los contornos', () => {
    const r = raw(`__shape([${sq(0, 0, 10)}, ${sq(200, 100, 10)}], { stroke: null });`);
    expect(contentBounds(r.scene.items)).toEqual({ x: 0, y: 0, w: 210, h: 110 });
  });

  it('sus puntos se calculan: no se arrastran', () => {
    const r = raw(RING + ';');
    const [it0] = r.scene.items.filter((i) => i.kind === 'path');
    expect(it0.anchors.every((a) => a.calc)).toBe(true);
    expect(() => resolveAnchor(it0.anchors[0], r)).toThrow(EditNotPossible);
  });

  it('Detalles: cuántos contornos, y el área descuenta el agujero', () => {
    const r = raw(RING + ';');
    const [it0] = r.scene.items.filter((i) => i.kind === 'path');
    const m = Object.fromEntries(geometryParams(it0, r).measures.map((x) => [x.key, x.fields[0].v]));
    expect(m['m.contours']).toBe(2);
    expect(m['m.per']).toBeCloseTo(600);
    expect(m['m.area']).toBeCloseTo(100 * 100 - 50 * 50);
  });

  it('restricciones e imán ven los puntos y lados de todos los contornos', () => {
    const r = raw(RING + ';');
    const c = candidates(r);
    expect(c.points).toHaveLength(8);
    expect(c.edges).toHaveLength(8);
    expect(c.points.every((p) => p.src.type === 'geom')).toBe(true);
    // ningún lado une el exterior con el agujero
    expect(c.edges.some((e) => (e.a.x === 0 || e.a.x === 100) !== (e.b.x === 0 || e.b.x === 100))).toBe(false);
    const v = snapTargets({ ...r }, { guides: false }).filter((s) => s.kind === 'vertex');
    expect(v.length).toBe(8);
  });

  it('el código del usuario no puede llamar a __shape', () => {
    expect(() => compile(RING)).toThrow(/reservado/);
  });
});

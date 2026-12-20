// Botones de booleanas del visor: escriben const uN = op(a, b, …) con las
// figuras elegidas, dándoles nombre si no lo tienen.
import { describe, it, expect } from 'vitest';
import { compile, userError } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles } from '../src/core/handles.js';
import { applyEdits } from '../src/core/edits.js';
import { booleanEdits } from '../src/core/constraints.js';

function exec(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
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

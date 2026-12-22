import { describe, it, expect } from 'vitest';
import { createRuntime } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { compile } from '../src/core/program.js';
import { attachHandles } from '../src/core/handles.js';
import { buildScene } from '../src/core/scene.js';
import { registerOutlines } from '../src/core/glyphs.js';
import INTER from '../src/fonts/outlines/sans-400-normal.json';
import INTER_B from '../src/fonts/outlines/sans-700-normal.json';
import { displayList, arcCmds, textParts } from '../src/render/display.js';

registerOutlines('sans-400-normal', INTER);
registerOutlines('sans-700-normal', INTER_B);

function scene(code) {
  const ins = compile(code);
  const res = createRuntime({ fonts: FONTS }).run(ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  if (res.error) throw new Error(res.error.message);
  return attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
}

describe('lista de dibujo', () => {
  it('fondo, relleno y línea de una figura, en orden', () => {
    const s = scene('background("#eee");\nrect([0, 0], 100, 50, { fill: "red", stroke: "blue", strokeWidth: 4 });');
    const ops = displayList(s);
    expect(ops.map((o) => [o.type, o.color])).toEqual([
      ['fill', s.background],
      ['fill', '#eee'],
      ['fill', 'red'],
      ['stroke', 'blue'],
    ]);
    // el fondo cubre el documento
    const b = s.bounds;
    expect(ops[1].cmds[0]).toEqual(["M", b.x, b.y]);
    expect(ops[1].cmds[2]).toEqual(['L', b.x + b.w, b.y + b.h]);
    expect(ops[3]).toMatchObject({ width: 4, cap: 'round', join: 'round', align: 'center', dash: null });
    expect(ops[2].cmds.at(-1)).toEqual(['Z']);
  });

  it('el área de los fondos se puede cambiar (el visor la extiende a toda la vista)', () => {
    const s = scene('background("#eee");\ncircle([0, 0], 5);');
    const [, bg] = displayList(s, { area: { x: -1, y: -2, w: 3, h: 4 } });
    expect(bg.cmds[0]).toEqual(['M', -1, -2]);
  });

  it('la construcción no se dibuja; una línea abierta no se rellena y va centrada', () => {
    const s = scene('rect([0, 0], 10, 10, { construction: true });\nline([0, 0], [50, 0], { fill: "red", stroke: "black", strokeAlign: "inside" });');
    const ops = displayList({ ...s, background: null });
    expect(ops.map((o) => o.type)).toEqual(['stroke']);
    expect(ops[0].align).toBe('center');
  });

  it('discontinuas en unidades, extremos, esquinas y alineación del estilo', () => {
    const s = scene('rect([0, 0], 100, 50, { fill: null, stroke: "black", strokeWidth: 2, dash: [3, 1], lineCap: "butt", lineJoin: "miter", strokeAlign: "outside" });');
    const [op] = displayList({ ...s, background: null });
    expect(op).toMatchObject({ type: 'stroke', dash: [6, 2], cap: 'butt', join: 'miter', align: 'outside', miter: 10 });
    // por fuera, un rectángulo que contiene la línea entera (12 veces el grosor: esquinas en punta)
    expect(op.outer).toEqual({ x: -24, y: -24, w: 148, h: 98 });
    const [c] = displayList({ ...scene('rect([0, 0], 10, 10, { stroke: "black", fill: null });'), background: null });
    expect(c.outer).toBeNull();
  });

  it('lleva la matriz y el recorte de cada objeto', () => {
    const s = scene('push();\ntranslate(10, 20);\nrotate(90);\nrect([0, 0], 10, 10, { fill: "red" });\npop();');
    const [op] = displayList({ ...s, background: null });
    expect(op.matrix[4]).toBeCloseTo(10);
    expect(op.matrix[5]).toBeCloseTo(20);
    expect(op.matrix[0]).toBeCloseTo(0);
    expect(op.clip).toBeNull();
    const t = scene('textBox([0, 0, 200, 50], "Uno\\nDos\\nTres", { size: 20, overflow: "clip", warn: false, fill: "black" });');
    const tops = displayList({ ...t, background: null });
    expect(tops.length).toBeGreaterThan(0);
    expect(tops[0].clip).toEqual({ x: 0, y: 0, w: 200, h: 50 });
  });

  it('el texto, con los contornos de sus letras: un relleno por color del marcado', () => {
    const s = scene('textBox([0, 0], "a **b** {red|c}", { markup: true, fill: "black" });');
    const item = s.items.find((it) => it.kind === 'text');
    const tp = textParts(item);
    expect(tp.ready).toBe(true);
    const ops = displayList({ ...s, background: null });
    expect(ops.map((o) => o.color).sort()).toEqual(['black', 'red']);
    // la negrita, del mismo color, va en el mismo relleno; todas las órdenes juntas en all
    expect(tp.all.length).toBe(tp.parts.reduce((n, p) => n + p.cmds.length, 0));
    expect(ops.every((o) => o.cmds.every((c) => ['M', 'L', 'C', 'Z'].includes(c[0])))).toBe(true);
  });

  it('un texto sin sus contornos cargados no dibuja nada (se reintenta luego)', () => {
    const s = scene('textBox([0, 0], "x", { family: "serif", fill: "black" });');
    const item = s.items.find((it) => it.kind === 'text');
    expect(textParts(item).ready).toBe(false);
    expect(displayList({ ...s, background: null })).toEqual([]);
  });
});

describe('arcos como curvas de Bézier', () => {
  it('tramos de 90° como mucho, que acaban en el ángulo final y siguen la circunferencia', () => {
    const c = arcCmds(10, 20, 5, 0, Math.PI * 1.5);
    expect(c).toHaveLength(3);
    const last = c.at(-1);
    expect(last[5]).toBeCloseTo(10);
    expect(last[6]).toBeCloseTo(15);
    // el punto medio de la primera curva, sobre la circunferencia
    const [, x1, y1, x2, y2, x, y] = c[0];
    const bx = (15 + 3 * x1 + 3 * x2 + x) / 8;
    const by = (20 + 3 * y1 + 3 * y2 + y) / 8;
    expect(Math.hypot(bx - 10, by - 20)).toBeCloseTo(5, 3);
  });

  it('también hacia atrás (ángulo final menor)', () => {
    const c = arcCmds(0, 0, 1, 0, -Math.PI / 4);
    expect(c).toHaveLength(1);
    expect(c[0][5]).toBeCloseTo(Math.cos(-Math.PI / 4));
    expect(c[0][6]).toBeCloseTo(Math.sin(-Math.PI / 4));
  });
});

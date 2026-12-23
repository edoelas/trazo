import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles } from '../src/core/handles.js';
import { applyEdits } from '../src/core/edits.js';
import { constraintList, sketchDims } from '../src/core/sketch.js';
import { attachPrintDims, printDimLayout, printDimScale, labelGlyphs, PRINT_DIM, PRINT_DIM_REF, PRINT_DIM_FACE } from '../src/core/printdims.js';
import { drawPrintDims } from '../src/render/canvas.js';
import { printDimOps } from '../src/render/display.js';
import { registerOutlines } from '../src/core/glyphs.js';
import INTER from '../src/fonts/outlines/sans-400-normal.json';

registerOutlines(PRINT_DIM_FACE, INTER);

function exec(code, margin = 20, factor = 1) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
  const error = userError(res.error, ins.lib);
  const scene = attachHandles(buildScene(res.trace, { lib: ins.lib.ids, margin }), res.hcalls);
  const run = { ...ins, code, trace: res.trace, logs: res.logs, error, scene, hcalls: res.hcalls, sketch: res.sketch };
  attachPrintDims(run, margin, factor, FONTS);
  return run;
}

const AB = 'const a = point(0, 0);\nconst b = point(120, 0);\nline(a, b);\n';

describe('cotas imprimibles: la opción print', () => {
  it('keepDistance, measureDistance, keepAngle y measureAngle aceptan { print: true }', () => {
    const r = exec(AB + 'keepDistance(a, b, 120, { print: true });\nmeasureDistance(a, b, { print: false });\nconst c = point(0, 50);\nline(a, c);\nkeepAngle([a, b], [a, c], 90, { print: true });\nmeasureAngle([a, b], [a, c], { print: true });');
    expect(r.error).toBeNull();
    expect(r.sketch.constraints.map((c) => !!c.print)).toEqual([true, false, true, true]);
    expect(constraintList(r).map((c) => c.print)).toEqual([true, false, true, true]);
    expect(sketchDims(r).map((d) => !!d.print)).toEqual([true, false, true, true]);
  });

  it('opciones mal escritas: error que explica qué se esperaba', () => {
    expect(exec(AB + 'keepDistance(a, b, 120, true);').error.message).toMatch(/opciones deben ser un objeto/);
    expect(exec(AB + 'keepDistance(a, b, 120, { imprimir: true });').error.message).toMatch(/opción desconocida «imprimir»/);
    expect(exec(AB + 'measureDistance(a, b, { print: 1 });').error.message).toMatch(/print debe ser true o false/);
  });
});

describe('cotas imprimibles: la casilla escribe en el código', () => {
  const toggle = (code, on, k = 0) => {
    const c = constraintList(exec(code))[k];
    expect(c.printEdit).toBeTypeOf('function');
    return applyEdits(code, c.printEdit(on));
  };

  it('añade { print: true } y lo quita', () => {
    const on = toggle(AB + 'keepDistance(a, b, 120);', true);
    expect(on).toContain('keepDistance(a, b, 120, { print: true });');
    expect(toggle(on, false)).toContain('keepDistance(a, b, 120);');
    // una cota de referencia: las opciones van en el tercer argumento
    expect(toggle(AB + 'measureDistance(a, b);', true)).toContain('measureDistance(a, b, { print: true });');
    // print: false ya escrito: se cambia el valor
    expect(toggle(AB + 'keepDistance(a, b, 120, { print: false });', true)).toContain('keepDistance(a, b, 120, { print: true });');
    // unas opciones vacías se rellenan; la clave entre comillas también vale
    expect(toggle(AB + 'keepDistance(a, b, 120, {});', true)).toContain('keepDistance(a, b, 120, { print: true });');
    expect(toggle(AB + "keepDistance(a, b, 120, { 'print': true });", false)).toContain('keepDistance(a, b, 120);');
    // quitarla cuando no está: nada que cambiar
    expect(constraintList(exec(AB + 'keepDistance(a, b, 120);'))[0].printEdit(false)).toEqual([]);
  });

  it('unas opciones que no son un objeto escrito no se tocan', () => {
    const code = AB + 'const o = {};\nkeepDistance(a, b, 120, o);';
    const c = constraintList(exec(code))[0];
    expect(() => c.printEdit(true)).toThrow();
  });

  it('pasar a referencia y al revés conserva las opciones', () => {
    const code = AB + 'keepDistance(a, b, 120, { print: true });';
    const [c] = constraintList(exec(code));
    const m = applyEdits(code, c.drivenEdit());
    expect(m).toContain('measureDistance(a, b, { print: true });');
    const [d] = constraintList(exec(m));
    expect(applyEdits(m, d.drivenEdit())).toContain('keepDistance(a, b, 120, { print: true });');
  });
});

describe('cotas imprimibles: parte del dibujo', () => {
  it('la escena lleva su geometría, en unidades del documento', () => {
    const r = exec(AB + 'keepDistance(a, b, 120, { print: true });\nmeasureDistance(a, b);');
    expect(r.scene.printDims).toHaveLength(1);
    const [d] = r.scene.printDims;
    expect(d).toMatchObject({ kind: 'linear', text: '120', short: false });
    // lo dibujado mide 120 de ancho: la cota, a la escala 120 / PRINT_DIM_REF
    expect(d.k).toBeCloseTo(120 / PRINT_DIM_REF);
    expect(Math.abs(d.off)).toBeCloseTo(PRINT_DIM.off * d.k);
    expect(Math.abs(d.a2.y)).toBeCloseTo(PRINT_DIM.off * d.k);
    expect(d.refs).toHaveLength(2);
    expect(d.angle).toBeCloseTo(0);
  });

  it('sin print, nada; el tamaño automático no cambia', () => {
    const r = exec(AB + 'keepDistance(a, b, 120);');
    expect(r.scene.printDims).toEqual([]);
    const plain = exec(AB);
    expect(r.scene.bounds).toEqual(plain.scene.bounds);
  });

  it('el tamaño automático agranda el documento para que quepa la cota (con el margen)', () => {
    const plain = exec(AB);
    const r = exec(AB + 'keepDistance(a, b, 120, { print: true });');
    const { box } = r.scene.printDims[0];
    const b = r.scene.bounds;
    expect(b.h).toBeGreaterThan(plain.scene.bounds.h);
    expect(b.y).toBeLessThanOrEqual(box.y - 20);
    expect(b.y + b.h).toBeGreaterThanOrEqual(box.y + box.h + 20 - 1e-9);
    expect(r.scene.height).toBe(b.h);
  });

  it('con size(), el documento es el que es', () => {
    const r = exec('size(300, 200);\n' + AB + 'keepDistance(a, b, 120, { print: true });');
    expect(r.scene.bounds).toEqual({ x: 0, y: 0, w: 300, h: 200 });
    expect(r.scene.printDims).toHaveLength(1);
  });

  it('la de un ángulo: arco con el número en la bisectriz, sin girar', () => {
    const r = exec(AB + 'const c = point(0, 80);\nline(a, c);\nkeepAngle([a, b], [a, c], 90, { print: true });');
    const [d] = r.scene.printDims;
    expect(d).toMatchObject({ kind: 'angle', angle: 0, arrows: true });
    expect(d.r).toBeGreaterThanOrEqual(14 * d.k);
    expect(d.r).toBeLessThanOrEqual(40 * d.k);
    const mid = (d.a0 + d.a1) / 2;
    expect(Math.atan2(d.at.y - d.c.y, d.at.x - d.c.x)).toBeCloseTo(Math.atan2(Math.sin(mid), Math.cos(mid)));
  });

  it('el número siempre se lee (no queda boca abajo) y una cota corta lo saca fuera', () => {
    const d = printDimLayout({ kind: 'linear', a: { x: 100, y: 0 }, b: { x: 0, y: 0 }, side: 1, text: '100' });
    expect(Math.abs(d.angle)).toBeCloseTo(0);
    // por fuera: más lejos de la figura que la propia línea (aquí, el lado de abajo)
    expect(d.a2.y).toBeCloseTo(PRINT_DIM.off);
    expect(d.at.y).toBeGreaterThan(d.a2.y);
    // en vertical se lee desde la derecha, tanto hacia abajo como hacia arriba
    for (const [a, b] of [[{ x: 0, y: 0 }, { x: 0, y: 100 }], [{ x: 0, y: 100 }, { x: 0, y: 0 }]]) {
      const v = printDimLayout({ kind: 'linear', a, b, side: 1, text: '100' });
      expect(v.angle).toBeCloseTo(-Math.PI / 2);
      expect(Math.sign(v.at.x - v.a2.x)).toBe(Math.sign(v.off * (b.y - a.y)) || 1);
    }
    const s = printDimLayout({ kind: 'linear', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, side: 1, text: '10' });
    expect(s.short).toBe(true);
    expect(s.at.x).toBeGreaterThan(10);
  });

  it('se pinta: líneas, flechas y el número', () => {
    const calls = [];
    const ctx = new Proxy({}, {
      get: (t, k) => (k in t ? t[k] : (...args) => calls.push([k, ...args])),
      set: (t, k, v) => ((t[k] = v), true),
    });
    const r = exec(AB + 'keepDistance(a, b, 120, { print: true });');
    drawPrintDims(ctx, r.scene.printDims);
    expect(calls.filter((c) => c[0] === 'fillText')).toEqual([]); // el número son letras dibujadas
    // las líneas (dos de referencia y la de cota) y luego las flechas y el número
    expect(calls.filter((c) => c[0] === 'stroke')).toHaveLength(1);
    expect(calls.filter((c) => c[0] === 'fill')).toHaveLength(2);
    expect(calls.filter((c) => c[0] === 'moveTo').length).toBeGreaterThan(3 + 2 + 3); // líneas, flechas, «1», «2», «0» (con su hueco)
    expect(ctx.strokeStyle).toBe(PRINT_DIM.color);
  });

  it('el número va con los contornos de Inter, medido con sus avances y centrado en at', () => {
    const r = exec(AB + 'keepDistance(a, b, 120, { print: true });');
    const [d] = r.scene.printDims;
    const F = PRINT_DIM.font * d.k;
    expect(d.label.size).toBeCloseTo(F);
    expect(d.label.glyphs.map((g) => g.ch)).toEqual(['1', '2', '0']);
    const { w } = labelGlyphs('120', F, FONTS);
    expect(d.label.x).toBeCloseTo(-w / 2);
    expect(d.label.glyphs[0].x).toBe(0);
    expect(d.label.glyphs[2].x).toBeGreaterThan(d.label.glyphs[1].x);
    const ops = printDimOps([d]);
    const label = ops[ops.length - 1];
    expect(label.type).toBe('fill');
    expect(label.matrix.slice(4)).toEqual([d.at.x, d.at.y]);
    // centrado: las letras ocupan a los dos lados de x = 0 y de y = 0 (la mitad de las mayúsculas)
    const xs = label.cmds.filter((c) => c[0] !== 'Z').map((c) => c[c.length - 2]);
    const ys = label.cmds.filter((c) => c[0] !== 'Z').map((c) => c[c.length - 1]);
    expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(0, 0);
    expect(Math.abs(Math.min(...ys) + Math.max(...ys))).toBeLessThan(F * 0.1);
  });

  it('sin las medidas de las fuentes, un ancho aproximado y sin letras', () => {
    expect(labelGlyphs('120', 10, null)).toEqual({ w: 18, glyphs: null });
    const d = printDimLayout({ kind: 'linear', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, side: 1, text: '100' });
    expect(d.label).toBeUndefined();
    expect(printDimOps([d]).every((o) => o.matrix[4] === 0)).toBe(true);
  });
});

describe('cotas imprimibles: su tamaño crece con el dibujo', () => {
  const big = (n) => `const a = point(0, 0);\nconst b = point(${n}, 0);\nline(a, b);\nkeepDistance(a, b, ${n}, { print: true });`;

  it('un dibujo diez veces más grande lleva cotas diez veces más grandes', () => {
    const [s] = exec(big(200)).scene.printDims;
    const [l] = exec(big(2000)).scene.printDims;
    // (lo dibujado cuenta el grosor del trazo: 201 frente a 2001)
    expect(l.k / s.k).toBeCloseTo(10, 1);
    expect(Math.abs(l.off) / Math.abs(s.off)).toBeCloseTo(10, 1);
    expect(l.box.h / s.box.h).toBeCloseTo(10, 0);
    // con el lado mayor de PRINT_DIM_REF, el tamaño de PRINT_DIM
    expect(exec(big(PRINT_DIM_REF)).scene.printDims[0].k).toBeCloseTo(1, 2);
  });

  it('con size(), cuenta el tamaño del documento, no lo dibujado', () => {
    const [d] = exec('size(800, 300);\n' + big(100)).scene.printDims;
    expect(d.k).toBeCloseTo(800 / PRINT_DIM_REF);
  });

  it('el factor de Ajustes agranda o achica sobre el automático', () => {
    const k = exec(big(400)).scene.printDims[0].k;
    expect(exec(big(400), 20, 1.5).scene.printDims[0].k).toBeCloseTo(k * 1.5);
    expect(exec(big(400), 20, 0.5).scene.printDims[0].k).toBeCloseTo(k * 0.5);
    // un factor que no vale: el automático
    expect(printDimScale({ autoSize: false, width: 400, height: 100, items: [] }, -2)).toBe(1);
    expect(printDimScale({ autoSize: true, items: [] })).toBe(1);
  });

  it('se pinta a su escala: letra, grosor y flechas', () => {
    const widths = [];
    const ctx = new Proxy({}, {
      get: (t, k) => (k in t ? t[k] : () => {}),
      set: (t, k, v) => ((t[k] = v), k === 'lineWidth' && widths.push(v), true),
    });
    const dims = exec(big(800)).scene.printDims;
    expect(dims[0].k).toBeCloseTo(2, 2);
    drawPrintDims(ctx, dims);
    expect(dims[0].label.size).toBeCloseTo(PRINT_DIM.font * dims[0].k);
    expect(widths).toContain(PRINT_DIM.width * dims[0].k);
  });
});

describe('cotas imprimibles: solo al exportar', () => {
  it('renderScene las pinta (PNG, previsualización) salvo con printDims: false (el visor al editar)', async () => {
    const { renderScene } = await import('../src/render/canvas.js');
    const r = exec(AB + 'keepDistance(a, b, 120, { print: true });');
    const texts = (opts) => {
      const calls = [];
      const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...args) => calls.push([k, ...args])), set: (t, k, v) => ((t[k] = v), true) });
      renderScene(ctx, { ...r.scene, items: [], background: null }, opts);
      return calls.filter((c) => c[0] === 'fill').length;
    };
    expect(texts({})).toBe(2); // flechas y número
    expect(texts({ printDims: false })).toBe(0);
  });
});

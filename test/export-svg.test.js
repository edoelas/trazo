import { describe, it, expect } from 'vitest';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { compile, compileDual } from '../src/core/program.js';
import { attachHandles } from '../src/core/handles.js';
import { buildScene } from '../src/core/scene.js';
import { attachPrintDims, PRINT_DIM_FACE } from '../src/core/printdims.js';
import { registerOutlines } from '../src/core/glyphs.js';
import INTER from '../src/fonts/outlines/sans-400-normal.json';
import { sceneToSvg, pathData, num } from '../src/export/svg.js';
import { testColor } from './test-color.js';

registerOutlines(PRINT_DIM_FACE, INTER);

function run(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
  if (res.error) throw new Error(res.error.message);
  const scene = attachHandles(buildScene(res.trace, { lib: ins.lib.ids, margin: 20 }), res.hcalls);
  const r = { ...ins, code, trace: res.trace, scene, hcalls: res.hcalls, sketch: res.sketch };
  attachPrintDims(r, 20, 1, FONTS);
  return r.scene;
}
const svg = (code) => sceneToSvg(run(code), { color: testColor });
const paths = (s) => s.match(/<path [^>]*\/>/g) || [];

describe('SVG', () => {
  it('números cortos y trazados compactos', () => {
    expect(num(1.23456)).toBe('1.235');
    expect(num(-0.0001)).toBe('0');
    expect(num(10)).toBe('10');
    expect(pathData([['M', 0, 0], ['L', 10, 0.5], ['C', 1, 2, 3, 4, 5, 6], ['Z']])).toBe('M0 0L10 0.5C1 2 3 4 5 6Z');
  });

  it('del tamaño del documento: 1 px del dibujo = 1 px del SVG', () => {
    const s = svg('size(300, 200);\ncircle([150, 100], 50, { fill: "red" });');
    expect(s).toMatch(/^<\?xml/);
    expect(s).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200">');
    expect(s.trim().endsWith('</svg>')).toBe(true);
  });

  it('relleno y línea con su estilo; el color, en hexadecimal con su opacidad', () => {
    const s = svg('rect([0, 0], 100, 50, { fill: "rgba(255, 0, 0, 0.5)", stroke: "blue", strokeWidth: 3, dash: [2, 1], lineCap: "butt", lineJoin: "miter" });');
    const [fill, stroke] = paths(s).slice(-2);
    expect(fill).toContain('fill="#ff0000" fill-opacity="0.5"');
    expect(fill).toContain('d="M0 0L100 0');
    expect(stroke).toContain('fill="none" stroke="#0000ff" stroke-width="3"');
    expect(stroke).toContain('stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="10"');
    expect(stroke).toContain('stroke-dasharray="6 3"');
  });

  it('un color que no entiende se escribe tal cual', () => {
    const s = svg('rect([0, 0], 10, 10, { fill: "hsl(0, 100%, 50%)" });');
    expect(s).toContain('fill="hsl(0, 100%, 50%)"');
  });

  it('línea por dentro o por fuera: el doble de gruesa, recortada', () => {
    const inside = svg('rect([0, 0], 100, 50, { fill: null, stroke: "black", strokeWidth: 4, strokeAlign: "inside" });');
    expect(inside).toMatch(/<clipPath id="t[0-9a-z]+-1"><path d="M0 0L100 0[^"]*"\/><\/clipPath>/);
    expect(inside).toMatch(/stroke-width="8"[^>]*clip-path="url\(#t[0-9a-z]+-1\)"/);
    const outside = svg('rect([0, 0], 100, 50, { fill: null, stroke: "black", strokeWidth: 4, strokeAlign: "outside" });');
    // el rectángulo que contiene la línea entera (con las esquinas en punta), menos la figura
    expect(outside).toMatch(/<clipPath id="t[0-9a-z]+-1"><path d="M-48 -48H148V98H-48ZM0 0[^"]*" clip-rule="evenodd"\/>/);
  });

  it('la matriz de cada objeto y el recorte de un texto que no cabe', () => {
    const s = svg('push();\ntranslate(10, 20);\nrect([0, 0], 10, 10, { fill: "red" });\npop();');
    expect(s).toContain('transform="matrix(1 0 0 1 10 20)"');
    const t = svg('textBox([0, 0, 200, 50], "Uno\\nDos\\nTres", { size: 20, overflow: "clip", warn: false, fill: "black" });');
    expect(t).toMatch(/<clipPath id="t[0-9a-z]+-1"><rect x="0" y="0" width="200" height="50"\/><\/clipPath>/);
    expect(t).toMatch(/<g[^>]* clip-path="url\(#t[0-9a-z]+-1\)"><path d="M/);
  });

  it('los id de los recortes no se repiten entre dibujos, y el mismo dibujo da el mismo SVG', () => {
    const ids = (s) => [...s.matchAll(/<clipPath id="([^"]+)"/g)].map((m) => m[1]);
    const a = svg('rect([0, 0], 100, 50, { fill: null, stroke: "black", strokeWidth: 4, strokeAlign: "inside" });\ncircle([50, 25], 10, { fill: null, stroke: "black", strokeAlign: "outside" });');
    const b = svg('rect([0, 0], 80, 50, { fill: null, stroke: "black", strokeWidth: 4, strokeAlign: "inside" });');
    expect(ids(a)).toHaveLength(2);
    expect(new Set(ids(a)).size).toBe(2);
    expect(ids(a).some((id) => ids(b).includes(id))).toBe(false);
    expect(svg('rect([0, 0], 80, 50, { fill: null, stroke: "black", strokeWidth: 4, strokeAlign: "inside" });')).toBe(b);
    // cada url(#…) apunta a un recorte del propio SVG; no queda ninguna marca provisional
    for (const m of a.matchAll(/url\(#([^)]+)\)/g)) expect(ids(a)).toContain(m[1]);
    expect(a).not.toContain('\u0000');
  });

  it('las cotas imprimibles, con el número como contornos (sin <text>)', () => {
    const s = svg('const a = point(0, 0);\nconst b = point(120, 0);\nline(a, b);\nkeepDistance(a, b, 120, { print: true });');
    expect(s).not.toContain('<text');
    // líneas a trazos de la cota, flechas y número
    const dim = paths(s).filter((p) => p.includes('#000000'));
    expect(dim.length).toBeGreaterThanOrEqual(3);
    expect(dim.some((p) => p.includes('transform="matrix('))).toBe(true);
  });

  it('escapa los colores que no entiende', () => {
    expect(svg('rect([0, 0], 10, 10, { fill: "a\\"<b" });')).toContain('fill="a&quot;&lt;b"');
  });
});

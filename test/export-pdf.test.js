import { describe, it, expect } from 'vitest';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { compile, compileDual } from '../src/core/program.js';
import { attachHandles } from '../src/core/handles.js';
import { buildScene } from '../src/core/scene.js';
import { attachPrintDims, PRINT_DIM_FACE } from '../src/core/printdims.js';
import { registerOutlines } from '../src/core/glyphs.js';
import INTER from '../src/fonts/outlines/sans-400-normal.json';
import { sceneToPdf, pdfPath, PT_PER_PX } from '../src/export/pdf.js';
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
const pdf = (code) => sceneToPdf(run(code), { color: testColor });
/** Contenido de la página (entre stream y endstream). */
const content = (p) => p.match(/stream\n([\s\S]*?)endstream/)[1];

describe('PDF: estructura', () => {
  it('cabecera, objetos, tabla xref con sus posiciones y final', () => {
    const p = pdf('size(600, 400);\nrect([10, 10], 100, 50, { fill: "red" });');
    expect(p.startsWith('%PDF-1.4\n')).toBe(true);
    expect(p.endsWith('%%EOF\n')).toBe(true);
    // todo ASCII: cada carácter es un byte, así las posiciones de la tabla son las de los bytes
    expect(/^[\x00-\x7f]*$/.test(p)).toBe(true);
    const startxref = +p.match(/startxref\n(\d+)\n/)[1];
    expect(p.slice(startxref, startxref + 4)).toBe('xref');
    const [, n] = p.match(/xref\n0 (\d+)\n/);
    expect(+n).toBe(6);
    const rows = p.slice(startxref).match(/^\d{10} \d{5} [nf] $/gm);
    expect(rows).toHaveLength(6);
    rows.slice(1).forEach((row, i) => {
      const off = +row.slice(0, 10);
      expect(p.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
    expect(p).toMatch(/trailer\n<< \/Size 6 \/Root 1 0 R \/Info 5 0 R >>/);
  });

  it('página de 0,75 pt por px (96 ppp): 600 × 400 px son 450 × 300 pt', () => {
    expect(PT_PER_PX).toBe(0.75);
    const p = pdf('size(600, 400);\ncircle([300, 200], 50);');
    expect(p).toContain('/MediaBox [0 0 450 300]');
  });

  it('la longitud del contenido es la que dice', () => {
    const p = pdf('rect([0, 0], 10, 10, { fill: "red" });');
    const len = +p.match(/\/Length (\d+) >>/)[1];
    expect(content(p)).toHaveLength(len);
  });
});

describe('PDF: contenido', () => {
  it('órdenes de trazado', () => {
    expect(pdfPath([['M', 0, 0], ['L', 1.5, 2], ['C', 1, 2, 3, 4, 5, 6], ['Z']])).toBe('0 0 m\n1.5 2 l\n1 2 3 4 5 6 c\nh');
  });

  it('del documento a la página: escala de 0,75 y la y hacia arriba', () => {
    const p = pdf('size(600, 400);\nrect([10, 10], 100, 50, { fill: "red" });');
    expect(content(p).split('\n')[0]).toBe('0.75 0 0 -0.75 0 300 cm');
  });

  it('relleno y línea con su estilo', () => {
    const c = content(pdf('rect([0, 0], 100, 50, { fill: "red", stroke: "blue", strokeWidth: 3, dash: [2, 1], lineCap: "butt", lineJoin: "miter" });'));
    expect(c).toContain('1 0 0 rg\n0 0 m\n100 0 l');
    expect(c).toMatch(/h\nf\nQ/);
    expect(c).toContain('0 0 1 RG\n3 w 0 J 0 j 10 M\n[6 3] 0 d');
    expect(c).toMatch(/h\nS\nQ/);
  });

  it('la opacidad del color, con un estado gráfico (uno por valor)', () => {
    const p = pdf('rect([0, 0], 10, 10, { fill: "rgba(255, 0, 0, 0.5)" });\nrect([20, 0], 10, 10, { fill: "rgba(0, 0, 255, 0.5)", stroke: "rgba(0, 0, 0, 0.25)" });');
    expect(p).toContain('/Resources << /ExtGState << /G0 << /ca 0.5 >> /G1 << /CA 0.25 >> >> >>');
    expect(content(p).match(/\/G0 gs/g)).toHaveLength(2);
  });

  it('un color que no entiende sale negro', () => {
    expect(content(pdf('rect([0, 0], 10, 10, { fill: "hsl(0, 100%, 50%)" });'))).toContain('0 0 0 rg');
  });

  it('línea por dentro (recorte de la figura) y por fuera (par-impar con un rectángulo que la contiene)', () => {
    const inside = content(pdf('rect([0, 0], 100, 50, { fill: null, stroke: "black", strokeWidth: 4, strokeAlign: "inside" });'));
    expect(inside).toMatch(/8 w[^]*h\nW n\n0 0 m[^]*h\nS/);
    const outside = content(pdf('rect([0, 0], 100, 50, { fill: null, stroke: "black", strokeWidth: 4, strokeAlign: "outside" });'));
    expect(outside).toMatch(/-48 -48 196 146 re\n0 0 m[^]*h\nW\* n/);
  });

  it('la matriz de cada objeto y el recorte de un texto que no cabe', () => {
    expect(content(pdf('push();\ntranslate(10, 20);\nrect([0, 0], 10, 10, { fill: "red" });\npop();'))).toContain('q\n1 0 0 1 10 20 cm');
    expect(content(pdf('textBox([0, 0, 200, 50], "Uno\\nDos\\nTres", { size: 20, overflow: "clip", warn: false, fill: "black" });'))).toContain('0 0 200 50 re W n');
  });

  it('las cotas imprimibles, con el número como contornos (sin fuentes)', () => {
    const p = pdf('const a = point(0, 0);\nconst b = point(120, 0);\nline(a, b);\nkeepDistance(a, b, 120, { print: true });');
    expect(p).not.toContain('/Font');
    expect(p).not.toContain('BT');
    expect(content(p)).toContain('[] 0 d');
  });
});

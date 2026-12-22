// Exportación a PDF: la lista de dibujo (render/display.js) escrita como un PDF
// de una página, sin bibliotecas. 1 px del dibujo = 0,75 pt (96 ppp, como en
// CSS): un dibujo de 600 × 400 sale de 15,9 × 10,6 cm. Las letras van como
// contornos, sin fuentes incrustadas. Todo el archivo es ASCII.

import { displayList } from '../render/display.js';
import { parseColor } from '../color.js';
import { num } from './svg.js';

/** Puntos PDF por px del dibujo. */
export const PT_PER_PX = 0.75;

const CAP = { butt: 0, round: 1, square: 2 };
const JOIN = { miter: 0, round: 1, bevel: 2 };

/** Órdenes M/L/C/Z en el lenguaje de los contenidos del PDF. */
export function pdfPath(cmds) {
  return cmds
    .map((c) => {
      if (c[0] === 'M') return `${num(c[1])} ${num(c[2])} m`;
      if (c[0] === 'L') return `${num(c[1])} ${num(c[2])} l`;
      if (c[0] === 'C') return `${c.slice(1).map(num).join(' ')} c`;
      return 'h';
    })
    .join('\n');
}

/**
 * Contenido de la página y los estados gráficos (opacidades) que usa. color:
 * intérprete de colores CSS -> { r, g, b, a } o null (lo que no entiende sale
 * negro).
 */
function pageContent(scene, color, H) {
  const b = scene.bounds;
  const k = PT_PER_PX;
  const alphas = new Map(); // «/ca 0.5» (relleno) o «/CA 0.5» (línea) -> nombre del estado gráfico
  const rgb = (css, op) => {
    const c = color(css) || { r: 0, g: 0, b: 0, a: 1 };
    let s = `${[c.r, c.g, c.b].map((v) => num(v / 255)).join(' ')} ${op}`;
    const a = Math.max(0, Math.min(1, c.a ?? 1));
    if (a < 1) {
      const key = `/${op === 'rg' ? 'ca' : 'CA'} ${num(a)}`;
      if (!alphas.has(key)) alphas.set(key, `G${alphas.size}`);
      s += `\n/${alphas.get(key)} gs`;
    }
    return s;
  };
  // del documento (y hacia abajo, en px) a la página (y hacia arriba, en pt)
  const out = [`${num(k)} 0 0 ${num(-k)} ${num(-b.x * k)} ${num(H + b.y * k)} cm`];
  for (const op of displayList(scene)) {
    const path = pdfPath(op.cmds);
    out.push('q');
    out.push(`${op.matrix.map(num).join(' ')} cm`);
    if (op.clip) out.push(`${num(op.clip.x)} ${num(op.clip.y)} ${num(op.clip.w)} ${num(op.clip.h)} re W n`);
    if (op.type === 'fill') out.push(rgb(op.color, 'rg'), path, 'f');
    else {
      out.push(rgb(op.color, 'RG'));
      out.push(`${num(op.align === 'center' ? op.width : op.width * 2)} w ${CAP[op.cap] ?? 1} J ${JOIN[op.join] ?? 1} j ${num(op.miter)} M`);
      const dash = op.dash && op.dash.some((x) => x > 0) ? op.dash : null;
      out.push(dash ? `[${dash.map(num).join(' ')}] 0 d` : '[] 0 d');
      // por dentro o por fuera: el doble de gruesa, recortada por la figura (o por lo de fuera)
      if (op.align === 'inside') out.push(path, 'W n');
      else if (op.align === 'outside') out.push(`${num(op.outer.x)} ${num(op.outer.y)} ${num(op.outer.w)} ${num(op.outer.h)} re`, path, 'W* n');
      out.push(path, 'S');
    }
    out.push('Q');
  }
  const gs = [...alphas].map(([key, name]) => `/${name} << ${key} >>`);
  return { content: out.join('\n') + '\n', gs };
}

/** Texto del PDF de una escena (ASCII: cada carácter, un byte). */
export function sceneToPdf(scene, { color = parseColor } = {}) {
  const b = scene.bounds;
  const W = b.w * PT_PER_PX;
  const H = b.h * PT_PER_PX;
  const { content, gs } = pageContent(scene, color, H);
  const resources = gs.length ? `<< /ExtGState << ${gs.join(' ')} >> >>` : '<< >>';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(W)} ${num(H)}] /Resources ${resources} /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    '<< /Producer (Trazo) >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

export const pdfExporter = {
  id: 'pdf',
  label: 'PDF',
  extension: 'pdf',

  /** @returns {Promise<Blob>} */
  async export(scene) {
    return new Blob([sceneToPdf(scene)], { type: 'application/pdf' });
  },
};

// Cotas imprimibles: las de keepDistance/keepAngle/measure* con { print: true }.
// Forman parte del dibujo: se pintan con un estilo técnico fijo (línea fina
// negra, flechas y el número), en unidades del documento, así salen igual en
// el visor y en el PNG. Aquí solo se calcula su geometría; las pinta
// render/canvas.js.

import { sketchDims } from './sketch.js';
import { contentBounds, documentBounds } from './scene.js';

/** Estilo fijo, en unidades del documento. */
export const PRINT_DIM = { off: 16, arrow: 6, font: 11, gap: 3, over: 3, color: '#000', width: 0.75 };

// ancho aproximado del número (sin lienzo para medirlo: en el Worker y en los tests)
const textWidth = (t) => t.length * PRINT_DIM.font * 0.6;

/**
 * Geometría de una cota imprimible (de sketchDims), en coordenadas del documento:
 *   lineal: { kind, a2, b2, off, short, refs: [[p, q]], ext, at, angle, text, box }
 *   ángulo: { kind, c, r, a0, a1, arrows, ext, at, angle: 0, text, box }
 * `at` es el centro del número y `angle` su giro (siempre legible).
 */
export function printDimLayout(dm) {
  const { off: OFF, arrow: L, font: F, gap, over } = PRINT_DIM;
  const tw = textWidth(dm.text) + 4;
  const pts = [];
  let out = null;
  if (dm.kind === 'linear') {
    const { a: A, b: B } = dm;
    const len = Math.hypot(B.x - A.x, B.y - A.y);
    if (len < 1e-9) return null;
    const ux = (B.x - A.x) / len;
    const uy = (B.y - A.y) / len;
    // a un lado (el mismo que en el visor: side +1, a la izquierda de a→b)
    const off = (dm.side ?? 1) * OFF;
    const n = { x: uy, y: -ux };
    const a2 = { x: A.x + n.x * off, y: A.y + n.y * off };
    const b2 = { x: B.x + n.x * off, y: B.y + n.y * off };
    const sg = Math.sign(off);
    const refs = off
      ? [A, B].map((p, i) => {
          const q = i ? b2 : a2;
          return [{ x: p.x + n.x * gap * sg, y: p.y + n.y * gap * sg }, { x: q.x + n.x * over * sg, y: q.y + n.y * over * sg }];
        })
      : [];
    // el número se lee desde abajo o desde la derecha (como en un plano)
    let angle = Math.atan2(uy, ux);
    if (angle >= Math.PI / 2 - 1e-9) angle -= Math.PI;
    else if (angle < -Math.PI / 2 - 1e-9) angle += Math.PI;
    const short = len < tw + 2 * L + 4;
    let at;
    if (short) {
      // no cabe entre las flechas: detrás de b, en la prolongación de la línea
      const k = L + 4 + tw / 2;
      at = { x: b2.x + ux * k, y: b2.y + uy * k };
    } else {
      // junto a la línea, por fuera de la figura (sin desplazamiento: encima, según se lee)
      let up = { x: Math.sin(angle), y: -Math.cos(angle) };
      if (off && (up.x * n.x + up.y * n.y) * sg < 0) up = { x: -up.x, y: -up.y };
      at = { x: (a2.x + b2.x) / 2 + up.x * F * 0.7, y: (a2.y + b2.y) / 2 + up.y * F * 0.7 };
    }
    const e = short ? L + 4 : 0;
    pts.push({ x: a2.x - ux * e, y: a2.y - uy * e }, { x: b2.x + ux * e, y: b2.y + uy * e }, ...refs.flat());
    out = { kind: 'linear', a2, b2, off, short, refs, ext: dm.ext || [], at, angle };
  } else if (dm.kind === 'angle') {
    const c = dm.c;
    const r = Math.max(14, Math.min(40, (dm.len || 0) * 0.5));
    const mid = (dm.a0 + dm.a1) / 2;
    // fuera del arco, en la bisectriz: tan lejos como mide el número en esa dirección
    const lr = r + 3 + Math.abs(Math.cos(mid)) * (tw / 2) + Math.abs(Math.sin(mid)) * (F / 2);
    const at = { x: c.x + lr * Math.cos(mid), y: c.y + lr * Math.sin(mid) };
    const n = 12;
    for (let i = 0; i <= n; i++) {
      const t = dm.a0 + ((dm.a1 - dm.a0) * i) / n;
      pts.push({ x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) });
    }
    out = { kind: 'angle', c, r, a0: dm.a0, a1: dm.a1, arrows: Math.abs(dm.a1 - dm.a0) * r > 2.5 * L, ext: dm.ext || [], at, angle: 0 };
  } else return null;
  for (const s of out.ext) pts.push(s.a, s.b);
  // caja del número (girada)
  const cs = Math.cos(out.angle);
  const sn = Math.sin(out.angle);
  for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = (dx * tw) / 2;
    const y = (dy * F) / 2;
    pts.push({ x: out.at.x + x * cs - y * sn, y: out.at.y + x * sn + y * cs });
  }
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  out.box = { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
  out.text = dm.text;
  return out;
}

/**
 * Pone en run.scene.printDims las cotas imprimibles y, si el documento es de
 * tamaño automático, lo agranda para que quepan (con el mismo margen).
 */
export function attachPrintDims(run, margin) {
  const scene = run.scene;
  if (!scene) return;
  scene.printDims = [];
  if (!run.sketch || !(run.sketch.constraints || []).some((c) => c.print)) return;
  scene.printDims = sketchDims(run)
    .filter((d) => d.print)
    .map(printDimLayout)
    .filter(Boolean);
  if (!scene.autoSize || !scene.printDims.length) return;
  const boxes = scene.printDims.map((d) => d.box);
  const c = contentBounds(scene.items);
  if (c) boxes.push(c);
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  scene.bounds = documentBounds({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, margin);
  scene.width = scene.bounds.w;
  scene.height = scene.bounds.h;
}

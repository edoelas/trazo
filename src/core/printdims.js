// Cotas imprimibles: las de keepDistance/keepAngle/measure* con { print: true }.
// Forman parte del dibujo: se pintan con un estilo técnico (línea fina negra,
// flechas y el número), en unidades del documento, así salen igual en el
// visor y en el PNG. Su tamaño crece con el dibujo (printDimScale), para que
// ocupen siempre la misma parte de la imagen. Aquí solo se calcula su
// geometría; las convierte en órdenes de dibujo render/display.js.

import { sketchDims } from './sketch.js';
import { contentBounds, documentBounds } from './scene.js';

/** Estilo para un dibujo de PRINT_DIM_REF unidades (escala 1), en unidades del documento. */
export const PRINT_DIM = { off: 16, arrow: 6, font: 11, gap: 3, over: 3, color: '#000', width: 0.75 };
/** Lado mayor del dibujo con el que las cotas tienen el tamaño de PRINT_DIM. */
export const PRINT_DIM_REF = 400;

/**
 * Escala de las cotas: el lado mayor del dibujo (el de size() o, si es
 * automático, lo dibujado, sin contar las cotas) entre PRINT_DIM_REF, por el
 * factor de Ajustes (1 = automático).
 */
export function printDimScale(scene, factor = 1) {
  const b = scene.autoSize ? contentBounds(scene.items) : { w: scene.width, h: scene.height };
  const side = b ? Math.max(b.w, b.h) : 0;
  const f = Number.isFinite(factor) && factor > 0 ? factor : 1;
  return (side > 1e-9 ? side / PRINT_DIM_REF : 1) * f;
}

/** Cara del número de las cotas (Inter normal): se dibuja con sus contornos en todos los formatos. */
export const PRINT_DIM_FACE = 'sans-400-normal';
/** Altura de las mayúsculas de Inter en em: el número se centra en ella. */
const CAP = 0.727;

/**
 * Letras del número, con las medidas de la fuente (fonts: las de workerFonts):
 * { w, glyphs: [{ ch, x }] }, x desde el principio del número, en px de tamaño F.
 * Sin medidas (algunos tests), un ancho aproximado y sin letras.
 */
export function labelGlyphs(text, F, fonts) {
  const f = fonts?.faces?.[PRINT_DIM_FACE];
  if (!f) return { w: text.length * F * 0.6, glyphs: null };
  const index = new Map();
  for (let i = 0; i < fonts.chars.length; i++) index.set(fonts.chars[i], i);
  const kern = new Map();
  for (let i = 0; i < f.kern.length; i += 3) kern.set(f.kern[i] * 1024 + f.kern[i + 1], f.kern[i + 2]);
  const u = F / f.upm;
  const glyphs = [];
  let x = 0;
  let prev = -1;
  for (const ch of text) {
    let i = index.get(ch);
    const draw = i === undefined ? '?' : ch;
    if (i === undefined) i = index.get('?');
    if (prev >= 0) x += (kern.get(prev * 1024 + i) || 0) * u;
    glyphs.push({ ch: draw, x });
    x += f.adv[i] * u;
    prev = i;
  }
  return { w: x, glyphs };
}

/**
 * Geometría de una cota imprimible (de sketchDims), en coordenadas del documento:
 *   lineal: { kind, a2, b2, off, short, refs: [[p, q]], ext, at, angle, text, box }
 *   ángulo: { kind, c, r, a0, a1, arrows, ext, at, angle: 0, text, box }
 * `at` es el centro del número y `angle` su giro (siempre legible). `k` es la
 * escala de las medidas de PRINT_DIM (printDimScale).
 */
export function printDimLayout(dm, k = 1, fonts = null) {
  const OFF = PRINT_DIM.off * k;
  const L = PRINT_DIM.arrow * k;
  const F = PRINT_DIM.font * k;
  const gap = PRINT_DIM.gap * k;
  const over = PRINT_DIM.over * k;
  const label = labelGlyphs(dm.text, F, fonts);
  const tw = label.w + 4 * k;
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
    const short = len < tw + 2 * L + 4 * k;
    let at;
    if (short) {
      // no cabe entre las flechas: detrás de b, en la prolongación de la línea
      const d = L + 4 * k + tw / 2;
      at = { x: b2.x + ux * d, y: b2.y + uy * d };
    } else {
      // junto a la línea, por fuera de la figura (sin desplazamiento: encima, según se lee)
      let up = { x: Math.sin(angle), y: -Math.cos(angle) };
      if (off && (up.x * n.x + up.y * n.y) * sg < 0) up = { x: -up.x, y: -up.y };
      at = { x: (a2.x + b2.x) / 2 + up.x * F * 0.7, y: (a2.y + b2.y) / 2 + up.y * F * 0.7 };
    }
    const e = short ? L + 4 * k : 0;
    pts.push({ x: a2.x - ux * e, y: a2.y - uy * e }, { x: b2.x + ux * e, y: b2.y + uy * e }, ...refs.flat());
    out = { kind: 'linear', a2, b2, off, short, refs, ext: dm.ext || [], at, angle };
  } else if (dm.kind === 'angle') {
    const c = dm.c;
    let r = Math.max(14 * k, Math.min(40 * k, (dm.len || 0) * 0.5));
    // un ángulo estrecho, con el arco más abierto: que quepan sus flechas (como mucho, 100)
    r = Math.max(r, Math.min(100 * k, (3 * L) / Math.max(1e-3, Math.abs(dm.a1 - dm.a0))));
    const mid = (dm.a0 + dm.a1) / 2;
    // fuera del arco, en la bisectriz: tan lejos como mide el número en esa dirección
    const lr = r + 3 * k + Math.abs(Math.cos(mid)) * (tw / 2) + Math.abs(Math.sin(mid)) * (F / 2);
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
  out.k = k;
  // letras centradas en at (en el sistema girado del número), base en la mitad de las mayúsculas
  if (label.glyphs) out.label = { size: F, x: -label.w / 2, y: (F * CAP) / 2, glyphs: label.glyphs };
  return out;
}

/**
 * Pone en run.scene.printDims las cotas imprimibles y, si el documento es de
 * tamaño automático, lo agranda para que quepan (con el mismo margen). margin y
 * factor (el tamaño sobre el automático, 1 = 100 %) son los de Ajustes: si el
 * código llamó a options(), mandan los suyos. fonts: medidas de las fuentes
 * (workerFonts), para medir y colocar las letras del número.
 */
export function attachPrintDims(run, margin, factor = 1, fonts = null) {
  const scene = run.scene;
  if (!scene) return;
  margin = scene.options?.margin ?? margin;
  factor = scene.options?.dimScale ?? factor;
  scene.printDims = [];
  if (!run.sketch || !(run.sketch.constraints || []).some((c) => c.print)) return;
  const k = printDimScale(scene, factor);
  scene.printDims = sketchDims(run)
    .filter((d) => d.print)
    .map((d) => printDimLayout(d, k, fonts))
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

// Pintado de la escena con Canvas 2D.
//
// Lo usan tanto el visor como la exportación a PNG, así lo que se ve es
// exactamente lo que se exporta. Pinta la lista de dibujo de render/display.js,
// la misma que el SVG y el PDF. Los objetos guía (point) no se pintan aquí:
// los dibuja el visor como tiradores.

import { multiply } from '../core/scene.js';
import { displayList, printDimOps, pathCommands, isFillable, dashPattern } from './display.js';

export { isFillable, dashPattern };

const HAS_PATH2D = typeof Path2D !== 'undefined';
const paths = new WeakMap();

function toPath2D(cmds) {
  const p = new Path2D();
  for (const c of cmds) {
    if (c[0] === 'M') p.moveTo(c[1], c[2]);
    else if (c[0] === 'L') p.lineTo(c[1], c[2]);
    else if (c[0] === 'C') p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else p.closePath();
  }
  return p;
}

/** Path2D de unas órdenes (se guarda: las de los textos no cambian), o null sin Path2D (tests). */
function pathOf(cmds) {
  if (!HAS_PATH2D) return null;
  let p = paths.get(cmds);
  if (!p) paths.set(cmds, (p = toPath2D(cmds)));
  return p;
}

/** Copia las órdenes en el trazado actual del contexto. */
function trace(ctx, cmds) {
  for (const c of cmds) {
    if (c[0] === 'M') ctx.moveTo(c[1], c[2]);
    else if (c[0] === 'L') ctx.lineTo(c[1], c[2]);
    else if (c[0] === 'C') ctx.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else ctx.closePath();
  }
}

/** Zona para seleccionar y resaltar: los textos, por su caja (o lo que ocupan sus líneas). */
export function hitPath(item) {
  if (item.kind !== 'text') {
    const cmds = pathCommands(item);
    return cmds ? toPath2D(cmds) : null;
  }
  const b = item.box && item.box.w != null && item.box.h != null ? item.box : item.bounds;
  const p = new Path2D();
  p.rect(b.x, b.y, Math.max(b.w, 1), Math.max(b.h, 1));
  return p;
}

export function setMatrix(ctx, m) {
  ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
}

/**
 * Pinta una orden de la lista de dibujo. Una línea por dentro o por fuera se
 * pinta el doble de gruesa y se recorta la mitad que sobra.
 */
export function drawOp(ctx, op, base = [1, 0, 0, 1, 0, 0]) {
  ctx.save();
  setMatrix(ctx, multiply(base, op.matrix));
  if (op.clip) {
    ctx.beginPath();
    ctx.rect(op.clip.x, op.clip.y, op.clip.w, op.clip.h);
    ctx.clip();
  }
  const path = pathOf(op.cmds);
  const go = (fn, ...args) => {
    if (path) ctx[fn](path, ...args);
    else {
      ctx.beginPath();
      trace(ctx, op.cmds);
      ctx[fn](...args);
    }
  };
  if (op.type === 'fill') {
    ctx.fillStyle = op.color;
    go('fill');
  } else {
    ctx.strokeStyle = op.color;
    ctx.lineCap = op.cap;
    ctx.lineJoin = op.join;
    ctx.miterLimit = op.miter;
    ctx.setLineDash(op.dash || []);
    if (op.align !== 'center') {
      if (op.align === 'inside') go('clip', 'nonzero');
      else {
        ctx.beginPath();
        ctx.rect(op.outer.x, op.outer.y, op.outer.w, op.outer.h);
        trace(ctx, op.cmds);
        ctx.clip('evenodd');
      }
      ctx.lineWidth = op.width * 2;
    } else ctx.lineWidth = op.width;
    go('stroke');
  }
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} scene
 * @param {{ base?: number[], area?: {x,y,w,h}, printDims?: boolean }} opts
 *   base: matriz mundo -> píxeles del canvas
 *   area: zona que cubren los fondos (por defecto, el documento)
 *   printDims: pintar las cotas imprimibles (en el PNG y en la previsualización;
 *   al editar, el visor pinta las suyas)
 */
export function renderScene(ctx, scene, { base = [1, 0, 0, 1, 0, 0], area = scene.bounds, printDims = true } = {}) {
  for (const op of displayList(scene, { area, printDims })) drawOp(ctx, op, base);
}

/** Cotas imprimibles (geometría de core/printdims.js), con su estilo técnico. */
export function drawPrintDims(ctx, dims, base = [1, 0, 0, 1, 0, 0]) {
  for (const op of printDimOps(dims)) drawOp(ctx, op, base);
}

// Pintado de la escena con Canvas 2D.
//
// Lo usan tanto el visor como la exportación a PNG, así lo que se ve es
// exactamente lo que se exporta. Los objetos guía (point) no se pintan aquí:
// los dibuja el visor como tiradores.

import { multiply, closedShape } from '../core/scene.js';
import { glyphCommands, hasOutlines, unitsPerEm } from '../core/glyphs.js';
import { PRINT_DIM } from '../core/printdims.js';

const textPaths = new WeakMap();

/**
 * Letras de un texto como trazados, uno por color (con marcado, cada tramo
 * puede tener el suyo; null: el relleno del objeto). Incluye las rayas de
 * subrayado y tachado. Devuelve { all, parts: [{ path, color }] }.
 */
function textPaths_(item) {
  if (textPaths.has(item)) return textPaths.get(item);
  const styles = item.styles || [{ face: item.face, c: null }];
  const all = new Path2D();
  const byColor = new Map();
  const part = (c) => {
    if (!byColor.has(c)) byColor.set(c, new Path2D());
    return byColor.get(c);
  };
  const ready = styles.every((st) => hasOutlines(st.face));
  if (ready) {
    for (const l of item.lines) {
      const chars = [...l.t];
      const runs = l.runs || [[0, 0]];
      let r = 0;
      chars.forEach((ch, j) => {
        while (r + 1 < runs.length && runs[r + 1][0] <= j) r++;
        const st = styles[runs[r][1]];
        const cmds = glyphCommands(st.face, ch);
        if (!cmds) return;
        const u = item.size / unitsPerEm(st.face);
        const ox = l.x + l.gx[j];
        const oy = l.y;
        for (const p of [all, part(st.c)]) {
          for (const c of cmds) {
            if (c[0] === 'M') p.moveTo(ox + c[1] * u, oy - c[2] * u);
            else if (c[0] === 'L') p.lineTo(ox + c[1] * u, oy - c[2] * u);
            else if (c[0] === 'C') p.bezierCurveTo(ox + c[1] * u, oy - c[2] * u, ox + c[3] * u, oy - c[4] * u, ox + c[5] * u, oy - c[6] * u);
            else p.closePath();
          }
        }
      });
      for (const [x0, x1, dy, th, si] of l.deco || []) {
        for (const p of [all, part(styles[si].c)]) p.rect(l.x + x0, l.y + dy - th / 2, x1 - x0, th);
      }
    }
    const res = { all, parts: [...byColor].map(([color, path]) => ({ path, color })) };
    textPaths.set(item, res); // sin contornos todavía: no se guarda, se reintenta
    return res;
  }
  return { all, parts: [] };
}

/** Trazado en coordenadas locales del objeto, o null si no tiene geometría. */
function shapePath(item) {
  const p = new Path2D();
  switch (item.kind) {
    case 'text':
      return textPaths_(item).all;
    case 'path':
      for (const s of item.segs) {
        if (s.type === 'M') p.moveTo(s.p.x, s.p.y);
        else if (s.type === 'L') p.lineTo(s.p.x, s.p.y);
        else if (s.type === 'C') p.bezierCurveTo(s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.p.x, s.p.y);
        else if (s.type === 'Z') p.closePath();
      }
      return p;
    default:
      return null;
  }
}

/** Zona para seleccionar y resaltar: los textos, por su caja (o lo que ocupan sus líneas). */
export function hitPath(item) {
  if (item.kind !== 'text') return shapePath(item);
  const b = item.box && item.box.w != null && item.box.h != null ? item.box : item.bounds;
  const p = new Path2D();
  p.rect(b.x, b.y, Math.max(b.w, 1), Math.max(b.h, 1));
  return p;
}

/** Un trazo abierto (end) es una línea: no se rellena. */
export function isFillable(item) {
  return item.kind !== 'path' || item.closed;
}

/**
 * Pinta la línea de un objeto con su estilo completo: discontinuas (en veces el
 * grosor), extremos, esquinas y posición respecto al borde. Por dentro o por
 * fuera se pinta el doble de gruesa y se recorta la mitad que sobra; en una
 * línea abierta no hay dentro ni fuera y va centrada.
 */
function strokePath(ctx, path, item) {
  const st = item.style;
  const w = st.strokeWidth;
  const align = closedShape(item) ? st.strokeAlign || 'center' : 'center';
  ctx.save();
  ctx.strokeStyle = st.stroke;
  ctx.lineCap = st.lineCap || 'round';
  ctx.lineJoin = st.lineJoin || 'round';
  ctx.miterLimit = 10;
  ctx.setLineDash(st.dash ? dashPattern(st.dash, w, ctx.lineCap) : []);
  if (align !== 'center') {
    if (align === 'inside') ctx.clip(path, 'nonzero');
    else {
      const out = new Path2D();
      out.rect(-1e7, -1e7, 2e7, 2e7);
      out.addPath(path);
      ctx.clip(out, 'evenodd');
    }
    ctx.lineWidth = w * 2;
  } else ctx.lineWidth = w;
  ctx.stroke(path);
  ctx.restore();
}

/**
 * Longitudes en píxeles del patrón (en veces el grosor). Un tramo dibujado de longitud 0 es un
 * punto gracias al extremo redondo o cuadrado; con extremo cortado no se vería nada, así que se
 * dibuja como un punto cuadrado de un grosor, que se toma del hueco siguiente (igual que «cuadrado»).
 */
export function dashPattern(dash, w, cap = 'round') {
  let d = dash;
  if (cap === 'butt' && d.some((x, i) => i % 2 === 0 && x === 0)) {
    if (d.length % 2) d = [...d, ...d]; // patrón par: dibujado, hueco, dibujado, hueco…
    d = d.map((x, i) => (i % 2 === 0 ? (x === 0 ? 1 : x) : Math.max(0, x - (d[i - 1] === 0 ? 1 : 0))));
  }
  return d.map((x) => x * w);
}

export function setMatrix(ctx, m) {
  ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} scene
 * @param {{ base?: number[], area?: {x,y,w,h} }} opts
 *   base: matriz mundo -> píxeles del canvas
 *   area: zona que cubren los fondos (por defecto, el documento)
 */
export function renderScene(ctx, scene, { base = [1, 0, 0, 1, 0, 0], area = scene.bounds, printDims = true } = {}) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (scene.background) {
    setMatrix(ctx, base);
    ctx.fillStyle = scene.background;
    ctx.fillRect(area.x, area.y, area.w, area.h);
  }
  for (const item of scene.items) {
    if (item.guide || item.construction) continue; // construcción: no se pinta
    if (item.kind === 'background') {
      setMatrix(ctx, base);
      ctx.fillStyle = item.style.fill;
      ctx.fillRect(area.x, area.y, area.w, area.h);
      continue;
    }
    const path = shapePath(item);
    if (!path) continue;
    setMatrix(ctx, multiply(base, item.matrix));
    const { fill, stroke, strokeWidth } = item.style;
    if (item.clip) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(item.clip.x, item.clip.y, item.clip.w, item.clip.h);
      ctx.clip();
    }
    if (item.kind === 'text') {
      // cada color de su marcado por separado (null: el relleno del objeto)
      for (const { path: p, color } of textPaths_(item).parts) {
        const c = color ?? fill;
        if (!c) continue;
        ctx.fillStyle = c;
        ctx.fill(p);
      }
    } else if (fill && isFillable(item)) {
      ctx.fillStyle = fill;
      ctx.fill(path);
    }
    if (stroke && strokeWidth > 0) strokePath(ctx, path, item);
    if (item.clip) ctx.restore();
  }
  // cotas imprimibles: en el PNG y en la previsualización (al editar, el visor pinta las suyas)
  if (printDims && scene.printDims && scene.printDims.length) drawPrintDims(ctx, scene.printDims, base);
  ctx.restore();
}

/** Cotas imprimibles (geometría de core/printdims.js), con su estilo técnico a la escala de cada una (d.k). */
export function drawPrintDims(ctx, dims, base = [1, 0, 0, 1, 0, 0]) {
  const { color } = PRINT_DIM;
  let L = PRINT_DIM.arrow;
  ctx.save();
  setMatrix(ctx, base);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'butt';
  const arrow = (tip, ang) => {
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x - L * Math.cos(ang - 0.3), tip.y - L * Math.sin(ang - 0.3));
    ctx.lineTo(tip.x - L * Math.cos(ang + 0.3), tip.y - L * Math.sin(ang + 0.3));
    ctx.closePath();
    ctx.fill();
  };
  const line = (p, q) => {
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
  };
  for (const d of dims) {
    const k = d.k ?? 1;
    L = PRINT_DIM.arrow * k;
    ctx.lineWidth = PRINT_DIM.width * k;
    // prolongaciones de los lados (el pie de la cota cae fuera): a trazos
    if (d.ext.length) {
      ctx.setLineDash([2 * k, 2 * k]);
      for (const s of d.ext) line(s.a, s.b);
      ctx.setLineDash([]);
    }
    if (d.kind === 'linear') {
      for (const [p, q] of d.refs) line(p, q);
      const ang = Math.atan2(d.b2.y - d.a2.y, d.b2.x - d.a2.x);
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      if (d.short) {
        const e = L + 4 * k;
        line({ x: d.a2.x - ux * e, y: d.a2.y - uy * e }, { x: d.b2.x + ux * e, y: d.b2.y + uy * e });
        arrow(d.b2, ang + Math.PI);
        arrow(d.a2, ang);
      } else {
        line(d.a2, d.b2);
        arrow(d.b2, ang);
        arrow(d.a2, ang + Math.PI);
      }
    } else {
      const ccw = d.a1 < d.a0;
      ctx.beginPath();
      ctx.arc(d.c.x, d.c.y, d.r, d.a0, d.a1, ccw);
      ctx.stroke();
      if (d.arrows) {
        arrow({ x: d.c.x + d.r * Math.cos(d.a1), y: d.c.y + d.r * Math.sin(d.a1) }, d.a1 + (ccw ? -Math.PI / 2 : Math.PI / 2));
        arrow({ x: d.c.x + d.r * Math.cos(d.a0), y: d.c.y + d.r * Math.sin(d.a0) }, d.a0 + (ccw ? Math.PI / 2 : -Math.PI / 2));
      }
    }
    setMatrix(ctx, multiply(base, [Math.cos(d.angle), Math.sin(d.angle), -Math.sin(d.angle), Math.cos(d.angle), d.at.x, d.at.y]));
    ctx.font = `${PRINT_DIM.font * k}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(d.text, 0, 0);
    setMatrix(ctx, base);
  }
  ctx.restore();
}

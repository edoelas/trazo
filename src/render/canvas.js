// Pintado de la escena con Canvas 2D.
//
// Lo usan tanto el visor como la exportación a PNG, así lo que se ve es
// exactamente lo que se exporta. Los objetos guía (point) no se pintan aquí:
// los dibuja el visor como tiradores.

import { multiply, closedShape } from '../core/scene.js';
import { glyphCommands, hasOutlines, unitsPerEm } from '../core/glyphs.js';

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
export function shapePath(item) {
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
export function strokePath(ctx, path, item) {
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
export function renderScene(ctx, scene, { base = [1, 0, 0, 1, 0, 0], area = scene.bounds } = {}) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (scene.background) {
    setMatrix(ctx, base);
    ctx.fillStyle = scene.background;
    ctx.fillRect(area.x, area.y, area.w, area.h);
  }
  for (const item of scene.items) {
    if (item.guide) continue;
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
  ctx.restore();
}

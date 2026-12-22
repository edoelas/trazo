// Lista de dibujo: la escena convertida en órdenes sencillas (rellenar o trazar
// un trazado, con su matriz y su recorte), sin depender del formato.
//
// La consumen el lienzo (visor y PNG), el SVG y el PDF: así los tres pintan lo
// mismo. Las letras van como contornos (de src/fonts/outlines), también el
// número de las cotas imprimibles (Inter).
//
// Una orden:
//   { type: 'fill', cmds, color, matrix, clip }
//   { type: 'stroke', cmds, color, width, cap, join, miter, dash, align, matrix, clip }
// cmds: [['M', x, y], ['L', x, y], ['C', x1, y1, x2, y2, x, y], ['Z']], en
// coordenadas locales; matrix [a, b, c, d, e, f] las lleva al documento; clip
// es un rectángulo { x, y, w, h } en las mismas coordenadas locales (o null).
// dash: longitudes ya en unidades (o null). align: 'center', 'inside' u
// 'outside' (por dentro o por fuera se traza el doble de grueso y se recorta
// la mitad que sobra). Por fuera, outer es un rectángulo que contiene la
// línea entera: el recorte es ese rectángulo menos la figura (par-impar).

import { closedShape } from '../core/scene.js';
import { glyphCommands, hasOutlines, unitsPerEm } from '../core/glyphs.js';
import { PRINT_DIM, PRINT_DIM_FACE } from '../core/printdims.js';

const ID = [1, 0, 0, 1, 0, 0];

/**
 * Longitudes del patrón de discontinuas (en veces el grosor w). Un tramo dibujado de longitud 0
 * es un punto gracias al extremo redondo o cuadrado; con extremo cortado no se vería nada, así
 * que se dibuja como un punto cuadrado de un grosor, que se toma del hueco siguiente.
 */
export function dashPattern(dash, w, cap = 'round') {
  let d = dash;
  if (cap === 'butt' && d.some((x, i) => i % 2 === 0 && x === 0)) {
    if (d.length % 2) d = [...d, ...d]; // patrón par: dibujado, hueco, dibujado, hueco…
    d = d.map((x, i) => (i % 2 === 0 ? (x === 0 ? 1 : x) : Math.max(0, x - (d[i - 1] === 0 ? 1 : 0))));
  }
  return d.map((x) => x * w);
}

/** Órdenes del contorno de un carácter, colocado en (ox, oy) (base) a tamaño `size`. */
function glyphAt(out, face, ch, size, ox, oy) {
  const cmds = glyphCommands(face, ch);
  if (!cmds) return;
  const u = size / unitsPerEm(face);
  for (const c of cmds) {
    if (c[0] === 'M' || c[0] === 'L') out.push([c[0], ox + c[1] * u, oy - c[2] * u]);
    else if (c[0] === 'C') out.push(['C', ox + c[1] * u, oy - c[2] * u, ox + c[3] * u, oy - c[4] * u, ox + c[5] * u, oy - c[6] * u]);
    else out.push(['Z']);
  }
}

const rectCmds = (x, y, w, h) => [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];

const textCache = new WeakMap();

/**
 * Letras de un texto como órdenes, una lista por color (con marcado, cada
 * tramo puede tener el suyo; null: el relleno del objeto), con las rayas de
 * subrayado y tachado: { ready, all, parts: [{ color, cmds }] }. ready es
 * false mientras no estén cargados los contornos de sus caras.
 */
export function textParts(item) {
  if (textCache.has(item)) return textCache.get(item);
  const styles = item.styles || [{ face: item.face, c: null }];
  if (!styles.every((st) => hasOutlines(st.face))) return { ready: false, all: [], parts: [] };
  const all = [];
  const byColor = new Map();
  const part = (c) => {
    if (!byColor.has(c)) byColor.set(c, []);
    return byColor.get(c);
  };
  for (const l of item.lines) {
    const runs = l.runs || [[0, 0]];
    let r = 0;
    [...l.t].forEach((ch, j) => {
      while (r + 1 < runs.length && runs[r + 1][0] <= j) r++;
      const st = styles[runs[r][1]];
      const p = part(st.c);
      const n = p.length;
      glyphAt(p, st.face, ch, item.size, l.x + l.gx[j], l.y);
      for (let i = n; i < p.length; i++) all.push(p[i]);
    });
    for (const [x0, x1, dy, th, si] of l.deco || []) {
      const cmds = rectCmds(l.x + x0, l.y + dy - th / 2, x1 - x0, th);
      part(styles[si].c).push(...cmds);
      all.push(...cmds);
    }
  }
  const res = { ready: true, all, parts: [...byColor].map(([color, cmds]) => ({ color, cmds })) };
  textCache.set(item, res); // sin contornos todavía no se guarda: se reintenta
  return res;
}

/** Trazado de un objeto en sus coordenadas locales, o null si no tiene geometría. */
export function pathCommands(item) {
  if (item.kind === 'text') return textParts(item).all;
  if (item.kind !== 'path') return null;
  return item.segs.map((s) => {
    if (s.type === 'M' || s.type === 'L') return [s.type, s.p.x, s.p.y];
    if (s.type === 'C') return ['C', s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.p.x, s.p.y];
    return ['Z'];
  });
}

/** Un trazo abierto (end) es una línea: no se rellena. */
export function isFillable(item) {
  return item.kind !== 'path' || item.closed;
}

/** Caja de unas órdenes (con los puntos de control), agrandada en m por cada lado. */
export function cmdsBox(cmds, m = 0) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of cmds) {
    for (let i = 1; i + 1 < c.length; i += 2) {
      x0 = Math.min(x0, c[i]);
      y0 = Math.min(y0, c[i + 1]);
      x1 = Math.max(x1, c[i]);
      y1 = Math.max(y1, c[i + 1]);
    }
  }
  if (x0 > x1) return null;
  return { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
}

/** Orden de trazar la línea de un objeto con su estilo completo. */
function strokeOp(item, cmds, matrix, clip) {
  const st = item.style;
  const cap = st.lineCap || 'round';
  // en una línea abierta no hay dentro ni fuera: va centrada
  const align = closedShape(item) ? st.strokeAlign || 'center' : 'center';
  return {
    type: 'stroke',
    cmds,
    color: st.stroke,
    width: st.strokeWidth,
    cap,
    join: st.lineJoin || 'round',
    miter: 10,
    dash: st.dash ? dashPattern(st.dash, st.strokeWidth, cap) : null,
    align,
    // (las esquinas en punta pueden salir hasta miter veces el grosor)
    outer: align === 'outside' ? cmdsBox(cmds, st.strokeWidth * 12) : null,
    matrix,
    clip,
  };
}

/** Órdenes de un objeto de la escena (sin los fondos ni la construcción). */
export function itemOps(item) {
  const cmds = pathCommands(item);
  if (!cmds || !cmds.length) return [];
  const { fill, stroke, strokeWidth } = item.style;
  const matrix = item.matrix || ID;
  const clip = item.clip || null;
  const ops = [];
  if (item.kind === 'text') {
    // cada color de su marcado por separado (null: el relleno del objeto)
    for (const { color, cmds: c } of textParts(item).parts) {
      const col = color ?? fill;
      if (col) ops.push({ type: 'fill', cmds: c, color: col, matrix, clip });
    }
  } else if (fill && isFillable(item)) ops.push({ type: 'fill', cmds, color: fill, matrix, clip });
  if (stroke && strokeWidth > 0) ops.push(strokeOp(item, cmds, matrix, clip));
  return ops;
}

/** Arco de circunferencia como curvas de Bézier (tramos de 90° como mucho), sin el M inicial. */
export function arcCmds(cx, cy, r, a0, a1) {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9));
  const da = (a1 - a0) / n;
  const t = (4 / 3) * Math.tan(da / 4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = a0 + da * i;
    const e = s + da;
    const [cs, ss, ce, se] = [Math.cos(s), Math.sin(s), Math.cos(e), Math.sin(e)];
    out.push(['C', cx + r * (cs - t * ss), cy + r * (ss + t * cs), cx + r * (ce + t * se), cy + r * (se - t * ce), cx + r * ce, cy + r * se]);
  }
  return out;
}

/**
 * Órdenes de las cotas imprimibles (geometría de core/printdims.js), con su
 * estilo técnico a la escala de cada una (d.k): líneas finas, flechas
 * rellenas y el número con los contornos de Inter.
 */
export function printDimOps(dims) {
  const { color } = PRINT_DIM;
  const ops = [];
  for (const d of dims) {
    const k = d.k ?? 1;
    const L = PRINT_DIM.arrow * k;
    const line = (cmds, dash = null) =>
      ops.push({ type: 'stroke', cmds, color, width: PRINT_DIM.width * k, cap: 'butt', join: 'round', miter: 10, dash, align: 'center', matrix: ID, clip: null });
    const seg = (p, q) => [['M', p.x, p.y], ['L', q.x, q.y]];
    const arrows = [];
    const arrow = (tip, ang) =>
      arrows.push(
        ['M', tip.x, tip.y],
        ['L', tip.x - L * Math.cos(ang - 0.3), tip.y - L * Math.sin(ang - 0.3)],
        ['L', tip.x - L * Math.cos(ang + 0.3), tip.y - L * Math.sin(ang + 0.3)],
        ['Z'],
      );
    // prolongaciones de los lados (el pie de la cota cae fuera): a trazos
    if (d.ext.length) line(d.ext.flatMap((s) => seg(s.a, s.b)), [2 * k, 2 * k]);
    if (d.kind === 'linear') {
      const ang = Math.atan2(d.b2.y - d.a2.y, d.b2.x - d.a2.x);
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      const cmds = d.refs.flatMap(([p, q]) => seg(p, q));
      if (d.short) {
        const e = L + 4 * k;
        cmds.push(...seg({ x: d.a2.x - ux * e, y: d.a2.y - uy * e }, { x: d.b2.x + ux * e, y: d.b2.y + uy * e }));
        arrow(d.b2, ang + Math.PI);
        arrow(d.a2, ang);
      } else {
        cmds.push(...seg(d.a2, d.b2));
        arrow(d.b2, ang);
        arrow(d.a2, ang + Math.PI);
      }
      line(cmds);
    } else {
      const ccw = d.a1 < d.a0;
      line([['M', d.c.x + d.r * Math.cos(d.a0), d.c.y + d.r * Math.sin(d.a0)], ...arcCmds(d.c.x, d.c.y, d.r, d.a0, d.a1)]);
      if (d.arrows) {
        arrow({ x: d.c.x + d.r * Math.cos(d.a1), y: d.c.y + d.r * Math.sin(d.a1) }, d.a1 + (ccw ? -Math.PI / 2 : Math.PI / 2));
        arrow({ x: d.c.x + d.r * Math.cos(d.a0), y: d.c.y + d.r * Math.sin(d.a0) }, d.a0 + (ccw ? Math.PI / 2 : -Math.PI / 2));
      }
    }
    if (arrows.length) ops.push({ type: 'fill', cmds: arrows, color, matrix: ID, clip: null });
    // el número: letras de Inter, centradas en at y giradas como la cota
    if (d.label && hasOutlines(PRINT_DIM_FACE)) {
      const cmds = [];
      for (const g of d.label.glyphs) glyphAt(cmds, PRINT_DIM_FACE, g.ch, d.label.size, d.label.x + g.x, d.label.y);
      const c = Math.cos(d.angle);
      const s = Math.sin(d.angle);
      if (cmds.length) ops.push({ type: 'fill', cmds, color, matrix: [c, s, -s, c, d.at.x, d.at.y], clip: null });
    }
  }
  return ops;
}

/**
 * Lista de dibujo de la escena. area: zona que cubren los fondos (por defecto,
 * el documento); printDims: incluir las cotas imprimibles.
 */
export function displayList(scene, { area = scene.bounds, printDims = true } = {}) {
  const bg = (color) => ({ type: 'fill', cmds: rectCmds(area.x, area.y, area.w, area.h), color, matrix: ID, clip: null });
  const ops = [];
  if (scene.background) ops.push(bg(scene.background));
  for (const item of scene.items) {
    if (item.guide || item.construction) continue; // construcción: no se pinta
    if (item.kind === 'background') ops.push(bg(item.style.fill));
    else ops.push(...itemOps(item));
  }
  if (printDims && scene.printDims && scene.printDims.length) ops.push(...printDimOps(scene.printDims));
  return ops;
}

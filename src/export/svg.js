// Exportación a SVG: la lista de dibujo (render/display.js) escrita como
// trazados. 1 px del dibujo = 1 px del SVG. Las letras van como contornos, así
// se ve igual en cualquier programa, sin fuentes incrustadas.

import { displayList } from '../render/display.js';
import { parseColor } from '../color.js';

/** Número con 3 decimales como mucho, sin ceros de sobra (ni «-0»). */
export function num(n) {
  const v = Math.round(n * 1000) / 1000;
  return Object.is(v, -0) ? '0' : String(v);
}

/** Atributo d de unas órdenes M/L/C/Z. */
export function pathData(cmds) {
  return cmds.map((c) => c[0] + c.slice(1).map(num).join(' ')).join('');
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const hex = ({ r, g, b }) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** Resumen corto (FNV-1a de 32 bits, en base 36) de un texto. */
export function shortHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

// marca provisional de los id de los recortes; se cambia al final por un
// prefijo sacado del contenido (los trazados solo llevan números y letras M/L/C/Z/H/V)
const ID = '\u0000';

const isIdentity = (m) => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;

/**
 * Color y opacidad de una pintura (fill o stroke), resueltos con `color` (un
 * color CSS -> { r, g, b, a } o null). Si no se entiende, se deja tal cual.
 */
function paint(attr, css, color) {
  const c = color(css);
  if (!c) return `${attr}="${esc(css)}"`;
  return `${attr}="${hex(c)}"` + (c.a < 1 ? ` ${attr}-opacity="${num(c.a)}"` : '');
}

/**
 * Texto del SVG de una escena. color: intérprete de colores CSS (por
 * defecto, el del navegador).
 */
export function sceneToSvg(scene, { color = parseColor } = {}) {
  const b = scene.bounds;
  const defs = [];
  const body = [];
  let ids = 0;
  const clipPath = (inner) => {
    const id = `${ID}${++ids}`;
    defs.push(`<clipPath id="${id}">${inner}</clipPath>`);
    return id;
  };
  for (const op of displayList(scene)) {
    const d = pathData(op.cmds);
    let attrs;
    if (op.type === 'fill') attrs = paint('fill', op.color, color);
    else {
      attrs = `fill="none" ${paint('stroke', op.color, color)} stroke-width="${num(op.align === 'center' ? op.width : op.width * 2)}"`;
      attrs += ` stroke-linecap="${op.cap}" stroke-linejoin="${op.join}"`;
      if (op.join === 'miter') attrs += ` stroke-miterlimit="${num(op.miter)}"`;
      if (op.dash && op.dash.length) attrs += ` stroke-dasharray="${op.dash.map(num).join(' ')}"`;
      // por dentro o por fuera: el doble de gruesa, recortada por la figura (o por lo de fuera)
      if (op.align === 'inside') attrs += ` clip-path="url(#${clipPath(`<path d="${d}"/>`)})"`;
      else if (op.align === 'outside') {
        const { x, y, w, h } = op.outer;
        const box = `M${num(x)} ${num(y)}H${num(x + w)}V${num(y + h)}H${num(x)}Z`;
        attrs += ` clip-path="url(#${clipPath(`<path d="${box}${d}" clip-rule="evenodd"/>`)})"`;
      }
    }
    const tf = isIdentity(op.matrix) ? '' : ` transform="matrix(${op.matrix.map(num).join(' ')})"`;
    if (op.clip) {
      const { x, y, w, h } = op.clip;
      const id = clipPath(`<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"/>`);
      body.push(`<g${tf} clip-path="url(#${id})"><path d="${d}" ${attrs}/></g>`);
    } else body.push(`<path${tf} d="${d}" ${attrs}/>`);
  }
  // id únicos entre dibujos (al meter varios SVG en una página no se pisan los
  // recortes) y fijos para el mismo dibujo: el prefijo es un resumen del contenido
  const prefix = `t${shortHash(defs.join('\n') + body.join('\n'))}-`;
  const withIds = (s) => s.split(ID).join(prefix);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(b.w)}" height="${num(b.h)}" viewBox="${num(b.x)} ${num(b.y)} ${num(b.w)} ${num(b.h)}">`,
    ...(defs.length ? ['<defs>', ...defs.map(withIds), '</defs>'] : []),
    ...body.map(withIds),
    '</svg>',
    '',
  ].join('\n');
}

export const svgExporter = {
  id: 'svg',
  label: 'SVG',
  extension: 'svg',

  /** @returns {Promise<Blob>} */
  async export(scene) {
    return new Blob([sceneToSvg(scene)], { type: 'image/svg+xml' });
  },
};

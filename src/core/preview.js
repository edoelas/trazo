// Datos de la previsualización: lo que conviene saber del dibujo tal y como se
// exporta (nombre, tamaño del lienzo, píxeles del PNG, de dónde sale el tamaño
// y si algo queda fuera). Solo lo útil: el peso del archivo depende del
// formato y no se sabe hasta exportar.

import { contentBounds } from './scene.js';

const fmt = (v) => String(Math.round(v * 100) / 100);
const TOL = 0.5; // medio píxel: un trazo justo en el borde no cuenta como fuera

/** Objetos que se salen (en todo o en parte) del lienzo de tamaño fijo. */
export function outsideCount(scene) {
  if (!scene || scene.autoSize) return 0; // el automático los abarca a todos
  const B = scene.bounds;
  let n = 0;
  for (const it of scene.items) {
    if (it.guide || it.construction || it.kind === 'guide' || it.kind === 'background') continue;
    const b = contentBounds([it]);
    if (b && (b.x < B.x - TOL || b.y < B.y - TOL || b.x + b.w > B.x + B.w + TOL || b.y + b.h > B.y + B.h + TOL)) n++;
  }
  return n;
}

/**
 * Las piezas de la franja, en orden: [{ k, text, warn? }].
 * @param {object|null} scene
 * @param {{ name: string, scale: number, margin: number, fromSettings?: string[] }} o
 *   fromSettings: las opciones de options() que el código no escribe (salen de Ajustes)
 */
export function previewInfo(scene, { name, scale, margin, fromSettings = [] }) {
  const out = [{ k: 'name', text: name }];
  if (!scene) return [...out, { k: 'none', text: 'sin dibujo: el código no llegó a terminar', warn: true }];
  const B = scene.bounds;
  out.push({ k: 'size', text: `${fmt(B.w)} × ${fmt(B.h)}` });
  out.push({ k: 'png', text: `PNG ×${scale}: ${Math.max(1, Math.round(B.w * scale))} × ${Math.max(1, Math.round(B.h * scale))} px` });
  out.push({ k: 'mode', text: scene.autoSize ? `tamaño automático: el contenido + ${fmt(margin)} de margen` : 'tamaño fijo, de size()' });
  const n = outsideCount(scene);
  if (n) out.push({ k: 'outside', text: n === 1 ? '1 objeto se sale del lienzo' : `${n} objetos se salen del lienzo`, warn: true });
  if (fromSettings.length) out.push({ k: 'settings', text: `${fromSettings.join(', ')}: de Ajustes, en otro navegador pueden cambiar`, warn: true });
  return out;
}

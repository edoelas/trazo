// Registro de exportadores.
//
// Cada exportador recibe la escena (calculada a partir de la traza) y devuelve
// un Blob. Para añadir un formato nuevo (p. ej. Lottie) basta con escribir un
// módulo con la misma forma y registrarlo aquí.
//
//   { id, label, extension, options?, export(scene, options) => Promise<Blob> }

import { pngExporter } from './png.js';

export const exporters = [pngExporter];

export function getExporter(id) {
  return exporters.find((e) => e.id === id);
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

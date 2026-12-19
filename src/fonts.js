// Fuentes incluidas en el navegador: métricas para el Worker (siempre) y
// contornos de las letras (bajo demanda, un archivo por cara).

import metrics from './fonts/metrics.json';
import { registerOutlines, hasOutlines } from './core/glyphs.js';

// Tablas en arrays tipados: se copian al Worker en cada ejecución casi gratis
const FONTS = {
  chars: metrics.chars,
  faces: Object.fromEntries(
    Object.entries(metrics.faces).map(([k, f]) => [k, { ...f, adv: Int16Array.from(f.adv), kern: Int16Array.from(f.kern) }]),
  ),
};

/** Métricas que necesita el maquetador (para el Worker y el pintado). */
export function workerFonts() {
  return FONTS;
}

const loaders = import.meta.glob('./fonts/outlines/*.json', { import: 'default' });
const pending = new Map();

/** Carga los contornos de las caras que falten. */
export function loadOutlines(keys) {
  return Promise.all(
    keys.map((key) => {
      if (hasOutlines(key)) return null;
      if (!pending.has(key)) {
        const load = loaders[`./fonts/outlines/${key}.json`];
        if (!load) return Promise.reject(new Error(`no existe la cara ${key}`));
        pending.set(
          key,
          load().then((data) => registerOutlines(key, data)),
        );
      }
      return pending.get(key);
    }),
  );
}

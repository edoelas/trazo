// Constantes y utilidades que comparten viewer.js y sus partes (viewer-input.js,
// viewer-dims.js, viewer-rulers.js).

export const HIT_R = 9; // distancia para acertar un tirador o una figura (px CSS)

/** Paso «bonito» (1, 2, 5 × 10ⁿ) para que las marcas queden a ≥ min unidades. */
export function niceStep(min) {
  const e = Math.pow(10, Math.floor(Math.log10(min)));
  for (const m of [1, 2, 5, 10]) if (m * e >= min) return m * e;
  return 10 * e;
}
export const fmt = (v) => String(Math.round(v * 100) / 100);

// Herramientas de varios puntos: se terminan con Intro o doble clic
export const MULTI = {
  polyline: { min: 2, name: 'Una línea de varios tramos' },
  polygon: { min: 3, name: 'Un polígono' },
};

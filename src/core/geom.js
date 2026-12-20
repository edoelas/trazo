// Geometría básica común: la usan el motor de restricciones, el runtime y la
// interfaz, para que todos midan igual (docs/REVISION.md, B2 y B6).
//
// Sin dependencias y con números sueltos (no {x, y} ni [x, y]): así sirve a todos
// sin convertir. Este archivo también va en el Worker de blob (worker-source.js).

/**
 * Distancia con signo del punto p a la recta que pasa por a y b: positiva a un
 * lado, negativa al otro (el signo de (b − a) × (p − a)). Si a y b coinciden, 0.
 */
export function signedDistance(ax, ay, bx, by, px, py) {
  const ux = bx - ax;
  const uy = by - ay;
  return (ux * (py - ay) - uy * (px - ax)) / (Math.hypot(ux, uy) || 1e-9);
}

// ---- matrices [a, b, c, d, e, f], como en Canvas 2D ----

export function multiply(m, n) {
  // m · n, matrices [a, b, c, d, e, f] como en Canvas 2D
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function invert(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return [1, 0, 0, 1, 0, 0];
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
}

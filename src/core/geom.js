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

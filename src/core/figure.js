// Geometría de un trazo: sus puntos y sus lados (docs/DISENO.md §4.2).
//
// La comparten la ejecución (lo que devuelven end() y close(): figura.points y
// figura.sides) y el visor (qué se puede elegir), así los índices coinciden
// siempre: r.points[i] en el código es el mismo punto que se elige en el dibujo.
//
// Puntos: el inicio (begin) y el final de cada tramo (lineTo, curveTo), en
// orden. Lados: del punto i al i + 1, y en un trazo cerrado, del último al
// primero. Si un trazo cerrado acaba donde empezó (como un círculo), el último
// punto es el mismo que el primero: no se repite y el último tramo es el lado
// de cierre.

const near = (p, q) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;

/**
 * @param {{x:number,y:number}[]} pts  inicio y final de cada tramo, en orden
 * @param {string[]} types  tipo del tramo que acaba en cada punto: 'M' (inicio), 'L' o 'C'
 * @param {boolean} closed
 * @returns {{ n: number, sides: { a: number, b: number, curve: boolean }[] }}
 *   n: cuántos puntos tiene la figura (los n primeros de pts)
 */
/**
 * Lo que aún no se puede hacer con los puntos que calcula una figura
 * (docs/DISENO.md §4.3): el motor los trata como fijos. Lo dicen el runtime y la
 * interfaz.
 */
export const FIGURE_LIMIT = 'el motor aún no cambia los números de las figuras (ancho, alto, radio…) ni sigue a los puntos que calculan';

export function figureShape(pts, types, closed) {
  let n = pts.length;
  const dup = closed && n > 2 && near(pts[n - 1], pts[0]);
  if (dup) n--;
  const sides = [];
  for (let i = 0; i + 1 < n; i++) sides.push({ a: i, b: i + 1, curve: types[i + 1] === 'C' });
  if (closed && n > 1 && (dup || n > 2)) sides.push({ a: n - 1, b: 0, curve: dup && types[pts.length - 1] === 'C' });
  return { n, sides };
}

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
//
// Varios contornos (el resultado de una booleana: un anillo, dos piezas): cada
// 'M' empieza uno. Se numeran seguidos, contorno a contorno, y cada uno se
// cierra sobre sí mismo: no hay lado entre el final de uno y el inicio del
// siguiente.

const near = (p, q) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;

/**
 * @param {{x:number,y:number}[]} pts  inicio y final de cada tramo, en orden
 * @param {string[]} types  tipo del tramo que acaba en cada punto: 'M' (inicio de un contorno), 'L' o 'C'
 * @param {boolean} closed
 * @returns {{ n: number, keep: number[], sides: { a: number, b: number, curve: boolean }[], contours: number }}
 *   keep: los índices de pts que son puntos de la figura, en orden (n = keep.length);
 *   los lados se refieren a posiciones en keep
 */
export function figureShape(pts, types, closed) {
  const keep = [];
  const sides = [];
  let contours = 0;
  for (let s = 0; s < pts.length; ) {
    let e = s + 1;
    while (e < pts.length && types[e] !== 'M') e++;
    let m = e - s;
    const dup = closed && m > 2 && near(pts[e - 1], pts[s]);
    if (dup) m--;
    const base = keep.length;
    for (let i = 0; i < m; i++) keep.push(s + i);
    for (let i = 0; i + 1 < m; i++) sides.push({ a: base + i, b: base + i + 1, curve: types[s + i + 1] === 'C' });
    if (closed && m > 1 && (dup || m > 2)) sides.push({ a: base + m - 1, b: base, curve: dup && types[e - 1] === 'C' });
    contours++;
    s = e;
  }
  return { n: keep.length, keep, sides, contours };
}

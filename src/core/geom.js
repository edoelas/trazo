// Geometría básica común: la usan el motor de restricciones, el runtime y la
// interfaz, para que todos midan igual (docs/REVISION.md, B2 y B6).
//
// Sin dependencias y, salvo los cruces, con números sueltos (no {x, y} ni
// [x, y]): así sirve a todos sin convertir. Este archivo también va en el Worker de blob (worker-source.js).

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

// ---- cruces entre rectas y circunferencias ----
//
// El único cálculo de cruces (docs/MOTOR.md §6): lo usan intersectionPoint de
// la biblioteca (lo que sale en el dibujo), el imán y la herramienta
// Restringir, así que los tres encuentran los mismos cruces, con las mismas
// tolerancias y el mismo índice. Las booleanas son aparte: path-bool calcula
// sus propios cortes y Restringir reconoce sus vértices por la posición.
//
// Aquí van objetos pequeños en vez de números sueltos:
//   recta:          { kind: 'segment' | 'ray' | 'line', a: { x, y }, dx, dy }
//                   (de a hacia a + (dx, dy); el segmento acaba ahí)
//   circunferencia: { kind: 'circle', c: { x, y }, r }

const CROSS_EPS = 1e-9;

/** Recta de a a b como entidad de cruce. */
export function lineEntity(a, b, kind = 'segment') {
  return { kind, a, dx: b.x - a.x, dy: b.y - a.y };
}

/** Circunferencia como entidad de cruce. */
export function circleEntity(c, r) {
  return { kind: 'circle', c, r };
}

// t dentro del tramo: segmento [0, 1], semirrecta [0, ∞), recta todo
function crossInside(kind, t) {
  if (kind === 'segment') return t >= -CROSS_EPS && t <= 1 + CROSS_EPS;
  if (kind === 'ray') return t >= -CROSS_EPS;
  return true;
}

/**
 * Cruces de dos entidades, cada uno en un sitio fijo: [p] entre dos rectas y
 * [p0, p1] si hay una circunferencia; null en el sitio de un cruce que no
 * existe o que cae fuera del tramo. El sitio de cada cruce no depende de los
 * tramos: con recta y circunferencia, el orden sobre la recta entera (de a
 * hacia b); con dos circunferencias, p0 a la izquierda de la línea que va del
 * centro de la primera al de la segunda (con y hacia abajo, como en el
 * dibujo) y p1 a la derecha. Así un índice nunca salta al otro cruce. Si se
 * tocan (tangentes), los dos sitios dan el mismo punto.
 * @returns {({ x: number, y: number } | null)[]}
 */
export function curveCrossings(A, B) {
  if (A.kind !== 'circle' && B.kind !== 'circle') {
    const den = A.dx * B.dy - A.dy * B.dx;
    if (Math.abs(den) < 1e-12) return [null];
    const wx = B.a.x - A.a.x;
    const wy = B.a.y - A.a.y;
    const t = (wx * B.dy - wy * B.dx) / den;
    const u = (wx * A.dy - wy * A.dx) / den;
    if (!crossInside(A.kind, t) || !crossInside(B.kind, u)) return [null];
    return [{ x: A.a.x + t * A.dx, y: A.a.y + t * A.dy }];
  }
  if (A.kind === 'circle' && B.kind === 'circle') {
    const dx = B.c.x - A.c.x;
    const dy = B.c.y - A.c.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-12 || d > A.r + B.r + CROSS_EPS || d < Math.abs(A.r - B.r) - CROSS_EPS) return [null, null];
    const k = (A.r * A.r - B.r * B.r + d * d) / (2 * d);
    let h = Math.sqrt(Math.max(0, A.r * A.r - k * k));
    if (h < CROSS_EPS) h = 0;
    const mx = A.c.x + (k * dx) / d;
    const my = A.c.y + (k * dy) / d;
    return [
      { x: mx - (h * dy) / d, y: my + (h * dx) / d },
      { x: mx + (h * dy) / d, y: my - (h * dx) / d },
    ];
  }
  // recta y circunferencia, en cualquier orden: t sobre la recta
  const L = A.kind === 'circle' ? B : A;
  const C = A.kind === 'circle' ? A : B;
  const qa = L.dx * L.dx + L.dy * L.dy;
  if (qa < 1e-12) return [null, null];
  const fx = L.a.x - C.c.x;
  const fy = L.a.y - C.c.y;
  const qb = 2 * (fx * L.dx + fy * L.dy);
  const qc = fx * fx + fy * fy - C.r * C.r;
  const disc = qb * qb - 4 * qa * qc;
  if (disc < -CROSS_EPS) return [null, null];
  let s = Math.sqrt(Math.max(0, disc));
  if (s < 1e-12) s = 0;
  return [(-qb - s) / (2 * qa), (-qb + s) / (2 * qa)].map((t) => (crossInside(L.kind, t) ? { x: L.a.x + t * L.dx, y: L.a.y + t * L.dy } : null));
}

/** Los cruces que hay, en su orden y sin repetir (si se tocan, uno). */
export function crossingPoints(A, B) {
  const out = [];
  for (const p of curveCrossings(A, B)) if (p && !out.some((q) => q.x === p.x && q.y === p.y)) out.push(p);
  return out;
}

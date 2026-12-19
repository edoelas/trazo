// Puntos y números: cálculos que no dibujan nada.

/**
 * Interpolación lineal: de a (t = 0) a b (t = 1). Vale para números y para puntos.
 * @param {number | PointLike} a
 * @param {number | PointLike} b
 * @param {number} t
 * @returns {any}
 */
function lerp(a, b, t) {
  _numero(t, 'lerp', 't');
  if (typeof a === 'number') return a + (_numero(b, 'lerp', 'b') - a) * t;
  const p = _punto(a, 'lerp', 'a');
  const q = _punto(b, 'lerp', 'b');
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

/**
 * Punto a distancia r de c en la dirección indicada (grados, sentido horario desde el eje x).
 * @param {PointLike} c centro
 * @param {number} r distancia
 * @param {number} grados ángulo
 * @returns {{ x: number, y: number }}
 */
function polar(c, r, grados) {
  const p = _punto(c, 'polar', 'c');
  const a = (_numero(grados, 'polar', 'grados') * Math.PI) / 180;
  return { x: p.x + _numero(r, 'polar', 'r') * Math.cos(a), y: p.y + r * Math.sin(a) };
}

/**
 * Distancia entre dos puntos.
 * @param {PointLike} a
 * @param {PointLike} b
 * @returns {number}
 */
function distance(a, b) {
  const p = _punto(a, 'distance', 'a');
  const q = _punto(b, 'distance', 'b');
  return Math.hypot(q.x - p.x, q.y - p.y);
}

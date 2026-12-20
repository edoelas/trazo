// Formas: figuras frecuentes construidas con trazos.
// El estilo es siempre el último parámetro y es opcional: si no se pasa, se
// usa el estilo global (fill, stroke, strokeWidth).

/**
 * Segmento de a a b.
 * @param {PointLike} a inicio
 * @param {PointLike} b final
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Segment & Figure} el segmento, para usarlo en construcciones y restricciones
 * @handle a
 * @handle b
 */
function line(a, b, estilo) {
  _punto(a, 'line', 'a');
  _punto(b, 'line', 'b');
  begin(a);
  lineTo(b);
  const f = end(estilo);
  return _figura({ kind: 'segment', a, b, points: f.points, sides: f.sides }, f);
}

/**
 * Línea abierta que pasa por varios puntos.
 * @param {PointLike[]} puntos
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Figure} la figura: sus puntos (points) y sus lados (sides), para restricciones y construcciones
 * @handle puntos
 */
function polyline(puntos, estilo) {
  _lista(puntos, 'polyline', 'puntos', 2);
  begin(puntos[0]);
  for (let i = 1; i < puntos.length; i++) lineTo(puntos[i]);
  return end(estilo);
}

/**
 * Polígono cerrado que pasa por varios puntos.
 * @param {PointLike[]} puntos
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Figure} la figura: sus puntos (points) y sus lados (sides), para restricciones y construcciones
 * @handle puntos
 */
function polygon(puntos, estilo) {
  _lista(puntos, 'polygon', 'puntos', 3);
  begin(puntos[0]);
  for (let i = 1; i < puntos.length; i++) lineTo(puntos[i]);
  return close(estilo);
}

/**
 * Rectángulo con la esquina superior izquierda en p.
 * @param {PointLike} p esquina superior izquierda
 * @param {number} ancho
 * @param {number} alto
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Figure} la figura: sus puntos (points) y sus lados (sides), para restricciones y construcciones
 * @handle p
 * @handle ancho,alto size p
 */
function rect(p, ancho, alto, estilo) {
  const q = _punto(p, 'rect', 'p');
  _numero(ancho, 'rect', 'ancho');
  _numero(alto, 'rect', 'alto');
  begin(p);
  lineTo([q.x + ancho, q.y]);
  lineTo([q.x + ancho, q.y + alto]);
  lineTo([q.x, q.y + alto]);
  return close(estilo);
}

/**
 * Rectángulo centrado en c (el tirador del tamaño lo cambia sin mover el centro).
 * @param {PointLike} c centro
 * @param {number} ancho
 * @param {number} alto
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Figure} la figura: sus puntos (points) y sus lados (sides), para restricciones y construcciones
 * @handle c
 * @handle ancho,alto halfsize c
 */
function rectCenter(c, ancho, alto, estilo) {
  const q = _punto(c, 'rectCenter', 'c');
  _numero(ancho, 'rectCenter', 'ancho');
  _numero(alto, 'rectCenter', 'alto');
  return rect([q.x - ancho / 2, q.y - alto / 2], ancho, alto, estilo);
}

/**
 * Rectángulo con las esquinas redondeadas y la esquina superior izquierda en p.
 * El radio es un número (igual en las cuatro esquinas) o una lista de cuatro:
 * [arriba izquierda, arriba derecha, abajo derecha, abajo izquierda]. Un 0
 * deja esa esquina en punta. Si los radios no caben, se reducen a la vez.
 * @param {PointLike} p esquina superior izquierda
 * @param {number} ancho
 * @param {number} alto
 * @param {number|number[]} radio radio de las esquinas, o [ai, ad, bd, bi]
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Figure} la figura: sus puntos (points) y sus lados (sides), para restricciones y construcciones
 * @handle p
 * @handle ancho,alto size p
 * @handle radio dx p
 */
function roundRect(p, ancho, alto, radio, estilo) {
  const q = _punto(p, 'roundRect', 'p');
  _numero(ancho, 'roundRect', 'ancho');
  _numero(alto, 'roundRect', 'alto');
  let rs;
  if (typeof radio === 'number') {
    _numero(radio, 'roundRect', 'radio');
    rs = [radio, radio, radio, radio];
  } else if (Array.isArray(radio) && radio.length === 4 && radio.every((r) => typeof r === 'number' && Number.isFinite(r))) {
    rs = radio.slice();
  } else {
    throw new Error(`roundRect(): radio debe ser un número o una lista de cuatro números [arriba izquierda, arriba derecha, abajo derecha, abajo izquierda] (recibido: ${_ver(radio)})`);
  }
  const W = Math.abs(ancho);
  const H = Math.abs(alto);
  const sx = ancho < 0 ? -1 : 1;
  const sy = alto < 0 ? -1 : 1;
  rs = rs.map((r) => Math.max(0, r));
  // como en CSS: si dos radios no caben en un lado, se reducen todos a la vez
  const cabe = (lado, a, b) => (a + b > lado ? lado / (a + b) : 1);
  const f = Math.min(cabe(W, rs[0], rs[1]), cabe(W, rs[3], rs[2]), cabe(H, rs[0], rs[3]), cabe(H, rs[1], rs[2]));
  const [a, b, c, d] = rs.map((r) => r * f);
  const k = 1 - 0.5522847498;
  const x0 = q.x;
  const y0 = q.y;
  const x1 = q.x + ancho;
  const y1 = q.y + alto;
  begin([x0 + sx * a, y0]);
  lineTo([x1 - sx * b, y0]);
  if (b) curveTo([x1 - sx * b * k, y0], [x1, y0 + sy * b * k], [x1, y0 + sy * b]);
  lineTo([x1, y1 - sy * c]);
  if (c) curveTo([x1, y1 - sy * c * k], [x1 - sx * c * k, y1], [x1 - sx * c, y1]);
  lineTo([x0 + sx * d, y1]);
  if (d) curveTo([x0 + sx * d * k, y1], [x0, y1 - sy * d * k], [x0, y1 - sy * d]);
  if (a) {
    lineTo([x0, y0 + sy * a]);
    curveTo([x0, y0 + sy * a * k], [x0 + sx * a * k, y0], [x0 + sx * a, y0]);
  }
  return close(estilo);
}

/**
 * Elipse de centro c y radios rx, ry (cuatro curvas).
 * @param {PointLike} c centro
 * @param {number} rx radio horizontal
 * @param {number} ry radio vertical
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Figure} la figura: sus puntos (points) y sus lados (sides), para restricciones y construcciones
 * @handle c
 * @handle rx dx c
 * @handle ry dy c
 */
function ellipse(c, rx, ry, estilo) {
  const { x, y } = _punto(c, 'ellipse', 'c');
  _numero(rx, 'ellipse', 'rx');
  _numero(ry, 'ellipse', 'ry');
  const kx = 0.5522847498 * rx;
  const ky = 0.5522847498 * ry;
  begin([x + rx, y]);
  curveTo([x + rx, y + ky], [x + kx, y + ry], [x, y + ry]);
  curveTo([x - kx, y + ry], [x - rx, y + ky], [x - rx, y]);
  curveTo([x - rx, y - ky], [x - kx, y - ry], [x, y - ry]);
  curveTo([x + kx, y - ry], [x + rx, y - ky], [x + rx, y]);
  return close(estilo);
}

/**
 * Círculo de centro c y radio r.
 * @param {PointLike} c centro
 * @param {number} r radio
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Circle} la circunferencia, para usarla en construcciones
 * @handle c
 * @handle r radius c
 */
function circle(c, r, estilo) {
  _punto(c, 'circle', 'c');
  _numero(r, 'circle', 'r');
  return _figura({ kind: 'circle', c, r }, ellipse(c, r, r, estilo));
}

/**
 * Polígono regular de centro c (el primer vértice apunta hacia arriba).
 * @param {PointLike} c centro
 * @param {number} lados número de lados (3 o más)
 * @param {number} r radio (distancia del centro a cada vértice)
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Figure} la figura: sus puntos (points) y sus lados (sides), para restricciones y construcciones
 * @handle c
 * @handle r radius c -90
 */
function regularPolygon(c, lados, r, estilo) {
  const { x, y } = _punto(c, 'regularPolygon', 'c');
  if (!Number.isInteger(lados) || lados < 3) throw new Error('regularPolygon(): lados debe ser un entero mayor o igual que 3');
  _numero(r, 'regularPolygon', 'r');
  for (let i = 0; i < lados; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / lados;
    const p = [x + r * Math.cos(a), y + r * Math.sin(a)];
    if (i === 0) begin(p);
    else lineTo(p);
  }
  return close(estilo);
}

/**
 * Estrella de centro c (la primera punta apunta hacia arriba).
 * @param {PointLike} c centro
 * @param {number} puntas número de puntas (2 o más)
 * @param {number} rExterior radio de las puntas
 * @param {number} rInterior radio de los entrantes
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Figure} la figura: sus puntos (points) y sus lados (sides), para restricciones y construcciones
 * @handle c
 * @handle rExterior radius c -90
 * @handle rInterior radius c -90+180/puntas
 */
function star(c, puntas, rExterior, rInterior, estilo) {
  const { x, y } = _punto(c, 'star', 'c');
  if (!Number.isInteger(puntas) || puntas < 2) throw new Error('star(): puntas debe ser un entero mayor o igual que 2');
  _numero(rExterior, 'star', 'rExterior');
  _numero(rInterior, 'star', 'rInterior');
  for (let i = 0; i < 2 * puntas; i++) {
    const r = i % 2 ? rInterior : rExterior;
    const a = -Math.PI / 2 + (i * Math.PI) / puntas;
    const p = [x + r * Math.cos(a), y + r * Math.sin(a)];
    if (i === 0) begin(p);
    else lineTo(p);
  }
  return close(estilo);
}

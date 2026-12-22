// Geometría: rectas, semirrectas y guías, y construcciones con regla y compás
// (paralelas, perpendiculares, puntos medios, cortes, tangentes…). Las rectas
// son infinitas y no se pintan: se ven como guías con «Mostrar geometría
// oculta» (H). Sirven para calcular los puntos de lo que sí se dibuja; al
// arrastrar los puntos de partida todo se recalcula. Un segmento o una
// circunferencia de apoyo son line() o circle() con { construction: true }.

/**
 * Línea guía vertical en x: una recta de construcción (infinita; no se pinta).
 * Arrastrar desde la regla izquierda la crea; arrastrarla cambia x. Sirve para
 * las restricciones: keepOnLine(p, guideX(100)).
 * @param {number} x posición (coordenadas del documento)
 * @returns {Line}
 * @handle x coordx
 */
function guideX(x) {
  _numero(x, 'guideX', 'x');
  const g = __g('line', [x, 0], [x, 1]);
  return { kind: 'line', a: g.a, b: g.b };
}

/**
 * Línea guía horizontal en y: una recta de construcción (infinita; no se
 * pinta). Arrastrar desde la regla superior la crea; arrastrarla cambia y.
 * @param {number} y posición (coordenadas del documento)
 * @returns {Line}
 * @handle y coordy
 */
function guideY(y) {
  _numero(y, 'guideY', 'y');
  const g = __g('line', [0, y], [1, y]);
  return { kind: 'line', a: g.a, b: g.b };
}

/**
 * Recta que pasa por a y por b (infinita; no se pinta).
 * @param {PointLike} a
 * @param {PointLike} b
 * @returns {Line}
 * @handle a
 * @handle b
 */
function lineThrough(a, b) {
  _recta({ kind: 'line', a, b }, 'lineThrough', 'la recta');
  __g('line', a, b);
  return { kind: 'line', a, b };
}

/**
 * Semirrecta que empieza en a y pasa por b (no se pinta).
 * @param {PointLike} a origen
 * @param {PointLike} b
 * @returns {Ray}
 * @handle a
 * @handle b
 */
function ray(a, b) {
  _recta({ kind: 'ray', a, b }, 'ray', 'la semirrecta');
  __g('ray', a, b);
  return { kind: 'ray', a, b };
}

/**
 * Circunferencia que pasa por tres puntos. Se pinta como circle(); con
 * { construction: true } es geometría de apoyo.
 * @param {PointLike} a
 * @param {PointLike} b
 * @param {PointLike} c
 * @param {Style} [estilo] estilo propio (sobrescribe el global)
 * @returns {Circle} la circunferencia (c, r), para construcciones y restricciones
 * @handle a
 * @handle b
 * @handle c
 */
function circleThrough(a, b, c, estilo) {
  const p = _punto(a, 'circleThrough', 'a');
  const q = _punto(b, 'circleThrough', 'b');
  const s = _punto(c, 'circleThrough', 'c');
  const d = 2 * (p.x * (q.y - s.y) + q.x * (s.y - p.y) + s.x * (p.y - q.y));
  if (Math.abs(d) < 1e-9) throw new Error('circleThrough(): los tres puntos están alineados: no hay circunferencia');
  const p2 = p.x * p.x + p.y * p.y;
  const q2 = q.x * q.x + q.y * q.y;
  const s2 = s.x * s.x + s.y * s.y;
  const centro = point((p2 * (q.y - s.y) + q2 * (s.y - p.y) + s2 * (p.y - q.y)) / d, (p2 * (s.x - q.x) + q2 * (p.x - s.x) + s2 * (q.x - p.x)) / d);
  const r = Math.hypot(p.x - centro.x, p.y - centro.y);
  return _figura({ kind: 'circle', c: centro, r }, ellipse(centro, r, r, estilo));
}

/**
 * Punto medio entre a y b (o de un segmento).
 * @param {PointLike | Segment} a
 * @param {PointLike} [b]
 * @returns {Point}
 * @handle a
 * @handle b
 */
function midpoint(a, b) {
  const [p, q] = _extremos(a, b, 'midpoint');
  return point((p.x + q.x) / 2, (p.y + q.y) / 2);
}

/**
 * Punto sobre una entidad: en un segmento, recta o semirrecta, a distancia t
 * de su primer punto (hacia el segundo; negativa, hacia atrás); en una
 * circunferencia, en el ángulo t (grados, sentido horario desde el eje x).
 * Al arrastrarlo en el visor se desliza sobre la entidad: solo cambia t.
 * @param {LineLike | Circle} e
 * @param {number} t distancia (o ángulo, en una circunferencia)
 * @returns {Point}
 * @handle t along e
 */
function pointOn(e, t) {
  _numero(t, 'pointOn', 't');
  if (e && e.kind === 'circle') {
    const C = _circ(e, 'pointOn', 'e');
    const a = (t * Math.PI) / 180;
    return point(C.c.x + C.r * Math.cos(a), C.c.y + C.r * Math.sin(a));
  }
  const L = _recta(e, 'pointOn', 'e');
  const n = Math.hypot(L.dx, L.dy);
  return point(L.a.x + (t * L.dx) / n, L.a.y + (t * L.dy) / n);
}

/**
 * Recta paralela a l que pasa por p.
 * @param {LineLike} l segmento, recta o semirrecta
 * @param {PointLike} p
 * @returns {Line}
 * @handle p
 */
function parallel(l, p) {
  const r = _recta(l, 'parallel', 'l');
  const q = _punto(p, 'parallel', 'p');
  const b = { x: q.x + r.dx, y: q.y + r.dy };
  __g('line', p, b);
  return { kind: 'line', a: p, b };
}

/**
 * Recta perpendicular a l que pasa por p.
 * @param {LineLike} l segmento, recta o semirrecta
 * @param {PointLike} p
 * @returns {Line}
 * @handle p
 */
function perpendicular(l, p) {
  const r = _recta(l, 'perpendicular', 'l');
  const q = _punto(p, 'perpendicular', 'p');
  const b = { x: q.x - r.dy, y: q.y + r.dx };
  __g('line', p, b);
  return { kind: 'line', a: p, b };
}

/**
 * Recta paralela a l a distancia d: positiva a un lado (el de la izquierda yendo
 * de l.a a l.b, con la y hacia abajo), negativa al otro.
 * @param {LineLike} l segmento, recta o semirrecta
 * @param {number} d distancia
 * @returns {Line}
 */
function offset(l, d) {
  const r = _recta(l, 'offset', 'l');
  _numero(d, 'offset', 'd');
  const n = Math.hypot(r.dx, r.dy);
  const a = { x: r.a.x + (r.dy / n) * d, y: r.a.y - (r.dx / n) * d };
  const b = { x: a.x + r.dx, y: a.y + r.dy };
  __g('line', a, b);
  return { kind: 'line', a, b };
}

/**
 * Recta que pasa por p y forma un ángulo con l (grados, sentido horario como en
 * polar). Con pointOn sirve para un lado que mantiene el ángulo con otro.
 * @param {LineLike} l segmento, recta o semirrecta
 * @param {PointLike} p
 * @param {number} grados ángulo respecto a la dirección de l
 * @returns {Line}
 * @handle p
 */
function angledLine(l, p, grados) {
  const r = _recta(l, 'angledLine', 'l');
  const q = _punto(p, 'angledLine', 'p');
  const t = Math.atan2(r.dy, r.dx) + (_numero(grados, 'angledLine', 'grados') * Math.PI) / 180;
  const b = { x: q.x + Math.cos(t), y: q.y + Math.sin(t) };
  __g('line', p, b);
  return { kind: 'line', a: p, b };
}

/**
 * Mediatriz de a y b (o de un segmento): la recta perpendicular por su punto medio.
 * @param {PointLike | Segment} a
 * @param {PointLike} [b]
 * @returns {Line}
 * @handle a
 * @handle b
 */
function bisector(a, b) {
  const [p, q] = _extremos(a, b, 'bisector');
  if (p.x === q.x && p.y === q.y) throw new Error('bisector(): a y b son el mismo punto');
  const m = point((p.x + q.x) / 2, (p.y + q.y) / 2);
  const d = { x: m.x - (q.y - p.y), y: m.y + (q.x - p.x) };
  __g('line', m, d);
  return { kind: 'line', a: m, b: d };
}

/**
 * Proyección de p sobre la recta de l: el punto de l más cercano a p.
 * @param {PointLike} p
 * @param {LineLike} l
 * @returns {Point}
 * @handle p
 */
function project(p, l) {
  const q = _punto(p, 'project', 'p');
  const r = _recta(l, 'project', 'l');
  const t = ((q.x - r.a.x) * r.dx + (q.y - r.a.y) * r.dy) / (r.dx * r.dx + r.dy * r.dy);
  return point(r.a.x + t * r.dx, r.a.y + t * r.dy);
}

/**
 * Simétrico de p respecto a la recta de l.
 * @param {PointLike} p
 * @param {LineLike} l
 * @returns {Point}
 * @handle p
 */
function mirror(p, l) {
  const q = _punto(p, 'mirror', 'p');
  const r = _recta(l, 'mirror', 'l');
  const t = ((q.x - r.a.x) * r.dx + (q.y - r.a.y) * r.dy) / (r.dx * r.dx + r.dy * r.dy);
  return point(2 * (r.a.x + t * r.dx) - q.x, 2 * (r.a.y + t * r.dy) - q.y);
}

/**
 * Puntos de corte entre dos entidades (segmentos, rectas, semirrectas o circunferencias).
 * Lista de 0, 1 o 2 puntos; los segmentos y semirrectas solo cortan dentro de su tramo.
 * @param {LineLike | Circle} e1
 * @param {LineLike | Circle} e2
 * @returns {Point[]}
 */
function intersectionPoints(e1, e2) {
  return _cortes(e1, e2, 'intersectionPoints').map((p) => point(p.x, p.y));
}

/**
 * Punto de corte entre dos entidades, o null si no se cortan. Sin i, el
 * primero que haya. Con una circunferencia hay dos cortes posibles: i (0 o 1)
 * elige uno y es siempre el mismo (se cuenta sobre la recta y la circunferencia
 * enteras), así que si ese corte sale del segmento da null, nunca el otro.
 * @param {LineLike | Circle} e1
 * @param {LineLike | Circle} e2
 * @param {number} [i] cuál de los dos cortes (0 o 1)
 * @returns {Point | null}
 */
function intersectionPoint(e1, e2, i) {
  if (i === undefined) {
    const ps = _cortes(e1, e2, 'intersectionPoint');
    return ps.length ? point(ps[0].x, ps[0].y) : null;
  }
  if (i !== 0 && i !== 1) throw new Error(`intersectionPoint(): i es 0 o 1 (recibido: ${i})`);
  const ps = _cortes(e1, e2, 'intersectionPoint', true);
  if (ps.length === 1 && i === 1) throw new Error('intersectionPoint(): dos rectas solo se cortan en un punto; usa i = 0');
  const p = ps[i];
  return p ? point(p.x, p.y) : null;
}

/**
 * Rectas tangentes a una circunferencia desde un punto exterior p.
 * Cada recta va de p (.a) a su punto de tangencia (.b). Vacía si p no está fuera.
 * @param {Circle} circ
 * @param {PointLike} p
 * @returns {Line[]}
 * @handle p
 */
function tangents(circ, p) {
  const C = _circ(circ, 'tangents', 'circ');
  const q = _punto(p, 'tangents', 'p');
  const d = Math.hypot(q.x - C.c.x, q.y - C.c.y);
  if (d <= C.r + 1e-9) return [];
  const base = Math.atan2(q.y - C.c.y, q.x - C.c.x);
  const alfa = Math.acos(C.r / d);
  return [base - alfa, base + alfa].map((ang) => {
    const t = point(C.c.x + C.r * Math.cos(ang), C.c.y + C.r * Math.sin(ang));
    __g('line', p, t);
    return { kind: 'line', a: p, b: t };
  });
}

// ---- interno: cortes -------------------------------------------------------

function _entidad(e, fn, nombre) {
  return e && e.kind === 'circle' ? _circ(e, fn, nombre) : _recta(e, fn, nombre);
}

function _dentro(kind, t) {
  const eps = 1e-9;
  if (kind === 'segment') return t >= -eps && t <= 1 + eps;
  if (kind === 'ray') return t >= -eps;
  return true;
}

// todos: con un sitio fijo para cada corte (null si no lo hay o cae fuera del tramo),
// para que intersectionPoint(e1, e2, i) no salte al otro
function _cortes(e1, e2, fn, todos = false) {
  const A = _entidad(e1, fn, 'e1');
  const B = _entidad(e2, fn, 'e2');
  if (A.kind !== 'circle' && B.kind !== 'circle') {
    const den = A.dx * B.dy - A.dy * B.dx;
    if (Math.abs(den) < 1e-12) return todos ? [null] : [];
    const wx = B.a.x - A.a.x;
    const wy = B.a.y - A.a.y;
    const t = (wx * B.dy - wy * B.dx) / den;
    const u = (wx * A.dy - wy * A.dx) / den;
    if (!_dentro(A.kind, t) || !_dentro(B.kind, u)) return todos ? [null] : [];
    return [{ x: A.a.x + t * A.dx, y: A.a.y + t * A.dy }];
  }
  if (A.kind === 'circle' && B.kind === 'circle') {
    const dx = B.c.x - A.c.x;
    const dy = B.c.y - A.c.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-12 || d > A.r + B.r + 1e-9 || d < Math.abs(A.r - B.r) - 1e-9) return todos ? [null, null] : [];
    const a = (A.r * A.r - B.r * B.r + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, A.r * A.r - a * a));
    const mx = A.c.x + (a * dx) / d;
    const my = A.c.y + (a * dy) / d;
    if (h < 1e-9) return todos ? [{ x: mx, y: my }, { x: mx, y: my }] : [{ x: mx, y: my }];
    return [
      { x: mx - (h * dy) / d, y: my + (h * dx) / d },
      { x: mx + (h * dy) / d, y: my - (h * dx) / d },
    ];
  }
  // recta y circunferencia (en ese orden)
  const L = A.kind === 'circle' ? B : A;
  const C = A.kind === 'circle' ? A : B;
  const fx = L.a.x - C.c.x;
  const fy = L.a.y - C.c.y;
  const a = L.dx * L.dx + L.dy * L.dy;
  const b = 2 * (fx * L.dx + fy * L.dy);
  const c = fx * fx + fy * fy - C.r * C.r;
  const disc = b * b - 4 * a * c;
  if (disc < -1e-9) return todos ? [null, null] : [];
  const s = Math.sqrt(Math.max(0, disc));
  if (todos) return [(-b - s) / (2 * a), (-b + s) / (2 * a)].map((t) => (_dentro(L.kind, t) ? { x: L.a.x + t * L.dx, y: L.a.y + t * L.dy } : null));
  const ts = s < 1e-12 ? [-b / (2 * a)] : [(-b - s) / (2 * a), (-b + s) / (2 * a)];
  return ts.filter((t) => _dentro(L.kind, t)).map((t) => ({ x: L.a.x + t * L.dx, y: L.a.y + t * L.dy }));
}

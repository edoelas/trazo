// Utilidades internas de la biblioteca (no se documentan).

function _punto(p, fn, nombre) {
  if (Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number') return { x: p[0], y: p[1] };
  if (p && typeof p === 'object' && typeof p.x === 'number' && typeof p.y === 'number') return { x: p.x, y: p.y };
  throw new Error(`${fn}(): ${nombre} debe ser un punto: [x, y], {x, y} o point(x, y) (recibido: ${_ver(p)})`);
}

// Una función que dibuja pero devuelve otra cosa (circle devuelve la
// circunferencia) conserva el trazo de su figura f, para las booleanas.
function _figura(obj, f) {
  Object.defineProperty(obj, '__geo', { value: f.__geo, enumerable: false });
  return obj;
}

function _numero(v, fn, nombre) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${fn}(): ${nombre} debe ser un número (recibido: ${_ver(v)})`);
  return v;
}

function _lista(v, fn, nombre, min) {
  if (!Array.isArray(v) || v.length < min) throw new Error(`${fn}(): ${nombre} debe ser una lista de al menos ${min} puntos`);
  return v;
}

const _RECTAS = { segment: 'segmento', line: 'recta', ray: 'semirrecta' };

/** Segmento, recta o semirrecta: { kind, a: {x,y}, b: {x,y}, dx, dy }. */
function _recta(e, fn, nombre) {
  if (!e || typeof e !== 'object' || !_RECTAS[e.kind]) {
    throw new Error(`${fn}(): ${nombre} debe ser un segmento, una recta o una semirrecta, p. ej. line(a, b) o lineThrough(a, b) (recibido: ${_ver(e)})`);
  }
  const a = _punto(e.a, fn, `${nombre}.a`);
  const b = _punto(e.b, fn, `${nombre}.b`);
  if (a.x === b.x && a.y === b.y) throw new Error(`${fn}(): ${nombre} tiene los dos puntos iguales: no define una dirección`);
  return { kind: e.kind, a, b, dx: b.x - a.x, dy: b.y - a.y };
}

/** Circunferencia: { kind, c: {x,y}, r }. */
function _circ(e, fn, nombre) {
  if (!e || typeof e !== 'object' || e.kind !== 'circle') {
    throw new Error(`${fn}(): ${nombre} debe ser una circunferencia, p. ej. circle(c, r) o circleThrough(a, b, c) (recibido: ${_ver(e)})`);
  }
  return { kind: 'circle', c: _punto(e.c, fn, `${nombre}.c`), r: _numero(e.r, fn, `${nombre}.r`) };
}

/** Dos puntos, o los extremos de un segmento si se pasa solo uno. */
function _extremos(a, b, fn) {
  if (b === undefined && a && typeof a === 'object' && _RECTAS[a.kind]) {
    const s = _recta(a, fn, 'segmento');
    return [s.a, s.b];
  }
  return [_punto(a, fn, 'a'), _punto(b, fn, 'b')];
}

function _ver(v) {
  if (v === undefined) return 'undefined';
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

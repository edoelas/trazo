// Operaciones booleanas entre figuras (docs/DISENO.md §4.5).
//
// El cálculo lo hace path-bool, que trabaja con las curvas Bézier sin
// aproximarlas: cada tramo del resultado es un trozo exacto de un tramo de
// entrada. Este módulo es la única puerta a la librería (cambiarla solo toca
// este archivo) y aplica las reglas de Trazo sobre el resultado:
//
//   - Una figura por pieza: una pieza es un contorno exterior y sus agujeros.
//   - Las piezas que solo se tocan en un punto son piezas separadas (path-bool
//     las da como un contorno que pasa dos veces por ese punto: se parte).
//   - Las astillas (bucles de grosor despreciable, p. ej. la tira que dejan dos
//     bordes casi coincidentes al arrastrar) se descartan: no deben ser objetos.
//
// Figuras de entrada y de salida: listas de contornos cerrados; cada contorno,
// tramos { type: 'M' | 'L' | 'C', p, c1?, c2? } con puntos { x, y }. El primer
// tramo es 'M'; el cierre (del último punto al primero) es implícito.

import { PathBoolean, PathBooleanOperation, FillRule } from 'path-bool';

const OPS = {
  union: PathBooleanOperation.Union,
  subtract: PathBooleanOperation.Difference,
  intersection: PathBooleanOperation.Intersection,
  exclude: PathBooleanOperation.Exclusion,
};

/**
 * @param {'union' | 'subtract' | 'intersection' | 'exclude'} op
 *   subtract: la primera menos todas las demás; exclude: lo que cubre un
 *   número impar de figuras
 * @param {Array<Array<Array<{type: string, p: {x:number,y:number}, c1?: object, c2?: object}>>>} shapes
 * @returns {{ pieces: { contours: Array }[] }} cada pieza: su contorno exterior
 *   y después sus agujeros; los exteriores con área positiva y los agujeros
 *   negativa (regla nonzero). Ordenadas de izquierda a derecha y de arriba abajo.
 */
export function booleanOp(op, shapes) {
  if (!(op in OPS)) throw new Error(`operación booleana desconocida: ${op}`);
  if (!Array.isArray(shapes) || shapes.length < 2) throw new Error('una operación booleana necesita al menos dos figuras');
  const inputs = shapes.map((sh) => ({ path: toSegments(sh), fillRule: FillRule.NonZero }));
  const res = new PathBoolean(inputs).get(OPS[op]);
  const thin = minWidth(shapes);
  const loops = [];
  for (const path of res) for (const contour of splitContours(path)) loops.push(...splitPinches(dropTiny(contour, 10 * thin)));
  return { pieces: pieces(loops, thin) };
}

// ---- entrada: tramos de path-bool ([tipo, inicio, …, final]) ---------------------

const xy = (p) => [p.x, p.y];

function toSegments(shape) {
  const out = [];
  for (const c of shape) {
    if (!c.length || c[0].type !== 'M') throw new Error('cada contorno empieza con M');
    const start = c[0].p;
    let prev = start;
    for (const s of c.slice(1)) {
      if (s.type === 'L') {
        if (!same(prev, s.p)) out.push(['L', xy(prev), xy(s.p)]);
      } else if (s.type === 'C') out.push(['C', xy(prev), xy(s.c1), xy(s.c2), xy(s.p)]);
      else throw new Error(`tramo desconocido: ${s.type}`);
      prev = s.p;
    }
    if (!same(prev, start)) out.push(['L', xy(prev), xy(start)]);
  }
  return out;
}

// ---- salida: contornos, piezas que se tocan, astillas ------------------------------

const P = (a) => ({ x: a[0], y: a[1] });
const first = (s) => s[1];
const last = (s) => s[s.length - 1];
const same = (p, q) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;
const key = (a) => `${Math.round(a[0] * 1e7)},${Math.round(a[1] * 1e7)}`;

/** Contornos: un tramo que no empieza donde acabó el anterior empieza otro. */
function splitContours(path) {
  const out = [];
  let cur = null;
  for (const s of path) {
    if (s[0] !== 'L' && s[0] !== 'C') throw new Error(`path-bool devolvió un tramo ${s[0]}`);
    if (!cur || key(first(s)) !== key(last(cur[cur.length - 1]))) out.push((cur = []));
    cur.push(s);
  }
  return out;
}

/**
 * Sin los tramos que miden menos que `tiny` (su polígono de control): path-bool
 * deja a veces una curva de longitud cero donde un vértice de una figura cae
 * justo sobre un lado de la otra, y al mover un poco las figuras aparece o
 * desaparece. No se ve, pero cambia cuántos vértices tiene la pieza: un
 * u.pieces[0].points[i] pasaría a ser otro, y las derivadas de los vértices no
 * se podrían comparar por su índice. Cada tramo que queda empieza donde acaba
 * el anterior.
 */
function dropTiny(segs, tiny) {
  const size = (s) => {
    let L = 0;
    for (let i = 2; i < s.length; i++) L += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
    return L;
  };
  const kept = segs.filter((s) => size(s) >= tiny);
  if (kept.length === segs.length || !kept.length) return segs;
  return kept.map((s, i) => {
    const t = s.slice();
    t[1] = last(kept[(i + kept.length - 1) % kept.length]);
    return t;
  });
}

/**
 * Parte un contorno cerrado por los vértices por los que pasa más de una vez:
 * cada bucle que se cierra en un punto ya visitado sale aparte. Así dos piezas
 * que se tocan en un punto (o un agujero que toca el borde) quedan separadas.
 */
function splitPinches(segs) {
  const loops = [];
  const stack = [];
  const seen = new Map([[key(first(segs[0])), 0]]);
  for (const s of segs) {
    stack.push(s);
    const k = key(last(s));
    if (seen.has(k)) {
      const loop = stack.splice(seen.get(k));
      for (const t of loop) seen.delete(key(first(t)));
      loops.push(loop);
    }
    seen.set(k, stack.length);
  }
  if (stack.length) loops.push(stack); // no se cerró (no debería pasar)
  return loops;
}

/**
 * Grosor mínimo de un bucle: por debajo es una astilla. Es una millonésima del
 * tamaño de las figuras (en un dibujo de 1000 px, una milésima de píxel).
 */
function minWidth(shapes) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const sh of shapes) for (const c of sh) for (const s of c) for (const p of [s.p, s.c1, s.c2]) {
    if (!p) continue;
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const size = Math.max(x1 - x0, y1 - y0, 1);
  return 1e-6 * size;
}

function pieces(loops, thin) {
  // grosor medio de un bucle: 2 · área / perímetro (una tira de ancho w da w)
  const ls = loops
    .map((segs) => ({ segs, area: loopArea(segs) }))
    .filter((l) => (2 * Math.abs(l.area)) / perimeter(polygon(l.segs)) >= thin);
  if (!ls.length) return [];
  const tie = 100 * thin; // dos vértices a menos de esto en x empatan (ver startIndex)
  // el bucle mayor es un contorno exterior: los de su sentido son exteriores y los del contrario, agujeros
  const sign = Math.sign(ls.reduce((m, l) => (Math.abs(l.area) > Math.abs(m.area) ? l : m)).area);
  const outers = ls.filter((l) => Math.sign(l.area) === sign).map((l) => ({ ...l, poly: polygon(l.segs), holes: [] }));
  for (const h of ls.filter((l) => Math.sign(l.area) !== sign)) {
    // el agujero va con el exterior más pequeño que lo contiene
    const probe = sample(h.segs[0], 0.5);
    let best = null;
    for (const o of outers) if (inside(probe, o.poly) && (!best || Math.abs(o.area) < Math.abs(best.area))) best = o;
    if (best) best.holes.push(h);
  }
  const out = outers.map((o) => {
    const b = bbox(o.poly);
    return {
      x: b.x,
      y: b.y,
      contours: [toContour(o.segs, o.area < 0, tie), ...o.holes.map((h) => toContour(h.segs, h.area > 0, tie))],
    };
  });
  out.sort((a, b) => Math.round((a.x - b.x) * 1e6) || Math.round((a.y - b.y) * 1e6));
  return out.map((p) => ({ contours: p.contours }));
}

/**
 * Por qué vértice empieza un contorno (el índice del tramo que sale de él):
 * el de más a la izquierda y, si empatan (a menos de `tie` en x), el de más
 * arriba. path-bool empieza cada vez por uno distinto, aunque las figuras
 * apenas se muevan; con esto u.pieces[i].points[0] es siempre el mismo
 * vértice mientras siga siendo el de más a la izquierda, y las derivadas de
 * los vértices se pueden comparar por su sitio (docs/MOTOR.md §5). Es el único
 * sitio que decide el orden: para ordenar por el origen de cada vértice (la
 * esquina de una entrada, el cruce de dos lados) basta cambiar esta función.
 */
function startIndex(ss, tie) {
  const xs = ss.map((s) => first(s));
  const minX = Math.min(...xs.map((p) => p[0]));
  let best = -1;
  xs.forEach((p, i) => {
    if (p[0] - minX > tie) return;
    if (best < 0 || p[1] < xs[best][1]) best = i;
  });
  return best;
}

/**
 * Contorno de Trazo: dado la vuelta si hace falta (todos los exteriores en un
 * sentido y los agujeros en el otro), empezando por el vértice de startIndex y
 * sin el último tramo recto que vuelve al inicio.
 */
function toContour(segs, reverse, tie = 0) {
  const turned = reverse ? segs.slice().reverse().map(flip) : segs;
  const k = startIndex(turned, tie);
  const ss = [...turned.slice(k), ...turned.slice(0, k)];
  const c = [{ type: 'M', p: P(first(ss[0])) }];
  ss.forEach((s, i) => {
    if (s[0] === 'L') {
      if (i < ss.length - 1) c.push({ type: 'L', p: P(s[2]) });
    } else c.push({ type: 'C', c1: P(s[2]), c2: P(s[3]), p: P(s[4]) });
  });
  return c;
}
const flip = (s) => (s[0] === 'L' ? ['L', s[2], s[1]] : ['C', s[4], s[3], s[2], s[1]]);

// ---- geometría auxiliar ------------------------------------------------------------

function bez(s, t) {
  const u = 1 - t;
  const [, a, b, c, d] = s;
  return [u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]];
}
const sample = (s, t) => (s[0] === 'L' ? [s[1][0] + (s[2][0] - s[1][0]) * t, s[1][1] + (s[2][1] - s[1][1]) * t] : bez(s, t));

// Gauss-Legendre de 5 puntos: exacto para la x·y' de una cúbica (grado 5)
const GL = [[-0.906179845938664, 0.2369268850561891], [-0.5384693101056831, 0.4786286704993665], [0, 0.5688888888888889], [0.5384693101056831, 0.4786286704993665], [0.906179845938664, 0.2369268850561891]];

/** Área con signo de un bucle cerrado (positiva: sentido horario con la y hacia abajo). */
export function loopArea(segs) {
  let A = 0;
  for (const s of segs) {
    if (s[0] === 'L') {
      A += (s[1][0] * s[2][1] - s[2][0] * s[1][1]) / 2;
      continue;
    }
    const [, a, b, c, d] = s;
    for (const [xi, w] of GL) {
      const t = (xi + 1) / 2;
      const u = 1 - t;
      const p = bez(s, t);
      const dx = 3 * (u * u * (b[0] - a[0]) + 2 * u * t * (c[0] - b[0]) + t * t * (d[0] - c[0]));
      const dy = 3 * (u * u * (b[1] - a[1]) + 2 * u * t * (c[1] - b[1]) + t * t * (d[1] - c[1]));
      A += (w / 4) * (p[0] * dy - p[1] * dx);
    }
  }
  return A;
}

/** Polígono fino del bucle (para saber qué contiene a qué). */
function polygon(segs) {
  const out = [];
  for (const s of segs) {
    out.push(s[1]);
    if (s[0] === 'C') for (let k = 1; k < 32; k++) out.push(bez(s, k / 32));
  }
  return out;
}

function perimeter(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return s || 1;
}

function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

function bbox(poly) {
  let x = Infinity;
  let y = Infinity;
  for (const p of poly) {
    x = Math.min(x, p[0]);
    y = Math.min(y, p[1]);
  }
  return { x, y };
}

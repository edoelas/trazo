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
//
// Cada tramo del resultado lleva además de dónde sale (`src`: el tramo que
// llega a su punto; el de la 'M', el del cierre) y cada punto, su `origin`:
// una esquina de una figura de entrada o el cruce de dos curvas (ver «de
// dónde sale cada tramo y cada vértice», al final). Una figura de entrada
// puede traerlos (las piezas de otra booleana): el resultado apunta entonces a
// las curvas de las figuras de verdad.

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
 *   negativa (regla nonzero). Ordenadas por el origen de sus vértices.
 *   Cada tramo, con src y origin (si algún tramo no se encuentra en las
 *   entradas, cosa que no debería pasar, ninguno los lleva).
 * @param {{ keys?: string[] }} [options] keys: la clave de cada figura en las
 *   claves de sus curvas (`<clave>:<contorno>:<tramo>`; por omisión, su número
 *   en la llamada). Las curvas de figuras distintas, aunque sean de llamadas
 *   distintas, necesitan claves distintas para que `curve` diga cuál es.
 */
export function booleanOp(op, shapes, { keys } = {}) {
  if (!(op in OPS)) throw new Error(`operación booleana desconocida: ${op}`);
  if (!Array.isArray(shapes) || shapes.length < 2) throw new Error('una operación booleana necesita al menos dos figuras');
  const inputs = shapes.map((sh) => ({ path: toSegments(sh), fillRule: FillRule.NonZero }));
  const res = new PathBoolean(inputs).get(OPS[op]);
  const thin = minWidth(shapes);
  // de dónde sale cada tramo: se busca con los tramos tal como los da path-bool
  // (exactos), antes de quitar los diminutos, que mueven a sus vecinos
  const ins = inputSegments(shapes, keys);
  const tol = Math.max(1e-9, ORIGIN_TOL * (thin / 1e-6));
  let located = true;
  const loops = [];
  for (const path of res) {
    for (const contour of splitContours(path)) {
      for (const s of contour) {
        // los diminutos no son un trozo claro de nada, y dropTiny los quita
        if (segSize(s) < 10 * thin) continue;
        s.on = located ? locate(s, ins, tol) : null;
        if (!s.on) located = false;
      }
      loops.push(...splitPinches(dropTiny(contour, 10 * thin)));
    }
  }
  // y de dónde sale cada vértice (si algún tramo no se encuentra, el resultado va sin orígenes)
  const withOrigins = located ? originLoops(loops, tol, 10 * thin) : null;
  return { pieces: pieces(withOrigins || loops, thin) };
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

/** Lo que mide un tramo de path-bool por su polígono de control (≥ su largo). */
function segSize(s) {
  let L = 0;
  for (let i = 2; i < s.length; i++) L += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  return L;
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
  const kept = segs.filter((s) => segSize(s) >= tiny);
  if (kept.length === segs.length || !kept.length) return segs;
  return kept.map((s, i) => {
    const t = s.slice();
    t[1] = last(kept[(i + kept.length - 1) % kept.length]);
    t.on = s.on;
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
  // por el origen de sus vértices (la que tiene la primera esquina de la
  // primera figura, antes); sin orígenes, de izquierda a derecha y de arriba abajo
  const origins = (p) => p.contours.flatMap((c) => c.map((e) => e.origin)).sort(compareOrigin);
  if (out.every((p) => p.contours.every((c) => c.every((e) => e.origin)))) {
    const keys = new Map(out.map((p) => [p, origins(p)]));
    out.sort((a, b) => compareOriginLists(keys.get(a), keys.get(b)));
  } else out.sort((a, b) => Math.round((a.x - b.x) * 1e6) || Math.round((a.y - b.y) * 1e6));
  return out.map((p) => ({ contours: p.contours }));
}

/**
 * Por qué vértice empieza un contorno (el índice del tramo que sale de él).
 * path-bool empieza cada vez por uno distinto, aunque las figuras apenas se
 * muevan. Con orígenes, por el menor (compareOrigin): la primera esquina de
 * la primera figura que quede y, si no queda ninguna, el primer cruce; así
 * u.pieces[i].points[0] sigue siendo el mismo aunque otros vértices aparezcan
 * o se muevan (docs/MOTOR.md §5). Sin orígenes, el de más a la izquierda y, si
 * empatan (a menos de `tie` en x), el de más arriba.
 */
function startIndex(ss, tie) {
  if (ss.every((s) => s.from)) {
    let best = 0;
    ss.forEach((s, i) => {
      if (compareOrigin(s.from, ss[best].from) < 0) best = i;
    });
    return best;
  }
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
  const n = segs.length;
  // al revés: cada tramo, del final al principio; su vértice de inicio es el del siguiente
  const turned = reverse
    ? segs.map((_, i) => {
        const old = segs[n - 1 - i];
        const t = flip(old);
        if (old.src) {
          t.src = { ...old.src, t0: old.src.t1, t1: old.src.t0 };
          t.from = segs[(n - i) % n].from;
        }
        return t;
      })
    : segs;
  const k = startIndex(turned, tie);
  const ss = [...turned.slice(k), ...turned.slice(0, k)];
  // con orígenes: cada entrada lleva el src del tramo que llega a su punto (la
  // 'M', el del cierre) y el origin de su punto
  const withOrigin = (e, src, origin) => (ss[0].src ? { ...e, src, origin } : e);
  const lastSeg = ss[ss.length - 1];
  const c = [withOrigin({ type: 'M', p: P(first(ss[0])) }, lastSeg[0] === 'L' ? lastSeg.src : null, ss[0].from)];
  ss.forEach((s, i) => {
    const origin = ss[(i + 1) % ss.length].from;
    if (s[0] === 'L') {
      if (i < ss.length - 1) c.push(withOrigin({ type: 'L', p: P(s[2]) }, s.src, origin));
    } else c.push(withOrigin({ type: 'C', c1: P(s[2]), c2: P(s[3]), p: P(s[4]) }, s.src, origin));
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

// ---- de dónde sale cada tramo y cada vértice (docs/MOTOR.md §5) ----------------------
//
// Cada tramo del resultado es un trozo de una curva de entrada: su `src` dice de
// cuál (curve: una clave; rank: su orden en la llamada, [figura, contorno,
// tramo]) y entre qué parámetros (t0 → t1, en la curva original). Cada vértice
// tiene un `origin`: una esquina de una figura de entrada ({ kind: 'vertex',
// curve, rank, t }: el inicio de esa curva, en t) o el cruce de dos curvas
// ({ kind: 'cross', a: { curve, rank, t }, b: … }, a con el rango menor). Las
// piezas de una booleana guardan los suyos, y otra booleana que las combine
// los hereda: el origen apunta siempre a las curvas de las figuras de verdad.

const ORIGIN_TOL = 1e-7; // por el tamaño de las figuras: path-bool se aleja ~1e-14

/** Orden de dos rangos ([figura, contorno, tramo…]): como palabras, número a número. */
function compareRank(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

/** Orden de dos listas de orígenes (ya ordenadas): como palabras, origen a origen. */
function compareOriginLists(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = compareOrigin(a[i], b[i]);
    if (c) return c;
  }
  return a.length - b.length;
}

/** Orden de dos orígenes: primero las esquinas, por su rango; después los cruces, por sus dos curvas. */
export function compareOrigin(a, b) {
  const kind = (o) => (o.kind === 'vertex' ? 0 : 1);
  if (kind(a) !== kind(b)) return kind(a) - kind(b);
  if (a.kind === 'vertex') return compareRank(a.rank, b.rank) || a.t - b.t;
  return compareRank(a.a.rank, b.a.rank) || compareRank(a.b.rank, b.b.rank) || a.a.t - b.a.t;
}

/** El origen visto desde una llamada en la que era la figura i: sus rangos, con i delante. */
function prefixOrigin(o, i) {
  if (o.kind === 'vertex') return { ...o, rank: [i, ...o.rank] };
  return { ...o, a: { ...o.a, rank: [i, ...o.a.rank] }, b: { ...o.b, rank: [i, ...o.b.rank] } };
}

/**
 * Los tramos de las figuras de entrada, con su curva original: { pts, curve,
 * rank, t0, t1, from, to (los orígenes de sus extremos) }. El tramo j de un
 * contorno va del vértice j al j + 1 (el último, al primero); su `src` lo
 * trae la entrada j + 1 (el del cierre, la 'M').
 */
function inputSegments(shapes, keys) {
  const out = [];
  shapes.forEach((sh, i) =>
    sh.forEach((c, ci) => {
      const n = c.length;
      const seg = (j) => {
        const e = c[(j + 1) % n];
        const src = e.src;
        return {
          curve: src ? src.curve : `${keys ? keys[i] : i}:${ci}:${j}`,
          rank: src && src.rank ? [i, ...src.rank] : [i, ci, j],
          t0: src ? src.t0 : 0,
          t1: src ? src.t1 : 1,
        };
      };
      // un punto repetido seguido (el último igual que el primero, en una
      // circunferencia) es un solo vértice: el de índice menor
      const canon = (j) => {
        let k = j;
        for (let step = 0; step < n; step++) {
          const prev = (k + n - 1) % n;
          if (prev === j || !same(c[prev].p, c[j].p)) break;
          k = prev;
        }
        let min = k;
        for (let m = (k + 1) % n; m !== k && same(c[m].p, c[j].p); m = (m + 1) % n) min = Math.min(min, m);
        return min;
      };
      // el origen del vértice j: el que trae o, si no, el inicio del tramo que sale de él
      const vertex = (j) => {
        const k = canon(j);
        if (c[k].origin) return prefixOrigin(c[k].origin, i);
        const s = seg(k);
        return { kind: 'vertex', curve: s.curve, rank: s.rank, t: s.t0 };
      };
      for (let j = 0; j < n; j++) {
        const a = c[j].p;
        const e = c[(j + 1) % n];
        const b = e.p;
        let pts;
        if (j === n - 1) pts = [xy(a), xy(c[0].p)];
        else if (e.type === 'C') pts = [xy(a), xy(e.c1), xy(e.c2), xy(b)];
        else pts = [xy(a), xy(b)];
        if (pts.length === 2 && same(a, b)) continue;
        out.push({ pts, ...seg(j), from: vertex(j), to: vertex((j + 1) % n) });
      }
    }),
  );
  return out;
}

// ---- curvas: un tramo es su lista de puntos ([a, b] o [a, c1, c2, b]) ----

function evalAt(pts, t) {
  if (pts.length === 2) return [pts[0][0] + (pts[1][0] - pts[0][0]) * t, pts[0][1] + (pts[1][1] - pts[0][1]) * t];
  return bez(['C', ...pts], t);
}
function derivAt(pts, t) {
  if (pts.length === 2) return [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]];
  const [a, b, c, d] = pts;
  const u = 1 - t;
  return [0, 1].map((k) => 3 * (u * u * (b[k] - a[k]) + 2 * u * t * (c[k] - b[k]) + t * t * (d[k] - c[k])));
}
function deriv2At(pts, t) {
  if (pts.length === 2) return [0, 0];
  const [a, b, c, d] = pts;
  return [0, 1].map((k) => 6 * ((1 - t) * (c[k] - 2 * b[k] + a[k]) + t * (d[k] - 2 * c[k] + b[k])));
}
const dist2 = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** El punto de la curva más cercano a q: { t, d }. */
function closest(pts, q) {
  const N = pts.length === 2 ? 1 : 32;
  let best = { t: 0, d: dist2(evalAt(pts, 0), q) };
  for (let k = 1; k <= N; k++) {
    const t = k / N;
    const d = dist2(evalAt(pts, t), q);
    if (d < best.d) best = { t, d };
  }
  // Newton sobre (B(t) − q)·B'(t) = 0
  let t = best.t;
  if (pts.length === 2) {
    const [dx, dy] = derivAt(pts, 0);
    const L = dx * dx + dy * dy;
    t = L ? ((q[0] - pts[0][0]) * dx + (q[1] - pts[0][1]) * dy) / L : 0;
  } else {
    for (let it = 0; it < 30; it++) {
      const p = evalAt(pts, t);
      const d1 = derivAt(pts, t);
      const d2 = deriv2At(pts, t);
      const g = (p[0] - q[0]) * d1[0] + (p[1] - q[1]) * d1[1];
      const h = d1[0] * d1[0] + d1[1] * d1[1] + (p[0] - q[0]) * d2[0] + (p[1] - q[1]) * d2[1];
      if (!h) break;
      const nt = Math.min(1, Math.max(0, t - g / h));
      if (Math.abs(nt - t) < 1e-15) break;
      t = nt;
    }
  }
  t = Math.min(1, Math.max(0, t));
  const d = dist2(evalAt(pts, t), q);
  return d < best.d ? { t, d } : best;
}

/** El trozo de la curva entre t0 y t1 (t1 < t0: al revés), con de Casteljau. */
function subcurve(pts, t0, t1) {
  if (pts.length === 2) return [evalAt(pts, t0), evalAt(pts, t1)];
  if (t1 < t0) return subcurve(pts, t1, t0).reverse();
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  // la parte izquierda en t1 ([0, t1]) y, de ella, la derecha en t0 / t1
  const split = ([a, b, c, d], t) => {
    const ab = lerp(a, b, t);
    const bc = lerp(b, c, t);
    const cd = lerp(c, d, t);
    const abc = lerp(ab, bc, t);
    const bcd = lerp(bc, cd, t);
    const m = lerp(abc, bcd, t);
    return [[a, ab, abc, m], [m, bcd, cd, d]];
  };
  const left = t1 >= 1 ? pts : split(pts, t1)[0];
  if (t0 <= 0) return left;
  return split(left, t1 > 0 ? t0 / t1 : 0)[1];
}

/** El cruce de las curvas A y B cerca de (ta, tb), con Newton: { ta, tb } o null si no converge. */
function refineCross(A, B, ta, tb, tol) {
  for (let it = 0; it < 30; it++) {
    const pa = evalAt(A, ta);
    const pb = evalAt(B, tb);
    const fx = pa[0] - pb[0];
    const fy = pa[1] - pb[1];
    if (Math.hypot(fx, fy) < tol * 1e-6) return { ta, tb };
    const da = derivAt(A, ta);
    const db = derivAt(B, tb);
    // [da, −db] · (Δa, Δb) = −f
    const det = -da[0] * db[1] + db[0] * da[1];
    if (!det) return null;
    const dA = (-fx * -db[1] - -db[0] * -fy) / det;
    const dB = (da[0] * -fy - da[1] * -fx) / det;
    ta = Math.min(1, Math.max(0, ta + dA));
    tb = Math.min(1, Math.max(0, tb + dB));
  }
  return dist2(evalAt(A, ta), evalAt(B, tb)) < tol ? { ta, tb } : null;
}

/** En qué tramo de entrada está un tramo del resultado: { seg, t0, t1 } (en ese tramo) o null. */
function locate(s, ins, tol) {
  const start = first(s);
  const end = last(s);
  const mid = sample(s, 0.5);
  let best = null;
  for (const g of ins) {
    if (!near(g, mid, tol)) continue;
    const m = closest(g.pts, mid);
    if (m.d > tol) continue;
    const a = closest(g.pts, start);
    const b = closest(g.pts, end);
    if (a.d > tol || b.d > tol) continue;
    const g0 = g.pts[0];
    const g1 = g.pts[g.pts.length - 1];
    const snap = (p, t) => (dist2(p, g0) <= tol ? 0 : dist2(p, g1) <= tol ? 1 : t);
    const t0 = snap(start, a.t);
    const t1 = snap(end, b.t);
    // el punto medio, entre los dos extremos (si no, es otro trozo de la curva)
    if (t0 === t1 || m.t < Math.min(t0, t1) - 1e-9 || m.t > Math.max(t0, t1) + 1e-9) continue;
    if (!best || compareRank(g.rank, best.seg.rank) < 0) best = { seg: g, t0, t1 };
  }
  return best;
}

/** ¿Puede estar q sobre el tramo g? (su caja, con los puntos de control, más tol). */
function near(g, q, tol) {
  if (!g.box) {
    const xs = g.pts.map((p) => p[0]);
    const ys = g.pts.map((p) => p[1]);
    g.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const [x0, y0, x1, y1] = g.box;
  return q[0] >= x0 - tol && q[0] <= x1 + tol && q[1] >= y0 - tol && q[1] <= y1 + tol;
}

/**
 * Los bucles, con cada tramo ya localizado (s.on), con el origen de cada
 * tramo (src) y de cada vértice (from: el de su inicio), y la geometría
 * recalculada como trozo exacto de su curva de entrada. Donde se quitó un
 * tramo diminuto, sus vecinos ya no se tocan: el vértice es el extremo de
 * entrada más cercano o el cruce de sus dos curvas. null si no se encuentra
 * (no debería pasar: entonces el resultado va sin orígenes).
 */
function originLoops(loops, tol, tiny) {
  const out = [];
  for (const loop of loops) {
    if (loop.some((s) => !s.on)) return null; // un bucle entero diminuto
    const on = loop.map((s) => ({ ...s.on }));
    mergeSplits(on, tiny);
    const n = on.length;
    const pos = [];
    const from = [];
    for (let k = 0; k < n; k++) {
      const inc = on[(k + n - 1) % n];
      const cur = on[k];
      // un extremo de un tramo de entrada: el origen de ese vértice (si hay varios, el menor)
      const cands = [];
      if (cur.t0 === 0) cands.push([cur.seg.from, cur.seg.pts[0]]);
      if (cur.t0 === 1) cands.push([cur.seg.to, last(cur.seg.pts)]);
      if (inc.t1 === 1) cands.push([inc.seg.to, last(inc.seg.pts)]);
      if (inc.t1 === 0) cands.push([inc.seg.from, inc.seg.pts[0]]);
      if (cands.length) {
        cands.sort((x, y) => compareOrigin(x[0], y[0]));
        const [origin, q] = cands[0];
        // el lado que no acaba justo ahí (se quitó un tramo diminuto entre los
        // dos): acaba en su punto más cercano a esa esquina
        if (dist2(evalAt(inc.seg.pts, inc.t1), q) > 0) inc.t1 = closest(inc.seg.pts, q).t;
        if (dist2(evalAt(cur.seg.pts, cur.t0), q) > 0) cur.t0 = closest(cur.seg.pts, q).t;
        from.push(origin);
        pos.push(q);
        continue;
      }
      // si no, el cruce de las dos curvas
      if (inc.seg === cur.seg) return null; // el mismo tramo partido sin motivo (no debería pasar)
      const r = refineCross(inc.seg.pts, cur.seg.pts, inc.t1, cur.t0, tol);
      if (!r) return null;
      inc.t1 = r.ta;
      cur.t0 = r.tb;
      const ca = carrier(inc.seg, r.ta);
      const cb = carrier(cur.seg, r.tb);
      const [a, b] = compareRank(ca.rank, cb.rank) <= 0 ? [ca, cb] : [cb, ca];
      from.push({ kind: 'cross', a, b });
      pos.push(evalAt(inc.seg.pts, r.ta));
    }
    out.push(
      on.map((o, k) => {
        const pts = subcurve(o.seg.pts, o.t0, o.t1);
        pts[0] = pos[k];
        pts[pts.length - 1] = pos[(k + 1) % n];
        const s = [pts.length === 2 ? 'L' : 'C', ...pts];
        s.src = { curve: o.seg.curve, rank: o.seg.rank, t0: carrier(o.seg, o.t0).t, t1: carrier(o.seg, o.t1).t };
        s.from = from[k];
        return s;
      }),
    );
  }
  return out;
}

/**
 * Une los trozos seguidos de un mismo tramo de entrada (a menos de `tiny`, por
 * los tramos diminutos que se quitaron): path-bool parte un lado donde lo
 * toca un vértice de otra figura aunque el borde siga recto (la esquina de un
 * rectángulo sobre el lado de otro). Ahí no hay vértice: con él, el resultado
 * cambiaría de forma según toque o no.
 */
function mergeSplits(on, tiny) {
  const joins = (a, b) => a.seg === b.seg && Math.sign(a.t1 - a.t0) === Math.sign(b.t1 - b.t0) && dist2(evalAt(a.seg.pts, a.t1), evalAt(b.seg.pts, b.t0)) <= tiny;
  for (let k = 0; on.length > 2 && k < on.length; ) {
    const prev = (k + on.length - 1) % on.length;
    if (prev !== k && joins(on[prev], on[k])) {
      on[prev] = { ...on[prev], t1: on[k].t1 };
      on.splice(k, 1);
      k = Math.max(0, k - 1);
    } else k++;
  }
}

/** El punto t de un tramo de entrada, en su curva original: { curve, rank, t }. */
const carrier = (g, t) => ({ curve: g.curve, rank: g.rank, t: t === 0 ? g.t0 : t === 1 ? g.t1 : g.t0 + t * (g.t1 - g.t0) });

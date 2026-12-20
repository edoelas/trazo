// Tipos de restricción del motor: una ficha por tipo (docs/REVISION.md, B1).
//
// Cada ficha dice cómo se mide el error de la restricción (residual: una o dos
// ecuaciones que valen 0 cuando se cumple) y, si hace falta, qué se fija con
// la posición de partida (init: de qué lado de la recta estaba, la escala de
// los ángulos…). El motor (solver.js) solo recorre las fichas.
//
// Cada ficha también lleva su etiqueta y su icono (para la interfaz), la
// función que la escribe (fn) y, las que tienen un número (cotas), en qué
// argumento va (valueArg), cómo se mide (measure) y la función de la cota de
// referencia (measureFn).
//
// En las fichas, P(key) da la posición [x, y] de un punto; R son las
// referencias de la restricción ({ type: 'p', key }, { type: 'l', a, b } o
// { type: 'c', c, r }) y value su número (distancia, grados), si lo tiene.
//
// Sin más dependencias que geom.js: también va en el Worker de blob
// (worker-source.js). Por eso los nombres sueltos llevan el prefijo «kind».

import { signedDistance } from './geom.js';

/**
 * Claves de los puntos que usa una restricción, en orden: un punto ('p'), los dos
 * de un lado ('l'), el centro de una circunferencia ('c'). Es la única definición:
 * la usan el motor, el runtime y la interfaz.
 */
export function refKeys(c) {
  const out = [];
  for (const r of c.refs) {
    if (r.type === 'p') out.push(r.key);
    else if (r.type === 'l') out.push(r.a, r.b);
    else if (r.type === 'c') out.push(r.c);
  }
  return out;
}

/**
 * Radios que el motor puede cambiar en una restricción: las circunferencias con
 * rk (su radio sale de un número escrito, como el de circle(c, 40)). Su valor
 * es la x del punto auxiliar rk (ver radiusKey en solver.js).
 */
export function refRadiusKeys(c) {
  return c.refs.filter((r) => r.type === 'c' && r.rk).map((r) => r.rk);
}

/** Radio de una circunferencia de una restricción: el del motor si lo puede cambiar. */
export function kindRadius(r, P) {
  const q = r.rk ? P(r.rk) : null;
  return q ? q[0] : r.r;
}

/** Un lado: sus extremos y su dirección (sin normalizar). */
function kindLine(P, r) {
  const a = P(r.a);
  const b = P(r.b);
  return { a, b, ux: b[0] - a[0], uy: b[1] - a[1] };
}
/** Distancia con signo de p a la recta del lado l. */
const kindDist = (l, p) => signedDistance(l.a[0], l.a[1], l.b[0], l.b[1], p[0], p[1]);
/** El signo con el que se empieza (1 o −1): de qué lado de la recta estaba. */
const kindSide = (s) => (s < 0 ? -1 : 1);
/** Los dos puntos que tienen que quedar a la misma altura o en la misma vertical: un lado o dos puntos. */
const kindPair = (P, R) => (R[0].type === 'l' ? [P(R[0].a), P(R[0].b)] : [P(R[0].key), P(R[1].key)]);
/**
 * Escala de las restricciones de ángulo: la longitud media de los dos lados al
 * empezar, para que un error de ángulo pese como uno de distancia.
 */
function kindAngleInit(R, P0) {
  const len = (r) => {
    const a = P0(r.a);
    const b = P0(r.b);
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  };
  return { scale: Math.max(1, (len(R[0]) + len(R[1])) / 2) };
}
/** Paralelas o perpendiculares: el seno o el coseno del ángulo entre los lados. */
function kindCross(R, P, init, perpendicular) {
  const u = kindLine(P, R[0]);
  const v = kindLine(P, R[1]);
  const n = Math.hypot(u.ux, u.uy) * Math.hypot(v.ux, v.uy) || 1e-9;
  const val = perpendicular ? u.ux * v.ux + u.uy * v.uy : u.ux * v.uy - u.uy * v.ux;
  return [(val / n) * init.scale];
}

export const CONSTRAINT_KINDS = {
  coincident: {
    label: 'Coincidentes',
    icon: 'consCoincident',
    fn: 'keepCoincident',
    residual(R, P) {
      const p = P(R[0].key);
      const q = P(R[1].key);
      return [p[0] - q[0], p[1] - q[1]];
    },
  },
  horizontal: {
    label: 'Horizontal',
    icon: 'consHorizontal',
    fn: 'keepHorizontal',
    residual(R, P) {
      const [p, q] = kindPair(P, R);
      return [p[1] - q[1]];
    },
  },
  vertical: {
    label: 'Vertical',
    icon: 'consVertical',
    fn: 'keepVertical',
    residual(R, P) {
      const [p, q] = kindPair(P, R);
      return [p[0] - q[0]];
    },
  },
  distance: {
    label: 'Distancia',
    icon: 'consDistance',
    fn: 'keepDistance',
    measureFn: 'measureDistance', // como cota de referencia: solo mide
    valueArg: 2, // el argumento que es el valor
    // lo que mide ahora (sin signo): el valor que tendría keepDistance
    measure(R, P) {
      if (R[0].type === 'l') {
        const a = P(R[1].a);
        const b = P(R[1].b);
        return Math.abs(kindDist(kindLine(P, R[0]), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]));
      }
      if (R[1].type === 'l') return Math.abs(kindDist(kindLine(P, R[1]), P(R[0].key)));
      const p = P(R[0].key);
      const q = P(R[1].key);
      return Math.hypot(q[0] - p[0], q[1] - p[1]);
    },
    // dos puntos; un punto y un lado; o dos lados (el segundo queda paralelo al primero)
    residual(R, P, init, value) {
      if (R[0].type === 'l') {
        const l = kindLine(P, R[0]);
        return [kindDist(l, P(R[1].a)) - init.side * value, kindDist(l, P(R[1].b)) - init.side * value];
      }
      if (R[1].type === 'l') return [kindDist(kindLine(P, R[1]), P(R[0].key)) - init.side * value];
      const p = P(R[0].key);
      const q = P(R[1].key);
      return [Math.hypot(q[0] - p[0], q[1] - p[1]) - value];
    },
    init(R, P0) {
      // de qué lado de la recta empieza: el punto, o el punto medio del segundo lado
      if (R[0].type === 'l') {
        const a = P0(R[1].a);
        const b = P0(R[1].b);
        return { side: kindSide(kindDist(kindLine(P0, R[0]), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) };
      }
      if (R[1].type === 'l') return { side: kindSide(kindDist(kindLine(P0, R[1]), P0(R[0].key))) };
      return null;
    },
  },
  angle: {
    label: 'Ángulo',
    icon: 'consAngle',
    fn: 'keepAngle',
    measureFn: 'measureAngle',
    valueArg: 2,
    // del primer lado al segundo, en grados (sentido horario, como rotate)
    measure(R, P) {
      const u = kindLine(P, R[0]);
      const v = kindLine(P, R[1]);
      return (Math.atan2(u.ux * v.uy - u.uy * v.ux, u.ux * v.ux + u.uy * v.uy) * 180) / Math.PI;
    },
    residual(R, P, init, value) {
      const u = kindLine(P, R[0]);
      const v = kindLine(P, R[1]);
      const phi = Math.atan2(u.ux * v.uy - u.uy * v.ux, u.ux * v.ux + u.uy * v.uy);
      let d = phi - (value * Math.PI) / 180;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      return [d * init.scale];
    },
    init: kindAngleInit,
  },
  parallel: {
    label: 'Paralelas',
    icon: 'consParallel',
    fn: 'keepParallel',
    residual: (R, P, init) => kindCross(R, P, init, false),
    init: kindAngleInit,
  },
  perpendicular: {
    label: 'Perpendiculares',
    icon: 'consPerpendicular',
    fn: 'keepPerpendicular',
    residual: (R, P, init) => kindCross(R, P, init, true),
    init: kindAngleInit,
  },
  onLine: {
    label: 'Sobre la recta',
    icon: 'consOnline',
    fn: 'keepOnLine',
    residual: (R, P) => [kindDist(kindLine(P, R[1]), P(R[0].key))],
  },
  onCircle: {
    label: 'Sobre la circunferencia',
    icon: 'consOnCircle',
    fn: 'keepOnCircle',
    residual(R, P) {
      const p = P(R[0].key);
      const q = P(R[1].c);
      return [Math.hypot(p[0] - q[0], p[1] - q[1]) - kindRadius(R[1], P)];
    },
  },
  equal: {
    label: 'Misma longitud',
    icon: 'consEqual',
    fn: 'keepEqual',
    residual(R, P) {
      const u = kindLine(P, R[0]);
      const v = kindLine(P, R[1]);
      return [Math.hypot(u.ux, u.uy) - Math.hypot(v.ux, v.uy)];
    },
  },
  concentric: {
    label: 'Concéntricas',
    icon: 'consConcentric',
    fn: 'keepConcentric',
    residual(R, P) {
      const p = P(R[0].c);
      const q = P(R[1].c);
      return [p[0] - q[0], p[1] - q[1]];
    },
  },
  tangent: {
    label: 'Tangente',
    icon: 'consTangent',
    fn: 'keepTangent',
    // un lado y una circunferencia, o dos circunferencias
    residual(R, P, init) {
      if (R[0].type === 'c') {
        // por fuera (r1 + r2) o por dentro (|r1 − r2|), lo que estuviera más cerca al empezar
        const p = P(R[0].c);
        const q = P(R[1].c);
        const r0 = kindRadius(R[0], P);
        const r1 = kindRadius(R[1], P);
        const want = init.inside ? Math.abs(r0 - r1) : r0 + r1;
        return [Math.hypot(q[0] - p[0], q[1] - p[1]) - want];
      }
      // el centro, a un radio de la recta (del lado en que estaba)
      return [kindDist(kindLine(P, R[0]), P(R[1].c)) - init.side * Math.abs(kindRadius(R[1], P))];
    },
    init(R, P0) {
      if (R[0].type === 'l') return { side: kindSide(kindDist(kindLine(P0, R[0]), P0(R[1].c))) };
      const p = P0(R[0].c);
      const q = P0(R[1].c);
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const r0 = kindRadius(R[0], P0);
      const r1 = kindRadius(R[1], P0);
      return { inside: Math.abs(d - Math.abs(r0 - r1)) < Math.abs(d - (r0 + r1)) };
    },
  },
  midpoint: {
    label: 'Punto medio',
    icon: 'consMidpoint',
    fn: 'keepMidpoint',
    residual(R, P) {
      const p = P(R[0].key);
      const l = kindLine(P, R[1]);
      return [p[0] - (l.a[0] + l.b[0]) / 2, p[1] - (l.a[1] + l.b[1]) / 2];
    },
  },
  symmetric: {
    label: 'Simétricos',
    icon: 'consSymmetric',
    fn: 'keepSymmetric',
    // el punto medio de p y q, sobre el eje; y pq, perpendicular al eje
    residual(R, P) {
      const p = P(R[0].key);
      const q = P(R[1].key);
      const l = kindLine(P, R[2]);
      const n = Math.hypot(l.ux, l.uy) || 1e-9;
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      return [kindDist(l, m), (l.ux * (q[0] - p[0]) + l.uy * (q[1] - p[1])) / n];
    },
  },
};

/** Lo que se fija al empezar para una restricción: { side, scale, inside… }. */
export function kindInit(c, P0) {
  const k = CONSTRAINT_KINDS[c.kind];
  return { side: 1, scale: 1, ...(k && k.init ? k.init(c.refs, P0) : null) };
}

/** Ecuaciones de una restricción en las posiciones P (vacías si el tipo no existe). */
export function kindResiduals(c, P, init) {
  const k = CONSTRAINT_KINDS[c.kind];
  return k ? k.residual(c.refs, P, init, c.value) : [];
}

/**
 * Lo que mide ahora una cota (distancia o ángulo), con P(key) → [x, y] o null.
 * null si el tipo no mide nada o falta algún punto.
 */
export function kindMeasure(c, P) {
  const k = CONSTRAINT_KINDS[c.kind];
  if (!k || !k.measure || refKeys(c).some((key) => !P(key))) return null;
  return k.measure(c.refs, P);
}

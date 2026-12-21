// Booleanas con figuras al azar (con semilla, así un fallo se repite igual):
// en vez de comprobar resultados escritos a mano, se comprueban propiedades
// que siempre deben cumplirse, sobre cientos de pares de figuras. Los casos
// difíciles salen solos: bordes que coinciden (coordenadas en una rejilla),
// figuras que se tocan, curvas, agujeros (el resultado de una booleana como
// entrada de otra) y contornos dados la vuelta.
//
//   - áreas: |A ∪ B| + |A ∩ B| = |A| + |B|,  |A − B| + |A ∩ B| = |A|,
//     |A ⊕ B| = |A ∪ B| − |A ∩ B|, y unión e intersección no dependen del orden;
//   - puntos: un punto al azar (lejos de los bordes) está en el resultado si y
//     solo si la operación lo dice de sus entradas;
//   - forma del resultado: contornos que empiezan con M, coordenadas finitas,
//     el exterior positivo y sus agujeros negativos y dentro de él, sin astillas.
import { describe, it, expect } from 'vitest';
import { booleanOp, loopArea } from '../src/core/boolean.js';

// ---- azar con semilla -------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- figuras ----------------------------------------------------------------------

const K = 0.5522847498307936;
const P = (x, y) => ({ x, y });

/** Polígono estrellado alrededor de c (sin cruces): ángulos ordenados y radios al azar. */
function starPolygon(rnd, snap) {
  for (let tries = 0; tries < 50; tries++) {
    const c = P(rnd() * 200, rnd() * 200);
    const n = 3 + Math.floor(rnd() * 7);
    const angs = Array.from({ length: n }, () => rnd() * Math.PI * 2).sort((a, b) => a - b);
    let pts = angs.map((a) => {
      const r = 20 + rnd() * 80;
      return P(c.x + r * Math.cos(a), c.y + r * Math.sin(a));
    });
    if (snap) pts = pts.map((p) => P(Math.round(p.x / 10) * 10, Math.round(p.y / 10) * 10));
    if (simple(pts) && Math.abs(polyArea(pts)) > 50) return [[{ type: 'M', p: pts[0] }, ...pts.slice(1).map((p) => ({ type: 'L', p }))]];
  }
  return rect(rnd, true);
}

function rect(rnd, snap) {
  const g = (v) => (snap ? Math.round(v / 10) * 10 : v);
  const x = g(rnd() * 200);
  const y = g(rnd() * 200);
  const w = Math.max(10, g(20 + rnd() * 120));
  const h = Math.max(10, g(20 + rnd() * 120));
  return [[{ type: 'M', p: P(x, y) }, { type: 'L', p: P(x + w, y) }, { type: 'L', p: P(x + w, y + h) }, { type: 'L', p: P(x, y + h) }]];
}

/** Elipse de cuatro cúbicas (con la rejilla, a veces tangentes a otras figuras). */
function ellipse(rnd, snap) {
  const g = (v) => (snap ? Math.round(v / 10) * 10 : v);
  const cx = g(rnd() * 200);
  const cy = g(rnd() * 200);
  const rx = Math.max(10, g(15 + rnd() * 70));
  const ry = rnd() < 0.5 ? rx : Math.max(10, g(15 + rnd() * 70));
  const kx = rx * K;
  const ky = ry * K;
  return [[
    { type: 'M', p: P(cx + rx, cy) },
    { type: 'C', c1: P(cx + rx, cy + ky), c2: P(cx + kx, cy + ry), p: P(cx, cy + ry) },
    { type: 'C', c1: P(cx - kx, cy + ry), c2: P(cx - rx, cy + ky), p: P(cx - rx, cy) },
    { type: 'C', c1: P(cx - rx, cy - ky), c2: P(cx - kx, cy - ry), p: P(cx, cy - ry) },
    { type: 'C', c1: P(cx + kx, cy - ry), c2: P(cx + rx, cy - ky), p: P(cx + rx, cy) },
  ]];
}

/** Un contorno recorrido al revés (la regla nonzero da lo mismo). */
function reversed(shape) {
  return shape.map((c) => {
    const segs = [];
    let prev = c[0].p;
    for (const s of c.slice(1)) {
      segs.push({ ...s, from: prev });
      prev = s.p;
    }
    if (!same(prev, c[0].p)) segs.push({ type: 'L', p: c[0].p, from: prev });
    const out = [{ type: 'M', p: segs[segs.length - 1].p }];
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i];
      out.push(s.type === 'C' ? { type: 'C', c1: s.c2, c2: s.c1, p: s.from } : { type: 'L', p: s.from });
    }
    return out;
  });
}

function randomShape(rnd) {
  const snap = rnd() < 0.6;
  const k = rnd();
  const s = k < 0.4 ? starPolygon(rnd, snap) : k < 0.7 ? rect(rnd, snap) : ellipse(rnd, snap);
  return rnd() < 0.25 ? reversed(s) : s;
}

/** Una figura con agujeros: el resultado (una pieza) de restar una figura a otra. */
function holedShape(rnd) {
  for (let tries = 0; tries < 20; tries++) {
    const r = booleanOp('subtract', [randomShape(rnd), randomShape(rnd)]);
    if (r.pieces.length) return r.pieces[0].contours;
  }
  return rect(rnd, false);
}

// ---- geometría para comprobar -----------------------------------------------------

const same = (p, q) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;

function polyArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += (p.x * q.y - q.x * p.y) / 2;
  }
  return a;
}

function segsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** Sin cruces ni vértices repetidos ni lados de largo cero. */
function simple(pts) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    if (same(pts[i], pts[(i + 1) % n])) return false;
    for (let j = i + 1; j < n; j++) {
      if (same(pts[i], pts[j])) return false;
      if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
      if (segsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return false;
    }
  }
  return true;
}

/** Tramos [tipo, desde, …] de un contorno de Trazo, con su cierre implícito. */
function segsOf(c) {
  const out = [];
  let prev = c[0].p;
  for (const s of c.slice(1)) {
    out.push(s.type === 'L' ? ['L', [prev.x, prev.y], [s.p.x, s.p.y]] : ['C', [prev.x, prev.y], [s.c1.x, s.c1.y], [s.c2.x, s.c2.y], [s.p.x, s.p.y]]);
    prev = s.p;
  }
  if (!same(prev, c[0].p)) out.push(['L', [prev.x, prev.y], [c[0].p.x, c[0].p.y]]);
  return out;
}
const contourArea = (c) => loopArea(segsOf(c));
/** Área de una figura (sus contornos con la regla nonzero bien orientados): la suma, en valor absoluto. */
const shapeArea = (sh) => Math.abs(sh.reduce((s, c) => s + contourArea(c), 0));
const resultArea = (r) => r.pieces.reduce((s, pc) => s + pc.contours.reduce((t, c) => t + contourArea(c), 0), 0);

/** Polígono fino de un contorno (las cúbicas, en 64 trozos). */
function polyline(c) {
  const out = [];
  for (const s of segsOf(c)) {
    out.push(s[1]);
    if (s[0] === 'C') {
      const [, a, b, cc, d] = s;
      for (let k = 1; k < 64; k++) {
        const t = k / 64;
        const u = 1 - t;
        out.push([u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * cc[0] + t * t * t * d[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * cc[1] + t * t * t * d[1]]);
      }
    }
  }
  return out;
}

/** Número de vueltas de un contorno alrededor de p. */
function winding(p, poly) {
  let w = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (a[1] <= p[1]) {
      if (b[1] > p[1] && (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]) > 0) w++;
    } else if (b[1] <= p[1] && (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]) < 0) w--;
  }
  return w;
}

function distToPoly(p, poly) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const vx = b[0] - a[0];
    const vy = b[1] - a[1];
    const l2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2));
    d = Math.min(d, Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy));
  }
  return d;
}

const polysOf = (contours) => contours.map(polyline);
const insideAll = (p, polys) => polys.reduce((s, poly) => s + winding(p, poly), 0) !== 0;
const nearAny = (p, polys, eps) => polys.some((poly) => distToPoly(p, poly) < eps);

const RULE = {
  union: (a, b) => a || b,
  subtract: (a, b) => a && !b,
  intersection: (a, b) => a && b,
  exclude: (a, b) => a !== b,
};

/** Comprueba la forma del resultado y devuelve la lista de problemas (vacía si va bien). */
function structureProblems(r, scale) {
  const out = [];
  for (const [i, pc] of r.pieces.entries()) {
    if (!pc.contours.length) out.push(`pieza ${i} sin contornos`);
    for (const c of pc.contours) {
      if (c[0].type !== 'M') out.push(`pieza ${i}: un contorno no empieza con M`);
      for (const s of c) for (const q of [s.p, s.c1, s.c2]) if (q && !(Number.isFinite(q.x) && Number.isFinite(q.y))) out.push(`pieza ${i}: coordenada no finita`);
    }
    const [outer, ...holes] = pc.contours;
    if (contourArea(outer) <= 0) out.push(`pieza ${i}: el exterior no es positivo`);
    const op = polyline(outer);
    for (const h of holes) {
      if (contourArea(h) >= 0) out.push(`pieza ${i}: un agujero no es negativo`);
      // un punto del agujero (el centro de su primer tramo) cae dentro del exterior
      const hp = polyline(h);
      const probe = [(hp[0][0] + hp[1][0]) / 2, (hp[0][1] + hp[1][1]) / 2];
      if (winding(probe, op) === 0 && distToPoly(probe, op) > 1e-6 * scale) out.push(`pieza ${i}: un agujero fuera de su exterior`);
    }
    // sin astillas: grosor medio (2·área/perímetro) por encima de una millonésima del tamaño
    const per = op.reduce((s, a, k) => s + Math.hypot(op[(k + 1) % op.length][0] - a[0], op[(k + 1) % op.length][1] - a[1]), 0);
    if ((2 * Math.abs(contourArea(outer))) / per < 1e-6 * scale) out.push(`pieza ${i}: astilla`);
  }
  return out;
}

// ---- las pruebas ------------------------------------------------------------------

const CASES = 150;
const describeCase = (a, b) => JSON.stringify([a, b]);

describe('booleanas al azar: áreas', () => {
  it(`${CASES} pares: unión, intersección, resta y exclusión cuadran entre sí`, () => {
    const rnd = mulberry32(1);
    const bad = [];
    for (let n = 0; n < CASES; n++) {
      const A = randomShape(rnd);
      const B = randomShape(rnd);
      const a = shapeArea(A);
      const b = shapeArea(B);
      const U = resultArea(booleanOp('union', [A, B]));
      const I = resultArea(booleanOp('intersection', [A, B]));
      const S = resultArea(booleanOp('subtract', [A, B]));
      const X = resultArea(booleanOp('exclude', [A, B]));
      const U2 = resultArea(booleanOp('union', [B, A]));
      const I2 = resultArea(booleanOp('intersection', [B, A]));
      const tol = 1e-6 * (a + b) + 1e-6;
      const checks = {
        'U + I = A + B': U + I - (a + b),
        'S + I = A': S + I - a,
        'X = U − I': X - (U - I),
        'U(A,B) = U(B,A)': U - U2,
        'I(A,B) = I(B,A)': I - I2,
        'I ≤ min(A, B)': Math.max(0, I - Math.min(a, b)),
        'U ≥ max(A, B)': Math.max(0, Math.max(a, b) - U),
      };
      for (const [k, err] of Object.entries(checks)) if (Math.abs(err) > tol) bad.push(`caso ${n} · ${k} · error ${err.toExponential(2)} · ${describeCase(A, B)}`);
    }
    expect(bad).toEqual([]);
  });

  it(`${CASES / 3} pares con agujeros (una booleana como entrada de otra)`, () => {
    const rnd = mulberry32(2);
    const bad = [];
    for (let n = 0; n < CASES / 3; n++) {
      const A = holedShape(rnd);
      const B = rnd() < 0.5 ? holedShape(rnd) : randomShape(rnd);
      const a = shapeArea(A);
      const b = shapeArea(B);
      const U = resultArea(booleanOp('union', [A, B]));
      const I = resultArea(booleanOp('intersection', [A, B]));
      const S = resultArea(booleanOp('subtract', [A, B]));
      const tol = 1e-6 * (a + b) + 1e-6;
      if (Math.abs(U + I - (a + b)) > tol) bad.push(`caso ${n} · U + I = A + B · ${describeCase(A, B)}`);
      if (Math.abs(S + I - a) > tol) bad.push(`caso ${n} · S + I = A · ${describeCase(A, B)}`);
    }
    expect(bad).toEqual([]);
  });

  it('con más de dos figuras: la resta es la primera menos la unión de las demás', () => {
    const rnd = mulberry32(3);
    const bad = [];
    for (let n = 0; n < 40; n++) {
      const [A, B, C] = [randomShape(rnd), randomShape(rnd), randomShape(rnd)];
      const S = resultArea(booleanOp('subtract', [A, B, C]));
      const BC = booleanOp('union', [B, C]).pieces.flatMap((p) => p.contours);
      const S2 = BC.length ? resultArea(booleanOp('subtract', [A, BC])) : shapeArea(A);
      if (Math.abs(S - S2) > 1e-6 * shapeArea(A) + 1e-6) bad.push(`caso ${n} · ${S} ≠ ${S2} · ${JSON.stringify([A, B, C])}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('booleanas al azar: qué puntos quedan dentro', () => {
  it(`${CASES} pares × 4 operaciones × 40 puntos: dentro del resultado si y solo si la operación lo dice`, () => {
    const rnd = mulberry32(4);
    const bad = [];
    for (let n = 0; n < CASES; n++) {
      const A = n % 5 === 0 ? holedShape(rnd) : randomShape(rnd);
      const B = randomShape(rnd);
      const pa = polysOf(A);
      const pb = polysOf(B);
      for (const op of Object.keys(RULE)) {
        const r = booleanOp(op, [A, B]);
        const pr = polysOf(r.pieces.flatMap((p) => p.contours));
        for (let k = 0; k < 40; k++) {
          const p = [-40 + rnd() * 380, -40 + rnd() * 380];
          // lejos de los bordes (el polígono fino de las curvas se separa de ellas menos de 0,05)
          if (nearAny(p, pa, 0.5) || nearAny(p, pb, 0.5) || nearAny(p, pr, 0.5)) continue;
          const want = RULE[op](insideAll(p, pa), insideAll(p, pb));
          if (insideAll(p, pr) !== want) {
            bad.push(`caso ${n} · ${op} · punto ${p.map((v) => v.toFixed(2))} debería estar ${want ? 'dentro' : 'fuera'} · ${describeCase(A, B)}`);
            break;
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('booleanas al azar: forma del resultado', () => {
  it(`${CASES} pares × 4 operaciones: piezas bien formadas`, () => {
    const rnd = mulberry32(5);
    const bad = [];
    for (let n = 0; n < CASES; n++) {
      const A = n % 4 === 0 ? holedShape(rnd) : randomShape(rnd);
      const B = randomShape(rnd);
      for (const op of Object.keys(RULE)) {
        const probs = structureProblems(booleanOp(op, [A, B]), 400);
        if (probs.length) bad.push(`caso ${n} · ${op} · ${probs.join('; ')} · ${describeCase(A, B)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('el mismo cálculo da siempre lo mismo (el mismo código, la misma imagen)', () => {
    const rnd = mulberry32(6);
    for (let n = 0; n < 30; n++) {
      const A = randomShape(rnd);
      const B = randomShape(rnd);
      for (const op of Object.keys(RULE)) expect(JSON.stringify(booleanOp(op, [A, B]))).toBe(JSON.stringify(booleanOp(op, [A, B])));
    }
  });
});

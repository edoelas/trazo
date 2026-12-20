// Motor de restricciones geométricas (el dibujo entero es un boceto).
//
// Incógnitas: las coordenadas de los puntos libres que aparecen en alguna
// restricción (point(x, y) con números escritos; los { fixed: true } son
// constantes). Cada restricción aporta una o dos ecuaciones r(x) = 0 y se
// resuelve por mínimos cuadrados con Levenberg-Marquardt, empezando en las
// posiciones escritas en el código. El paso de mínima norma mueve los puntos
// lo menos posible; el punto que se está arrastrando («pin») pesa más, así se
// adaptan los demás.
//
// También va en el Worker de blob (worker-source.js), con geom.js delante.

import { signedDistance } from './geom.js';

// ---- claves: el único sitio que sabe cómo se escriben --------------------------

/** Clave de un punto libre: la llamada a point() (su id) y la vez que se ejecuta (n). */
export const freePointKey = (id, n) => `${id}:${n}`;
/** La llamada a point() de la que sale un punto libre. */
export const freePointCall = (key) => String(key).split(':')[0];
/** Clave del punto i que calcula la figura cerrada en la acción op (r.points[i]). */
export const figurePointKey = (op, i) => `g${op}.${i}`;
/** Clave de una restricción: su llamada keep…() y la vez que se ejecuta. */
export const constraintKey = (c) => `${c.id}:${c.n}`;

const SOLVER_TOL = 1e-3; // por encima, la restricción no se cumple (px o grados·px)

function solverResiduals(c, P, init) {
  const R = c.refs;
  const pt = (r) => P(r.key);
  const ln = (r) => {
    const a = P(r.a);
    const b = P(r.b);
    return { a, b, ux: b[0] - a[0], uy: b[1] - a[1] };
  };
  // distancia con signo de p a la recta del lado l
  const sd = (l, p) => signedDistance(l.a[0], l.a[1], l.b[0], l.b[1], p[0], p[1]);
  switch (c.kind) {
    case 'coincident': {
      const p = pt(R[0]);
      const q = pt(R[1]);
      return [p[0] - q[0], p[1] - q[1]];
    }
    case 'horizontal': {
      const [p, q] = R[0].type === 'l' ? [P(R[0].a), P(R[0].b)] : [pt(R[0]), pt(R[1])];
      return [p[1] - q[1]];
    }
    case 'vertical': {
      const [p, q] = R[0].type === 'l' ? [P(R[0].a), P(R[0].b)] : [pt(R[0]), pt(R[1])];
      return [p[0] - q[0]];
    }
    case 'distance': {
      if (R[0].type === 'l') {
        // dos lados: los dos extremos del segundo, a esa distancia del primero (paralelos)
        const l = ln(R[0]);
        return [sd(l, P(R[1].a)) - init.side * c.value, sd(l, P(R[1].b)) - init.side * c.value];
      }
      if (R[1].type === 'l') {
        return [sd(ln(R[1]), pt(R[0])) - init.side * c.value];
      }
      const p = pt(R[0]);
      const q = pt(R[1]);
      return [Math.hypot(q[0] - p[0], q[1] - p[1]) - c.value];
    }
    case 'angle': {
      const u = ln(R[0]);
      const v = ln(R[1]);
      const phi = Math.atan2(u.ux * v.uy - u.uy * v.ux, u.ux * v.ux + u.uy * v.uy);
      let d = phi - (c.value * Math.PI) / 180;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      return [d * init.scale];
    }
    case 'parallel':
    case 'perpendicular': {
      const u = ln(R[0]);
      const v = ln(R[1]);
      const n = Math.hypot(u.ux, u.uy) * Math.hypot(v.ux, v.uy) || 1e-9;
      const val = c.kind === 'parallel' ? u.ux * v.uy - u.uy * v.ux : u.ux * v.ux + u.uy * v.uy;
      return [(val / n) * init.scale];
    }
    case 'onLine': {
      return [sd(ln(R[1]), pt(R[0]))];
    }
    case 'onCircle': {
      const p = pt(R[0]);
      const q = P(R[1].c);
      return [Math.hypot(p[0] - q[0], p[1] - q[1]) - R[1].r];
    }
    case 'equal': {
      const u = ln(R[0]);
      const v = ln(R[1]);
      return [Math.hypot(u.ux, u.uy) - Math.hypot(v.ux, v.uy)];
    }
    case 'concentric': {
      const p = P(R[0].c);
      const q = P(R[1].c);
      return [p[0] - q[0], p[1] - q[1]];
    }
    case 'tangent': {
      if (R[0].type === 'c') {
        // dos circunferencias: por fuera (r1 + r2) o por dentro (|r1 − r2|), la más cercana al empezar
        const p = P(R[0].c);
        const q = P(R[1].c);
        const want = init.inside ? Math.abs(R[0].r - R[1].r) : R[0].r + R[1].r;
        return [Math.hypot(q[0] - p[0], q[1] - p[1]) - want];
      }
      // lado y circunferencia: el centro, a un radio de la recta (del lado en que estaba)
      return [sd(ln(R[0]), P(R[1].c)) - init.side * Math.abs(R[1].r)];
    }
    case 'midpoint': {
      const p = pt(R[0]);
      const l = ln(R[1]);
      return [p[0] - (l.a[0] + l.b[0]) / 2, p[1] - (l.a[1] + l.b[1]) / 2];
    }
    case 'symmetric': {
      // el punto medio de p y q, sobre el eje; y pq, perpendicular al eje
      const p = pt(R[0]);
      const q = pt(R[1]);
      const l = ln(R[2]);
      const n = Math.hypot(l.ux, l.uy) || 1e-9;
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      return [sd(l, m), (l.ux * (q[0] - p[0]) + l.uy * (q[1] - p[1])) / n];
    }
  }
  return [];
}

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
 * Claves de los puntos libres que mueven las restricciones: los no fijos que usa
 * alguna que manda (las cotas de referencia no mueven nada).
 */
export function movingKeys(vars, constraints) {
  const free = new Set(vars.filter((v) => !v.fixed).map((v) => v.key));
  return new Set(constraints.filter((c) => !c.driven).flatMap(refKeys).filter((k) => free.has(k)));
}

/** Resuelve A·x = b (A n×n, se modifica). null si es singular. */
function solverLinear(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    if (Math.abs(A[p][i]) < 1e-14) return null;
    [A[i], A[p]] = [A[p], A[i]];
    [b[i], b[p]] = [b[p], b[i]];
    for (let k = i + 1; k < n; k++) {
      const f = A[k][i] / A[i][i];
      if (!f) continue;
      for (let j = i; j < n; j++) A[k][j] -= f * A[i][j];
      b[k] -= f * b[i];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j];
    x[i] = s / A[i][i];
  }
  return x;
}

/** Autovalores y autovectores de una matriz simétrica (Jacobi). */
function solverEigen(S) {
  const n = S.length;
  const A = S.map((r) => r.slice());
  const V = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] * A[i][j];
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = A[k][p];
          const akq = A[k][q];
          A[k][p] = c * akp - s * akq;
          A[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = A[p][k];
          const aqk = A[q][k];
          A[p][k] = c * apk - s * aqk;
          A[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k][p];
          const vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq;
          V[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  return { values: A.map((r, i) => r[i]), vectors: V };
}

/**
 * vars: [{ key, x, y, fixed }] (posiciones de partida); constraints: [{ kind,
 * refs, value }]. Devuelve { positions: { key: [x, y] }, residuals: [número
 * por restricción], ok: [bool], dof: { key: 0 | 1 | 2 } (grados de libertad
 * que le quedan a cada punto), total (grados de libertad del dibujo), converged }.
 */
export function solveSketch(vars, constraints, { pin = [] } = {}) {
  const byKey = new Map(vars.map((v) => [v.key, v]));
  const used = new Set();
  for (const c of constraints) for (const k of refKeys(c)) used.add(k);
  const unknown = [...used].filter((k) => byKey.has(k) && !byKey.get(k).fixed);
  const index = new Map(unknown.map((k, i) => [k, i]));
  const n = unknown.length * 2;
  const x = new Float64Array(n);
  unknown.forEach((k, i) => {
    x[2 * i] = byKey.get(k).x;
    x[2 * i + 1] = byKey.get(k).y;
  });
  const pinned = new Set(pin.map(String));
  const scale = new Float64Array(n);
  unknown.forEach((k, i) => {
    const s = pinned.has(String(k)) || pinned.has(freePointCall(k)) ? 0.03 : 1;
    scale[2 * i] = s;
    scale[2 * i + 1] = s;
  });
  const lookup = (vec) => (key) => {
    const i = index.get(key);
    if (i != null) return [vec[2 * i], vec[2 * i + 1]];
    const v = byKey.get(key);
    return v ? [v.x, v.y] : [0, 0];
  };
  // datos fijados con la posición de partida: lado de la recta, escala de los ángulos
  const P0 = lookup(x);
  const inits = constraints.map((c) => {
    const init = { side: 1, scale: 1 };
    const R = c.refs;
    if (c.kind === 'distance' && R[0].type === 'l') {
      // de qué lado del primero está el segundo (por su punto medio)
      const a = P0(R[0].a);
      const b = P0(R[0].b);
      const m = [(P0(R[1].a)[0] + P0(R[1].b)[0]) / 2, (P0(R[1].a)[1] + P0(R[1].b)[1]) / 2];
      init.side = signedDistance(a[0], a[1], b[0], b[1], m[0], m[1]) < 0 ? -1 : 1;
    } else if (c.kind === 'distance' && R[1] && R[1].type === 'l') {
      const p = P0(R[0].key);
      const a = P0(R[1].a);
      const b = P0(R[1].b);
      init.side = signedDistance(a[0], a[1], b[0], b[1], p[0], p[1]) < 0 ? -1 : 1;
    } else if (c.kind === 'tangent' && R[0].type === 'l') {
      const q = P0(R[1].c);
      const a = P0(R[0].a);
      const b = P0(R[0].b);
      init.side = signedDistance(a[0], a[1], b[0], b[1], q[0], q[1]) < 0 ? -1 : 1;
    } else if (c.kind === 'tangent') {
      const p = P0(R[0].c);
      const q = P0(R[1].c);
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      init.inside = Math.abs(d - Math.abs(R[0].r - R[1].r)) < Math.abs(d - (R[0].r + R[1].r));
    }
    if (c.kind === 'angle' || c.kind === 'parallel' || c.kind === 'perpendicular') {
      const len = (r) => {
        const a = P0(r.a);
        const b = P0(r.b);
        return Math.hypot(b[0] - a[0], b[1] - a[1]);
      };
      init.scale = Math.max(1, (len(R[0]) + len(R[1])) / 2);
    }
    return init;
  });
  const residual = (vec) => {
    const P = lookup(vec);
    const out = [];
    const per = [];
    constraints.forEach((c, k) => {
      const r = solverResiduals(c, P, inits[k]);
      per.push(r);
      out.push(...r);
    });
    return { r: out, per };
  };
  const norm2 = (r) => r.reduce((s, v) => s + v * v, 0);
  const jacobian = (vec, r0) => {
    const m = r0.length;
    const J = Array.from({ length: m }, () => new Float64Array(n));
    for (let j = 0; j < n; j++) {
      const h = 1e-6 * Math.max(1, Math.abs(vec[j]));
      const save = vec[j];
      vec[j] = save + h;
      const r1 = residual(vec).r;
      vec[j] = save;
      for (let i = 0; i < m; i++) J[i][j] = (r1[i] - r0[i]) / h;
    }
    return J;
  };

  let cur = residual(x);
  let cost = norm2(cur.r);
  let lambda = 1e-3;
  let converged = cost < 1e-14;

  // 1) Proyección: el punto más cercano a la posición de partida (en variables
  // escaladas z, con x = x0 + D·z) que cumple las ecuaciones linealizadas:
  // z = (JD)ᵀ (JD (JD)ᵀ + μI)⁻¹ (JD·z_k − r_k). Así un giro grande no estira
  // los lados: cada paso apunta a lo mínimo desde el principio, no desde el
  // paso anterior. Con búsqueda en línea sobre |r|.
  const x0 = Float64Array.from(x);
  const zOf = (vec) => Float64Array.from(vec, (v, j) => (v - x0[j]) / scale[j]);
  const xOf = (z) => Float64Array.from(z, (v, j) => x0[j] + scale[j] * v);
  for (let it = 0; it < 60 && !converged && n; it++) {
    const J = jacobian(x, cur.r);
    const m = cur.r.length;
    const JD = J.map((row) => Float64Array.from(row, (v, j) => v * scale[j]));
    const zk = zOf(x);
    const G = Array.from({ length: m }, () => new Array(m).fill(0));
    let maxDiag = 0;
    for (let i = 0; i < m; i++) {
      for (let k = i; k < m; k++) {
        let sum = 0;
        const ri = JD[i];
        const rk = JD[k];
        for (let j = 0; j < n; j++) sum += ri[j] * rk[j];
        G[i][k] = sum;
        G[k][i] = sum;
      }
      maxDiag = Math.max(maxDiag, G[i][i]);
    }
    const mu = 1e-9 * (1 + maxDiag);
    for (let i = 0; i < m; i++) G[i][i] += mu;
    const rhs = JD.map((row, i) => row.reduce((acc, v, j) => acc + v * zk[j], 0) - cur.r[i]);
    const y = solverLinear(G, rhs);
    if (!y) break;
    const zt = new Float64Array(n);
    for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) zt[j] += JD[i][j] * y[i];
    let accepted = false;
    for (let alpha = 1; alpha > 1 / 128; alpha /= 2) {
      const xn = xOf(Float64Array.from(zk, (v, j) => v + alpha * (zt[j] - v)));
      const nr = residual(xn);
      const nc = norm2(nr.r);
      if (nc < cost || nc < 1e-14) {
        x.set(xn);
        cur = nr;
        cost = nc;
        accepted = true;
        break;
      }
    }
    if (cost < 1e-14) converged = true;
    if (!accepted) break;
  }

  // 2) Si no se puede cumplir todo (restricciones en conflicto): mínimos
  // cuadrados con Levenberg-Marquardt, para quedar lo más cerca posible
  for (let it = 0; it < 200 && !converged && n; it++) {
    const J = jacobian(x, cur.r);
    const m = cur.r.length;
    // en variables escaladas: x = x0 + D·z (D pequeño = cuesta mover)
    const A = Array.from({ length: n }, () => new Float64Array(n));
    const g = new Float64Array(n);
    for (let i = 0; i < m; i++) {
      const row = J[i];
      for (let a = 0; a < n; a++) {
        const ja = row[a] * scale[a];
        if (!ja) continue;
        g[a] += ja * cur.r[i];
        for (let b = a; b < n; b++) A[a][b] += ja * row[b] * scale[b];
      }
    }
    for (let a = 0; a < n; a++) for (let b = 0; b < a; b++) A[a][b] = A[b][a];
    let improved = false;
    for (let tries = 0; tries < 12; tries++) {
      const M = A.map((row, a) => Array.from(row, (v, b) => (a === b ? v + lambda * (1 + v) : v)));
      const dz = solverLinear(M, Array.from(g, (v) => -v));
      if (!dz) {
        lambda *= 10;
        continue;
      }
      const xn = Float64Array.from(x, (v, j) => v + scale[j] * dz[j]);
      const nr = residual(xn);
      const nc = norm2(nr.r);
      if (nc < cost) {
        const step = Math.max(...dz.map((v, j) => Math.abs(v * scale[j])));
        x.set(xn);
        cur = nr;
        const small = cost - nc < 1e-12 * (1 + cost) || step < 1e-9;
        cost = nc;
        lambda = Math.max(1e-12, lambda / 5);
        improved = true;
        if (cost < 1e-14 || small) converged = cost < 1e-6;
        if (small && !converged) it = 1e9; // estancado: no se puede cumplir todo
        break;
      }
      lambda *= 8;
    }
    if (!improved) break;
  }

  const positions = {};
  unknown.forEach((k, i) => (positions[k] = [x[2 * i], x[2 * i + 1]]));
  const residuals = cur.per.map((r) => Math.sqrt(norm2(r)));
  const ok = residuals.map((v) => v < SOLVER_TOL);

  // grados de libertad: núcleo de la jacobiana en la solución
  const dof = {};
  for (const v of vars) dof[v.key] = v.fixed ? 0 : 2;
  let total = vars.filter((v) => !v.fixed && !used.has(v.key)).length * 2;
  if (n && n <= 240) {
    const J = jacobian(x, cur.r);
    const S = Array.from({ length: n }, () => new Array(n).fill(0));
    for (const row of J) for (let a = 0; a < n; a++) if (row[a]) for (let b = 0; b < n; b++) S[a][b] += row[a] * row[b];
    const { values, vectors } = solverEigen(S);
    const max = Math.max(1, ...values.map(Math.abs));
    const nullIdx = values.map((v, i) => (Math.abs(v) < 1e-9 * max ? i : -1)).filter((i) => i >= 0);
    total += nullIdx.length;
    unknown.forEach((k, i) => {
      // matriz 2×2 de la proyección del núcleo sobre (x, y) del punto
      let a = 0;
      let b = 0;
      let c = 0;
      for (const j of nullIdx) {
        const vx = vectors[2 * i][j];
        const vy = vectors[2 * i + 1][j];
        a += vx * vx;
        b += vx * vy;
        c += vy * vy;
      }
      const tr = a + c;
      const disc = Math.sqrt(Math.max(0, ((a - c) * (a - c)) / 4 + b * b));
      const l1 = tr / 2 + disc;
      const l2 = tr / 2 - disc;
      dof[k] = (l1 > 1e-6 ? 1 : 0) + (l2 > 1e-6 ? 1 : 0);
    });
  } else {
    for (const k of unknown) dof[k] = null; // demasiados puntos: no se calcula
    total = null;
  }
  return { positions, residuals, ok, dof, total, converged: ok.every(Boolean) };
}

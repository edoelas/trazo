// Motor de restricciones geométricas (el dibujo entero es un boceto).
//
// Incógnitas: números con nombre. Hoy, las coordenadas de los puntos libres que
// aparecen en alguna restricción (point(x, y) con números escritos; los
// { fixed: true } son constantes); la base admite también números sueltos y
// puntos que dependen de ellos (docs/DISENO.md §4.3). Cada restricción aporta
// una o dos ecuaciones r(x) = 0 y se resuelve por mínimos cuadrados con
// Levenberg-Marquardt, empezando en las posiciones escritas en el código. El
// paso de mínima norma mueve los puntos lo menos posible; el punto que se está
// arrastrando («pin») pesa mucho más, así se adaptan los demás y él se queda
// donde se suelta. Si así no se cumple todo (se lleva más allá de donde llega),
// se resuelve otra vez con él como uno más: va al sitio posible más cercano.
//
// Las ecuaciones de cada tipo de restricción están en kinds.js. También va en
// el Worker de blob (worker-source.js), con geom.js y kinds.js delante.

import { kindInit, kindResiduals, refKeys, refRadiusKeys } from './kinds.js';

// ---- claves: el único sitio que sabe cómo se escriben --------------------------

/** Clave de un punto libre: la llamada a point() (su id) y la vez que se ejecuta (n). */
export const freePointKey = (id, n) => `${id}:${n}`;
/** La llamada a point() de la que sale un punto libre. */
export const freePointCall = (key) => String(key).split(':')[0];
/** Clave del punto i que calcula la figura cerrada en la acción op (r.points[i]). */
export const figurePointKey = (op, i) => `g${op}.${i}`;
/** Clave de una coordenada (axis: 'x' o 'y') de un punto libre como incógnita del motor. */
export const pointScalarKey = (key, axis) => `${key}.${axis}`;
/** Clave de un número escrito en el código (k: su número en la tabla nums) como incógnita del motor. */
export const numberKey = (k) => `n${k}`;
/**
 * Clave del radio de una circunferencia que el motor puede cambiar (h: la llamada
 * que la crea, su índice en hcalls). Entra en el motor como un punto auxiliar
 * cuya x es el radio, para moverse con sus números igual que los puntos de las
 * figuras (ver kindRadius).
 */
export const radiusKey = (h) => `r${h}`;
/** Clave de una restricción: su llamada keep…() y la vez que se ejecuta. */
export const constraintKey = (c) => `${c.id}:${c.n}`;

const SOLVER_TOL = 1e-3; // por encima, la restricción no se cumple (px o grados·px)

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
 * Base ortonormal del espacio de filas de J (m filas de n): las direcciones en
 * que moverse cambia alguna ecuación. Lo que queda fuera es el núcleo (los
 * grados de libertad), y su dimensión es n menos el número de vectores. Se
 * calcula con la matriz más pequeña: JᵀJ (n×n), cuyos autovectores con valor no
 * nulo son la base, o JJᵀ (m×m), que tiene los mismos valores no nulos; con un
 * autovector u de JJᵀ de valor λ, Jᵀu/√λ es un vector de la base. Jacobi cuesta
 * del orden de su tamaño al cubo, y un dibujo grande suele tener muchas más
 * incógnitas que ecuaciones.
 */
function rowSpaceBasis(J, n) {
  const m = J.length;
  const small = m < n;
  const size = small ? m : n;
  const S = Array.from({ length: size }, () => new Array(size).fill(0));
  if (small) {
    for (let i = 0; i < m; i++) {
      for (let k = i; k < m; k++) {
        let s = 0;
        for (let j = 0; j < n; j++) s += J[i][j] * J[k][j];
        S[i][k] = s;
        S[k][i] = s;
      }
    }
  } else {
    for (const row of J) for (let a = 0; a < n; a++) if (row[a]) for (let b = 0; b < n; b++) S[a][b] += row[a] * row[b];
  }
  const { values, vectors } = solverEigen(S);
  const max = Math.max(1, ...values.map(Math.abs));
  const basis = [];
  values.forEach((lambda, c) => {
    if (Math.abs(lambda) < 1e-9 * max) return;
    if (!small) {
      basis.push(vectors.map((row) => row[c]));
      return;
    }
    const v = new Array(n).fill(0);
    const f = 1 / Math.sqrt(lambda);
    for (let i = 0; i < m; i++) {
      const u = vectors[i][c] * f;
      if (u) for (let j = 0; j < n; j++) v[j] += J[i][j] * u;
    }
    basis.push(v);
  });
  return basis;
}

/**
 * Resuelve el dibujo. Las incógnitas son números con nombre: cada punto libre
 * aporta dos (su x y su y, ver pointScalarKey) y `scalars` añade números
 * sueltos. Un punto con `depends` no es una incógnita: se mueve con los números
 * de los que depende, de forma lineal desde su posición de partida.
 *
 * vars: [{ key, x, y, fixed, depends? }] (posiciones de partida; depends:
 * { x: [[número, coeficiente]…], y: […] }); constraints: [{ kind, refs, value }];
 * scalars: [{ key, value, fixed }]. Devuelve { positions: { key: [x, y] } (de
 * los puntos libres que mueve), values: { key: número } (de los números
 * sueltos que mueve), residuals: [número por restricción], ok: [bool], dof:
 * { key: 0 | 1 | 2 } (grados de libertad que le quedan a cada punto),
 * scalarDof: { key: 0 | 1 }, total (grados de libertad del dibujo), converged }.
 * Con `dof: false` no cuenta los grados de libertad (dof, scalarDof y total
 * valen null): es lo que más cuesta con muchas incógnitas.
 */
export function solveSketch(vars, constraints, { pin = [], scalars = [], dof = true } = {}) {
  const sol = solveOnce(vars, constraints, pin, scalars, dof);
  if (sol.converged || !pin.length) return sol;
  // el punto arrastrado no puede estar donde se suelta (más allá de lo que llega
  // una barra…): sin pin, el motor lo lleva al sitio posible más cercano
  const free = solveOnce(vars, constraints, [], scalars, dof);
  return free.converged ? free : sol;
}

/**
 * Las vars de partida con lo que ha resuelto el motor: los puntos libres de
 * `positions` donde los dejó y los que dependen de ellos (depends) movidos con
 * ellos. Sin esto, un punto que depende de otro volvería a donde estaba antes
 * de resolver: se mueve desde su posición de partida con lo que cambian sus
 * números desde la suya (ver solveSketch).
 */
export function varsAfter(vars, positions) {
  const delta = new Map();
  for (const v of vars) {
    const p = positions[v.key];
    if (!p || v.depends) continue;
    delta.set(pointScalarKey(v.key, 'x'), p[0] - v.x);
    delta.set(pointScalarKey(v.key, 'y'), p[1] - v.y);
  }
  const shift = (dep) => (dep || []).reduce((acc, [sk, coef]) => acc + coef * (delta.get(sk) || 0), 0);
  return vars.map((v) => {
    if (positions[v.key] && !v.depends) return { ...v, x: positions[v.key][0], y: positions[v.key][1] };
    if (v.depends) return { ...v, x: v.x + shift(v.depends.x), y: v.y + shift(v.depends.y) };
    return v;
  });
}

/** PIN_SCALE: lo que se mueve un punto arrastrado frente a los demás (1). */
const PIN_SCALE = 0.001;

function solveOnce(vars, constraints, pin, scalars, wantDof) {
  const byKey = new Map(vars.map((v) => [v.key, v]));
  const used = new Set();
  for (const c of constraints) for (const k of [...refKeys(c), ...refRadiusKeys(c)]) used.add(k);
  // los números que el motor puede mover; owner: el punto libre al que pertenecen
  const free = new Map();
  for (const v of vars) {
    if (v.fixed || v.depends) continue;
    free.set(pointScalarKey(v.key, 'x'), { value: v.x, owner: v.key });
    free.set(pointScalarKey(v.key, 'y'), { value: v.y, owner: v.key });
  }
  for (const s of scalars) if (!s.fixed) free.set(s.key, { value: s.value, owner: null });
  // las incógnitas, en el orden en que las usan las restricciones
  const sIndex = new Map();
  const sKeys = [];
  const s0 = [];
  const scalarIndex = (sk) => {
    if (!sIndex.has(sk)) {
      sIndex.set(sk, sKeys.length);
      sKeys.push(sk);
      s0.push(free.get(sk).value);
    }
    return sIndex.get(sk);
  };
  // cada coordenada de un punto que se mueve: { i } (es la incógnita i) o
  // { c, terms: [[i, coef]] } (c + Σ coef·(incógnita i − su valor de partida))
  const coords = new Map();
  const addFreePoint = (k) => {
    if (!coords.has(k)) coords.set(k, [{ i: scalarIndex(pointScalarKey(k, 'x')) }, { i: scalarIndex(pointScalarKey(k, 'y')) }]);
  };
  // si un punto depende de una coordenada de un punto libre, entra el punto entero
  const linear = (c, dep) => ({
    c,
    terms: (dep || [])
      .filter(([sk]) => free.has(sk))
      .map(([sk, coef]) => {
        const { owner } = free.get(sk);
        if (owner != null) addFreePoint(owner);
        return [scalarIndex(sk), coef];
      }),
  });
  for (const k of used) {
    const v = byKey.get(k);
    if (!v || v.fixed) continue;
    if (v.depends) coords.set(k, [linear(v.x, v.depends.x), linear(v.y, v.depends.y)]);
    else addFreePoint(k);
  }
  const n = sKeys.length;
  const x = Float64Array.from(s0);
  const pinned = new Set(pin.map(String));
  const scale = Float64Array.from(sKeys, (sk) => {
    const { owner } = free.get(sk);
    const isPinned = pinned.has(sk) || (owner != null && (pinned.has(String(owner)) || pinned.has(freePointCall(owner))));
    return isPinned ? PIN_SCALE : 1;
  });
  const coordValue = (vec, q) => (q.i != null ? vec[q.i] : q.terms.reduce((acc, [i, coef]) => acc + coef * (vec[i] - s0[i]), q.c));
  const lookup = (vec) => (key) => {
    const q = coords.get(key);
    if (q) return [coordValue(vec, q[0]), coordValue(vec, q[1])];
    const v = byKey.get(key);
    return v ? [v.x, v.y] : [0, 0];
  };
  // lo que se fija con la posición de partida (lado de la recta, escala de los ángulos…)
  const P0 = lookup(x);
  const inits = constraints.map((c) => kindInit(c, P0));
  const residual = (vec) => {
    const P = lookup(vec);
    const out = [];
    const per = [];
    constraints.forEach((c, k) => {
      const r = kindResiduals(c, P, inits[k]);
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
  for (const [k, q] of coords) if (q[0].i != null) positions[k] = [x[q[0].i], x[q[1].i]];
  const values = {};
  sKeys.forEach((sk, i) => {
    if (free.get(sk).owner == null) values[sk] = x[i];
  });
  const residuals = cur.per.map((r) => Math.sqrt(norm2(r)));
  const ok = residuals.map((v) => v < SOLVER_TOL);

  // grados de libertad: núcleo de la jacobiana en la solución
  const dof = {};
  for (const v of vars) dof[v.key] = v.fixed ? 0 : 2;
  const scalarDof = {};
  for (const s of scalars) scalarDof[s.key] = s.fixed ? 0 : 1;
  // los números libres que no usa ninguna restricción siguen libres
  let total = [...free.keys()].filter((sk) => !sIndex.has(sk)).length;
  if (!wantDof) return { positions, values, residuals, ok, dof: null, scalarDof: null, total: null, converged: ok.every(Boolean) };
  const J = n ? jacobian(x, cur.r) : [];
  if (n && Math.min(J.length, n) <= 240) {
    const R = rowSpaceBasis(J, n);
    total += n - R.length;
    // lo que tiene una coordenada en el espacio de filas (q·v por cada v de la base)
    const dots = (q) => R.map((v) => (q.i != null ? v[q.i] : q.terms.reduce((acc, [i, coef]) => acc + coef * v[i], 0)));
    const norm = (q) => (q.i != null ? [[q.i, 1]] : q.terms);
    // q·p con p y q como combinaciones de incógnitas
    const inner = (p, q) => {
      const m = new Map();
      for (const [i, coef] of norm(p)) m.set(i, (m.get(i) || 0) + coef);
      return norm(q).reduce((acc, [i, coef]) => acc + coef * (m.get(i) || 0), 0);
    };
    coords.forEach(([qx, qy], k) => {
      // matriz 2×2 de la proyección del núcleo sobre (x, y) del punto: lo que
      // tiene cada coordenada menos lo que cae en el espacio de filas
      const dx = dots(qx);
      const dy = dots(qy);
      const a = inner(qx, qx) - dx.reduce((s, v) => s + v * v, 0);
      const b = inner(qx, qy) - dx.reduce((s, v, i) => s + v * dy[i], 0);
      const c = inner(qy, qy) - dy.reduce((s, v) => s + v * v, 0);
      const tr = a + c;
      const disc = Math.sqrt(Math.max(0, ((a - c) * (a - c)) / 4 + b * b));
      const l1 = tr / 2 + disc;
      const l2 = tr / 2 - disc;
      dof[k] = (l1 > 1e-6 ? 1 : 0) + (l2 > 1e-6 ? 1 : 0);
    });
    sKeys.forEach((sk, i) => {
      if (free.get(sk).owner != null) return;
      const s = 1 - R.reduce((acc, v) => acc + v[i] * v[i], 0);
      scalarDof[sk] = s > 1e-6 ? 1 : 0;
    });
  } else {
    // demasiadas incógnitas y ecuaciones (las dos más de 240): no se calcula
    for (const k of coords.keys()) dof[k] = null;
    sKeys.forEach((sk) => {
      if (free.get(sk).owner == null) scalarDof[sk] = null;
    });
    total = null;
  }
  return { positions, values, residuals, ok, dof, scalarDof, total, converged: ok.every(Boolean) };
}

// De dónde sale cada tramo y cada vértice del resultado de una booleana
// (src/core/boolean.js, docs/MOTOR.md §5): cada tramo es un trozo exacto de
// una curva de entrada, y cada vértice, una esquina de una entrada o el cruce
// de dos curvas. Se comprueba la geometría con las curvas originales.
import { describe, it, expect, vi } from 'vitest';

const CALLS = [];
vi.mock('../src/core/boolean.js', async (orig) => {
  const m = await orig();
  return {
    ...m,
    booleanOp: (op, shapes, options) => {
      const r = m.booleanOp(op, shapes, options);
      CALLS.push({ op, shapes, options, r });
      return r;
    },
  };
});

import { booleanOp, compareOrigin } from '../src/core/boolean.js';
import { compile } from '../src/core/program.js';
import { createRuntime } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { EXAMPLES } from '../src/examples.js';

const PROGRAMS = import.meta.glob('./corpus/**/*.js', { query: '?raw', import: 'default', eager: true });

const K = 0.5522847498307936;
const P = (x, y) => ({ x, y });
const rect = (x, y, w, h) => [[{ type: 'M', p: P(x, y) }, { type: 'L', p: P(x + w, y) }, { type: 'L', p: P(x + w, y + h) }, { type: 'L', p: P(x, y + h) }]];
function circle(cx, cy, r) {
  const k = r * K;
  return [[
    { type: 'M', p: P(cx + r, cy) },
    { type: 'C', c1: P(cx + r, cy + k), c2: P(cx + k, cy + r), p: P(cx, cy + r) },
    { type: 'C', c1: P(cx - k, cy + r), c2: P(cx - r, cy + k), p: P(cx - r, cy) },
    { type: 'C', c1: P(cx - r, cy - k), c2: P(cx - k, cy - r), p: P(cx, cy - r) },
    { type: 'C', c1: P(cx + k, cy - r), c2: P(cx + r, cy - k), p: P(cx + r, cy) },
  ]];
}

// ---- las curvas originales (claves "figura:contorno:tramo" de una llamada sin src) ----

/** Los puntos del tramo j del contorno (el último, el cierre). */
function curveOf(shapes, key) {
  if (shapes instanceof Map) return shapes.get(key);
  const [i, ci, j] = key.split(':').map(Number);
  const c = shapes[i][ci];
  const a = c[j].p;
  const e = c[(j + 1) % c.length];
  if (j === c.length - 1) return [a, c[0].p];
  return e.type === 'C' ? [a, e.c1, e.c2, e.p] : [a, e.p];
}
function at(pts, t) {
  if (pts.length === 2) return P(pts[0].x + (pts[1].x - pts[0].x) * t, pts[0].y + (pts[1].y - pts[0].y) * t);
  const [a, b, c, d] = pts;
  const u = 1 - t;
  const f = (k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
  return P(f('x'), f('y'));
}
const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

/** Comprueba un resultado contra sus figuras de entrada; devuelve la mayor distancia encontrada. */
function check(shapes, r, tol = 1e-7) {
  let worst = 0;
  for (const pc of r.pieces) {
    for (const c of pc.contours) {
      const n = c.length;
      for (let j = 0; j < n; j++) {
        const e = c[j];
        expect(e.origin, 'cada vértice tiene origen').toBeTruthy();
        // el vértice, donde dice su origen
        if (e.origin.kind === 'vertex') {
          worst = Math.max(worst, gap(e.p, at(curveOf(shapes, e.origin.curve), e.origin.t)));
        } else {
          const { a, b } = e.origin;
          expect(compareOrigin({ kind: 'vertex', rank: a.rank, t: 0 }, { kind: 'vertex', rank: b.rank, t: 0 })).toBeLessThanOrEqual(0);
          worst = Math.max(worst, gap(e.p, at(curveOf(shapes, a.curve), a.t)), gap(e.p, at(curveOf(shapes, b.curve), b.t)));
        }
        // el tramo que llega a este punto: el trozo t0 → t1 de su curva
        if (j === 0 && !e.src) continue; // la 'M' sin cierre recto
        expect(e.src, 'cada tramo tiene src').toBeTruthy();
        const prev = c[(j + n - 1) % n].p;
        const pts = curveOf(shapes, e.src.curve);
        const { t0, t1 } = e.src;
        worst = Math.max(worst, gap(prev, at(pts, t0)), gap(e.p, at(pts, t1)));
        if (e.type === 'C') {
          // por dentro también: muestras del tramo frente a la curva original
          for (const s of [0.25, 0.5, 0.75]) worst = Math.max(worst, gap(at([prev, e.c1, e.c2, e.p], s), at(pts, t0 + s * (t1 - t0))));
        }
      }
    }
  }
  expect(worst).toBeLessThan(tol);
  return worst;
}

const labels = (r) => r.pieces.map((pc) => pc.contours.map((c) => c.map((e) => (e.origin.kind === 'vertex' ? `v${e.origin.rank.join('.')}` : `x${e.origin.a.rank.join('.')}/${e.origin.b.rank.join('.')}`))));

describe('booleanas: de dónde sale cada tramo y cada vértice', () => {
  it('rectángulo menos circunferencia: esquinas del rectángulo, un punto de la circunferencia y dos cruces', () => {
    const shapes = [rect(0, 0, 100, 60), circle(100, 30, 40)];
    const r = booleanOp('subtract', shapes);
    check(shapes, r);
    const all = labels(r)[0][0];
    expect(all).toContain('v0.0.0'); // (0, 0)
    expect(all).toContain('v0.0.3'); // (0, 60)
    expect(all).toContain('v1.0.2'); // el punto de más a la izquierda de la circunferencia
    expect(all.filter((l) => l.startsWith('x0.0.0/1.0.')).length).toBe(1); // el lado de arriba con la circunferencia
    expect(all.filter((l) => l.startsWith('x0.0.2/1.0.')).length).toBe(1); // el de abajo
    expect(all.length).toBe(5);
  });

  it('un agujero se recorre al revés: su src va de t mayor a menor', () => {
    const shapes = [rect(-50, -50, 100, 100), circle(0, 0, 20)];
    const r = booleanOp('subtract', shapes);
    check(shapes, r);
    const hole = r.pieces[0].contours[1];
    expect(hole.every((e) => e.origin.kind === 'vertex' && e.origin.rank[0] === 1)).toBe(true);
    for (const e of hole) if (e.src) expect(e.src.t0).toBeGreaterThan(e.src.t1);
  });

  it('una booleana de piezas: los orígenes apuntan a las curvas de la primera llamada', () => {
    const first = [rect(0, 0, 100, 60), circle(100, 30, 40)];
    const u = booleanOp('subtract', first);
    // la pieza, tal cual (con src y origin), y una circunferencia que tapa la esquina (0, 0)
    // (sin sus puntos sobre los lados: entonces serían esquinas suyas, no cruces)
    const second = [u.pieces[0].contours, circle(5, 5, 20)];
    const v = booleanOp('union', second);
    const ls = labels(v)[0][0];
    // los cruces de la primera llamada siguen ahí, con la pieza como figura 0 de la segunda
    expect(ls.filter((l) => l.startsWith('x0.0.0.0/0.1.0.')).length).toBe(1);
    expect(ls.filter((l) => l.startsWith('x0.0.0.2/0.1.0.')).length).toBe(1);
    // la esquina (0, 60) del rectángulo de la primera, y cruces nuevos con la circunferencia
    expect(ls).toContain('v0.0.0.3');
    expect(ls.filter((l) => l.startsWith('x0.0.0.') && l.includes('/1.0.')).length).toBe(2);
    // y las claves son las de la primera llamada: se comprueba con sus curvas
    for (const e of v.pieces[0].contours[0]) {
      const o = e.origin;
      const shapesOf = (rank) => (rank[0] === 0 ? first : second); // figura 0: viene de la primera
      if (o.kind === 'vertex') expect(gap(e.p, at(curveOf(shapesOf(o.rank), o.curve), o.t))).toBeLessThan(1e-7);
      else for (const part of [o.a, o.b]) expect(gap(e.p, at(curveOf(shapesOf(part.rank), part.curve), part.t))).toBeLessThan(1e-7);
    }
  });

  it('mover un poco las figuras no cambia ningún origen', () => {
    const cut = (dx) => booleanOp('subtract', [rect(0, 0, 100, 60), circle(100 + dx, 30, 40)]);
    const base = JSON.stringify(labels(cut(0)));
    for (const dx of [1e-6, -1e-6, 1e-3, 0.5, -3]) expect(JSON.stringify(labels(cut(dx))), `dx = ${dx}`).toBe(base);
  });

  it('dos figuras con un lado en común: se elige la de rango menor, siempre la misma', () => {
    const shapes = [rect(0, 0, 100, 60), rect(0, 0, 50, 60)];
    const r = booleanOp('union', shapes);
    check(shapes, r);
    for (const e of r.pieces[0].contours[0]) expect(e.src.rank[0], 'el lado común es del primero').toBe(0);
  });

  it('cerca de un caso degenerado (la circunferencia roza el lado): siempre con orígenes', () => {
    // su punto de arriba, (100, 10), sobre el lado derecho; se mueve de una milmillonésima a una centésima
    for (const h of [0, 1e-9, 1e-7, 1e-5, 1.4e-4, 1e-3, 1e-2]) {
      for (const sx of [-1, 0, 1]) for (const sy of [-1, 0, 1]) for (const sr of [-1, 0, 1]) {
        const shapes = [rect(0, 0, 100, 60), circle(100 + sx * h, 50 + sy * h, 40 + sr * h)];
        // donde se quitó un tramo diminuto, el vértice puede quedar hasta a lo
        // que medía (10⁻⁵ del tamaño) de una de sus curvas
        check(shapes, booleanOp('subtract', shapes), 2e-3);
      }
    }
  });

  it('en todas las booleanas del corpus y de los ejemplos', () => {
    CALLS.length = 0;
    for (const code of [...Object.values(PROGRAMS), ...EXAMPLES.map((e) => e.code)]) {
      let ins;
      try {
        ins = compile(code);
      } catch {
        continue;
      }
      createRuntime({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }).run(ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
    }
    expect(CALLS.length).toBeGreaterThan(15);
    // el runtime da a las curvas de cada figura la clave de su acción; las de
    // una pieza de otra booleana apuntan a las curvas de las figuras de verdad,
    // apuntadas al pasar por una llamada anterior
    const curves = new Map();
    let nested = 0;
    for (const { shapes, options, r } of CALLS) {
      expect(options.keys.length).toBe(shapes.length);
      shapes.forEach((sh, i) =>
        sh.forEach((c, ci) =>
          c.forEach((e, j) => {
            const key = `${options.keys[i]}:${ci}:${j}`;
            if (!c[(j + 1) % c.length].src) curves.set(key, curveOf(shapes, `${i}:${ci}:${j}`));
          })
        )
      );
      if (shapes.some((sh) => sh.some((c) => c.some((e) => e.src)))) nested++;
      check(curves, r);
    }
    expect(nested, 'alguna booleana de piezas').toBeGreaterThan(0);
  });
});

describe('booleanas: orígenes en casos al azar', () => {
  const tri = (x, y, s) => [[{ type: 'M', p: P(x, y) }, { type: 'L', p: P(x + s, y) }, { type: 'L', p: P(x, y + s) }]];
  const OPS = ['union', 'subtract', 'intersection', 'exclude'];
  function cases(n, coord, seed) {
    let s = seed;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const out = [];
    for (let k = 0; k < n; k++) {
      const mk = () => {
        const t = rnd();
        if (t < 0.4) return rect(coord(rnd), coord(rnd), coord(rnd) + 10, coord(rnd) + 10);
        if (t < 0.75) return circle(coord(rnd), coord(rnd), coord(rnd) / 2 + 10);
        return tri(coord(rnd), coord(rnd), coord(rnd) + 10);
      };
      out.push({ op: OPS[Math.floor(rnd() * 4)], shapes: [mk(), mk(), ...(rnd() < 0.3 ? [mk()] : [])] });
    }
    return out;
  }

  it('en una rejilla (lados comunes, esquinas sobre lados, tangencias): siempre con orígenes y en su sitio', () => {
    let n = 0;
    for (const { op, shapes } of cases(300, (rnd) => Math.floor(rnd() * 10) * 10, 7)) {
      const r = booleanOp(op, shapes);
      if (!r.pieces.length) continue;
      n++;
      check(shapes, r, 1e-9);
    }
    expect(n).toBeGreaterThan(200);
  });

  it('sin casos degenerados: mover cada figura una diezmillonésima no cambia ningún origen', () => {
    // cada figura en una dirección distinta (moverlas todas igual no cambiaría nada)
    const move = (shapes, d) => shapes.map((sh, i) => sh.map((c) => c.map((e) => {
      const m = (p) => P(p.x + d * Math.cos(i * 2.1), p.y + d * Math.sin(i * 2.1));
      return e.type === 'C' ? { ...e, c1: m(e.c1), c2: m(e.c2), p: m(e.p) } : { ...e, p: m(e.p) };
    })));
    let n = 0;
    for (const { op, shapes } of cases(200, (rnd) => rnd() * 100, 11)) {
      const r = booleanOp(op, shapes);
      if (!r.pieces.length) continue;
      n++;
      check(shapes, r);
      const base = JSON.stringify(labels(r));
      for (const d of [1e-7, -1e-7]) expect(JSON.stringify(labels(booleanOp(op, move(shapes, d)))), `${op} d = ${d}`).toBe(base);
    }
    expect(n).toBeGreaterThan(120);
  });
});

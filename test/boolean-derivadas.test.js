// Derivadas de los vértices de las booleanas, calculadas con su origen
// (src/core/runtime.js, originGrad; docs/MOTOR.md §5): se comparan con las
// que salen de volver a ejecutar el dibujo moviendo un poco cada punto libre
// (diferencias centradas). Una esquina se mueve con su punto de control; un
// cruce, con las dos curvas que se cortan.
import { describe, it, expect } from 'vitest';
import { compile, compileDual } from '../src/core/program.js';
import { createRuntime, runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';

// cada vértice de cada pieza, en una restricción (así el motor lo apunta en consts)
const touch = (names) => `const o = point(-300, -300, { fixed: true });\nfor (const res of [${names}]) for (const pc of res.pieces) for (const q of pc.points) keepDistance(q, o, 1);`;

/**
 * Las derivadas de cada vértice de pieza respecto a cada punto libre: con
 * números duales (exactas) y volviendo a ejecutar (centradas, paso h).
 * Devuelve la mayor diferencia relativa y cuántos vértices se han comparado.
 */
function compare(code, { h = 1e-4, names = 'u' } = {}) {
  const src = `${code}\n${touch(names)}`;
  const ins = compile(src);
  const dual = compileDual(src, { always: true });
  const rt = { fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs };
  const ro = { lib: ins.lib.code, userStart: ins.lib.nextId };
  const res = createRuntime(rt).run(ins.code, ro);
  expect(res.error).toBeNull();
  const free = res.vars.filter((v) => !v.fixed);
  const r = createRuntime({ ...rt, dual: { nums: new Set(), points: new Set(free.map((v) => v.key)) } }).run(dual.code, { ...dual, userStart: ro.userStart });
  expect(r.error).toBeNull();
  const verts = r.consts.filter((g) => !g.computed && res.consts.some((c) => c.key === g.key));
  const at = (key, axis, d) => {
    const v = free.find((w) => w.key === key);
    const pos = axis === 'x' ? [v.x + d, v.y] : [v.x, v.y + d];
    const rr = createRuntime({ ...rt, overrides: { [key]: pos } }).run(ins.code, ro);
    return new Map(rr.consts.map((g) => [g.key, g]));
  };
  let worst = 0;
  let compared = 0;
  let nograd = 0;
  const moved = new Map();
  for (const v of free) for (const axis of ['x', 'y']) moved.set(`${v.key}.${axis}`, [at(v.key, axis, h), at(v.key, axis, -h)]);
  for (const g of verts) {
    if (!g.grad) {
      nograd++;
      continue;
    }
    compared++;
    for (const [seed, [P, M]] of moved) {
      const p = P.get(g.key);
      const m = M.get(g.key);
      expect(p && m, `${g.key} sigue ahí al mover ${seed}`).toBeTruthy();
      for (const ax of ['x', 'y']) {
        const fd = (p[ax] - m[ax]) / (2 * h);
        const exact = g.grad[ax][seed] || 0;
        worst = Math.max(worst, Math.abs(exact - fd) / Math.max(1, Math.abs(fd)));
      }
    }
  }
  return { worst, compared, nograd };
}

describe('derivadas de los vértices de las booleanas, por su origen', () => {
  it('rectángulo menos circunferencia: esquinas, cruces de recta y arco, y puntos del arco', () => {
    const { worst, compared, nograd } = compare(`const p = point(0, 0), c = point(100, 30), s = point(140, 30);
const r1 = rect(p, 100, 60);
const k1 = circle(c, distance(c, s));
const u = subtract(r1, k1);`);
    expect(nograd).toBe(0);
    expect(compared).toBe(5);
    expect(worst).toBeLessThan(1e-6);
  });

  it('dos curvas que se cortan (un cruce de dos Bézier)', () => {
    const { worst, compared, nograd } = compare(`const a = point(0, 0), b = point(100, 0), c1 = point(30, 80), c2 = point(70, 80);
begin(a); curveTo(c1, c2, b);
const u0 = close();
const d = point(50, 60);
const k1 = circle(d, 25);
const u = union(u0, k1);`);
    expect(nograd).toBe(0);
    expect(compared).toBeGreaterThan(3);
    expect(worst).toBeLessThan(1e-5);
  });

  it('con figuras giradas y trasladadas (cada una a las coordenadas de la llamada)', () => {
    const { worst, compared, nograd } = compare(`const p = point(0, 0);
const base = rect(p, 100, 100);
push();
translate(50, 50);
rotate(30);
const q = point(-30, -30);
const rombo = rect(q, 60, 60);
pop();
push();
translate(10, 5);
const u = exclude(base, rombo);
pop();`);
    expect(nograd).toBe(0);
    expect(compared).toBeGreaterThanOrEqual(8);
    expect(worst).toBeLessThan(1e-6);
  });

  it('booleana de piezas: los vértices siguen a las curvas de las figuras de verdad', () => {
    const { worst, compared, nograd } = compare(`const p = point(0, 0), c = point(100, 30), s = point(140, 30), m = point(0, 0);
const r1 = rect(p, 100, 60);
const k1 = circle(c, distance(c, s));
const u = subtract(r1, k1);
push();
rotate(10);
const v = union(u, circle(m, 20));
pop();`, { names: 'u, v' });
    expect(nograd).toBe(0);
    expect(compared).toBeGreaterThan(8);
    expect(worst).toBeLessThan(1e-6);
  });

  it('en casos al azar: rectángulos, circunferencias y triángulos de puntos libres', () => {
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const c = () => Math.round(rnd() * 80 * 1000) / 1000; // posiciones generales
    const OPS = ['union', 'subtract', 'intersection', 'exclude'];
    let total = 0;
    let worst = 0;
    let nograd = 0;
    for (let k = 0; k < 40; k++) {
      const lines = [];
      const shape = (n) => {
        const t = rnd();
        if (t < 0.4) return `const f${n} = rect(point(${c()}, ${c()}), ${c() + 10}, ${c() + 10});`;
        if (t < 0.75) return `const f${n} = circle(point(${c()}, ${c()}), ${c() / 2 + 10});`;
        return `const f${n} = polygon([point(${c()}, ${c()}), point(${c()}, ${c()}), point(${c()}, ${c()})]);`;
      };
      lines.push(shape(0), shape(1));
      lines.push(`const u = ${OPS[Math.floor(rnd() * 4)]}(f0, f1);`);
      const r = compare(lines.join('\n'));
      total += r.compared;
      nograd += r.nograd;
      worst = Math.max(worst, r.worst);
    }
    expect(total).toBeGreaterThan(80);
    expect(nograd).toBe(0);
    expect(worst).toBeLessThan(1e-5);
  });

  it('casi tangentes: los cruces se mueven mucho más que las entradas, y es su derivada de verdad', () => {
    // una recta que entra 0,001 en la circunferencia por el centro de un arco
    // (ni una esquina ni la otra): los dos cruces se mueven unas 95 veces más
    const K = 0.5522847498307936;
    const d = (50 * (4 + 3 * K)) / 4 - 1e-3;
    const { worst, compared, nograd } = compare(`const a = point(0, 0);
const u = union(circle(a, 50), polygon([point(${d}, 0), point(200, 200), point(0, ${d})]));`, { h: 1e-7 });
    expect(nograd).toBe(0);
    expect(compared).toBe(9);
    expect(worst).toBeLessThan(1e-4);
  });

  it('el motor mueve un vértice que es un cruce hasta cumplir la restricción', () => {
    const code = `const p = point(0, 0), c = point(100, 30);
const r1 = rect(p, 100, 60);
const k1 = circle(c, 40);
const u = subtract(r1, k1);
const o = point(60, 140, { fixed: true });
keepDistance(u.pieces[0].points[1], o, 100);`;
    const ins = compile(code);
    const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code, { always: true }) });
    expect(res.sketch.constraints.every((k) => k.ok)).toBe(true);
    expect(res.sketch.dualFallbacks).toBe(0);
  });
});

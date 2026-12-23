// Derivadas exactas con números duales (docs/MOTOR.md §10.1).
// En el corpus, los ejemplos y unos casos no lineales, las derivadas de una
// sola ejecución con números duales (las que usa el motor) frente a las que
// salen de volver a ejecutar el dibujo con cada entrada un poco cambiada.
// `npm run derivadas` escribe la tabla.
import { describe, it, expect } from 'vitest';
import { compile, compileDual } from '../src/core/program.js';
import { runSketch, createRuntime } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { EXAMPLES } from '../src/examples.js';

const PROGRAMS = import.meta.glob('./corpus/**/*.js', { query: '?raw', import: 'default', eager: true });
const REPORT = process.env.npm_lifecycle_event === 'derivadas';

// casos en los que los puntos no se mueven en línea recta con sus entradas
const NONLINEAR = {
  'corte-recta-circulo': `const c = point(100, 100);
const k = circle(c, 50);
const a = point(0, 120), b = point(200, 140);
const s = line(a, b);
const p = intersectionPoint(s, k, 1);
const q = point(260, 60, { fixed: true });
keepDistance(p, q, 80);`,
  'corte-dos-rectas': `const a = point(0, 0), b = point(100, 100), c = point(0, 100), d = point(100, 20);
const p = intersectionPoint(line(a, b), line(c, d));
const q = point(0, 0, { fixed: true });
keepDistance(p, q, 40);`,
  'circulo-por-tres-puntos': `const a = point(0, 0), b = point(100, 0), c = point(30, 80);
const k = circleThrough(a, b, c);
const o = point(0, 0, { fixed: true });
keepDistance(k.c, o, 90);`,
  tangente: `const c = point(100, 100);
const k = circle(c, 40);
const p = point(250, 100);
const t = tangents(k, p)[0];
const o = point(250, 100, { fixed: true });
keepDistance(t.b, o, 170);`,
  proyeccion: `const a = point(0, 0), b = point(200, 60);
const p = point(80, 120);
const m = project(p, lineThrough(a, b));
const o = point(0, 0, { fixed: true });
keepDistance(m, o, 50);`,
  'corte-medida': `const c = point(100, 100, { fixed: true });
const k = circle(c, 50);
const r1 = rect([20, 60], 160, 30);
const p = intersectionPoint(r1.sides[0], k, 0);
const o = point(20, 0, { fixed: true });
keepDistance(p, o, 70);`,
  // las booleanas: un vértice que es un cruce, uno del arco y uno de una booleana anidada
  'booleana-cruce': `const p = point(0, 0);
const r1 = rect(p, 100, 60);
const c = point(100, 30);
const k1 = circle(c, 40);
const u = subtract(r1, k1);
const o = point(60, 140, { fixed: true });
keepDistance(u.pieces[0].points[1], o, 100);`,
  'booleana-arco': `const p = point(0, 0);
const r1 = rect(p, 100, 60);
const c = point(100, 30);
const k1 = circle(c, 40);
const u = subtract(r1, k1);
const o = point(60, 140, { fixed: true });
keepDistance(u.pieces[0].points[2], o, 90);`,
  'booleana-anidada': `const p = point(0, 0);
const r1 = rect(p, 100, 60);
const c = point(100, 30);
const k1 = circle(c, 40);
const u = subtract(r1, k1);
const o = point(60, 140, { fixed: true });
const v = union(u, circle([0, 0], 20));
keepDistance(v.pieces[0].points[3], o, 160);`,
};

function programs() {
  return [
    ...Object.entries(PROGRAMS).map(([p, code]) => [p.slice('./corpus/'.length, -'.js'.length), code]),
    ...EXAMPLES.map((e) => [`ejemplos/${e.id}`, e.code]),
    ...Object.entries(NONLINEAR).map(([k, code]) => [`no-lineal/${k}`, code]),
  ];
}

function prepare(code) {
  const ins = compile(code);
  return { ins, rt: { fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ro: { lib: ins.lib.code, userStart: ins.lib.nextId }, dual: compileDual(code, { always: true }) };
}

/**
 * Las derivadas de los puntos calculados que usan las restricciones, de las
 * dos formas: con una ejecución con números duales (la que usa el motor) y,
 * como referencia, volviendo a ejecutar el dibujo con cada entrada (punto
 * libre o número que el motor puede cambiar) un poco cambiada, con
 * diferencias centradas de paso h. { diff: la mayor diferencia relativa, n:
 * derivadas comparadas, seeds: entradas }, o null si no hay nada que derivar.
 */
function compare(p, h = 1e-4) {
  const res = createRuntime(p.rt).run(p.ins.code, p.ro);
  if (res.error || !res.constraints.length) return null;
  const consts = [...res.consts, ...(res.radii || [])].filter((g) => !g.constant);
  if (!consts.length) return null;
  // las mismas entradas que dualUnknowns
  const nums = new Map();
  for (const hc of res.hcalls) for (const n of hc.nums || []) nums.set(n.k, n.v);
  for (const g of consts) for (const n of g.nums || []) nums.set(n.k, n.v);
  const free = res.vars.filter((v) => !v.fixed);
  const r = createRuntime({ ...p.rt, dual: { nums: new Set(nums.keys()), points: new Set(free.map((v) => v.key)) } }).run(p.dual.code, { ...p.dual, userStart: p.ro.userStart });
  expect(r.error).toBeNull();
  const grads = new Map([...r.consts, ...(r.radii || [])].map((g) => [g.key, g.grad]));
  const at = (extra) => {
    const rr = createRuntime({ ...p.rt, ...extra }).run(p.ins.code, p.ro);
    return new Map([...rr.consts, ...(rr.radii || [])].map((g) => [g.key, g]));
  };
  const seeds = [
    ...free.flatMap((v) => ['x', 'y'].map((ax) => [`${v.key}.${ax}`, (d) => ({ overrides: { [v.key]: ax === 'x' ? [v.x + d, v.y] : [v.x, v.y + d] } })])),
    ...[...nums].map(([k, v]) => [`n${k}`, (d) => ({ numbers: { [k]: v + d } })]),
  ];
  let diff = 0;
  let n = 0;
  for (const [seed, move] of seeds) {
    const P = at(move(h));
    const M = at(move(-h));
    for (const g of consts) {
      const grad = grads.get(g.key);
      const a = P.get(g.key);
      const b = M.get(g.key);
      if (!grad || !a || !b) continue;
      for (const ax of ['x', 'y']) {
        if (typeof g[ax] !== 'number') continue;
        const fd = (a[ax] - b[ax]) / (2 * h);
        diff = Math.max(diff, Math.abs((grad[ax][seed] || 0) - fd) / Math.max(1, Math.abs(fd)));
        n++;
      }
    }
  }
  return { diff, n, seeds: seeds.length };
}

function median(f, n = 7) {
  const ms = [];
  for (let i = 0; i <= n; i++) {
    const t = performance.now();
    f();
    ms.push(performance.now() - t);
  }
  ms.shift();
  ms.sort((a, b) => a - b);
  return ms[Math.floor(ms.length / 2)];
}

describe('derivadas exactas con números duales', () => {
  const rows = [];
  for (const [name, code] of programs()) {
    let p;
    try {
      p = prepare(code);
    } catch {
      continue;
    }
    const res = p.dual && createRuntime(p.rt).run(p.ins.code, p.ro);
    if (!res || res.error || !res.consts.some((g) => !g.constant)) continue; // nada que derivar
    it(name, () => {
      const cmp = compare(p);
      // sin entradas (un punto calculado de puntos fijos) no hay nada que comparar
      if (cmp.seeds) expect(cmp.n).toBeGreaterThan(0);
      // las mismas que volviendo a ejecutar el dibujo (con diferencias centradas)
      expect(cmp.diff).toBeLessThan(1e-7);
      const s = runSketch(p.rt, p.ins.code, { ...p.ro, dual: p.dual });
      expect(s.sketch.dualFallbacks).toBe(0);
      const ok = s.sketch.constraints.filter((c) => c.ok).length;
      // los vértices de las booleanas se mueven y se cumple
      if (name.startsWith('no-lineal/booleana')) expect(ok, 'con derivadas se mueve y se cumple').toBe(s.sketch.constraints.length);
      rows.push({ name, diff: cmp.diff, passes: s.sketch.passes, runs: s.sketch.runs, dual: s.sketch.dualRuns, ok, total: s.sketch.constraints.length, ms: REPORT ? median(() => runSketch(p.rt, p.ins.code, { ...p.ro, dual: p.dual })) : 0 });
    });
  }
  it.runIf(REPORT)('tabla', () => {
    const w = Math.max(...rows.map((r) => r.name.length));
    const lines = rows.map((r) => `${r.name.padEnd(w)}  dif ${r.diff.toExponential(0).padStart(6)}  ${r.passes} pas. ${r.runs}+${r.dual} ejec. ${r.ms.toFixed(2).padStart(5)} ms  cumplidas ${r.ok}/${r.total}`);
    console.log(['Derivadas con números duales (dif: frente a volver a ejecutar el dibujo)', ...lines].join('\n'));
  });
});

describe('las derivadas deciden de qué depende cada punto', () => {
  /** Las derivadas del primer punto calculado, con derivada en todos los puntos libres. */
  function dualGrads(code) {
    const p = prepare(code);
    const res = createRuntime(p.rt).run(p.ins.code, p.ro);
    const r = createRuntime({ ...p.rt, dual: { nums: new Set(), points: new Set(res.vars.filter((v) => !v.fixed).map((v) => v.key)) } }).run(p.dual.code, { ...p.dual, userStart: p.ro.userStart });
    expect(r.error).toBeNull();
    const solved = runSketch(p.rt, p.ins.code, { ...p.ro, dual: p.dual });
    return { grad: r.consts.find((g) => g.grad && (Object.keys(g.grad.x).length || Object.keys(g.grad.y).length))?.grad, solved: solved.sketch.constraints[0] };
  }
  const Q = 'const q = point(100, 100, { fixed: true });\nkeepDistance(p, q, 120);'; // alcanzable en todos los casos

  it('un punto escrito a mano: se mueve con el punto del que sale', () => {
    const { solved, grad } = dualGrads(`const a = point(0, 0);\nconst p = point(a.x + 10, 0);\n${Q}`);
    expect(solved).toMatchObject({ ok: true });
    expect(grad).toEqual({ x: { '166:0.x': 1 }, y: {} });
  });

  it('con una variable intermedia', () => {
    const { solved, grad } = dualGrads(`const a = point(0, 0);\nconst h = a.y + 5;\nconst p = point(20, h);\n${Q}`);
    expect(solved).toMatchObject({ ok: true });
    expect(grad).toEqual({ x: {}, y: { '166:0.y': 1 } });
  });

  it('con una función del usuario', () => {
    const { solved, grad } = dualGrads(`function mitad(a, b) { return point((a.x + b.x) / 2, (a.y + b.y) / 2); }\nconst a = point(0, 0), b = point(100, 0);\nconst p = mitad(a, b);\n${Q}`);
    expect(solved).toMatchObject({ ok: true });
    expect(grad.x).toEqual({ '167:0.x': 0.5, '168:0.x': 0.5 });
  });

  it('midpoint de una cuenta: también depende del punto de la cuenta', () => {
    const { grad, solved } = dualGrads(`const a = point(0, 0), b = point(100, 0);\nconst p = midpoint([a.x + 10, 0], b);\n${Q}`);
    expect(grad.x).toEqual({ '166:0.x': 0.5, '167:0.x': 0.5 });
    expect(solved).toMatchObject({ ok: true });
  });

  it('todos los ejemplos se ejecutan con derivadas en todos sus números y puntos', () => {
    for (const ex of EXAMPLES) {
      const p = prepare(ex.code);
      const res = createRuntime(p.rt).run(p.ins.code, p.ro);
      const seeds = { nums: new Set(p.ins.nums.keys()), points: new Set(res.vars.map((v) => v.key)) };
      const r = createRuntime({ ...p.rt, dual: seeds }).run(p.dual.code, { ...p.dual, userStart: p.ro.userStart });
      expect(r.error, ex.id).toBeNull();
      // y dibuja lo mismo
      expect(JSON.stringify(r.trace.map((e) => e.op))).toBe(JSON.stringify(res.trace.map((e) => e.op)));
    }
  });
});

describe('sin límite de entradas', () => {
  it('30 rectángulos encadenados: se cumplen todas', () => {
    let code = '';
    for (let i = 0; i < 30; i++) code += `const p${i} = point(${i * 40}, 0);\nconst r${i} = rect(p${i}, 30, 20);\n`;
    for (let i = 1; i < 30; i++) code += `keepDistance(r${i - 1}.points[1], p${i}, 12);\n`;
    const p = prepare(code);
    const now = runSketch(p.rt, p.ins.code, { ...p.ro, dual: p.dual });
    expect(now.sketch.constraints.every((c) => c.ok)).toBe(true);
    expect(now.sketch.passes).toBeLessThanOrEqual(3);
  });
});

describe('la ejecución dual sigue el mismo camino que la normal', () => {
  // en ella un número es un objeto (Dual): lo que compara por identidad
  // tomaría otro camino y daría las derivadas de otro dibujo
  const T = 'const o = point(0, 0, { fixed: true });\nkeepDistance(q, o, 120);';
  const CASES = {
    'typeof de un nombre sin declarar': `const w = typeof zz === 'undefined' ? 30 : 10;`,
    switch: `let w = 5;\nswitch (a.x) { case 10: w = 30; break; default: w = 1; }`,
    'case con un número calculado': `let w = 5;\nswitch (10) { case a.x: w = 30; break; default: w = 1; }`,
    'Map.get': `const m = new Map([[10, 30]]);\nconst w = m.get(a.x) ?? 1;`,
    'Map con una clave calculada': `const m = new Map();\nm.set(a.x, 30);\nconst w = m.get(10) ?? 1;`,
    'Set.has': `const w = new Set([10]).has(a.x) ? 30 : 1;`,
    includes: `const w = [10].includes(a.x) ? 30 : 1;`,
    'includes en una lista de números calculados': `const w = [a.x].includes(10) ? 30 : 1;`,
    indexOf: `const w = [5, 10].indexOf(a.x) === 1 ? 30 : 1;`,
    'Object.is': `const w = Object.is(a.x, 10) ? 30 : 1;`,
  };
  for (const [name, line] of Object.entries(CASES)) {
    it(name, () => {
      const code = `const a = point(10, 0);\n${line}\nconst q = point(a.x + w, 0);\n${T}`;
      const p = prepare(code);
      const res = createRuntime(p.rt).run(p.ins.code, p.ro);
      const r = createRuntime({ ...p.rt, dual: { nums: new Set(), points: new Set(res.vars.filter((v) => !v.fixed).map((v) => v.key)) } }).run(p.dual.code, { ...p.dual, userStart: p.ro.userStart });
      expect(r.error).toBeNull();
      expect(r.consts.map((g) => [g.x, g.y])).toEqual(res.consts.map((g) => [g.x, g.y]));
      expect(res.consts[0].x).toBe(40); // el camino del 30
      const s = runSketch(p.rt, p.ins.code, { ...p.ro, dual: p.dual });
      expect(s.sketch.dualFallbacks).toBe(0);
      expect(s.sketch.constraints.every((c) => c.ok)).toBe(true);
    });
  }

  it('si aun así toma otro camino, no se usan sus derivadas', () => {
    // Array.prototype.includes.call no se reescribe: compara el Dual por identidad
    const code = `const a = point(10, 0);\nconst w = Array.prototype.includes.call([10], a.x) ? 30 : 1;\nconst q = point(w, 0);\nconst o = point(0, 0, { fixed: true });\nkeepDistance(q, o, 30);`;
    const p = prepare(code);
    const res = createRuntime(p.rt).run(p.ins.code, p.ro);
    const r = createRuntime({ ...p.rt, dual: { nums: new Set(), points: new Set(res.vars.filter((v) => !v.fixed).map((v) => v.key)) } }).run(p.dual.code, { ...p.dual, userStart: p.ro.userStart });
    expect(r.consts[0].x).toBe(1); // la ejecución dual se fue por el otro lado
    const s = runSketch(p.rt, p.ins.code, { ...p.ro, dual: p.dual });
    expect(s.sketch.dualFallbacks).toBeGreaterThan(0);
  });
});

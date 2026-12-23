// Derivadas exactas con números duales (docs/MOTOR.md §10.1).
// Compara, en el corpus, los ejemplos y unos casos no lineales, las dos formas
// de medir cuánto mueve cada entrada a los puntos de las figuras: volviendo a
// ejecutar el dibujo por cada entrada (lo de ahora) y con una sola ejecución
// con números duales. `npm run derivadas` escribe la tabla.
import { describe, it, expect } from 'vitest';
import { compile, compileDual } from '../src/core/program.js';
import { runSketch, compareDerivatives, createRuntime } from '../src/core/runtime.js';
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

/** Mayor diferencia relativa entre dos mapas clave → depends. */
function maxDiff(A, B) {
  let max = 0;
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    const a = A.get(k) || { x: [], y: [] };
    const b = B.get(k) || { x: [], y: [] };
    for (const ax of ['x', 'y']) {
      const m = new Map(a[ax]);
      const n = new Map(b[ax]);
      for (const i of new Set([...m.keys(), ...n.keys()])) max = Math.max(max, Math.abs((m.get(i) || 0) - (n.get(i) || 0)) / Math.max(1, Math.abs(n.get(i) || 0)));
    }
  }
  return max;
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
    const cmp = p.dual && compareDerivatives(p.rt, p.ins.code, p.ro, p.dual);
    if (!cmp || !cmp.rerun || !cmp.rerun.size) continue; // sin puntos de figura que se muevan: no cambia nada
    it(name, () => {
      expect(p.dual, 'se instrumenta en modo dual').toBeTruthy();
      expect(cmp.dual, 'la ejecución dual da derivadas').toBeTruthy();
      const diff = maxDiff(cmp.rerun, cmp.dual);
      const a = runSketch(p.rt, p.ins.code, p.ro);
      const b = runSketch(p.rt, p.ins.code, { ...p.ro, dual: p.dual });
      const ok = (r) => r.sketch.constraints.filter((c) => c.ok).length;
      // nunca peor que ahora: las mismas restricciones cumplidas (o más)
      expect(ok(b)).toBeGreaterThanOrEqual(ok(a));
      expect(b.sketch.dualFallbacks).toBe(0);
      // en el corpus (casi lineal) las dos formas dan lo mismo
      if (!name.startsWith('no-lineal/')) expect(diff).toBeLessThan(1e-6);
      rows.push({
        name,
        diff,
        a: { passes: a.sketch.passes, runs: a.sketch.runs, ok: ok(a), n: a.sketch.constraints.length },
        b: { passes: b.sketch.passes, runs: b.sketch.runs, dual: b.sketch.dualRuns, ok: ok(b) },
        ta: REPORT ? median(() => runSketch(p.rt, p.ins.code, p.ro)) : 0,
        tb: REPORT ? median(() => runSketch(p.rt, p.ins.code, { ...p.ro, dual: p.dual })) : 0,
      });
    });
  }
  it.runIf(REPORT)('tabla', () => {
    const w = Math.max(...rows.map((r) => r.name.length));
    const lines = rows.map(
      (r) =>
        `${r.name.padEnd(w)}  dif ${r.diff.toExponential(0).padStart(6)}  ahora ${r.a.passes} pas. ${String(r.a.runs).padStart(2)} ejec. ${r.ta.toFixed(2).padStart(5)} ms  dual ${r.b.passes} pas. ${r.b.runs}+${r.b.dual} ejec. ${r.tb.toFixed(2).padStart(5)} ms  cumplidas ${r.a.ok}/${r.a.n} → ${r.b.ok}/${r.a.n}`
    );
    console.log(['Derivadas: re-ejecutando (ahora) frente a números duales', ...lines].join('\n'));
  });
});

describe('lo que ven los números duales (y las reglas de ahora no)', () => {
  /** Las derivadas del primer punto calculado, con derivada en todos los puntos libres. */
  function dualGrads(code) {
    const p = prepare(code);
    const res = createRuntime(p.rt).run(p.ins.code, p.ro);
    const r = createRuntime({ ...p.rt, dual: { nums: new Set(), points: new Set(res.vars.filter((v) => !v.fixed).map((v) => v.key)) } }).run(p.dual.code, { ...p.dual, userStart: p.ro.userStart });
    expect(r.error).toBeNull();
    return { rules: res, grad: r.consts.find((g) => g.grad && (Object.keys(g.grad.x).length || Object.keys(g.grad.y).length))?.grad };
  }
  const Q = 'const q = point(100, 100, { fixed: true });\nkeepDistance(p, q, 50);';

  it('un punto escrito a mano: las reglas lo bloquean, las derivadas salen', () => {
    const { rules, grad } = dualGrads(`const a = point(0, 0);\nconst p = point(a.x + 10, 0);\n${Q}`);
    expect(rules.constraints[0].blocked).toBeTruthy();
    expect(grad).toEqual({ x: { '166:0.x': 1 }, y: {} });
  });

  it('con una variable intermedia', () => {
    const { rules, grad } = dualGrads(`const a = point(0, 0);\nconst h = a.y + 5;\nconst p = point(20, h);\n${Q}`);
    expect(rules.constraints[0].blocked).toBeTruthy();
    expect(grad).toEqual({ x: {}, y: { '166:0.y': 1 } });
  });

  it('con una función del usuario', () => {
    const { rules, grad } = dualGrads(`function mitad(a, b) { return point((a.x + b.x) / 2, (a.y + b.y) / 2); }\nconst a = point(0, 0), b = point(100, 0);\nconst p = mitad(a, b);\n${Q}`);
    expect(rules.constraints[0].blocked).toBeTruthy();
    expect(grad.x).toEqual({ '167:0.x': 0.5, '168:0.x': 0.5 });
  });

  it('midpoint de una cuenta: las reglas solo ven b; también depende de a', () => {
    const { rules, grad } = dualGrads(`const a = point(0, 0), b = point(100, 0);\nconst p = midpoint([a.x + 10, 0], b);\n${Q}`);
    expect(rules.consts.find((g) => g.computed).deps).toEqual(['167:0']);
    expect(grad.x).toEqual({ '166:0.x': 0.5, '167:0.x': 0.5 });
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

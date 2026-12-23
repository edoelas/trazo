// Coste del motor de restricciones (docs/MOTOR.md §8): cuántas veces se
// ejecuta el dibujo entero (normal y con números duales, para las derivadas)
// y cuántas pasadas hace runSketch con cada programa
// del corpus y cada ejemplo. Los números se guardan en
// corpus/__snapshots__/coste.json: si un cambio los sube (o los baja), este
// test falla para que se vea; si es a propósito, se actualiza con
// `npx vitest run test/coste.test.js -u` y se explica en el commit.
//
// `npm run coste` además mide el tiempo (mediana de varias resoluciones) y
// escribe la tabla en la consola.
import { describe, it, expect } from 'vitest';
import { compile, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { EXAMPLES } from '../src/examples.js';

const PROGRAMS = import.meta.glob('./corpus/**/*.js', { query: '?raw', import: 'default', eager: true });
const REPORT = process.env.npm_lifecycle_event === 'coste';
const TIMES = 7;

function solve(code) {
  let ins;
  try {
    ins = compile(code);
  } catch {
    return null;
  }
  const t0 = performance.now();
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
  return { res, ms: performance.now() - t0, ins };
}

/** Mediana del tiempo de varias resoluciones (la primera calienta). */
function medianMs(code) {
  const ms = [];
  for (let i = 0; i <= TIMES; i++) ms.push(solve(code).ms);
  ms.shift();
  ms.sort((a, b) => a - b);
  return ms[Math.floor(ms.length / 2)];
}

describe('coste del motor de restricciones', () => {
  it('ejecuciones y pasadas por programa', async () => {
    const all = [
      ...Object.entries(PROGRAMS).map(([path, code]) => [path.slice('./corpus/'.length, -'.js'.length), code]),
      ...EXAMPLES.map((ex) => [`ejemplos/${ex.id}`, ex.code]),
    ].sort(([a], [b]) => a.localeCompare(b));
    const table = {};
    let runs = 0;
    let duals = 0;
    let passes = 0;
    const rows = [];
    for (const [name, code] of all) {
      const s = solve(code);
      const sk = s?.res.sketch;
      if (!sk) continue; // sin restricciones (o con error): una sola ejecución, no cuenta
      table[name] = { ejecuciones: sk.runs, ...(sk.dualRuns ? { duales: sk.dualRuns } : {}), ...(sk.dualFallbacks ? { sinDuales: sk.dualFallbacks } : {}), pasadas: sk.passes, ...(sk.unstable ? { inestable: true } : {}) };
      runs += sk.runs;
      duals += sk.dualRuns || 0;
      passes += sk.passes;
      if (REPORT) rows.push({ name, runs: sk.runs + (sk.dualRuns || 0), passes: sk.passes, ms: medianMs(code) });
    }
    expect(Object.keys(table).length).toBeGreaterThan(10);
    if (REPORT) {
      const w = Math.max(...rows.map((r) => r.name.length));
      const lines = rows.map((r) => `${r.name.padEnd(w)}  ${String(r.runs).padStart(3)} ejec.  ${String(r.passes).padStart(2)} pas.  ${r.ms.toFixed(2).padStart(7)} ms  (${(r.ms / r.runs).toFixed(2)} ms por ejecución)`);
      const total = rows.reduce((a, r) => a + r.ms, 0);
      console.log(['Coste del motor (mediana de ' + TIMES + ' resoluciones)', ...lines, `${'total'.padEnd(w)}  ${String(runs + duals).padStart(3)} ejec.  ${String(passes).padStart(2)} pas.  ${total.toFixed(2).padStart(7)} ms`].join('\n'));
    }
    await expect(JSON.stringify({ total: { ejecuciones: runs, duales: duals, pasadas: passes }, programas: table }, null, 2) + '\n').toMatchFileSnapshot('./corpus/__snapshots__/coste.json');
  });
});

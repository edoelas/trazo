// Biblioteca de tests de ejecución: cada programa de test/corpus/ (y cada
// ejemplo de la aplicación) se ejecuta como en la aplicación y se comprueba:
//
//   - que va sin errores ni avisos y que sus restricciones se cumplen;
//   - que es determinista (dos ejecuciones, el mismo SVG);
//   - que lo dibujado cabe en el documento (si su tamaño es automático);
//   - que el SVG y el PDF salen de la misma lista de dibujo;
//   - que su SVG es el guardado en test/corpus/__snapshots__/ (si un cambio
//     altera un dibujo, falla y enseña la diferencia; se acepta con
//     `npx vitest run test/corpus.test.js -u` y se revisa en el diff o en
//     la galería: `npm run corpus:galeria`).
//
// Un comentario `// espera: …` en la cabecera de un programa cambia lo que se
// espera de él:
//   // espera: error /expresión/       falla con ese mensaje (no se guarda SVG)
//   // espera: aviso /expresión/       deja en la consola ese aviso (puede repetirse)
//   // espera: incumplida              alguna restricción no se cumple a propósito

import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene, contentBounds } from '../src/core/scene.js';
import { attachHandles } from '../src/core/handles.js';
import { attachPrintDims } from '../src/core/printdims.js';
import { registerOutlines } from '../src/core/glyphs.js';
import { displayList } from '../src/render/display.js';
import { sceneToSvg } from '../src/export/svg.js';
import { sceneToPdf } from '../src/export/pdf.js';
import { EXAMPLES } from '../src/examples.js';
import { testColor } from './test-color.js';

// todas las caras: el texto se dibuja con sus contornos
const OUTLINES = import.meta.glob('../src/fonts/outlines/*.json', { import: 'default', eager: true });
for (const [path, data] of Object.entries(OUTLINES)) registerOutlines(path.match(/([^/]+)\.json$/)[1], data);

const PROGRAMS = import.meta.glob('./corpus/**/*.js', { query: '?raw', import: 'default', eager: true });

const MARGIN = 20;

/** Lo que dice la cabecera `// espera: …` de un programa. */
export function expectations(code) {
  const out = { error: null, warnings: [], unmet: false };
  for (const m of code.matchAll(/^\/\/\s*espera:\s*(error|aviso|incumplida)\s*(?:\/(.*)\/)?\s*$/gm)) {
    if (m[1] === 'error') out.error = new RegExp(m[2]);
    else if (m[1] === 'aviso') out.warnings.push(new RegExp(m[2]));
    else out.unmet = true;
  }
  return out;
}

/** Ejecuta un programa como la aplicación: traza, escena, tiradores y cotas imprimibles. */
function execute(code) {
  let ins;
  try {
    ins = compile(code);
  } catch (e) {
    // como la aplicación: un error de sintaxis no llega a ejecutarse
    return { error: { message: e.message }, logs: [] };
  }
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code) });
  const error = userError(res.error, ins.lib);
  if (error || !res.trace) return { error, logs: res.logs };
  const scene = attachHandles(buildScene(res.trace, { lib: ins.lib.ids, margin: MARGIN }), res.hcalls);
  const run = { ...ins, code, trace: res.trace, logs: res.logs, error, scene, hcalls: res.hcalls, sketch: res.sketch };
  attachPrintDims(run, MARGIN, 1, FONTS);
  return run;
}

const svgOf = (scene) => sceneToSvg(scene, { color: testColor });

function check(name, code, snapshot) {
  const want = expectations(code);
  const run = execute(code);
  if (want.error) {
    expect(run.error?.message, 'tenía que fallar').toMatch(want.error);
    return;
  }
  expect(run.error?.message ?? null, 'error').toBeNull();
  // avisos: solo los esperados, y todos los esperados
  const warns = run.logs.filter((l) => l.level !== 'log').map((l) => l.text);
  expect(warns.filter((w) => !want.warnings.some((re) => re.test(w))), 'avisos').toEqual([]);
  for (const re of want.warnings) expect(warns.some((w) => re.test(w)), `aviso ${re}`).toBe(true);
  if (run.sketch) {
    expect(run.sketch.unstable, 'el boceto no se estabiliza').toBe(false);
    const unmet = run.sketch.constraints.filter((c) => !c.ok).map((c) => c.kind);
    if (want.unmet) expect(unmet.length, 'tenía que quedar alguna sin cumplir').toBeGreaterThan(0);
    else expect(unmet, 'restricciones sin cumplir').toEqual([]);
  }
  const svg = svgOf(run.scene);
  // determinista: otra ejecución da el mismo SVG
  expect(svgOf(execute(code).scene), 'otra ejecución da otro dibujo').toBe(svg);
  // con tamaño automático, lo dibujado cabe en el documento
  const s = run.scene;
  const c = contentBounds(s.items);
  if (s.autoSize && c) {
    const b = s.bounds;
    const e = 1e-6;
    expect(c.x >= b.x - e && c.y >= b.y - e && c.x + c.w <= b.x + b.w + e && c.y + c.h <= b.y + b.h + e, 'lo dibujado se sale del documento').toBe(true);
  }
  // el SVG y el PDF escriben las mismas órdenes
  const ops = displayList(s);
  const pdf = sceneToPdf(s, { color: testColor });
  const content = pdf.match(/stream\n([\s\S]*?)endstream/)[1];
  // (los <path> de los clipPath, que recortan las líneas por dentro o por fuera, no cuentan)
  const drawn = svg.replace(/<clipPath[\s\S]*?<\/clipPath>/g, '');
  expect((drawn.match(/<path /g) || []).length, 'trazados del SVG').toBe(ops.length);
  expect((content.match(/^[fS]$/gm) || []).length, 'rellenos y líneas del PDF').toBe(ops.length);
  return expect(svg).toMatchFileSnapshot(snapshot);
}

describe('biblioteca de tests de ejecución', () => {
  const entries = Object.entries(PROGRAMS).sort(([a], [b]) => a.localeCompare(b));
  it('tiene programas', () => {
    expect(entries.length).toBeGreaterThan(50);
  });
  for (const [path, code] of entries) {
    const name = path.slice('./corpus/'.length, -'.js'.length);
    it(name, () => check(name, code, `./corpus/__snapshots__/${name}.svg`));
  }
});

describe('biblioteca de tests de ejecución: los ejemplos', () => {
  for (const ex of EXAMPLES) {
    // Texto enseña a propósito el aviso de un texto que no cabe
    const code = (ex.id === 'texto' ? '// espera: aviso /no cabe/\n' : '') + ex.code;
    it(ex.id, () => check(ex.id, code, `./corpus/__snapshots__/ejemplos/${ex.id}.svg`));
  }
});

describe('cabecera de los programas', () => {
  it('lee los errores, avisos y restricciones incumplidas que se esperan', () => {
    const w = expectations('// espera: error /no es un punto/\n// espera: aviso /no cabe/\n// espera: aviso /otro/\n// espera: incumplida\ncircle();');
    expect(w.error.source).toBe('no es un punto');
    expect(w.warnings.map((r) => r.source)).toEqual(['no cabe', 'otro']);
    expect(w.unmet).toBe(true);
    expect(expectations('circle([0, 0], 5);')).toEqual({ error: null, warnings: [], unmet: false });
  });
});

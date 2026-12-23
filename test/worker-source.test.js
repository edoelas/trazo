import { describe, it, expect } from 'vitest';
import { compile, compileDual } from '../src/core/program.js';
import { createRuntime } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { blobWorkerSource, classic, scoped, RUNTIME_CLASSIC, BOOLEAN_CLASSIC } from '../src/worker-source.js';

/** Monta el Worker de blob como en el navegador y le pasa un mensaje. */
function runInBlobWorker(code) {
  const ins = compile(code);
  const src = blobWorkerSource(createRuntime().names, ins.code, ins.lib.code, ins.lib.nextId, compileDual(code));
  let out = null;
  // un Worker clásico: onmessage y postMessage son globales suyos
  const onmessage = new Function('postMessage', `let onmessage;\n${src}\nreturn onmessage;`)((r) => (out = r));
  onmessage({ data: { fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs, pin: [] } });
  return out;
}

describe('Worker de blob', () => {
  it('el código del núcleo pegado no tiene import ni export', () => {
    expect(RUNTIME_CLASSIC).not.toMatch(/^\s*(import|export)\s/m);
    expect(classic("import { a } from './a.js';\r\nexport function f() {}\r\n")).toBe('\nfunction f() {}\r\n');
  });

  it('se monta y ejecuta un dibujo (con figuras, texto y restricciones)', () => {
    const res = runInBlobWorker(
      'const a = point(0, 0);\nconst b = point(100, 10);\nkeepHorizontal(a, b);\nconst c = point(50, 30);\nkeepDistance(c, [a, b], 25);\nconst r = rect([10, 20], 100, 50);\nconsole.log(r.points.length);\ntext([0, 0], "hola");\nline(a, b);',
    );
    expect(res.error).toBeNull();
    expect(res.logs.map((l) => l.text)).toContain('4');
    expect(res.sketch.constraints.every((c) => c.ok)).toBe(true);
    expect(res.trace.length).toBeGreaterThan(5);
  });

  it('las derivadas exactas: el programa dual va envuelto como segunda función', () => {
    const res = runInBlobWorker('const a = point(0, 0), b = point(100, 0);\nconst m = midpoint(a, b);\nkeepDistance(m, a, 10);\nline(a, b);');
    expect(res.error).toBeNull();
    expect(res.sketch.dualRuns).toBeGreaterThan(0);
    expect(res.sketch.dualFallbacks).toBe(0);
    expect(res.sketch.constraints.every((c) => c.ok)).toBe(true);
    // sin restricciones no va
    const plain = compile('rect([0, 0], 10, 10);');
    expect(compileDual('rect([0, 0], 10, 10);')).toBeNull();
    expect(blobWorkerSource(createRuntime().names, plain.code, plain.lib.code, plain.lib.nextId, null)).not.toContain('__add(');
  });

  it('las booleanas: path-bool y boolean.js van en su propio ámbito, solo si el código las usa', () => {
    const res = runInBlobWorker('push();\ntranslate(10, 0);\nconst a = rect([0, 0], 100, 100);\npop();\nconst u = subtract(a, circle([60, 50], 20));\nconsole.log(u.pieces.length, u.pieces[0].points.length);');
    expect(res.error).toBeNull();
    expect(res.logs.map((l) => l.text)).toEqual(['1 8']);
    const without = compile('rect([0, 0], 10, 10);');
    const src = blobWorkerSource(createRuntime().names, without.code, without.lib.code, without.lib.nextId);
    expect(src).not.toContain(BOOLEAN_CLASSIC);
    expect(BOOLEAN_CLASSIC).not.toMatch(/^\s*(import|export)\s/m);
    expect(scoped('function a() { return 1; }\nfunction b() { return a(); }\nexport { a, b };', ['b'])).toBe('const { b } = (() => {\nfunction a() { return 1; }\nfunction b() { return a(); }\n\nreturn { b };\n})();');
  });
});

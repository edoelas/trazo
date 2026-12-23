import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { attachHandles } from '../src/core/handles.js';
import { applyEdits } from '../src/core/edits.js';
import { pickAt, availableConstraints, planConstraint, deleteConstraintEdits } from '../src/core/constraints.js';
import { constraintList, sketchDims, writeBackEdits } from '../src/core/sketch.js';

function exec(code, pin = []) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code), pin });
  const error = userError(res.error, ins.lib);
  const scene = res.trace ? attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls) : null;
  return { ...ins, code, trace: res.trace, error, scene, hcalls: res.hcalls, sketch: res.sketch };
}
const pick = (r, x, y) => pickAt(r, { x, y }, 6);

const BASE = `const a = point(0, 0);
const b = point(100, 12);
const c = point(10, 60);
const d = point(110, 85);
const e = point(40, 140);
const f = point(160, 150);
line(a, b);
line(c, d);
circle(e, 4);
circle(f, 4);
`;

const CASES = [
  ['horizontal', [[50, 6]]],
  ['vertical', [[50, 6]]],
  ['parallel', [[50, 6], [60, 72]]],
  ['perpendicular', [[50, 6], [60, 72]]],
  ['angle', [[50, 6], [60, 72]]],
  ['onLine', [[40, 140], [50, 6]]],
  ['distanceLine', [[40, 140], [50, 6]]],
  ['coincident', [[40, 140], [160, 150]]],
  ['alignH', [[40, 140], [160, 150]]],
  ['alignV', [[40, 140], [160, 150]]],
  ['distance', [[40, 140], [160, 150]]],
];

describe('auditoría: cada botón de restricción', () => {
  for (const [kind, pts] of CASES) {
    it(kind, () => {
      const r = exec(BASE);
      expect(r.error).toBeNull();
      const picks = pts.map(([x, y]) => pick(r, x, y));
      picks.forEach((p) => expect(p).not.toBeNull());
      expect(availableConstraints(picks, r)).toContain(kind);
      const plans = planConstraint(kind, picks, r);
      expect(plans.length).toBeGreaterThan(0);
      const code = applyEdits(r.code, plans[0].edits);
      const r2 = exec(code);
      expect(r2.error, code).toBeNull();
      const list = constraintList(r2);
      expect(list.length, code).toBe(1);
      const c = list[0];
      expect(c.ok, `${code}\n${JSON.stringify(c.residual)}`).toBe(true);
      expect(c.label).toBeTruthy();
      // el valor medido no mueve nada (distancia y ángulo)
      if (kind === 'distance' || kind === 'distanceLine' || kind === 'angle') {
        expect(c.valueEdit, code).toBeTypeOf('function');
        const dims = sketchDims(r2, list);
        expect(dims.length, code).toBeGreaterThan(0);
        // cambiar el valor
        const v2 = kind === 'angle' ? c.value + 10 : c.value * 1.3;
        const code3 = applyEdits(code, c.valueEdit(v2));
        const r3 = exec(code3);
        expect(r3.error).toBeNull();
        const c3 = constraintList(r3)[0];
        expect(c3.ok, code3).toBe(true);
        expect(c3.value).toBeCloseTo(v2, 1);
      }
      // escribir lo resuelto en el código y volver a ejecutar: sigue igual
      const wb = writeBackEdits(r2);
      const code4 = wb.length ? applyEdits(code, wb) : code;
      const r4 = exec(code4);
      expect(r4.error).toBeNull();
      expect(constraintList(r4)[0].ok).toBe(true);
      expect(writeBackEdits(r4).length, code4).toBe(0);
      // quitarla: se va su línea y lo que movía se queda donde está (se escribe
      // antes lo resuelto); sobre el código ya escrito, vuelve justo al de partida
      const del = deleteConstraintEdits(r2, list[0].raw);
      const code5 = applyEdits(code, del);
      expect(code5).not.toMatch(/keep/);
      const r5 = exec(code5);
      // (los id cambian al quitar una línea: se comparan por orden)
      expect(r5.scene.items.length).toBe(r2.scene.items.length);
      for (const [i, it] of r2.scene.items.entries()) {
        const it5 = r5.scene.items[i];
        (it.anchors || []).forEach((a, k) => {
          expect(Math.hypot(a.x - it5.anchors[k].x, a.y - it5.anchors[k].y), `${code5}`).toBeLessThan(0.01);
        });
      }
      expect(applyEdits(code4, deleteConstraintEdits(r4, constraintList(r4)[0].raw))).toBe(code4.replace(/^keep.*\n/m, ''));
    });
  }

  it('el botón en polígono y en trazo begin/lineTo', () => {
    const code = `polygon([[0, 0], [100, 10], [90, 80]]);
begin(point(200, 0));
lineTo(point(300, 20));
end();
`;
    const r = exec(code);
    const plans = planConstraint('parallel', [pick(r, 50, 5), pick(r, 250, 10)], r);
    const c2 = applyEdits(code, plans[0].edits);
    const r2 = exec(c2);
    expect(r2.error, c2).toBeNull();
    expect(constraintList(r2)[0].ok, c2).toBe(true);
  });
});

describe('auditoría: casos límite', () => {
  const ok = (r) => constraintList(r).map((c) => c.ok);
  it('arrastre con pin: el punto arrastrado se queda donde se suelta', () => {
    const code = `const a = point(0, 0);\nconst b = point(100, 0);\nkeepDistance(a, b, 100);\nline(a, b);\n`;
    const moved = code.replace('point(100, 0)', 'point(100, 60)');
    const r = exec(moved, [compile(moved).pointVars[1]]);
    const pts = r.sketch.vars;
    
    expect(ok(r)).toEqual([true]);
  });
  it('conflicto', () => {
    const r = exec(`const a = point(0, 0, { fixed: true });\nconst b = point(100, 5);\nkeepHorizontal(a, b);\nkeepVertical(a, b);\nkeepDistance(a, b, 100);\nline(a, b);\n`);
    expect(r.error).toBeNull();
    
    expect(ok(r)).toContain(false);
  });
  it('restricción repetida (redundante)', () => {
    const r = exec(`const a = point(0, 0);\nconst b = point(100, 5);\nkeepHorizontal(a, b);\nkeepHorizontal(a, b);\nline(a, b);\n`);
    
    expect(ok(r)).toEqual([true, true]);
    expect(r.sketch.total).toBe(3);
  });
  it('distancia negativa o cero', () => {
    for (const v of ['-50', '0']) {
      const r = exec(`const a = point(0, 0);\nconst b = point(100, 5);\nkeepDistance(a, b, ${v});\nline(a, b);\n`);
      
    }
  });
  it('punto dentro de una función y de un bucle', () => {
    const code = `function f() { const p = point(10, 10); const q = point(90, 20); line(p, q); }\nf();\nfor (let i = 0; i < 2; i++) { line(point(0, 100 + i * 40), point(80, 110 + i * 40)); }\n`;
    const r = exec(code);
    for (const [kind, pts] of [['horizontal', [[50, 15]]], ['distance', [[10, 10], [90, 20]]], ['horizontal', [[40, 105]]]]) {
      const picks = pts.map(([x, y]) => pick(r, x, y));
      let msg = '';
      try { const plans = planConstraint(kind, picks, r); const c2 = applyEdits(code, plans[0].edits); const r2 = exec(c2); msg = 'OK ' + (r2.error?.message || '') + ' ' + ok(r2) + '\n' + c2; } catch (e) { msg = 'ERR ' + e.message; }
      
    }
  });
  it('transformaciones distintas', () => {
    const code = `const a = point(0, 0);\nconst b = point(100, 0);\nline(a, b);\npush();\ntranslate(0, 100);\nconst c = point(0, 0);\nconst d = point(100, 20);\nline(c, d);\npop();\n`;
    const r = exec(code);
    let msg = '';
    try { planConstraint('parallel', [pick(r, 50, 0), pick(r, 50, 110)], r); msg = 'sin error'; } catch (e) { msg = e.message; }
    
    const r2 = exec(code + 'keepParallel([a, b], [c, d]);\n');
    
  });
  it('fijo no se mueve', () => {
    const r = exec(`const a = point(0, 0, { fixed: true });\nconst b = point(100, 5, { fixed: true });\nconst c = point(50, 50);\nkeepDistance(a, c, 80);\nkeepDistance(b, c, 80);\nline(a, b);\nline(b, c);\n`);
    
    expect(ok(r)).toEqual([true, true]);
  });
  it('círculo con centro literal y distancia', () => {
    const code = `circle([40, 140], 10);\ncircle([160, 150], 10);\n`;
    const r = exec(code);
    const picks = [pick(r, 40, 140), pick(r, 160, 150)];
    const plans = planConstraint('distance', picks, r);
    const c2 = applyEdits(code, plans[0].edits);
    const r2 = exec(c2);
    
    expect(ok(r2)).toEqual([true]);
  });
});

describe('auditoría: botones nuevos', () => {
  it('misma longitud', () => {
    const r = exec(BASE);
    const plans = planConstraint('equal', [pick(r, 50, 6), pick(r, 60, 72)], r);
    const code = applyEdits(BASE, plans[0].edits);
    expect(code).toContain('keepEqual([a, b], [c, d]);');
    const r2 = exec(code);
    expect(constraintList(r2)[0].ok).toBe(true);
  });
  it('sobre la circunferencia: con nombre, sin nombre y con centro literal', () => {
    for (const circ of ['const k = circle(e, 30);', 'circle(e, 30);', 'circle([40, 140], 30);']) {
      const code = `const a = point(0, 0);\nconst b = point(100, 12);\nline(a, b);\n${circ.includes('[') ? '' : 'const e = point(40, 140);\n'}${circ}\n`;
      const r = exec(code);
      const pc = pick(r, 70, 140);
      expect(pc?.type, circ).toBe('circle');
      expect(availableConstraints([pick(r, 100, 12), pc], r)).toContain('onCircle');
      const plans = planConstraint('onCircle', [pick(r, 100, 12), pc], r);
      const c2 = applyEdits(code, plans[0].edits);
      const r2 = exec(c2);
      
      expect(r2.error, c2).toBeNull();
      expect(constraintList(r2)[0].ok, c2).toBe(true);
    }
  });
  it('distancia dentro de scale(): el valor medido no mueve nada', () => {
    const code = `scale(2);\nconst a = point(0, 0);\nconst b = point(30, 40);\nline(a, b);\n`;
    const r = exec(code);
    const plans = planConstraint('distance', [pick(r, 0, 0), pick(r, 60, 80)], r);
    const c2 = applyEdits(code, plans[0].edits);
    expect(c2).toContain('keepDistance(a, b, 50)');
    expect(writeBackEdits(exec(c2)).length).toBe(0);
  });
});

describe('auditoría: ángulo entre lados que se tocan', () => {
  it('mide el ángulo interior, desde el vértice común', () => {
    const code = `const a = point(0, 0);\nconst b = point(100, 0);\nconst c = point(150, 86.6025);\npolygon([a, b, c]);\n`;
    const r = exec(code);
    // lados a-b y b-c del polígono: el interior en b es 120°
    const plans = planConstraint('angle', [pick(r, 50, 0), pick(r, 125, 43)], r);
    const c2 = applyEdits(code, plans[0].edits);
    // desde el vértice común, y el número positivo (los lados, en sentido horario)
    expect(c2).toContain('keepAngle([b, c], [b, a], 120)');
    expect(writeBackEdits(exec(c2)).length).toBe(0);
  });
});

describe('lados de un mismo polígono con vértices literales', () => {
  const code = `polygon([[0, 0], [120, 10], [130, 90], [10, 100]]);\n`;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const P = [[0, 0], [120, 10], [130, 90], [10, 100]];
  const E = [0, 1, 2, 3].map((i) => mid(P[i], P[(i + 1) % 4]));
  for (const kind of ['perpendicular', 'parallel', 'angle', 'equal']) {
    for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2]]) {
      it(`${kind} lados ${i} y ${j}`, () => {
        const r = exec(code);
        const picks = [pick(r, ...E[i]), pick(r, ...E[j])];
        const plans = planConstraint(kind, picks, r);
        const code2 = applyEdits(code, plans[0].edits);
        const r2 = exec(code2);
        expect(r2.error, code2).toBeNull();
        // el vértice compartido recibe un solo nombre
        const decls = code2.match(/const p\d+ = point\(/g) || [];
        expect(decls.length, code2).toBe(j === (i + 2) % 4 && i === 0 ? 4 : 3);
        expect(constraintList(r2).every((c) => c.ok), code2).toBe(true);
        // la restricción va después del polígono
        expect(code2.indexOf('keep'), code2).toBeGreaterThan(code2.indexOf('polygon('));
      });
    }
  }
});

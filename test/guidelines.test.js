import { describe, it, expect } from 'vitest';
import { compile, userError } from '../src/core/program.js';
import { createRuntime } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene } from '../src/core/scene.js';
import { applyEdits } from '../src/core/edits.js';
import {
  addGuideLineEdits,
  moveGuideLineEdits,
  deleteGuideLineEdits,
  deleteAllGuideLinesEdits,
  guideLineTarget,
} from '../src/core/guidelines.js';

function exec(code) {
  const ins = compile(code);
  const rt = createRuntime({ fonts: FONTS });
  const res = rt.run(ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  const error = userError(res.error, ins.lib);
  const scene = buildScene(res.trace, { lib: ins.lib.ids });
  return { ...ins, code, trace: res.trace, error, scene };
}

describe('líneas guía en el código', () => {
  it('guideX / guideY van a la escena, no se pintan ni cuentan para el tamaño', () => {
    const r = exec('guideX(100);\nguideY(50.5);\nline([0, 0], [10, 10]);');
    expect(r.error).toBeNull();
    expect(r.scene.guideLines.map((g) => [g.axis, g.v])).toEqual([
      ['x', 100],
      ['y', 50.5],
    ]);
    expect(r.scene.items.filter((i) => i.kind !== 'background')).toHaveLength(1);
    expect(r.scene.bounds).toEqual(exec('line([0, 0], [10, 10]);').scene.bounds);
  });

  it('validan su argumento', () => {
    expect(exec('guideX("a");').error).not.toBeNull();
  });

  it('crear: junto a las demás guías, si no tras size(), si no al principio', () => {
    let r = exec('size(300, 200);\nline([0, 0], [10, 10]);\n');
    expect(applyEdits(r.code, addGuideLineEdits('x', 120, r))).toBe('size(300, 200);\nguideX(120);\nline([0, 0], [10, 10]);\n');
    r = exec('size(300, 200);\nguideX(10);\nline([0, 0], [10, 10]);\nguideY(5);\n');
    expect(applyEdits(r.code, addGuideLineEdits('y', 7.25, r))).toBe('size(300, 200);\nguideX(10);\nline([0, 0], [10, 10]);\nguideY(5);\nguideY(7.25);\n');
    r = exec('const a = point(1, 2);\n');
    expect(applyEdits(r.code, addGuideLineEdits('y', 40, r))).toBe('guideY(40);\nconst a = point(1, 2);\n');
    r = exec('');
    expect(applyEdits(r.code, addGuideLineEdits('x', 3, r))).toBe('guideX(3);\n');
  });

  it('mover: cambia el literal', () => {
    const r = exec('const w = 300;\nguideX(100);\nguideY(w / 2);\n');
    const [gx, gy] = r.scene.guideLines;
    expect(applyEdits(r.code, moveGuideLineEdits(gx, 142.5, r))).toBe('const w = 300;\nguideX(142.5);\nguideY(w / 2);\n');
    expect(guideLineTarget(gx, r).ok).toBe(true);
    const t = guideLineTarget(gy, r);
    expect(t.ok).toBe(false);
    expect(t.reason).toMatch(/se calcula/);
  });

  it('guías creadas en un bucle no se mueven ni se quitan desde el visor', () => {
    const r = exec('for (let i = 0; i < 3; i++) guideX(i * 100);\n');
    expect(r.scene.guideLines).toHaveLength(3);
    expect(guideLineTarget(r.scene.guideLines[0], r).reason).toMatch(/crea 3 guías/);
    expect(() => deleteGuideLineEdits(r.scene.guideLines[0], r)).toThrow(/crea 3 guías/);
  });

  it('una guía pasada por parámetro se mueve en la llamada', () => {
    const r = exec('function marco(x) {\n  guideX(x);\n}\nmarco(80);\n');
    const [g] = r.scene.guideLines;
    expect(applyEdits(r.code, moveGuideLineEdits(g, 90, r))).toBe('function marco(x) {\n  guideX(x);\n}\nmarco(90);\n');
    expect(() => deleteGuideLineEdits(g, r)).toThrow(/dentro de una función/);
  });

  it('quitar una o todas', () => {
    const r = exec('guideX(1);\nguideY(2);\nline([0, 0], [10, 10]);\n');
    expect(applyEdits(r.code, deleteGuideLineEdits(r.scene.guideLines[1], r))).toBe('guideX(1);\nline([0, 0], [10, 10]);\n');
    const all = deleteAllGuideLinesEdits(r);
    expect(all.skipped).toBe(0);
    expect(applyEdits(r.code, all.edits)).toBe('line([0, 0], [10, 10]);\n');
  });
});

describe('líneas guía donde está el cursor', () => {
  it('con cursor, la guía se escribe ahí y no junto a size()', () => {
    const r = exec('size(300, 200);\nline([0, 0], [10, 10]);\n');
    expect(applyEdits(r.code, addGuideLineEdits('x', 120, r, 2, r.code.length))).toBe('size(300, 200);\nline([0, 0], [10, 10]);\nguideX(120);\n');
  });
});

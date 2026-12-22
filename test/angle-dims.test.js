// Cotas de ángulo: el orden de los puntos de cada lado decide en qué sector
// del cruce va la cota (de los cuatro, dos y dos miden lo mismo), el número es
// siempre el del sector que se dibuja, y arrastrar el número a otro sector
// reescribe ese orden (y, en keepAngle, el número).
import { describe, it, expect } from 'vitest';
import { angleGeometry, angleSectorAt, angleSideEdits, constraintList, sketchDims } from '../src/core/sketch.js';
import { applyEdits, EditNotPossible } from '../src/core/edits.js';
import { execute } from './session.js';

const P = (x, y) => ({ x, y });
const deg = (g) => ((g.a1 - g.a0) * 180) / Math.PI;

describe('cota de ángulo: dónde se dibuja', () => {
  // dos rectas que se cruzan en (100, 60): una diagonal hacia arriba a la
  // izquierda y una horizontal; el ángulo agudo entre ellas es de 21,8°
  const p4 = P(0, 20);
  const p5 = P(100, 60);
  const p6 = P(0, 60);
  const p7 = P(100, 60);

  it('el arco va del rayo A→B al rayo C→P, y mide lo que dice el código', () => {
    // [p5, p4] y [p6, p7]: hacia arriba a la izquierda y hacia la derecha → 158,2°
    const g = angleGeometry(p5, p4, p6, p7, 158.2);
    expect(g.c).toEqual(p5);
    expect(Math.abs(deg(g))).toBeCloseTo(158.2, 1);
    // [p7, p6] y [p5, p4]: hacia la izquierda y hacia arriba a la izquierda → 21,8°, el hueco
    const h = angleGeometry(p7, p6, p5, p4, 21.8);
    expect(Math.abs(deg(h))).toBeCloseTo(21.8, 1);
    // la bisectriz del arco cae en el hueco (a la izquierda y arriba del cruce)
    const mid = (h.a0 + h.a1) / 2;
    expect(Math.cos(mid)).toBeLessThan(0);
    expect(Math.sin(mid)).toBeLessThan(0);
  });

  it('los cuatro órdenes son los cuatro sectores (dos y dos miden lo mismo)', () => {
    const o = P(0, 0);
    const a = P(100, 0);
    const b = P(50, 86.6); // a 60° de a, hacia abajo (la y crece hacia abajo)
    const mids = [];
    const values = [];
    for (const [A, B] of [[o, a], [a, o]]) {
      for (const [C, D] of [[o, b], [b, o]]) {
        const g = angleGeometry(A, B, C, D, 0);
        values.push(Math.round(Math.abs(deg(g))));
        mids.push(Math.round((((g.a0 + g.a1) / 2) * 180) / Math.PI));
      }
    }
    expect(values).toEqual([60, 120, 120, 60]);
    // cuatro bisectrices distintas: cuatro sitios
    expect(new Set(mids.map((m) => ((m % 360) + 360) % 360)).size).toBe(4);
  });

  it('el rayo que no pasa por su lado, y el lado que no llega al cruce, se ven a trazos', () => {
    // [p6, p7] hacia la derecha: el lado está a la izquierda del cruce
    const g = angleGeometry(p5, p4, p6, p7, 158.2);
    expect(g.ext.some((e) => e.a === g.c && e.b.x > p5.x)).toBe(true);
    // un lado que acaba antes del cruce se prolonga hasta él
    const h = angleGeometry(P(0, 0), P(40, 0), P(100, -50), P(100, -10), 90);
    expect(h.c).toEqual(P(100, 0));
    expect(h.ext.some((e) => e.b.x === 40 && e.b.y === 0)).toBe(true);
    expect(h.ext.some((e) => e.b.x === 100 && e.b.y === -10)).toBe(true);
  });

  it('el sector bajo el puntero: el sentido de cada rayo que lo encierra', () => {
    const g = angleGeometry(P(0, 0), P(100, 0), P(0, 0), P(0, 100), 90);
    expect(angleSectorAt(g.sector, P(10, 10))).toEqual({ su: 1, sv: 1 });
    expect(angleSectorAt(g.sector, P(-10, 10))).toEqual({ su: -1, sv: 1 });
    expect(angleSectorAt(g.sector, P(-10, -10))).toEqual({ su: -1, sv: -1 });
    expect(angleSectorAt(g.sector, P(10, -10))).toEqual({ su: 1, sv: -1 });
    // casi paralelas: no hay cruce ni sectores
    expect(angleGeometry(P(0, 0), P(100, 0), P(0, 10), P(100, 10.1), 0).sector).toBeNull();
    expect(angleSectorAt(null, P(0, 0))).toBeNull();
  });
});

describe('cota de ángulo: cambiarla de sector reescribe el código', () => {
  const angleOf = (run) => constraintList(run).find((c) => c.kind === 'angle');
  const move = (code, su, sv) => {
    const run = execute(code);
    return applyEdits(code, angleSideEdits(run, angleOf(run), su, sv));
  };
  // el dibujo que dio pie a esto: la cota salía sobre la pieza (158,2°) y no en el hueco (21,8°)
  const PIEZA = `const p1 = point(0, 0, { fixed: true });
const p4 = point(0, 20, { fixed: true });
const p5 = point(100, 60, { fixed: true });
const p6 = point(0, 60, { fixed: true });
polygon([p1, [220, 0], [220, 60], p5, p4]);
line(p6, p5);
measureAngle([p5, p4], [p6, p5], { print: true });
`;

  it('measureAngle: se invierte el lado que toca y el número sale positivo', () => {
    const run = execute(PIEZA);
    expect(angleOf(run).value).toBeCloseTo(158.2, 1);
    // al hueco: el segundo lado, al revés
    const code = move(PIEZA, 1, -1);
    expect(code).toContain('measureAngle([p5, p6], [p5, p4], { print: true });');
    const after = execute(code);
    expect(angleOf(after).value).toBeCloseTo(21.8, 1);
    expect(after.sketch.constraints.every((c) => c.ok)).toBe(true);
  });

  it('keepAngle: el número pasa a ser el del sector nuevo, y nada se mueve', () => {
    const code = 'const o = point(0, 0, { fixed: true });\nconst a = point(100, 0, { fixed: true });\nconst b = point(50, 86.6);\nkeepAngle([o, a], [o, b], 60);\nkeepDistance(o, b, 100);\nline(o, a);\nline(o, b);\n';
    const before = execute(code);
    const b0 = before.sketch.vars.find((v) => before.calls.get(v.id).__name === 'b');
    // el sector de al lado: 120°
    const c1 = move(code, -1, 1);
    expect(c1).toMatch(/keepAngle\(\[a, o\], \[o, b\], 120\)|keepAngle\(\[o, b\], \[a, o\], 120\)/);
    // el opuesto: el mismo número, con los lados en el otro orden
    const c2 = move(code, -1, -1);
    expect(c2).toMatch(/, 60\);/);
    for (const c of [c1, c2]) {
      const r = execute(c);
      expect(r.error).toBeNull();
      expect(r.sketch.constraints.every((k) => k.ok)).toBe(true);
      const b = r.sketch.vars.find((v) => r.calls.get(v.id).__name === 'b');
      expect(Math.hypot(b.x - b0.x, b.y - b0.y)).toBeLessThan(1e-3);
    }
  });

  it('en su sector no cambia nada; un lado que no es [a, b] no se puede invertir', () => {
    const run = execute(PIEZA);
    expect(angleSideEdits(run, angleOf(run), 1, 1)).toEqual([]);
    const code = 'const r = rect([0, 0], 100, 50);\nconst a = point(150, 0, { fixed: true });\nconst b = point(200, 50, { fixed: true });\nmeasureAngle(r.sides[0], [a, b]);\n';
    const r2 = execute(code);
    expect(() => angleSideEdits(r2, angleOf(r2), -1, 1)).toThrow(EditNotPossible);
    expect(() => angleSideEdits(r2, angleOf(r2), -1, 1)).toThrow('[a, b]');
    // el otro lado sí
    expect(applyEdits(code, angleSideEdits(r2, angleOf(r2), 1, -1))).toContain('[b, a]');
  });

  it('la cota del visor lleva cómo cambiarla de sector', () => {
    const run = execute(PIEZA);
    const dm = sketchDims(run).find((d) => d.kind === 'angle');
    expect(dm.sector).toBeTruthy();
    expect(applyEdits(PIEZA, dm.sideEdits(1, -1))).toContain('[p5, p6], [p5, p4]');
  });
});

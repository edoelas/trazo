import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import { freePointKey, freePointCall, figurePointKey, constraintKey } from '../src/core/solver.js';
import { refKeys } from '../src/core/kinds.js';
import FONTS from '../src/fonts/metrics.json';
import { execute } from './session.js';
import { constraintList, solvedLiterals, writeBackEdits } from '../src/core/sketch.js';
import { applyEdits } from '../src/core/edits.js';

function exec(code, pin = []) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code), pin });
  return { ...res, error: userError(res.error, ins.lib), ins };
}
/** Posición final del punto creado en la línea `line` (1 = primera). */
function at(r, line) {
  const v = r.sketch ? r.sketch.vars.find((v) => r.ins.calls.get(v.id).loc.start.line === line) : null;
  return v ? { x: v.x, y: v.y } : null;
}
const near = (a, b, tol = 1e-3) => Math.abs(a - b) < tol;

describe('motor de restricciones', () => {
  it('los puntos de una restricción: punto, los dos de un lado y el centro, en orden', () => {
    const refs = [{ type: 'p', key: 'a' }, { type: 'l', a: 'b', b: 'c' }, { type: 'c', c: 'd', r: 5 }];
    expect(refKeys({ refs })).toEqual(['a', 'b', 'c', 'd']);
  });
  it('las claves de puntos y restricciones salen de un solo sitio', () => {
    expect(freePointCall(freePointKey(12, 3))).toBe('12');
    const r = exec('const a = point(10, 10);\nconst b = point(50, 12);\nkeepHorizontal(a, b);\nconst q = rect([0, 40], 30, 20);\nkeepVertical(a, q.points[3]);');
    expect(r.error).toBeNull();
    const ids = r.sketch.vars.map((v) => v.key);
    expect(ids).toEqual(r.sketch.vars.map((v) => freePointKey(v.id, 0)));
    const g = r.sketch.consts[0];
    expect(g.key).toBe(figurePointKey(g.op, 3));
    expect(constraintKey({ id: 7, n: 0 })).toBe('7:0');
  });
  it('sin restricciones: una sola pasada y nada cambia', () => {
    const r = exec('const a = point(10, 20);\ncircle(a, 5);');
    expect(r.error).toBeNull();
    expect(r.sketch).toBeNull();
  });

  it('distancia: el punto libre se mueve, el fijo no', () => {
    const r = exec('const a = point(0, 0, { fixed: true });\nconst b = point(50, 0);\nkeepDistance(a, b, 120);');
    expect(r.error).toBeNull();
    expect(at(r, 1)).toEqual({ x: 0, y: 0 });
    expect(near(Math.hypot(at(r, 2).x, at(r, 2).y), 120)).toBe(true);
    expect(near(at(r, 2).y, 0)).toBe(true); // se mueve lo mínimo: en la misma dirección
    expect(r.sketch.constraints[0].ok).toBe(true);
  });

  it('el dibujo usa las posiciones resueltas, aunque la restricción esté después', () => {
    const r = exec('const a = point(0, 0, { fixed: true });\nconst b = point(40, 0);\nfor (let i = 0; i < distance(a, b) / 20; i++) circle(point(i * 20, 50), 3);\nkeepDistance(a, b, 100);');
    expect(r.error).toBeNull();
    const circles = r.trace.filter((e) => e.op === 'begin').length;
    expect(circles).toBe(5);
  });

  it('un triángulo con tres lados (imposible reescribiendo puntos)', () => {
    const r = exec('const a = point(0, 0, { fixed: true });\nconst b = point(90, 0);\nconst c = point(40, 60);\nkeepHorizontal(a, b);\nkeepDistance(a, b, 100);\nkeepDistance(b, c, 80);\nkeepDistance(c, a, 60);');
    expect(r.error).toBeNull();
    const [A, B, C] = [at(r, 1), at(r, 2), at(r, 3)];
    expect(near(Math.hypot(B.x - A.x, B.y - A.y), 100)).toBe(true);
    expect(near(Math.hypot(C.x - B.x, C.y - B.y), 80)).toBe(true);
    expect(near(Math.hypot(A.x - C.x, A.y - C.y), 60)).toBe(true);
    expect(near(B.y, 0)).toBe(true);
    // todo definido: a fijo, b en la horizontal a 100, c con dos distancias
    expect(r.sketch.vars.map((v) => v.dof)).toEqual([0, 0, 0]);
    expect(r.sketch.total).toBe(0);
  });

  it('ángulo, paralela, perpendicular, sobre la recta y misma longitud', () => {
    const r = exec(`const a = point(0, 0, { fixed: true });
const b = point(100, 0, { fixed: true });
const c = point(0, 50);
const d = point(80, 70);
const e = point(30, 40);
keepAngle([a, b], [c, d], 30);
keepEqual([a, b], [c, d]);
keepOnLine(e, [c, d]);
const f = point(10, 100);
const g = point(20, 160);
keepPerpendicular([a, b], [f, g]);`);
    expect(r.error).toBeNull();
    const C = at(r, 3), D = at(r, 4), E = at(r, 5), F = at(r, 9), G = at(r, 10);
    expect(near((Math.atan2(D.y - C.y, D.x - C.x) * 180) / Math.PI, 30)).toBe(true);
    expect(near(Math.hypot(D.x - C.x, D.y - C.y), 100)).toBe(true);
    expect(near((D.x - C.x) * (E.y - C.y) - (D.y - C.y) * (E.x - C.x), 0, 1e-2)).toBe(true);
    expect(near(F.x, G.x)).toBe(true);
  });

  it('distancia a un lado y entre centros de circunferencias', () => {
    const r = exec('const a = point(0, 0, { fixed: true });\nconst b = point(100, 0, { fixed: true });\nconst p = point(50, 30);\nkeepDistance(p, line(a, b), 70);\nconst c1 = circle(point(0, 200, { fixed: true }), 10);\nconst c2 = circle(point(50, 200), 10);\nkeepDistance(c1, c2, 150);');
    expect(r.error).toBeNull();
    expect(near(at(r, 3).y, 70)).toBe(true);
    expect(near(at(r, 6).x, 150)).toBe(true);
  });

  it('restricciones en conflicto: se marcan', () => {
    const r = exec('const a = point(0, 0, { fixed: true });\nconst b = point(50, 0);\nkeepDistance(a, b, 100);\nkeepDistance(a, b, 40);');
    expect(r.error).toBeNull();
    expect(r.sketch.constraints.some((c) => !c.ok)).toBe(true);
  });

  it('grados de libertad: sobre una circunferencia queda uno', () => {
    const r = exec('const a = point(0, 0, { fixed: true });\nconst b = point(50, 0);\nkeepDistance(a, b, 100);\nconst c = point(300, 300);');
    expect(r.sketch.vars.map((v) => v.dof)).toEqual([0, 1, 2]);
    expect(r.sketch.total).toBe(3);
  });

  it('un punto calculado en una función se mueve con su punto; si no se puede, no para el dibujo', () => {
    // un point() con cuentas dentro de una función: las derivadas dicen que sale de a
    const ok = execute('function f(q) { return point(q.x + 5, 0); }\nconst a = point(0, 0);\nconst m = f(a);\nconst q = point(100, 0, { fixed: true });\nkeepDistance(m, q, 50);');
    expect(constraintList(ok)[0]).toMatchObject({ ok: true, blocked: false });
    expect(ok.sketch.vars.find((v) => v.x0 === 0).x).toBeCloseTo(45, 4);
    // a 3 de a es imposible (m está siempre a 5 o más): no se cumple, y lo demás sigue
    const r = execute('function f(q) { return point(q.x + 5, 0); }\nconst a = point(0, 0);\nconst m = f(a);\nkeepDistance(a, m, 3);\nconst b = point(50, 50);\nkeepHorizontal(a, b);');
    expect(r.error).toBeNull();
    const [d, h] = constraintList(r);
    expect(d).toMatchObject({ ok: false, blocked: false });
    expect(h.ok).toBe(true); // las demás siguen funcionando
    const [va, vb] = [r.sketch.vars.find((v) => v.x0 === 0 && v.y0 === 0), r.sketch.vars.find((v) => v.x0 === 50)];
    expect(va.y).toBeCloseTo(vb.y); // a y b, a la misma altura
    // una cota de referencia sí lo puede medir
    const m2 = execute('const a = point(0, 0);\nconst m = midpoint(a, point(10, 0));\nmeasureDistance(a, m);');
    expect(constraintList(m2)[0]).toMatchObject({ ok: true, blocked: false, value: 5 });
    const r2 = execute('const a = point(0, 0);\nkeepDistance(a, [10, 0], 5);');
    expect(r2.error.message).toMatch(/dale nombre/);
  });

  it('un punto que calcula la biblioteca se mueve con los puntos y números de los que sale', () => {
    // midpoint: el motor mueve a y b
    const m = execute('const a = point(0, 0);\nconst b = point(100, 0);\nconst m = midpoint(a, b);\nconst q = point(50, 100, { fixed: true });\nkeepDistance(m, q, 50);');
    expect(constraintList(m)[0]).toMatchObject({ ok: true, blocked: false });
    // si a es fijo, solo b
    const f = execute('const a = point(0, 0, { fixed: true });\nconst b = point(100, 0);\nconst m = midpoint(a, b);\nconst q = point(50, 100, { fixed: true });\nkeepDistance(m, q, 50);');
    expect(constraintList(f)[0].ok).toBe(true);
    expect(f.sketch.vars.find((v) => v.x0 === 100)).toMatchObject({ x: expect.closeTo(100, 1), y: expect.closeTo(100, 1) });
    // el cruce de un lado y una circunferencia: mueve el centro
    const k = execute('const c = point(100, 30);\nconst r1 = rect([0, 0], 100, 60);\nconst k1 = circle(c, 40);\nconst x = intersectionPoint(r1.sides[0], k1);\nconst q = point(50, 0, { fixed: true });\nkeepCoincident(x, q);');
    expect(constraintList(k)[0]).toMatchObject({ ok: true, blocked: false });
    // el cruce de dos lados: el ancho escrito del primer rect
    const w = execute('const r1 = rect([0, 0], 100, 60);\nconst r2 = rect([50, 30], 100, 60);\nconst x = intersectionPoint(r1.sides[1], r2.sides[0]);\nconst q = point(120, 30, { fixed: true });\nkeepCoincident(x, q);');
    expect(constraintList(w)[0].ok).toBe(true);
    expect(w.sketch.numbers?.length).toBeGreaterThan(0);
  });

  it('un punto que ya no existe (null) deja la restricción rota, no para el dibujo', () => {
    const r = execute('const r1 = rect([0, 0], 100, 60);\nconst r2 = rect([300, 30], 100, 60);\nconst x = intersectionPoint(r1.sides[1], r2.sides[0]);\nconst q = point(200, 200);\nkeepDistance(x, q, 50);\nconst b = point(10, 10);\nkeepHorizontal(q, b);\nmeasureDistance(x, q);\nkeepHorizontal([x, q]);');
    expect(r.error).toBeNull();
    const [d, h, m, l] = constraintList(r);
    expect(d).toMatchObject({ ok: false, blocked: true, missing: true, fix: null });
    expect(d.reason).toMatch(/^a es null: el punto ya no existe/);
    expect(h.ok).toBe(true); // las demás siguen
    expect(m).toMatchObject({ ok: false, blocked: true, missing: true }); // tampoco se puede medir
    expect(l).toMatchObject({ ok: false, missing: true });
    expect(l.reason).toMatch(/^el lado\[0\] es null/);
    // otros null siguen siendo un error de quien escribe el código
    expect(execute('keepCoincident(point(0, 0), point(1, 1));\nkeepConcentric(null, null);').error.message).toMatch(/debe ser una circunferencia/);
  });

  it('un point() que sale de otro punto se mueve con él; si no depende de nada libre, «Escribir los números» lo deja libre', () => {
    const free = execute('const p0 = point(0, 0);\nconst p1 = point(50, 50);\nconst p2 = point(p0.x, 110);\nkeepDistance(p1, p2, 100);');
    expect(constraintList(free)[0]).toMatchObject({ ok: true, blocked: false });
    // con p0 y p1 fijos, p2 cuenta como fijo y no se puede cumplir
    const code = 'const p0 = point(0, 0, { fixed: true });\nconst p1 = point(50, 50, { fixed: true });\nconst p2 = point(p0.x, 110);\nkeepDistance(p1, p2, 100);';
    const r = execute(code);
    expect(r.error).toBeNull();
    const [c] = constraintList(r);
    expect(c).toMatchObject({ ok: false, blocked: false });
    expect(c.reason).toBe('p2 (línea 3) se calcula y no depende de ningún punto libre ni medida que el motor pueda mover: cuenta como fijo. «Escribir los números» pone point(0, 110) y pasa a ser un punto libre');
    const fixed = applyEdits(code, c.fix.edits());
    expect(fixed).toContain('const p2 = point(0, 110);');
    const r2 = execute(fixed);
    expect(constraintList(r2)[0].ok).toBe(true);
    // solo cambia la coordenada que se calcula
    const k = 'const p0 = point(5, 0, { fixed: true });\nconst p1 = point(0, 0, { fixed: true });\nconst p2 = point(p0.x, 110);\nkeepDistance(p1, p2, 100);';
    expect(applyEdits(k, constraintList(execute(k))[0].fix.edits())).toContain('const p2 = point(5, 110);');
  });

  it('al arrastrar, el punto que se mueve se queda donde se suelta', () => {
    const code = 'const a = point(0, 0);\nconst b = point(130, 0);\nkeepDistance(a, b, 100);';
    const free = exec(code);
    expect(near(at(free, 2).x - at(free, 1).x, 100)).toBe(true);
    const ins = compile(code);
    const bId = ins.pointVars[1];
    const pinned = exec(code, [`${bId}:0`]);
    expect(near(at(pinned, 2).x, 130, 1)).toBe(true); // b casi no se mueve: se adapta a
    expect(near(at(pinned, 1).x, 30, 1)).toBe(true);
  });
});

describe('ejemplo «Restricciones»', () => {
  it('se resuelve sin errores y con los grados de libertad esperados', async () => {
    const { EXAMPLES } = await import('../src/examples.js');
    const ex = EXAMPLES.find((e) => e.id === 'restricciones');
    const r = exec(ex.code);
    expect(r.error).toBeNull();
    expect(r.sketch.unstable).toBeFalsy();
    for (const c of r.sketch.constraints) expect(c.ok).toBe(true);
    // chimenea (1), manivela (1), punto en la rueda (1) y el radio de la rueda (1)
    expect(r.sketch.total).toBe(4);
  });
});

describe('el radio de circle es una incógnita (fase 2)', () => {
  const num = (r, v) => r.sketch.numbers.find((n) => n.x0 === v);
  const C = 'const c = point(100, 100, { fixed: true });\n';

  it('keepOnCircle con el centro y el punto fijos: cambia el radio escrito', () => {
    const r = exec(C + 'const p = point(160, 180, { fixed: true });\nconst k = circle(c, 30);\nkeepOnCircle(p, k);');
    expect(r.error).toBeNull();
    expect(r.sketch.constraints[0].ok).toBe(true);
    expect(num(r, 30).x).toBeCloseTo(100, 4); // |p − c| = 100
    expect(r.sketch.radii).toHaveLength(1);
  });

  it('tangente a una recta fija: el radio pasa a ser la distancia del centro a la recta', () => {
    const r = exec(C + 'const a = point(0, 160, { fixed: true });\nconst b = point(300, 160, { fixed: true });\nline(a, b);\nkeepTangent([a, b], circle(c, 20));');
    expect(r.sketch.constraints[0].ok).toBe(true);
    expect(num(r, 20).x).toBeCloseTo(60, 4);
  });

  it('dos circunferencias de centro fijo, tangentes por fuera: cambian sus radios', () => {
    const r = exec(C + 'const d = point(200, 100, { fixed: true });\nconst k1 = circle(c, 30);\nconst k2 = circle(d, 40);\nkeepTangent(k1, k2);');
    expect(r.sketch.constraints[0].ok).toBe(true);
    expect(num(r, 30).x + num(r, 40).x).toBeCloseTo(100, 4);
  });

  it('prefiere mover puntos: con el centro libre, el radio no cambia', () => {
    const r = exec('const c = point(100, 100);\nconst p = point(160, 180, { fixed: true });\nkeepOnCircle(p, circle(c, 30));');
    expect(r.sketch.constraints[0].ok).toBe(true);
    expect(num(r, 30).x).toBe(30);
  });

  it('se sigue por los parámetros de una función propia; un radio calculado no se mueve', () => {
    const f = 'function rueda(m, radio) {\n  return circle(m, radio);\n}\n';
    const r = exec(C + f + 'const p = point(160, 180, { fixed: true });\nkeepOnCircle(p, rueda(c, 30));');
    expect(num(r, 30).x).toBeCloseTo(100, 4);
    const calc = exec(C + 'const p = point(160, 180, { fixed: true });\nconst s = 15;\nkeepOnCircle(p, circle(c, s * 2));');
    // s también es otra cosa (una cuenta): el radio está, pero no depende de nada
    expect(calc.sketch.radii.every((g) => !g.depends)).toBe(true);
    expect(calc.sketch.constraints[0].ok).toBe(false);
  });
});

describe('constantes y puntos constantes en el motor (A2, B2)', () => {
  const fixAll = (code) => applyEdits(code, writeBackEdits(execute(code)));
  it('una const con un número que solo es medida: se reescribe en su declaración', () => {
    const code = 'const p1 = point(40, 40);\nconst d = 32;\nconst r1 = rect(p1, d, 100);\nkeepDistance(p1, r1.points[1], 100);\n';
    const r = execute(code);
    expect(constraintList(r)[0]).toMatchObject({ ok: true, blocked: false });
    expect(fixAll(code)).toContain('const d = 100;');
    expect(fixAll(code)).toContain('rect(p1, d, 100)');
  });

  it('si la usan varias figuras cambian todas, con la nota de cuántas', () => {
    const code = 'const p1 = point(40, 40);\nconst d = 32;\nconst r1 = rect(p1, d, 100);\nrect([200, 40], d, 20);\nkeepDistance(p1, r1.points[1], 100);\n';
    const [m] = solvedLiterals(execute(code));
    expect(m).toMatchObject({ text: '100', was: 32, shared: 2 });
  });

  it('no cuenta si se usa para otra cosa, si es let o si el nombre se repite', () => {
    const loop = 'const p1 = point(40, 40);\nconst d = 32;\nconst r1 = rect(p1, d, 100);\nfor (let i = 0; i < d; i += 10) circle([i, 0], 2);\nkeepDistance(p1, r1.points[1], 100);\n';
    const [c] = constraintList(execute(loop));
    expect(c.ok).toBe(false);
    expect(c.reason).toMatch(/es la constante d, que también se usa para otra cosa/);
    expect(applyEdits(loop, c.fix.edits())).toContain('rect(p1, 32, 100)');
    const asLet = 'const p1 = point(40, 40);\nlet d = 32;\nconst r1 = rect(p1, d, 100);\nkeepDistance(p1, r1.points[1], 100);\n';
    expect(constraintList(execute(asLet))[0].ok).toBe(false);
    const shadow = 'const p1 = point(40, 40);\nconst d = 32;\nconst r1 = rect(p1, d, 100);\nfunction f(d) { return d; }\nkeepDistance(p1, r1.points[1], 100);\n';
    expect(constraintList(execute(shadow))[0].ok).toBe(false);
    const computed = 'const p1 = point(40, 40);\nconst d = 2 * 16;\nconst r1 = rect(p1, d, 100);\nkeepDistance(p1, r1.points[1], 100);\n';
    expect(constraintList(execute(computed))[0].ok).toBe(false);
    // una variable con una cuenta no es «una constante que se usa para otra cosa»
    expect(constraintList(execute(computed))[0].reason).toMatch(/«ancho» de rect\(\) \(línea 3\) se calcula/);
    expect(constraintList(execute(asLet))[0].reason).toMatch(/se calcula/);
  });

  it('un point() con números, constantes y cuentas entra como fijo y mueve lo demás', () => {
    for (const p2 of ['point(0, 110 + 0)', 'point(0, h)', 'point(0, h * 2 - 110)']) {
      const code = `const h = 110;\nconst p1 = point(0, 0);\nconst p2 = ${p2};\nkeepDistance(p1, p2, 100);\n`;
      const r = execute(code);
      expect(constraintList(r)[0], p2).toMatchObject({ ok: true, blocked: false });
      const out = fixAll(code);
      expect(out).toContain('const p1 = point(0, 10);');
      expect(out).toContain(`const p2 = ${p2};`);
    }
  });

  it('una constante usada en un punto no es incógnita: el punto queda fijo', () => {
    const code = 'const d = 50;\nconst p = point(d, 0);\nconst q = point(0, 0);\nconst r = rect(q, d, 20);\nkeepDistance(p, q, 80);\n';
    const r = execute(code);
    expect(constraintList(r)[0].ok).toBe(true);
    const out = fixAll(code);
    expect(out).toContain('const d = 50;');
    expect(out).toContain('const q = point(-30, 0);');
  });
});

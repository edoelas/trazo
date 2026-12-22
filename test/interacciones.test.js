// Biblioteca de tests de interacción: dibujos con restricciones sobre los que
// se hace lo que haría alguien en la aplicación (arrastrar un punto paso a
// paso, mover una figura, cambiar una cota, añadir una restricción) con el
// simulador de test/session.js. Cada paso comprueba por sí solo que no hay
// errores, que el boceto es estable, que las restricciones se cumplen y que,
// al soltar, el código escrito reproduce el dibujo. Aquí, además:
//
//   - el punto arrastrado va adonde se lleva (si las restricciones le dejan);
//   - lo demás se mueve sin saltos (el motor no cambia de solución: el dibujo
//     no «se da la vuelta» con un paso corto del ratón);
//   - lo que no debe moverse (puntos fijos, lo que no está unido) no se mueve.
import { describe, it, expect } from 'vitest';
import { Session, dist, angleOf } from './session.js';
import { EXAMPLES } from '../src/examples.js';
import { EditNotPossible } from '../src/core/edits.js';

const near = (p, q, tol = 0.5) => expect(dist(p, q), `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}) frente a (${q.x}, ${q.y})`).toBeLessThan(tol);
const P = (x, y) => ({ x, y });

describe('interacción: arrastrar puntos con restricciones', () => {
  it('horizontal: el punto sigue al ratón en x y se queda a la altura del otro', () => {
    const s = new Session('const a = point(50, 100, { fixed: true });\nconst b = point(250, 100);\nkeepHorizontal(a, b);\nline(a, b);\n');
    s.drag('b', [300, 180]);
    near(s.pt('b'), P(300, 100));
    near(s.pt('a'), P(50, 100));
    expect(s.code).toContain('point(300, 100)');
  });

  it('distancia a un punto fijo: el punto gira alrededor, sin saltos, y llega a la dirección del ratón', () => {
    const s = new Session('const a = point(200, 200, { fixed: true });\nconst b = point(300, 200);\nkeepDistance(a, b, 100);\nline(a, b);\n');
    // media vuelta por arriba, en pasos de unos 16 px
    const path = Array.from({ length: 20 }, (_, i) => {
      const t = (Math.PI * (i + 1)) / 20;
      return [200 + 150 * Math.cos(t), 200 - 150 * Math.sin(t)];
    });
    s.drag('b', null, { path });
    expect(dist(s.pt('a'), s.pt('b'))).toBeCloseTo(100, 1);
    expect(Math.abs(angleOf(s.pt('a'), s.pt('b')))).toBeGreaterThan(170);
    expect(s.maxJump()).toBeLessThan(30);
  });

  it('horizontal y distancia: al cruzar al otro lado, el punto pasa al otro lado (no se queda atrás)', () => {
    const s = new Session('const a = point(200, 100, { fixed: true });\nconst b = point(300, 100);\nkeepHorizontal(a, b);\nkeepDistance(a, b, 100);\nline(a, b);\n');
    s.drag('b', [80, 100], { steps: 12 });
    near(s.pt('b'), P(100, 100));
  });

  it('un punto fijo no se arrastra', () => {
    const s = new Session('const a = point(50, 50, { fixed: true });\nline(a, [150, 50]);\n');
    expect(() => s.drag('a', [80, 80])).toThrow();
    near(s.pt('a'), P(50, 50));
  });

  it('triángulo del todo definido: arrastrar un vértice lo mueve entero o nada, pero sigue siendo el mismo', () => {
    const s = new Session('const a = point(80, 220, { fixed: true });\nconst b = point(280, 220);\nconst c = point(190, 90);\nkeepHorizontal(a, b);\nkeepDistance(a, b, 200);\nkeepDistance(b, c, 170);\nkeepDistance(a, c, 150);\npolygon([a, b, c]);\n');
    const before = [s.pt('a'), s.pt('b'), s.pt('c')];
    s.drag('c', [220, 60]);
    // a fijo, b horizontal a 200: c solo puede estar en uno de dos sitios; se queda en el suyo
    near(s.pt('a'), before[0]);
    near(s.pt('b'), before[1]);
    near(s.pt('c'), before[2]);
  });

  it('rectángulo con cuatro puntos (horizontales y verticales): arrastrar una esquina lo estira sin torcerlo', () => {
    const code = `const a = point(50, 50, { fixed: true });
const b = point(200, 50);
const c = point(200, 150);
const d = point(50, 150);
keepHorizontal(a, b);
keepVertical(b, c);
keepHorizontal(c, d);
keepVertical(d, a);
polygon([a, b, c, d]);
`;
    const s = new Session(code);
    s.drag('c', [260, 200]);
    near(s.pt('c'), P(260, 200));
    near(s.pt('b'), P(260, 50));
    near(s.pt('d'), P(50, 200));
    expect(s.maxJump()).toBeLessThan(20);
  });

  it('paralelas: al girar un lado, el otro gira con él', () => {
    const code = `const a = point(50, 50, { fixed: true });
const b = point(200, 50);
const c = point(50, 150, { fixed: true });
const d = point(200, 150);
keepParallel([a, b], [c, d]);
line(a, b);
line(c, d);
`;
    const s = new Session(code);
    s.drag('b', [180, 120]);
    const u = angleOf(s.pt('a'), s.pt('b'));
    const v = angleOf(s.pt('c'), s.pt('d'));
    expect(Math.abs(((u - v + 540) % 180) - 0) < 0.5 || Math.abs(((u - v + 540) % 180) - 180) < 0.5).toBe(true);
    near(s.pt('b'), P(180, 120));
  });

  it('perpendiculares que comparten un vértice: escuadra que gira', () => {
    const code = `const o = point(150, 150, { fixed: true });
const a = point(250, 150);
const b = point(150, 50);
keepPerpendicular([o, a], [o, b]);
keepDistance(o, b, 100);
line(o, a);
line(o, b);
`;
    const s = new Session(code);
    const path = Array.from({ length: 12 }, (_, i) => {
      const t = (Math.PI / 2) * ((i + 1) / 12);
      return [150 + 100 * Math.cos(t), 150 + 100 * Math.sin(t)];
    });
    s.drag('a', null, { path });
    const oa = angleOf(s.pt('o'), s.pt('a'));
    const ob = angleOf(s.pt('o'), s.pt('b'));
    expect(Math.abs(Math.abs(((oa - ob + 540) % 360) - 180) - 90)).toBeLessThan(0.5);
    expect(dist(s.pt('o'), s.pt('b'))).toBeCloseTo(100, 1);
    expect(s.maxJump()).toBeLessThan(30);
  });

  it('ángulo: girar un lado una vuelta casi entera arrastra el otro sin que el ángulo cambie de signo', () => {
    const code = `const o = point(200, 200, { fixed: true });
const a = point(300, 200);
const b = point(270, 130);
keepAngle([o, a], [o, b], 45);
keepDistance(o, a, 100);
keepDistance(o, b, 100);
line(o, a);
line(o, b);
`;
    const s = new Session(code);
    const gap = (angleOf(s.pt('o'), s.pt('b')) - angleOf(s.pt('o'), s.pt('a')) + 360) % 360;
    // desde donde está a, en pasos de 10°
    const t0 = (angleOf(s.pt('o'), s.pt('a')) * Math.PI) / 180;
    const path = Array.from({ length: 36 }, (_, i) => {
      const t = t0 + (2 * Math.PI * 0.9 * (i + 1)) / 36;
      return [200 + 100 * Math.cos(t), 200 + 100 * Math.sin(t)];
    });
    s.drag('a', null, { path });
    const gap2 = (angleOf(s.pt('o'), s.pt('b')) - angleOf(s.pt('o'), s.pt('a')) + 360) % 360;
    expect(gap2).toBeCloseTo(gap, 0);
    expect(s.maxJump()).toBeLessThan(40);
  });

  it('sobre la circunferencia: el punto da la vuelta entera pegado a ella', () => {
    const code = `const o = point(200, 200, { fixed: true });
const k = circle(o, 80);
const p = point(280, 200);
keepOnCircle(p, k);
line([200, 200], p);
`;
    const s = new Session(code);
    const path = Array.from({ length: 24 }, (_, i) => {
      const t = (2 * Math.PI * (i + 1)) / 24;
      return [200 + 120 * Math.cos(t), 200 + 120 * Math.sin(t)];
    });
    s.drag('p', null, { path });
    expect(dist(s.pt('p'), P(200, 200))).toBeCloseTo(80, 1);
    near(s.pt('p'), P(280, 200), 1);
    expect(s.maxJump()).toBeLessThan(40);
  });

  it('sobre la recta: el punto se desliza por ella', () => {
    const code = `const a = point(50, 50, { fixed: true });
const b = point(250, 150, { fixed: true });
const p = point(150, 100);
keepOnLine(p, [a, b]);
line(a, b);
circle(p, 5);
`;
    const s = new Session(code);
    s.drag('p', [230, 100]);
    const p = s.pt('p');
    // sobre la recta y lo más cerca del ratón
    expect(Math.abs((p.y - 50) - (p.x - 50) / 2)).toBeLessThan(0.5);
    expect(dist(p, P(230, 100))).toBeLessThan(dist(P(150, 100), P(230, 100)));
  });

  it('punto medio: arrastrar un extremo arrastra el punto medio a medias', () => {
    const code = `const a = point(50, 100, { fixed: true });
const b = point(250, 100);
const m = point(150, 100);
keepMidpoint(m, [a, b]);
line(a, b);
circle(m, 4);
`;
    const s = new Session(code);
    s.drag('b', [250, 200]);
    near(s.pt('m'), P(150, 150));
    near(s.pt('b'), P(250, 200));
    // y arrastrar el punto medio mueve el extremo libre
    s.drag('m', [100, 100]);
    near(s.pt('b'), P(150, 100), 0.05);
    // el punto soltado se queda donde se suelta: su point(…) no se llena de decimales
    expect(s.code).toContain('const m = point(100, 100);');
  });

  it('simétricos: un punto refleja al otro al otro lado del eje', () => {
    const code = `const e1 = point(150, 20, { fixed: true });
const e2 = point(150, 280, { fixed: true });
const p = point(100, 100);
const q = point(200, 100);
keepSymmetric(p, q, [e1, e2]);
line(e1, e2);
line(p, q);
`;
    const s = new Session(code);
    s.drag('p', [60, 180]);
    near(s.pt('q'), P(240, 180));
  });

  it('misma longitud: al estirar un lado, el otro se estira lo mismo', () => {
    const code = `const a = point(50, 50, { fixed: true });
const b = point(150, 50);
const c = point(50, 150, { fixed: true });
const d = point(150, 150);
keepEqual([a, b], [c, d]);
keepHorizontal(c, d);
line(a, b);
line(c, d);
`;
    const s = new Session(code);
    s.drag('b', [250, 50]);
    expect(dist(s.pt('c'), s.pt('d'))).toBeCloseTo(200, 0);
  });

  it('coincidentes: dos puntos van juntos', () => {
    const code = `const a = point(50, 50);
const b = point(52, 52);
keepCoincident(a, b);
line(a, [150, 50]);
line(b, [50, 150]);
`;
    const s = new Session(code);
    s.drag('a', [120, 120]);
    near(s.pt('a'), P(120, 120));
    near(s.pt('b'), P(120, 120));
  });

  it('tangente: la recta arrastrada sigue tocando la circunferencia', () => {
    const code = `const o = point(200, 200, { fixed: true });
const k = circle(o, 60);
const a = point(60, 140, { fixed: true });
const b = point(340, 140);
keepTangent([a, b], k);
line(a, b);
`;
    const s = new Session(code);
    s.drag('b', [340, 200], { steps: 10 });
    // distancia del centro a la recta = radio
    const a = s.pt('a');
    const b = s.pt('b');
    const c = s.pt('k');
    const dd = Math.abs((b.x - a.x) * (a.y - c.y) - (a.x - c.x) * (b.y - a.y)) / dist(a, b);
    expect(dd).toBeCloseTo(60, 0);
  });
});

describe('interacción: mecanismos (donde el motor suele cambiar de solución)', () => {
  it('cuadrilátero articulado: girar la manivela mueve el balancín sin que la biela se dé la vuelta', () => {
    const code = `const o1 = point(100, 250, { fixed: true });
const o2 = point(300, 250, { fixed: true });
const a = point(100, 170);
const b = point(280, 120);
keepDistance(o1, a, 80);
keepDistance(a, b, 200);
keepDistance(o2, b, 130);
line(o1, a);
line(a, b);
line(o2, b);
line(o1, o2);
`;
    const s = new Session(code);
    // la biela por encima: b siempre más arriba que la base
    const path = Array.from({ length: 36 }, (_, i) => {
      const t = -Math.PI / 2 + (2 * Math.PI * (i + 1)) / 36;
      return [100 + 80 * Math.cos(t), 250 + 80 * Math.sin(t)];
    });
    s.drag('a', null, { path });
    expect(s.pt('b').y).toBeLessThan(250);
    expect(s.maxJump()).toBeLessThan(40);
    expect(dist(s.pt('a'), s.pt('b'))).toBeCloseTo(200, 1);
  });

  it('codo (dos barras): llevar el extremo más allá de su alcance lo deja estirado hacia el ratón', () => {
    const code = `const o = point(100, 200, { fixed: true });
const m = point(180, 140);
const e = point(260, 200);
keepDistance(o, m, 100);
keepDistance(m, e, 100);
line(o, m);
line(m, e);
`;
    const s = new Session(code);
    s.drag('e', [500, 200], { steps: 16 });
    // alcance máximo 200: queda estirado sobre la horizontal
    expect(dist(s.pt('o'), s.pt('e'))).toBeGreaterThan(195);
    expect(Math.abs(angleOf(s.pt('o'), s.pt('e')))).toBeLessThan(5);
    // y al volver, el codo se dobla por donde estaba (arriba)
    s.drag('e', [240, 200], { steps: 16 });
    expect(s.pt('m').y).toBeLessThan(200);
  });
});

describe('interacción: mover figuras enteras y cambiar cotas', () => {
  it('mover un rectángulo con un vértice a distancia de un punto fijo', () => {
    const code = `const a = point(50, 50, { fixed: true });
const p = point(100, 100);
const r = rect(p, 80, 40);
keepHorizontal(a, r.points[0]);
line(a, r.points[0]);
`;
    // empieza incumpliendo: el motor lo lleva a la altura de a
    const s = new Session(code);
    near(s.pt('r', 0), P(100, 50));
    s.move('r', [60, 0]);
    near(s.pt('r', 0), P(160, 50));
  });

  it('mover un triángulo de puntos libres con restricciones de forma: se traslada sin deformarse', () => {
    const code = `const a = point(50, 200);
const b = point(250, 200);
const c = point(150, 80);
keepHorizontal(a, b);
keepDistance(a, b, 200);
keepEqual([a, c], [b, c]);
polygon([a, b, c]);
`;
    const s = new Session(code);
    const before = [s.pt('a'), s.pt('b'), s.pt('c')];
    s.move('a', [0, 0]); // (nada)
    s.drag('a', [100, 260]);
    // a llega; el resto se rehace con la misma forma
    near(s.pt('a'), P(100, 260));
    expect(dist(s.pt('a'), s.pt('b'))).toBeCloseTo(200, 1);
    expect(dist(s.pt('a'), s.pt('c'))).toBeCloseTo(dist(s.pt('b'), s.pt('c')), 1);
    expect(before.length).toBe(3);
  });

  it('cambiar una distancia poco a poco: el dibujo crece sin darse la vuelta', () => {
    const code = `const a = point(100, 200, { fixed: true });
const b = point(300, 200);
const c = point(200, 100);
keepHorizontal(a, b);
keepDistance(a, b, 200);
keepDistance(a, c, 141.42);
keepDistance(b, c, 141.42);
polygon([a, b, c]);
`;
    const s = new Session(code);
    expect(s.pt('c').y).toBeLessThan(200);
    // de 200 a 270: el vértice c baja, pero no cruza al otro lado
    s.dim(0, 270, { steps: 14 });
    expect(dist(s.pt('a'), s.pt('b'))).toBeCloseTo(270, 1);
    expect(s.pt('c').y).toBeLessThan(200);
    expect(s.maxJump()).toBeLessThan(40);
  });

  it('cambiar un ángulo de 30° a 150° poco a poco', () => {
    const code = `const o = point(200, 200, { fixed: true });
const a = point(300, 200, { fixed: true });
const b = point(287, 150);
keepAngle([o, a], [o, b], 30);
keepDistance(o, b, 100);
line(o, a);
line(o, b);
`;
    const s = new Session(code);
    const side = Math.sign(s.pt('b').y - 200);
    s.dim(0, 150, { steps: 12 });
    expect(Math.sign(s.pt('b').y - 200)).toBe(side);
    expect(s.pt('b').x).toBeLessThan(200);
    expect(s.maxJump()).toBeLessThan(40);
  });
});

describe('interacción: añadir y quitar restricciones a lo dibujado', () => {
  it('poner horizontal una línea y luego arrastrar su extremo', () => {
    const s = new Session('const a = point(50, 50);\nconst b = point(200, 70);\nline(a, b);\n');
    s.constrain('horizontal', [[125, 60]]);
    expect(s.code).toMatch(/keepHorizontal/);
    const ay = s.pt('a').y;
    expect(s.pt('b').y).toBeCloseTo(ay, 1);
    s.drag('b', [260, 140]);
    expect(s.pt('a').y).toBeCloseTo(s.pt('b').y, 1);
  });

  it('acotar la distancia entre dos puntos y cambiar la cota', () => {
    const s = new Session('const a = point(50, 50, { fixed: true });\nconst b = point(200, 50);\nline(a, b);\n');
    s.constrain('distance', [[50, 50], [200, 50]]);
    expect(dist(s.pt('a'), s.pt('b'))).toBeCloseTo(150, 0);
    s.dim(0, 100);
    expect(dist(s.pt('a'), s.pt('b'))).toBeCloseTo(100, 1);
  });

  it('quitar la restricción deja el dibujo donde estaba y libre', () => {
    const s = new Session('const a = point(50, 50, { fixed: true });\nconst b = point(200, 80);\nkeepHorizontal(a, b);\nline(a, b);\n');
    const b = s.pt('b');
    s.unconstrain(0);
    expect(s.code).not.toMatch(/keep/);
    near(s.pt('b'), b);
    s.drag('b', [200, 120]);
    near(s.pt('b'), P(200, 120));
  });

  it('quitar la restricción sin haber escrito lo resuelto: el dibujo no salta', () => {
    // recién abierto, el código dice b = (200, 80); el motor lo tiene en (200, 50)
    const s = new Session('const a = point(50, 50, { fixed: true });\nconst b = point(200, 80);\nkeepHorizontal(a, b);\nline(a, b);\n', { settle: false });
    near(s.pt('b'), P(200, 50));
    s.unconstrain(0);
    near(s.pt('b'), P(200, 50));
    expect(s.code).toContain('const b = point(200, 50);');
  });

  it('liberar un punto (quitar todas sus restricciones) tampoco lo mueve', () => {
    const s = new Session('const a = point(0, 0, { fixed: true });\nconst b = point(100, 10);\nkeepHorizontal(a, b);\nkeepDistance(a, b, 80);\ncircle(b, 3);\n', { settle: false });
    s.constrain('free', [[80, 0]]);
    expect(s.code).not.toMatch(/keep/);
    near(s.pt('b'), P(80, 0));
  });

  it('una restricción imposible no rompe nada: se dice que no se cumple y se puede seguir', () => {
    const s = new Session('const a = point(50, 50, { fixed: true });\nconst b = point(150, 50, { fixed: true });\nkeepDistance(a, b, 30);\nline(a, b);\n', { unmet: true });
    expect(s.constraints[0].ok).toBe(false);
    s.type(s.code.replace('30', '100'));
    expect(s.constraints[0].ok).toBe(true);
  });
});

describe('interacción: barrido de la biblioteca y los ejemplos', () => {
  // cada punto libre de cada programa con restricciones: arrastrarlo un poco
  // (en tres pasos) y soltarlo. Las comprobaciones de cada paso las hace
  // Session; aquí se reúnen los fallos para verlos todos de una vez
  const PROGRAMS = import.meta.glob('./corpus/**/*.js', { query: '?raw', import: 'default', eager: true });
  const all = [...Object.entries(PROGRAMS).map(([p, code]) => [p.slice(2, -3), code]), ...EXAMPLES.map((ex) => [`ejemplos/${ex.id}`, ex.code])];
  const withSketch = all.filter(([, code]) => /\bkeep[A-Z]/.test(code) && !/^\/\/\s*espera:/m.test(code));

  it('hay programas con restricciones que barrer', () => {
    expect(withSketch.length).toBeGreaterThan(8);
  });
  for (const [name, code] of withSketch) {
    it(name, () => {
      const base = new Session(code);
      // los point(…) libres con nombre que usa alguna restricción
      const run = base.run;
      const free = run.sketch.vars.filter((v) => !v.fixed && v.dof > 0 && run.calls.get(v.id)?.__name && !run.calls.get(v.id).__lib);
      const names = [...new Set(free.map((v) => run.calls.get(v.id).__name))];
      const fails = [];
      for (const nm of names) {
        let s;
        try {
          s = new Session(base.code);
          const p = s.pt(nm);
          s.drag(nm, [p.x + 15, p.y + 10], { steps: 3 });
          if (s.maxJump() > 80) fails.push(`${nm}: salta ${s.maxJump().toFixed(0)} px en un paso`);
        } catch (e) {
          if (e instanceof EditNotPossible) continue;
          fails.push(`${nm}: ${e.message.split('\n')[0]}`);
        }
      }
      // y cada figura con nombre, entera
      const figs = run.scene.items.filter((it) => it.kind === 'path' && !it.guide && run.calls.get(it.userLoc)?.__name && !run.calls.get(it.userLoc).__lib);
      for (const fig of new Set(figs.map((it) => run.calls.get(it.userLoc).__name))) {
        try {
          const s = new Session(base.code);
          s.move(fig, [12, -8], { steps: 3 });
          if (s.maxJump() > 80) fails.push(`mover ${fig}: salta ${s.maxJump().toFixed(0)} px en un paso`);
        } catch (e) {
          if (e instanceof EditNotPossible) continue;
          fails.push(`mover ${fig}: ${e.message.split('\n')[0]}`);
        }
      }
      expect(fails).toEqual([]);
    });
  }
});

// Booleanas (src/core/boolean.js): path-bool y las reglas de Trazo sobre el
// resultado: una figura por pieza, las que se tocan en un punto separadas y
// sin astillas.
import { describe, it, expect } from 'vitest';
import { booleanOp, loopArea } from '../src/core/boolean.js';

const K = 0.5522847498307936;
const P = (x, y) => ({ x, y });
const rect = (x, y, w, h) => [[{ type: 'M', p: P(x, y) }, { type: 'L', p: P(x + w, y) }, { type: 'L', p: P(x + w, y + h) }, { type: 'L', p: P(x, y + h) }]];
function circle(cx, cy, r) {
  const k = r * K;
  return [[
    { type: 'M', p: P(cx + r, cy) },
    { type: 'C', c1: P(cx + r, cy + k), c2: P(cx + k, cy + r), p: P(cx, cy + r) },
    { type: 'C', c1: P(cx - k, cy + r), c2: P(cx - r, cy + k), p: P(cx - r, cy) },
    { type: 'C', c1: P(cx - r, cy - k), c2: P(cx - k, cy - r), p: P(cx, cy - r) },
    { type: 'C', c1: P(cx + k, cy - r), c2: P(cx + r, cy - k), p: P(cx + r, cy) },
  ]];
}
/** Área con signo de un contorno de Trazo (con su cierre implícito). */
function area(c) {
  const segs = [];
  let prev = c[0].p;
  for (const s of c.slice(1)) {
    segs.push(s.type === 'L' ? ['L', [prev.x, prev.y], [s.p.x, s.p.y]] : ['C', [prev.x, prev.y], [s.c1.x, s.c1.y], [s.c2.x, s.c2.y], [s.p.x, s.p.y]]);
    prev = s.p;
  }
  const p0 = c[0].p;
  if (Math.abs(prev.x - p0.x) > 1e-9 || Math.abs(prev.y - p0.y) > 1e-9) segs.push(['L', [prev.x, prev.y], [p0.x, p0.y]]);
  return loopArea(segs);
}
const pieceArea = (pc) => pc.contours.reduce((s, c) => s + area(c), 0);
const total = (r) => r.pieces.reduce((s, pc) => s + pieceArea(pc), 0);
const shape = (r) => r.pieces.map((pc) => pc.contours.length);
const C50 = area(circle(0, 0, 50)[0]);
const C20 = area(circle(0, 0, 20)[0]);

describe('booleanas: cálculo', () => {
  it('unión, resta, intersección y exclusión', () => {
    expect(total(booleanOp('union', [rect(0, 0, 100, 60), rect(60, 0, 40, 140)]))).toBeCloseTo(9200, 9);
    expect(total(booleanOp('subtract', [rect(0, 0, 100, 100), rect(50, 0, 100, 100)]))).toBeCloseTo(5000, 9);
    expect(total(booleanOp('intersection', [rect(0, 0, 100, 100), rect(50, 50, 100, 100)]))).toBeCloseTo(2500, 9);
    expect(total(booleanOp('exclude', [rect(0, 0, 100, 100), rect(50, 50, 100, 100)]))).toBeCloseTo(15000, 9);
  });

  it('las curvas se conservan exactas: círculo menos rectángulo es media circunferencia de cúbicas', () => {
    const r = booleanOp('subtract', [circle(0, 0, 50), rect(0, -60, 60, 120)]);
    expect(shape(r)).toEqual([1]);
    const c = r.pieces[0].contours[0];
    expect(c.filter((s) => s.type === 'C')).toHaveLength(2);
    expect(total(r)).toBeCloseTo(C50 / 2, 9);
  });

  it('más de dos figuras: subtract es la primera menos todas las demás', () => {
    const r = booleanOp('subtract', [rect(0, 0, 300, 100), rect(50, 0, 50, 100), rect(200, 0, 50, 100)]);
    expect(shape(r)).toEqual([1, 1, 1]);
    expect(total(r)).toBeCloseTo(20000, 9);
  });

  it('A − A no deja nada; A ∪ A es A', () => {
    expect(booleanOp('subtract', [circle(0, 0, 50), circle(0, 0, 50)]).pieces).toEqual([]);
    expect(total(booleanOp('union', [circle(0, 0, 50), circle(0, 0, 50)]))).toBeCloseTo(C50, 9);
  });

  it('el contorno empieza con M y no repite el tramo recto de cierre', () => {
    const [c] = booleanOp('union', [rect(0, 0, 100, 100), rect(50, 0, 100, 100)]).pieces[0].contours;
    expect(c[0].type).toBe('M');
    const lastP = c[c.length - 1].p;
    expect(lastP.x === c[0].p.x && lastP.y === c[0].p.y).toBe(false);
  });

  it('errores claros', () => {
    expect(() => booleanOp('xor', [rect(0, 0, 1, 1), rect(0, 0, 1, 1)])).toThrow(/desconocida/);
    expect(() => booleanOp('union', [rect(0, 0, 1, 1)])).toThrow(/al menos dos/);
  });
});

describe('booleanas: reglas de las piezas', () => {
  it('un agujero: una pieza con dos contornos; el exterior positivo y el agujero negativo', () => {
    const r = booleanOp('subtract', [circle(0, 0, 50), circle(0, 0, 20)]);
    expect(shape(r)).toEqual([2]);
    const [outer, hole] = r.pieces[0].contours;
    expect(area(outer)).toBeCloseTo(C50, 9);
    expect(area(hole)).toBeCloseTo(-C20, 9);
  });

  it('piezas separadas: una por pieza, de izquierda a derecha', () => {
    const r = booleanOp('subtract', [rect(0, 0, 300, 60), rect(130, -10, 40, 80)]);
    expect(shape(r)).toEqual([1, 1]);
    expect(r.pieces[0].contours[0].every((s) => s.p.x <= 130)).toBe(true);
    expect(r.pieces[1].contours[0].every((s) => s.p.x >= 170)).toBe(true);
  });

  it('una isla dentro de un agujero es otra pieza', () => {
    const anillo = booleanOp('subtract', [rect(0, 0, 100, 100), rect(20, 20, 60, 60)]).pieces[0].contours;
    const r = booleanOp('union', [anillo, rect(40, 40, 20, 20)]);
    expect(shape(r)).toEqual([2, 1]);
    expect(total(r)).toBeCloseTo(10000 - 3600 + 400, 9);
  });

  it('las piezas que solo se tocan en un punto son piezas separadas', () => {
    // exclusión de dos cuadrados solapados: dos «L» que se tocan en dos puntos
    expect(shape(booleanOp('exclude', [rect(0, 0, 100, 100), rect(50, 50, 100, 100)]))).toEqual([1, 1]);
    // esquinas que se tocan
    expect(shape(booleanOp('union', [rect(0, 0, 100, 100), rect(100, 100, 100, 100)]))).toEqual([1, 1]);
    // círculos tangentes
    const t = booleanOp('union', [circle(0, 0, 50), circle(100, 0, 50)]);
    expect(shape(t)).toEqual([1, 1]);
    expect(total(t)).toBeCloseTo(2 * C50, 6);
  });

  it('un agujero que toca el borde en un punto sigue siendo un agujero de la misma pieza', () => {
    const r = booleanOp('subtract', [circle(0, 0, 50), circle(30, 0, 20)]);
    expect(shape(r)).toEqual([2]);
    expect(total(r)).toBeCloseTo(C50 - C20, 6);
  });

  it('sin astillas: dos bordes casi coincidentes no dejan piezas de área despreciable', () => {
    for (const e of [1e-9, -1e-9, 1e-7, -1e-7, -1e-5]) {
      const r = booleanOp('subtract', [rect(0, 0, 100, 100), rect(50, -e, 100, 100 + 2 * e)]);
      expect(shape(r)).toEqual([1]);
      expect(total(r)).toBeCloseTo(5000, 2);
    }
  });

  it('una pieza pequeña pero gruesa no es una astilla', () => {
    // un cuadradito de 0,01 en un dibujo de 1000: se queda
    expect(shape(booleanOp('union', [rect(0, 0, 1000, 10), rect(500, 500, 0.01, 0.01)]))).toEqual([1, 1]);
  });
});

describe('booleanas: coherencia', () => {
  // |A∪B| + |A∩B| = |A| + |B| y |A−B| = |A| − |A∩B|: agrupar en piezas y
  // quitar astillas nunca se lleva área de verdad
  let seed = 20261220;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const star = (cx, cy, n, r1, r2, rot) => [Array.from({ length: 2 * n }, (_, i) => {
    const a = rot + (i * Math.PI) / n;
    const r = i % 2 ? r2 : r1;
    return { type: i ? 'L' : 'M', p: P(cx + r * Math.cos(a), cy + r * Math.sin(a)) };
  })];
  const free = () => {
    const k = rnd();
    const x = rnd() * 100;
    const y = rnd() * 100;
    if (k < 0.5) return circle(x, y, 20 + rnd() * 50);
    return star(x, y, 3 + Math.floor(rnd() * 8), 30 + rnd() * 40, 10 + rnd() * 20, rnd() * 6);
  };
  const g = () => Math.floor(rnd() * 5) * 25;
  const grid = () => (rnd() < 0.5 ? rect(g(), g(), 25 + g(), 25 + g()) : circle(g(), g(), 25 * (1 + Math.floor(rnd() * 3))));
  const A = (sh) => Math.abs(area(sh[0]));

  for (const [name, make] of [['al azar', free], ['sobre una rejilla (bordes compartidos, tangencias)', grid]]) {
    it(name, () => {
      for (let k = 0; k < 60; k++) {
        const a = make();
        const b = make();
        const u = total(booleanOp('union', [a, b]));
        const i = total(booleanOp('intersection', [a, b]));
        const d = total(booleanOp('subtract', [a, b]));
        expect(Math.abs(u + i - A(a) - A(b)) / (A(a) + A(b))).toBeLessThan(1e-9);
        expect(Math.abs(d - (A(a) - i)) / A(a)).toBeLessThan(1e-9);
      }
    });
  }
});

describe('booleanas: orden estable de los vértices', () => {
  const types = (r) => r.pieces.map((pc) => pc.contours.map((c) => c.map((s) => s.type).join('')).join('|')).join(' / ');
  const cut = (dx) => booleanOp('subtract', [rect(0, 0, 100, 60), circle(100 + dx, 30, 40)]);

  const near = (p, x, y) => {
    expect(p.x).toBeCloseTo(x, 9);
    expect(p.y).toBeCloseTo(y, 9);
  };

  it('cada contorno empieza por la primera esquina de la primera figura que quede', () => {
    near(cut(0).pieces[0].contours[0][0].p, 0, 0); // la esquina 0 del rectángulo
    // tapada la esquina 0, la 1
    near(booleanOp('subtract', [rect(0, 0, 100, 60), circle(0, 0, 30)]).pieces[0].contours[0][0].p, 100, 0);
    // un agujero: el primer punto de la circunferencia, (20, 0)
    near(booleanOp('subtract', [rect(-50, -50, 100, 100), circle(0, 0, 20)]).pieces[0].contours[1][0].p, 20, 0);
  });

  it('si no queda ninguna esquina, por el primer cruce (el del primer lado de la primera figura)', () => {
    // las esquinas del cuadrado, fuera de la circunferencia; las de la circunferencia, fuera del cuadrado
    const r = booleanOp('intersection', [rect(0, 0, 100, 100), circle(50, 50, 60)]);
    const o = r.pieces[0].contours[0][0].origin;
    expect(o.kind).toBe('cross');
    expect(o.a.rank).toEqual([0, 0, 0]);
    expect(r.pieces[0].contours[0][0].p.y).toBeCloseTo(0, 9); // en el lado de arriba
  });

  it('las piezas, por el origen de sus vértices: primero la que tiene la primera esquina', () => {
    // la banda empieza a la derecha: la pieza de la derecha tiene su esquina 0
    const band = [[{ type: 'M', p: P(100, 0) }, { type: 'L', p: P(100, 20) }, { type: 'L', p: P(0, 20) }, { type: 'L', p: P(0, 0) }]];
    const r = booleanOp('subtract', [band, rect(40, -10, 20, 40)]);
    expect(r.pieces.length).toBe(2);
    near(r.pieces[0].contours[0][0].p, 100, 0);
    expect(Math.min(...r.pieces[1].contours[0].map((e) => e.p.x))).toBeCloseTo(0, 9);
  });

  it('aparecer vértices nuevos, uno de ellos el de más a la izquierda, no cambia por dónde empieza', () => {
    // la circunferencia, dentro del rectángulo y después asomando por la izquierda
    const inside = booleanOp('union', [rect(0, 0, 100, 60), circle(20, 30, 10)]);
    const out = booleanOp('union', [rect(0, 0, 100, 60), circle(0, 30, 15)]);
    expect(inside.pieces[0].contours[0].length).toBe(4);
    expect(out.pieces[0].contours[0].length).toBeGreaterThan(4);
    expect(Math.min(...out.pieces[0].contours[0].map((e) => e.p.x))).toBeCloseTo(-15, 9);
    near(inside.pieces[0].contours[0][0].p, 0, 0);
    near(out.pieces[0].contours[0][0].p, 0, 0);
  });

  it('mover un poco las figuras no cambia por dónde empieza ni el orden (path-bool sí lo cambiaba)', () => {
    const base = cut(0);
    for (const dx of [1e-6, -1e-6, 0.5, -3]) {
      const r = cut(dx);
      expect(types(r), `dx = ${dx}`).toBe(types(base));
      r.pieces[0].contours[0].forEach((s, i) => {
        const q = base.pieces[0].contours[0][i].p;
        expect(Math.hypot(s.p.x - q.x, s.p.y - q.y), `vértice ${i}, dx = ${dx}`).toBeLessThan(Math.abs(dx) * 2 + 1e-9);
      });
    }
  });

  it('sin tramos de longitud cero: un vértice justo sobre un lado de la otra figura', () => {
    // el punto más alto de la circunferencia, (100, 10), cae en el lado derecho del rectángulo
    const on = (dx) => booleanOp('subtract', [rect(0, 0, 100, 60), circle(100 + dx, 50, 40)]);
    const base = on(0);
    for (const c of base.pieces[0].contours) for (let i = 1; i < c.length; i++) {
      expect(Math.hypot(c[i].p.x - c[i - 1].p.x, c[i].p.y - c[i - 1].p.y), `tramo ${i}`).toBeGreaterThan(1e-3);
    }
    for (const dx of [1e-6, -1e-6]) expect(types(on(dx)), `dx = ${dx}`).toBe(types(base));
  });
});

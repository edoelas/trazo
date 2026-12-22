// Formas dibujadas con clics en el visor: cómo se ven mientras se dibujan y qué
// código escriben. Funciones puras: no tocan el editor ni el estado de la página.
import { formatNumber, nextName } from '../core/edits.js';

/** Un número redondeado a una décima, como se escribe en el código. */
export const rnd = (v) => formatNumber(Math.round(v * 10) / 10);
/** Lo que se dibuja o inserta en modo Construcción (C). */
export const CONS = '{ construction: true }';
const STAR_INNER = 0.45;

function regularPts(c, r, n, inner = null) {
  const out = [];
  const m = inner ? n * 2 : n;
  for (let i = 0; i < m; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / m;
    const rr = inner && i % 2 ? r * inner : r;
    out.push({ x: c.x + rr * Math.cos(a), y: c.y + rr * Math.sin(a) });
  }
  return out;
}
function circumcircle(a, b, c) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-9) return null;
  const s = (p) => p.x * p.x + p.y * p.y;
  const x = (s(a) * (b.y - c.y) + s(b) * (c.y - a.y) + s(c) * (a.y - b.y)) / d;
  const y = (s(a) * (c.x - b.x) + s(b) * (a.x - c.x) + s(c) * (b.x - a.x)) / d;
  return { c: { x, y }, r: Math.hypot(a.x - x, a.y - y) };
}
const boxOf = (p, q) => ({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) });
const corners = (b) => [
  { x: b.x, y: b.y },
  { x: b.x + b.w, y: b.y },
  { x: b.x + b.w, y: b.y + b.h },
  { x: b.x, y: b.y + b.h },
];

/** Cómo quedará la forma con los clics dados (el último, el puntero). */
export function shapePreview(kind, pts) {
  const [p, q, r] = pts;
  if (!p || !q) return [];
  const dist = Math.hypot(q.x - p.x, q.y - p.y);
  switch (kind) {
    case 'rect':
    case 'roundRect':
    case 'textBox':
      return [{ poly: corners(boxOf(p, q)), closed: true }];
    case 'rectCenter': {
      const w = Math.abs(q.x - p.x);
      const h = Math.abs(q.y - p.y);
      return [{ poly: corners({ x: p.x - w, y: p.y - h, w: 2 * w, h: 2 * h }), closed: true }];
    }
    case 'circle':
      return [{ circle: p, r: dist }, { poly: [p, q] }];
    case 'circleDiam':
      return [{ circle: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, r: dist / 2 }, { poly: [p, q] }];
    case 'circle3': {
      const k = r && circumcircle(p, q, r);
      return k ? [{ circle: k.c, r: k.r }] : [{ poly: pts }];
    }
    case 'ellipse':
      return [{ ellipse: p, rx: Math.abs(q.x - p.x), ry: Math.abs(q.y - p.y) }];
    case 'regularPolygon':
      return [{ poly: regularPts(p, dist, 6), closed: true }];
    case 'star':
      return [{ poly: regularPts(p, dist, 5, STAR_INNER), closed: true }];
    default:
      return [{ poly: pts }];
  }
}

const TOO_SMALL = 'La forma es demasiado pequeña: arrastra más lejos el segundo clic';

/**
 * Código de lo dibujado con la herramienta `kind` y los clics `pts`.
 * - code: el código actual (para elegir nombres de variable libres);
 * - construction: modo Construcción (geometría de apoyo: puntos con nombre y segmentos);
 * - nameOf(p, { only: 'curve' }): la expresión con que se escribe el clic (la
 *   variable a la que lo pegó el imán, r1.points[1]…), o null para sus números;
 *   con only, solo si cae sobre un lado o una circunferencia;
 * - name(base): de dónde salen los nombres nuevos (si no, se eligen aquí).
 * Devuelve { code } o { error } (por qué no se escribe nada).
 */
export function drawCode(kind, pts, { code = '', construction = false, nameOf = () => null, name: namer = null } = {}) {
  const [p, q, r] = pts;
  const E = (v) => nameOf(v) || `[${rnd(v.x)}, ${rnd(v.y)}]`;
  let taken = '';
  const name =
    namer ||
    ((base) => {
      const n = nextName(code + taken, base);
      taken += ` ${n}`;
      return n;
    });
  const ok = (c) => ({ code: c });
  const tooSmall = () => ({ error: TOO_SMALL });
  // puntos con nombre: los que el imán pegó a una variable la reutilizan; los demás, nuevos
  const named = (ps) => {
    const decl = [];
    const ns = ps.map((v) => {
      const old = nameOf(v);
      if (old) return old;
      const n = name('p');
      decl.push(`const ${n} = point(${rnd(v.x)}, ${rnd(v.y)});`);
      return n;
    });
    return { ns, decl };
  };
  const segments = (ns, closed) => {
    const out = [];
    for (let i = 0; i + 1 < ns.length; i++) out.push(`line(${ns[i]}, ${ns[i + 1]}, ${CONS});`);
    if (closed && ns.length > 2) out.push(`line(${ns[ns.length - 1]}, ${ns[0]}, ${CONS});`);
    return out;
  };
  const constrPoly = (ps) => {
    const { ns, decl } = named(ps);
    return ok([...decl, ...segments(ns, true)].join('\n'));
  };
  const C = construction;
  const opt = C ? `, ${CONS}` : '';
  const dist = q ? Math.hypot(q.x - p.x, q.y - p.y) : 0;
  switch (kind) {
    case 'point':
      // sobre un lado o una circunferencia, lo escribe quien da los nombres (con su restricción)
      if (nameOf(p, { only: 'curve' })) return ok('');
      return ok(`const ${name('p')} = point(${rnd(p.x)}, ${rnd(p.y)});`);
    case 'line':
    case 'polyline':
    case 'polygon': {
      if (C) {
        // geometría de construcción: puntos con nombre y líneas de construcción entre ellos
        const { ns, decl } = named(pts);
        return ok([...decl, ...segments(ns, kind === 'polygon')].join('\n'));
      }
      // Trazo: begin + lineTo… + end() (línea abierta) o close() (polígono)
      return ok([`begin(${E(p)});`, ...pts.slice(1).map((v) => `lineTo(${E(v)});`), kind === 'polygon' ? 'close();' : 'end();'].join('\n'));
    }
    case 'rect':
    case 'roundRect': {
      const b = boxOf(p, q);
      if (b.w < 1 || b.h < 1) return tooSmall();
      if (C) return constrPoly(corners(b));
      // la esquina de arriba a la izquierda es el primer clic si lo es (y puede ser una variable)
      const tl = p.x <= q.x && p.y <= q.y ? E(p) : q.x <= p.x && q.y <= p.y ? E(q) : `[${rnd(b.x)}, ${rnd(b.y)}]`;
      if (kind === 'rect') return ok(`rect(${tl}, ${rnd(b.w)}, ${rnd(b.h)});`);
      return ok(`roundRect(${tl}, ${rnd(b.w)}, ${rnd(b.h)}, ${rnd(Math.min(b.w, b.h) * 0.2)});`);
    }
    case 'rectCenter': {
      const w = Math.abs(q.x - p.x) * 2;
      const h = Math.abs(q.y - p.y) * 2;
      if (w < 1 || h < 1) return tooSmall();
      if (C) return constrPoly(corners({ x: p.x - w / 2, y: p.y - h / 2, w, h }));
      return ok(`rectCenter(${E(p)}, ${rnd(w)}, ${rnd(h)});`);
    }
    case 'circle': {
      if (dist < 1) return tooSmall();
      // si el borde cae en un punto con nombre, el radio es la distancia a él: pasa por ese punto aunque se mueva
      const qn = nameOf(q);
      return ok(`circle(${E(p)}, ${qn ? `distance(${E(p)}, ${qn})` : rnd(dist)}${opt});`);
    }
    case 'circleDiam': {
      if (dist < 1) return tooSmall();
      const { ns: [a, b], decl } = named([p, q]);
      return ok([...decl, `circle(midpoint(${a}, ${b}), distance(${a}, ${b}) / 2${opt});`].join('\n'));
    }
    case 'circle3': {
      if (!circumcircle(p, q, r)) return { error: 'Los tres puntos están en línea: no hay círculo que pase por ellos' };
      const { ns, decl } = named([p, q, r]);
      return ok([...decl, `circleThrough(${ns.join(', ')}${opt});`].join('\n'));
    }
    case 'ellipse': {
      const rx = Math.abs(q.x - p.x);
      const ry = Math.abs(q.y - p.y);
      if (rx < 1 || ry < 1) return tooSmall();
      return ok(`ellipse(${E(p)}, ${rnd(rx)}, ${rnd(ry)}${opt});`);
    }
    case 'regularPolygon':
      if (dist < 1) return tooSmall();
      if (C) return constrPoly(regularPts(p, dist, 6));
      return ok(`regularPolygon(${E(p)}, 6, ${rnd(dist)});`);
    case 'star':
      if (dist < 1) return tooSmall();
      if (C) return constrPoly(regularPts(p, dist, 5, STAR_INNER));
      return ok(`star(${E(p)}, 5, ${rnd(dist)}, ${rnd(dist * STAR_INNER)});`);
    case 'text':
      return ok(`text(${E(p)}, "Texto", { size: 24 });`);
    case 'textBox': {
      const b = boxOf(p, q);
      if (b.w < 10 || b.h < 10) return tooSmall();
      return ok(`textBox([${rnd(b.x)}, ${rnd(b.y)}, ${rnd(b.w)}, ${rnd(b.h)}], "Texto en una caja", { size: 18, align: "center", valign: "middle" });`);
    }
  }
  return {};
}

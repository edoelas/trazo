// Construir formas (modo booleano inteligente, como el Shape Builder de los
// editores de dibujo): las figuras elegidas parten el plano en regiones y el
// usuario se queda con las que quiere. Lo elegido se escribe con las órdenes
// de siempre (union, subtract, intersection, exclude), la expresión más corta.
//
// Una región es su firma: dentro de qué figuras está y fuera de cuáles (un
// bit por figura, en el orden de la selección). La firma no cambia al mover
// las figuras, así que el código dice exactamente lo elegido aunque luego se
// arrastre. Las regiones que hoy están vacías no se usan para acortar la
// expresión: si se movieran las figuras, el resultado cambiaría de sentido.
// Dos trozos separados con la misma firma van juntos.
//
// La más corta: «corta» es cuántas figuras y llamadas tiene (exclude cuenta
// doble: es la menos intuitiva). Con dos y tres figuras es la óptima (los
// tests la comparan con la fuerza bruta en todas las elecciones); con cuatro
// y cinco, la búsqueda tiene un tope y puede quedarse en una buena; con seis,
// la de la minimización. Siempre cubre exactamente lo elegido.

import { invert } from './geom.js';

/** Máximo de figuras: 2^6 regiones posibles, y la minimización sigue siendo exacta e instantánea. */
export const MAX_REGION_SHAPES = 6;

// ---- en qué región cae un punto ------------------------------------------------

const BEZIER_STEPS = 24;

/** Número de vueltas del contorno alrededor de p (regla nonzero). */
function winding(poly, p) {
  let w = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (a.y <= p.y) {
      if (b.y > p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) > 0) w++;
    } else if (b.y <= p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) < 0) w--;
  }
  return w;
}

/** Contornos de una figura de la escena como polígonos, en sus coordenadas locales. */
function polygons(item) {
  const out = [];
  let cur = null;
  let last = null;
  for (const s of item.segs || []) {
    if (s.type === 'M') {
      cur = [s.p];
      out.push(cur);
      last = s.p;
    } else if (s.type === 'L' && cur) {
      cur.push(s.p);
      last = s.p;
    } else if (s.type === 'C' && cur) {
      for (let k = 1; k <= BEZIER_STEPS; k++) {
        const t = k / BEZIER_STEPS;
        const u = 1 - t;
        cur.push({
          x: u * u * u * last.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.p.x,
          y: u * u * u * last.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.p.y,
        });
      }
      last = s.p;
    }
  }
  return out.filter((c) => c.length >= 3);
}

/** ¿Está p (coordenadas del dibujo) dentro de la figura? Con su transformación. */
export function insideItem(item, p) {
  const m = invert(item.matrix || [1, 0, 0, 1, 0, 0]);
  const q = { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
  let w = 0;
  for (const poly of polygons(item)) w += winding(poly, q);
  return w !== 0;
}

/** Firma de la región en p: bit i si está dentro de la figura i; 0 si fuera de todas. */
export function regionAt(items, p) {
  let sig = 0;
  items.forEach((it, i) => {
    if (insideItem(it, p)) sig |= 1 << i;
  });
  return sig;
}

// ---- minimización (Quine–McCluskey, con una cobertura exacta) -------------------

const popcount = (x) => {
  let c = 0;
  for (; x; x &= x - 1) c++;
  return c;
};

/**
 * Implicantes primos de unas firmas: { val, mask } (mask: los bits que no
 * importan). Se llama con las elegidas más las que dan igual (las que, por
 * cómo se escribe la expresión, quedan fuera de todas formas).
 */
function primeImplicants(n, ones) {
  let level = new Map(ones.map((v) => [`${v}/0`, { val: v, mask: 0 }]));
  const primes = [];
  while (level.size) {
    const next = new Map();
    const used = new Set();
    const list = [...level.values()];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (a.mask !== b.mask) continue;
        const d = a.val ^ b.val;
        if (popcount(d) !== 1) continue;
        const t = { val: a.val & ~d, mask: a.mask | d };
        next.set(`${t.val}/${t.mask}`, t);
        used.add(`${a.val}/${a.mask}`).add(`${b.val}/${b.mask}`);
      }
    }
    for (const t of list) if (!used.has(`${t.val}/${t.mask}`)) primes.push(t);
    level = next;
  }
  return primes;
}

const covers = (t, m) => (m & ~t.mask) === t.val;
/** Coste de un término: sus figuras más la llamada que las combina, si la hay. */
const termCost = (n, t) => {
  const lits = n - popcount(t.mask);
  return lits + (lits > 1 ? 1 : 0);
};

/** Tope de pasos de la búsqueda: con seis figuras sobra; si se llega, vale la mejor encontrada (también es correcta). */
const COVER_STEPS = 20000;

/**
 * La cobertura más barata de las firmas con los implicantes primos: búsqueda
 * exacta con poda, que parte de una voraz (la cota inicial) y descarta las
 * ramas que no pueden mejorarla.
 */
function bestCover(n, ones, primes) {
  const price = (t) => termCost(n, t) + 1;
  const by = new Map(ones.map((m) => [m, primes.filter((t) => covers(t, m)).sort((a, b) => price(a) - price(b))]));
  // voraz: el implicante que más firmas cubre por lo que cuesta
  let best = [];
  for (let left = ones; left.length; ) {
    let pick = null;
    let score = -1;
    for (const t of primes) {
      const c = left.filter((m) => covers(t, m)).length / price(t);
      if (c > score) [pick, score] = [t, c];
    }
    best.push(pick);
    left = left.filter((m) => !covers(pick, m));
  }
  let bestCost = best.reduce((x, t) => x + price(t), 0);
  let steps = 0;
  const go = (left, chosen, cost) => {
    if (++steps > COVER_STEPS) return;
    if (!left.length) {
      if (cost < bestCost) [best, bestCost] = [chosen.slice(), cost];
      return;
    }
    // cota inferior: cada firma que queda necesita al menos su implicante más barato
    let opts = null;
    let lb = 0;
    for (const m of left) {
      const o = by.get(m);
      lb = Math.max(lb, price(o[0]));
      if (!opts || o.length < opts.length) opts = o;
    }
    if (cost + lb >= bestCost) return;
    // ramificar por la firma con menos implicantes que la cubran
    for (const t of opts) {
      chosen.push(t);
      go(left.filter((m) => !covers(t, m)), chosen, cost + price(t));
      chosen.pop();
    }
  };
  go(ones, [], 0);
  return best;
}

// ---- expresiones ----------------------------------------------------------------

// { v: i } (la figura i) o { op: 'union' | 'subtract' | 'intersection' | 'exclude', args: [...] }

const V = (i) => ({ v: i });
const call = (op, args) => (args.length === 1 && op !== 'subtract' ? args[0] : { op, args });

/**
 * Lo que cuesta leer una llamada: 1, y exclude 2 (es la menos intuitiva: solo
 * sale si ahorra de verdad, y a igual coste gana la forma sin ella).
 */
export const callCost = (op) => (op === 'exclude' ? 2 : 1);

/** Tamaño de una expresión: figuras nombradas más llamadas (exclude cuenta doble). */
export function exprCost(e) {
  return e.v != null ? 1 : callCost(e.op) + e.args.reduce((s, a) => s + exprCost(a), 0);
}

/** Primera figura que aparece en la expresión (la que da el estilo al resultado). */
const firstVar = (e) => (e.v != null ? e.v : firstVar(e.args[0]));

/** Un término: las figuras de dentro, intersecadas, menos las de fuera. */
function termExpr(P, N) {
  const base = call('intersection', P.map(V));
  return N.length ? { op: 'subtract', args: [base, ...N.map(V)] } : base;
}

const bits = (n, x) => [...Array(n).keys()].filter((i) => x & (1 << i));

/** Las firmas que cubre una expresión (para comprobarla). */
export function exprSignatures(n, e) {
  const out = [];
  for (let s = 1; s < 1 << n; s++) if (evalExpr(e, s)) out.push(s);
  return out;
}

function evalExpr(e, s) {
  if (e.v != null) return !!(s & (1 << e.v));
  const r = e.args.map((a) => evalExpr(a, s));
  switch (e.op) {
    case 'union':
      return r.some(Boolean);
    case 'intersection':
      return r.every(Boolean);
    case 'subtract':
      return r[0] && !r.slice(1).some(Boolean);
    case 'exclude':
      return r.filter(Boolean).length % 2 === 1;
    default:
      throw new Error(`operación desconocida: ${e.op}`);
  }
}

/**
 * Candidatas para unos términos { P, N }: la unión tal cual, sacando factor
 * común de lo que se resta en todos (subtract(union(…), c)) y de lo que se
 * interseca en todos (intersection(a, union(…))).
 */
function termCandidates(terms) {
  return [bestTerms(terms)];
}

/** La más corta de las formas de escribir unos términos (a cada nivel, solo la mejor: si no, crecen sin límite). */
function bestTerms(terms) {
  const out = [];
  const flat = (ts) => call('union', ts.map((t) => termExpr(t.P, t.N)));
  out.push(flat(terms));
  if (terms.length < 2) return out[0];
  const commonN = terms[0].N.filter((i) => terms.every((t) => t.N.includes(i)));
  const commonP = terms[0].P.filter((i) => terms.every((t) => t.P.includes(i)));
  const strip = (ts, cn, cp) => ts.map((t) => ({ P: t.P.filter((i) => !cp.includes(i)), N: t.N.filter((i) => !cn.includes(i)) }));
  const inner = (ts) => (ts.some((t) => !t.P.length) ? null : [bestTerms(ts)]);
  if (commonN.length) {
    for (const e of inner(strip(terms, commonN, [])) || []) out.push({ op: 'subtract', args: [e, ...commonN.map(V)] });
  }
  if (commonP.length) {
    // tras sacar lo común, un término sin figuras de dentro sería «todo menos…»: no se escribe así
    for (const e of inner(strip(terms, [], commonP)) || []) out.push(call('intersection', [...commonP.map(V), e]));
    if (commonN.length) for (const e of inner(strip(terms, commonN, commonP)) || []) out.push({ op: 'subtract', args: [call('intersection', [...commonP.map(V), e]), ...commonN.map(V)] });
  }
  return out.reduce((a, b) => (exprCost(b) < exprCost(a) ? b : a));
}

/**
 * La expresión más corta que cubre exactamente las firmas elegidas (sig: bit
 * i = dentro de la figura i, de n figuras). Primero, una buena con la
 * minimización de siempre (términos, factor común, exclude, «unión menos lo
 * que sobra»); después se busca una más corta entre todas las expresiones
 * posibles, de menor a mayor (synthesize). Entre dos igual de cortas, la que
 * empieza por la primera figura (de ella sale el estilo). null si no hay nada
 * elegido.
 */
export function regionsExpr(n, sigs) {
  if (n < 1 || n > MAX_REGION_SHAPES) throw new Error(`entre 1 y ${MAX_REGION_SHAPES} figuras`);
  const ones = [...new Set(sigs)].filter((s) => s > 0 && s < 1 << n).sort((a, b) => a - b);
  if (!ones.length) return null;
  const good = minExpr(n, ones, [], 0);
  const better = synthesize(n, ones, exprCost(good) - 1);
  return better || good;
}

// ---- búsqueda de la expresión más corta -------------------------------------------

/** Tope de combinaciones de la búsqueda: con hasta cuatro figuras no se llega; con más, vale la de la minimización. */
const SYNTH_STEPS = 250000;

/**
 * La expresión más corta (de coste como mucho limit) cuyas firmas son
 * exactamente ones, o null. Construye las expresiones de menor a mayor coste
 * y guarda solo una por cada conjunto de firmas que cubren (las demás con
 * las mismas firmas no hacen falta: valen igual en cualquier sitio), así que
 * la primera que coincide es la más corta. Las llamadas tienen cualquier
 * número de argumentos: se arman como listas, que crecen de una en una.
 * Un conjunto de firmas es un entero de 32 bits: el bit s−1 por la firma s.
 * Con seis figuras (63 firmas) no cabe: se queda la de la minimización.
 */
function synthesize(n, ones, limit) {
  const S = (1 << n) - 1;
  if (S > 31) return null;
  const target = ones.reduce((t, sig) => (t | (1 << (sig - 1))) >>> 0, 0);
  const OPS = { union: (a, b) => (a | b) >>> 0, intersection: (a, b) => (a & b) >>> 0, exclude: (a, b) => (a ^ b) >>> 0 };
  const seen = new Set(); // conjuntos que ya tienen expresión (con su coste mínimo)
  const exprs = []; // exprs[c]: [{ f, e }] de coste c
  const lists = {}; // lists[op][k]: [{ f, args }] listas de argumentos de coste k (sin la llamada)
  const listSeen = {};
  for (const op of [...Object.keys(OPS), 'subtract']) {
    lists[op] = [];
    listSeen[op] = new Set();
  }
  let steps = 0;
  let found = null;
  const add = (c, f, e) => {
    if (f === 0 || seen.has(f)) return;
    seen.add(f);
    exprs[c].push({ f, e });
    if (f === target && !found) found = e;
  };
  for (let c = 1; c <= limit && !found; c++) {
    exprs[c] = [];
    if (c === 1) {
      for (let i = 0; i < n; i++) {
        let f = 0;
        for (let sig = 1; sig <= S; sig++) if (sig & (1 << i)) f = (f | (1 << (sig - 1))) >>> 0;
        add(1, f, V(i));
      }
    } else {
      // una llamada de coste c: lo que cuesta la llamada + una lista de dos o más argumentos
      for (const op of Object.keys(OPS)) for (const l of lists[op][c - callCost(op)] || []) if (l.args.length >= 2) add(c, l.f, { op, args: l.args });
      // subtract(base, …lo que se quita): 1 + base + la lista (su unión)
      for (let b = 1; b <= c - 2; b++) {
        for (const base of exprs[b]) {
          for (const l of lists.union[c - 1 - b] || []) {
            if (++steps > SYNTH_STEPS) return null;
            const f = (base.f & ~l.f) >>> 0;
            if (f !== base.f) add(c, f, { op: 'subtract', args: [base.e, ...l.args] });
          }
        }
      }
    }
    if (found) break;
    // las listas de coste c: una expresión sola, o una lista más barata con una expresión más
    for (const op of Object.keys(OPS)) {
      const at = (lists[op][c] = []);
      const put = (f, args) => {
        if (listSeen[op].has(f)) return;
        listSeen[op].add(f);
        at.push({ f, args });
      };
      for (const x of exprs[c]) put(x.f, [x.e]);
      for (let j = 1; j < c; j++) {
        for (const l of lists[op][c - j] || []) {
          for (const x of exprs[j]) {
            if (++steps > SYNTH_STEPS) return null;
            const f = OPS[op](l.f, x.f);
            if (f !== l.f) put(f, [...l.args, x.e]);
          }
        }
      }
    }
  }
  return found;
}

/**
 * La más corta que cubre las firmas ones, ninguna de las que no están en ones
 * ni en dc, y las de dc como salga. depth 0 prueba además «una unión de
 * figuras menos lo que sobra» (subtract(union(a, b, c), intersection(a, b, c))),
 * con lo que sobra calculado igual (un nivel).
 */
function minExpr(n, ones, dc, depth) {
  const primes = primeImplicants(n, [...ones, ...dc].sort((a, b) => a - b));
  const cover = bestCover(n, ones, primes);
  // los términos, empezando por los que tienen las primeras figuras
  const terms = cover
    .map((t) => {
      const care = ~t.mask & ((1 << n) - 1);
      return { P: bits(n, t.val), N: bits(n, care & ~t.val) };
    })
    .sort((a, b) => Math.min(...a.P) - Math.min(...b.P) || a.P.length - b.P.length);
  const cands = termCandidates(terms);
  const isOne = new Set(ones);
  const isDc = new Set(dc);
  // exclude: lo que cubre un número impar de las figuras de un grupo (y las demás dan igual)
  for (let S = 1; S < 1 << n; S++) {
    if (popcount(S) < 2) continue;
    let fits = true;
    for (let s = 1; s < 1 << n && fits; s++) {
      const odd = popcount(s & S) % 2 === 1;
      if (odd ? !isOne.has(s) && !isDc.has(s) : isOne.has(s)) fits = false;
    }
    if (fits) cands.push({ op: 'exclude', args: bits(n, S).map(V) });
  }
  // una unión de figuras menos lo que sobra: lo de fuera de la unión da igual al calcular lo que sobra
  if (depth === 0) {
    for (let S = 1; S < 1 << n; S++) {
      if (!ones.every((s) => s & S)) continue;
      const extra = [];
      const free = [...dc];
      for (let s = 1; s < 1 << n; s++) {
        if (isOne.has(s) || isDc.has(s)) continue;
        if (s & S) extra.push(s);
        else free.push(s);
      }
      if (!extra.length) continue;
      const x = minExpr(n, extra, free, depth + 1);
      const base = call('union', bits(n, S).map(V));
      // subtract(b, union(x, y)) es subtract(b, x, y)
      cands.push({ op: 'subtract', args: [base, ...(x.op === 'union' ? x.args : [x])] });
    }
  }
  const ok = cands.filter((e) => {
    for (let s = 1; s < 1 << n; s++) if (!isDc.has(s) && evalExpr(e, s) !== isOne.has(s)) return false;
    return true;
  });
  ok.sort((a, b) => exprCost(a) - exprCost(b) || firstVar(a) - firstVar(b));
  return ok[0];
}

/** El código de una expresión con los nombres de las figuras: subtract(union(a, b), c). */
export function exprCode(e, names) {
  if (e.v != null) return names[e.v];
  return `${e.op}(${e.args.map((a) => exprCode(a, names)).join(', ')})`;
}

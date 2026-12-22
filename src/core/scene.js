import { multiply, invert } from './geom.js';

// Escena: se obtiene reproduciendo la traza.
//
// La traza es la representación intermedia (qué se hizo y desde dónde). La
// escena es un resultado calculado: lista de objetos con su geometría en
// coordenadas locales, su matriz de transformación, su estilo resuelto y, para
// cada valor, de qué acción de la traza procede (`from`). El visor, la
// selección y los exportadores trabajan sobre la escena; las ediciones del
// código usan `from` para volver a la traza y de ahí al código.
//
// Pensado para traducirse a Lottie más adelante: transformaciones guardadas
// como valores, todas las figuras son trazos de Bézier (como las capas de forma de Lottie).

const DEFAULT_SIZE = { w: 600, h: 400 };
export const DEFAULT_MARGIN = 20;
const DEFAULT_BACKGROUND = '#ffffff';
export const DEFAULT_STYLE = { fill: '#ffffff', stroke: '#000000', strokeWidth: 1, dash: null, lineCap: 'round', lineJoin: 'round', strokeAlign: 'center', construction: false };
const STYLE_PROPS = Object.keys(DEFAULT_STYLE);
const fromAll = (via) => Object.fromEntries(STYLE_PROPS.map((k) => [k, { via }]));

const IDENTITY = [1, 0, 0, 1, 0, 0];

// multiply e invert viven en geom.js (también van en el Worker de blob)
export { multiply, invert };

export function apply(m, p) {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

function objectId(entry) {
  if (entry.loc == null) return `op${entry.i}`;
  const path = [...entry.stack, entry.loc].join('>');
  const iter = entry.iter.length ? '|' + entry.iter.map(([l, n]) => `${l}:${n}`).join(',') : '';
  return path + iter;
}

const pick = ({ x, y, ref }) => ({ x, y, ref });

/**
 * @param {Array} trace
 * @param {{ margin?: number }} opts  margen del documento cuando no hay size()
 * @returns {{ bounds:{x,y,w,h}, width:number, height:number, items:Array, byId:Map, autoSize:boolean }}
 */
export function buildScene(trace, { margin = DEFAULT_MARGIN, lib = null } = {}) {
  // Llamada del usuario más interna que creó cada objeto (las de la
  // biblioteca no cuentan: para el usuario, el círculo lo crea su circle(...))
  const userLoc = (entry) => {
    if (!lib) return entry.loc;
    const chain = [...entry.stack, entry.loc];
    for (let k = chain.length - 1; k >= 0; k--) if (!lib.has(chain[k])) return chain[k];
    return entry.loc;
  };
  const scene = {
    width: DEFAULT_SIZE.w,
    height: DEFAULT_SIZE.h,
    items: [],
    byId: new Map(),
    autoSize: true,
    background: DEFAULT_BACKGROUND, // fondo si el código no llama a background()
    options: {}, // lo que escribió options() (margin, dimScale, pngScale); lo demás sale de Ajustes
  };

  let st = {
    style: { ...DEFAULT_STYLE },
    from: fromAll('default'),
    matrix: IDENTITY.slice(),
    transform: [],
  };
  const saved = [];
  let path = null;
  const created = new Map(); // acción que creó cada objeto -> objeto (para «consumed»)

  const add = (entry, kind, geom, anchors, { styled = true, extra = {}, override = {}, base = null } = {}) => {
    let id = objectId(entry);
    if (scene.byId.has(id)) {
      let k = 2;
      while (scene.byId.has(`${id}#${k}`)) k++;
      id = `${id}#${k}`;
    }
    // base: el estilo de otro objeto (la primera entrada de una booleana) en lugar del activo
    const style = { ...(base ? base.style : st.style) };
    const from = { create: entry.i, ...cloneFrom(base ? base.from : st.from), transform: st.transform.slice() };
    if (base) {
      // construcción no se hereda: una entrada { construction: true } dejaría el resultado sin pintar
      style.construction = st.style.construction;
      from.construction = { ...st.from.construction };
    }
    if (styled && entry.opts) {
      for (const [k, v] of Object.entries(entry.opts)) {
        style[k] = v;
        from[k] = { via: 'opts', op: entry.i };
      }
    }
    const item = {
      id,
      kind,
      op: entry.op,
      loc: entry.loc,
      userLoc: userLoc(entry),
      lib: !!lib && lib.has(entry.loc),
      stack: entry.stack,
      iter: entry.iter,
      sc: entry.sc ?? -1,
      ...geom,
      style,
      from,
      matrix: st.matrix.slice(),
      anchors,
      ...extra,
      ...override,
    };
    // geometría de construcción (construction: true): un trazo que no se pinta;
    // los textos siempre se pintan
    if (kind === 'path' && style.construction) item.construction = true;
    created.set(entry.i, item);
    scene.items.push(item);
    scene.byId.set(id, item);
    return item;
  };

  for (const e of trace) {
    const d = e.data;
    switch (e.op) {
      case 'options':
        Object.assign(scene.options, d);
        break;
      case 'size':
        scene.width = d.w;
        scene.height = d.h;
        scene.autoSize = false;
        break;
      case 'background':
        add(e, 'background', {}, [], {
          styled: false,
          override: {
            style: { ...DEFAULT_STYLE, fill: d.color, stroke: null, strokeWidth: 0 },
            from: { create: e.i, ...fromAll('none'), fill: { via: 'call', op: e.i }, transform: [] },
            matrix: IDENTITY.slice(),
          },
        });
        break;
      case 'fill':
      case 'stroke':
        st.style[e.op] = d.color;
        st.from[e.op] = { via: 'call', op: e.i };
        break;
      case 'strokeWidth':
        st.style.strokeWidth = d.width;
        st.from.strokeWidth = { via: 'call', op: e.i };
        break;
      case 'dash':
      case 'lineCap':
      case 'lineJoin':
      case 'strokeAlign':
      case 'construction':
        st.style[e.op] = d.value;
        st.from[e.op] = { via: 'call', op: e.i };
        break;
      case 'push':
        saved.push({ style: { ...st.style }, from: cloneFrom(st.from), matrix: st.matrix.slice(), transform: st.transform.slice() });
        break;
      case 'pop':
        if (saved.length) st = saved.pop();
        break;
      case 'translate':
        st.matrix = multiply(st.matrix, [1, 0, 0, 1, d.x, d.y]);
        st.transform.push(e.i);
        break;
      case 'rotate': {
        const r = (d.deg * Math.PI) / 180;
        const c = Math.cos(r);
        const s = Math.sin(r);
        st.matrix = multiply(st.matrix, [c, s, -s, c, 0, 0]);
        st.transform.push(e.i);
        break;
      }
      case 'scale':
        st.matrix = multiply(st.matrix, [d.x, 0, 0, d.y, 0, 0]);
        st.transform.push(e.i);
        break;

      case 'point':
        add(e, 'point', { x: d.x, y: d.y }, [{ x: d.x, y: d.y, ref: e.i, op: e.i, arg: null }], {
          styled: false,
          extra: { guide: true },
        });
        break;
      // Geometría de construcción (segmento, recta, semirrecta, circunferencia):
      // no se pinta ni cuenta para el tamaño; el visor la muestra como guía.
      case 'guide':
        add(e, 'guide', { shape: d.shape, a: d.a && pick(d.a), b: d.b && pick(d.b), c: d.c && pick(d.c), r: d.r }, [], {
          styled: false,
          extra: { guide: true },
        });
        break;
      // Texto ya maquetado en el runtime: líneas con la posición de cada letra
      case 'textBox': {
        const it = add(
          e,
          'text',
          {
            box: d.box,
            point: d.point,
            content: d.content,
            face: d.face,
            family: d.family,
            weight: d.weight,
            fontStyle: d.fontStyle,
            size: d.size,
            requested: d.requested,
            minSize: d.minSize,
            fit: d.fit,
            overflowMode: d.overflowMode,
            align: d.align,
            valign: d.valign,
            lines: d.lines,
            styles: d.styles,
            markup: d.markup,
            ascent: d.ascent,
            descent: d.descent,
            bounds: d.bounds,
            cbox: d.cbox,
            clip: d.clip,
            fits: d.fits,
            overflow: d.overflow,
            truncated: d.truncated,
          },
          [],
        );
        // el texto no hereda la línea global (saldría perfilado): solo la propia
        if (!(e.opts && 'stroke' in e.opts)) {
          it.style.stroke = null;
          it.from.stroke = { via: 'none' };
        }
        // si nunca se llamó a fill(), el texto es negro (el relleno por defecto es blanco)
        if (!(e.opts && 'fill' in e.opts) && it.from.fill.via === 'default') it.style.fill = '#000000';
        break;
      }
      // Trazo: se acumula desde begin() y se convierte en figura en end()/close()
      case 'begin':
        path = { segs: [{ type: 'M', p: pick(d.p) }], anchors: [anchor(d.p, e, [0])], parts: [e.i] };
        break;
      case 'lineTo':
        path.segs.push({ type: 'L', p: pick(d.p) });
        path.anchors.push(anchor(d.p, e, [0]));
        path.parts.push(e.i);
        break;
      case 'curveTo':
        path.segs.push({ type: 'C', c1: pick(d.c1), c2: pick(d.c2), p: pick(d.p) });
        path.anchors.push(anchor(d.c1, e, [0], 'control'), anchor(d.c2, e, [1], 'control'), anchor(d.p, e, [2]));
        path.parts.push(e.i);
        break;
      case 'end':
      case 'close':
        path.parts.push(e.i);
        if (e.op === 'close') path.segs.push({ type: 'Z' });
        add(e, 'path', { segs: path.segs, closed: e.op === 'close' }, path.anchors, { extra: { parts: path.parts } });
        path = null;
        break;
      // Figura de varios contornos (calculada): un M … Z por contorno, en un solo
      // objeto; sus puntos se calculan, no se arrastran
      case 'shape': {
        const segs = [];
        const anchors = [];
        for (const c of d.contours) {
          for (const s of c) {
            if (s.type === 'C') {
              segs.push({ type: 'C', c1: pick(s.c1), c2: pick(s.c2), p: pick(s.p) });
              anchors.push(calcAnchor(s.c1, e, 'control'), calcAnchor(s.c2, e, 'control'), calcAnchor(s.p, e));
            } else {
              segs.push({ type: s.type, p: pick(s.p) });
              anchors.push(calcAnchor(s.p, e));
            }
          }
          segs.push({ type: 'Z' });
        }
        // una booleana hereda el estilo de su primera entrada (DISENO §4.5)
        const src = d.inherit != null ? created.get(d.inherit) : null;
        add(e, 'path', { segs, closed: true, contours: d.contours.length }, anchors, {
          extra: { parts: [e.i], ...(d.boolean ? { boolean: d.boolean, piece: d.piece, pieces: d.pieces } : {}) },
          base: src ? { style: src.style, from: src.from } : null,
        });
        break;
      }
      // Las entradas de una booleana pasan a construcción: ya se pintaron al
      // crearse; aquí dejan de pintarse (consumedBy: la acción de la booleana)
      case 'consumed':
        for (const op of d.ops) {
          const it = created.get(op);
          if (!it) continue;
          it.construction = true;
          it.consumedBy = e.i;
        }
        break;
      default:
        break;
    }
  }
  // Documento: el de size() o, por defecto, el contenido más un margen
  if (scene.autoSize) {
    const b = contentBounds(scene.items);
    scene.bounds = b ? documentBounds(b, scene.options.margin ?? margin) : { x: 0, y: 0, w: DEFAULT_SIZE.w, h: DEFAULT_SIZE.h };
  } else {
    scene.bounds = { x: 0, y: 0, w: scene.width, h: scene.height };
  }
  scene.width = scene.bounds.w;
  scene.height = scene.bounds.h;
  return scene;
}

/** Documento de tamaño automático: el contenido b más el margen, en enteros. */
export function documentBounds(b, margin = DEFAULT_MARGIN) {
  return {
    x: Math.floor(b.x - margin),
    y: Math.floor(b.y - margin),
    w: Math.ceil(b.x + b.w + margin) - Math.floor(b.x - margin),
    h: Math.ceil(b.y + b.h + margin) - Math.floor(b.y - margin),
  };
}

/** Puntos de muestra de la geometría (coordenadas locales). */
function samplePoints(item) {
  const N = 24;
  switch (item.kind) {
    case 'path': {
      const out = [];
      let prev = null;
      for (const s of item.segs) {
        if (s.type === 'C') {
          for (let k = 1; k <= N; k++) {
            const t = k / N;
            const u = 1 - t;
            out.push({
              x: u * u * u * prev.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.p.x,
              y: u * u * u * prev.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.p.y,
            });
          }
        } else if (s.p) {
          out.push(s.p);
        }
        if (s.p) prev = s.p;
      }
      return out;
    }
    case 'text': {
      // lo que ocupan las líneas (y la caja, si tiene ancho y alto)
      const r = [item.bounds];
      if (item.box && item.box.w != null && item.box.h != null) r.push(item.box);
      return r.flatMap((b) => [
        { x: b.x, y: b.y },
        { x: b.x + b.w, y: b.y + b.h },
      ]);
    }
    default:
      return [];
  }
}

/** Caja que contiene todo lo que se pinta (incluido medio grosor de línea). */
export function contentBounds(items) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const item of items) {
    if (item.guide || item.construction || item.kind === 'background') continue;
    const m = item.matrix;
    const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    const st = item.style;
    const reach = st.strokeAlign === 'outside' && closedShape(item) ? 1 : st.strokeAlign === 'inside' && closedShape(item) ? 0 : 0.5;
    const pad = st.stroke && st.strokeWidth > 0 ? st.strokeWidth * scale * reach : 0;
    for (const p of samplePoints(item)) {
      const q = apply(m, p);
      x0 = Math.min(x0, q.x - pad);
      y0 = Math.min(y0, q.y - pad);
      x1 = Math.max(x1, q.x + pad);
      y1 = Math.max(y1, q.y + pad);
    }
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

function anchor(p, entry, arg, role = 'vertex') {
  return { x: p.x, y: p.y, ref: p.ref, op: entry.i, arg, role };
}

/** Punto calculado por la figura (no está escrito en el código: no se arrastra). */
function calcAnchor(p, entry, role = 'vertex') {
  return { x: p.x, y: p.y, ref: null, op: entry.i, arg: null, role, calc: true };
}

function cloneFrom(f) {
  return Object.fromEntries(STYLE_PROPS.map((k) => [k, { ...f[k] }]));
}

/** ¿Tiene interior? (la línea solo puede ir por dentro o por fuera de una figura cerrada) */
export function closedShape(item) {
  return item.kind === 'text' || (item.kind === 'path' && !!item.closed);
}

/** Objetos creados por la misma línea de código (mismo nodo de llamada). */
export function siblings(scene, item) {
  return scene.items.filter((it) => !it.guide && it.userLoc === item.userLoc && it.op === item.op);
}

/** Objetos cuyo valor de `prop` procede del mismo nodo de código que `item`. */
export function sharingOrigin(scene, trace, item, prop) {
  const f = item.from[prop];
  if (!f || f.op == null) return [];
  const loc = trace[f.op].loc;
  return scene.items.filter((it) => {
    if (it.guide) return false;
    const g = it.from[prop];
    return g && g.op != null && g.via === f.via && trace[g.op].loc === loc;
  });
}

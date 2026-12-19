// Maquetación de texto: reparte un texto en líneas dentro de una caja.
//
// Mide con los datos de las fuentes incluidas (avances e interletraje
// precalculados en src/fonts/metrics.json), no con el navegador: así el
// resultado es el mismo en el Worker, en el visor, en el PNG y en los tests.
//
// El texto se trata como una lista de caracteres con estilo ({ ch, s }, s es
// el índice de su estilo). Sin marcado todos tienen el estilo 0; con marcado
// (markup: true) cada tramo lleva el suyo: negrita, cursiva, tachado,
// subrayado y color. La negrita y la cursiva cambian de cara (y de medidas).
//
// Este módulo no importa nada: se incrusta tal cual en el Worker junto al
// runtime (ver runner.js). Por eso todos sus nombres empiezan por «tx».

export const TX_FAMILIES = {
  sans: 'Inter',
  serif: 'Source Serif 4',
  condensed: 'Roboto Condensed',
  mono: 'JetBrains Mono',
};

export const TX_ALIGN = ['left', 'center', 'right', 'justify'];
export const TX_VALIGN = ['top', 'middle', 'bottom', 'baseline'];
export const TX_WRAP = ['word', 'anywhere', 'none'];
export const TX_FIT = ['none', 'shrink', 'fit'];
export const TX_OVERFLOW = ['visible', 'clip', 'ellipsis'];

const TX_EPS = 1e-6;
const TX_STEP = 0.5; // paso de la búsqueda del tamaño con fit

/** Prepara las tablas de una cara para medir rápido (se cachea en `fonts`). */
function txFace(fonts, key) {
  fonts.__cache = fonts.__cache || {};
  if (fonts.__cache[key]) return fonts.__cache[key];
  const f = fonts.faces[key];
  if (!f) return null;
  if (!fonts.__index) {
    fonts.__index = new Map();
    for (let i = 0; i < fonts.chars.length; i++) fonts.__index.set(fonts.chars[i], i);
  }
  const kern = new Map();
  for (let k = 0; k < f.kern.length; k += 3) kern.set(f.kern[k] * 1024 + f.kern[k + 1], f.kern[k + 2]);
  const face = { key, upm: f.upm, ascender: f.ascender, descender: f.descender, adv: f.adv, kern, index: fonts.__index };
  fonts.__cache[key] = face;
  return face;
}

/** Caracteres que la fuente no tiene (se dibujan como «?»). */
export function txMissing(fonts, text) {
  const index = fonts.__index || txFace(fonts, Object.keys(fonts.faces)[0]).index;
  const out = new Set();
  for (const ch of text) if (ch !== '\n' && ch !== '\t' && ch !== '\u00ad' && ch !== TX_ICON && !index.has(ch)) out.add(ch);
  return [...out];
}

// ---- marcado ---------------------------------------------------------------------

const TX_PLAIN = { b: false, i: false, s: false, u: false, c: null };
// carácter que ocupa el sitio de un icono (U+FFFC, «objeto incrustado»)
export const TX_ICON = '\ufffc';
const txStyleKey = (st) => `${+st.b}${+st.i}${+st.s}${+st.u}|${st.c ?? ''}`;

/**
 * Convierte el contenido en caracteres con estilo.
 *   **negrita**  *cursiva*  ~~tachado~~  __subrayado__  {color|texto}
 * Las marcas alternan (abren y cierran); \ delante de una marca la escribe
 * tal cual. Sin marcado, todo el texto es literal.
 * Devuelve { chars: [{ ch, s }], styles: [{ b, i, s, u, c }], open: [marcas sin cerrar] }.
 */
export function txParse(content, markup, icons = {}) {
  const text = String(content).replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  const styles = [{ ...TX_PLAIN }];
  if (!markup) return { chars: [...text].map((ch) => ({ ch, s: 0 })), styles, open: [], unknown: [] };
  const unknown = [];
  const keys = new Map([[txStyleKey(TX_PLAIN), 0]]);
  const cur = { b: false, i: false, s: false, u: false };
  const colors = [];
  const chars = [];
  const styleId = () => {
    const st = { ...cur, c: colors.length ? colors[colors.length - 1] : null };
    const k = txStyleKey(st);
    if (!keys.has(k)) {
      keys.set(k, styles.length);
      styles.push(st);
    }
    return keys.get(k);
  };
  const cs = [...text];
  for (let k = 0; k < cs.length; k++) {
    const ch = cs[k];
    const next = cs[k + 1];
    if (ch === '\\' && next !== undefined && '*~_{}|\\'.includes(next)) {
      chars.push({ ch: next, s: styleId() });
      k++;
      continue;
    }
    if (ch === '*' && next === '*') (cur.b = !cur.b), k++;
    else if (ch === '*') cur.i = !cur.i;
    else if (ch === '~' && next === '~') (cur.s = !cur.s), k++;
    else if (ch === '_' && next === '_') (cur.u = !cur.u), k++;
    else if (ch === '{' && next === ':') {
      // {:nombre:}: icono (cuenta como un carácter del ancho que diga icons)
      let j = k + 2;
      while (j < cs.length && cs[j] !== ':' && cs[j] !== '{' && cs[j] !== '}' && cs[j] !== ' ' && cs[j] !== '\n') j++;
      const name = cs.slice(k + 2, j).join('');
      if (name && cs[j] === ':' && cs[j + 1] === '}') {
        if (name in icons) chars.push({ ch: TX_ICON, s: styleId(), icon: name, w: icons[name] });
        else {
          if (!unknown.includes(name)) unknown.push(name);
          for (const c of `{:${name}:}`) chars.push({ ch: c, s: styleId() });
        }
        k = j + 1;
      } else chars.push({ ch, s: styleId() });
    } else if (ch === '{') {
      // {color|…}: el color llega hasta la primera barra
      let j = k + 1;
      while (j < cs.length && cs[j] !== '|' && cs[j] !== '}' && cs[j] !== '{' && cs[j] !== '\n') j++;
      const c = cs.slice(k + 1, j).join('').trim();
      if (cs[j] === '|' && c) {
        colors.push(c);
        k = j;
      } else chars.push({ ch, s: styleId() });
    } else if (ch === '}' && colors.length) colors.pop();
    else chars.push({ ch, s: styleId() });
  }
  const open = [];
  if (cur.b) open.push('**');
  if (cur.i) open.push('*');
  if (cur.s) open.push('~~');
  if (cur.u) open.push('__');
  if (colors.length) open.push('{…|');
  return { chars, styles, open, unknown };
}

/** Vuelve a escribir caracteres con estilo como texto (con marcado si `markup`). */
function txSerialize(chars, styles, markup) {
  if (!markup) return chars.map((c) => c.ch).join('');
  let out = '';
  let prev = TX_PLAIN;
  const close = (st) => (st.u ? '__' : '') + (st.s ? '~~' : '') + (st.i ? '*' : '') + (st.b ? '**' : '') + (st.c ? '}' : '');
  const open = (st) => (st.c ? `{${st.c}|` : '') + (st.b ? '**' : '') + (st.i ? '*' : '') + (st.s ? '~~' : '') + (st.u ? '__' : '');
  for (const c of chars) {
    const st = styles[c.s];
    if (st !== prev) {
      out += close(prev) + open(st);
      prev = st;
    }
    out += c.icon ? `{:${c.icon}:}` : '*~_{}|\\'.includes(c.ch) ? '\\' + c.ch : c.ch;
  }
  return out + close(prev);
}

// ---- medidas ---------------------------------------------------------------------

/** Ancho de unos caracteres en px (interletraje dentro de la misma cara y espaciado, sin el último). */
function txWidth(faces, cs, size, ls) {
  let w = 0;
  let prev = -1;
  let prevFace = null;
  for (const c of cs) {
    if (c.icon) {
      w += c.w * size;
      prev = -1;
      prevFace = null;
      continue;
    }
    const face = faces[c.s];
    const k = size / face.upm;
    let i = face.index.get(c.ch);
    if (i === undefined) i = face.index.get('?');
    w += face.adv[i] * k;
    if (prev >= 0 && prevFace === face) w += (face.kern.get(prev * 1024 + i) || 0) * k;
    prev = i;
    prevFace = face;
  }
  return cs.length > 1 ? w + ls * (cs.length - 1) : w;
}

/**
 * Posición de cada carácter (la misma medida que txWidth). `ws`: espacio extra
 * de cada espacio (justificado). Devuelve [{ ch, x, x1 }] en px desde el
 * inicio de la línea (x1: final del carácter, para subrayar).
 */
function txPlaceChars(faces, cs, size, ls, ws = 0) {
  const out = [];
  let x = 0;
  let prev = -1;
  let prevFace = null;
  for (const c of cs) {
    if (c.icon) {
      if (out.length) x += ls;
      out.push({ ch: TX_ICON, x, x1: x + c.w * size, s: c.s, icon: c.icon });
      x += c.w * size;
      prev = -1;
      prevFace = null;
      continue;
    }
    const face = faces[c.s];
    const k = size / face.upm;
    let i = face.index.get(c.ch);
    const draw = i === undefined ? '?' : c.ch;
    if (i === undefined) i = face.index.get('?');
    if (prev >= 0) x += (prevFace === face ? (face.kern.get(prev * 1024 + i) || 0) * k : 0) + ls;
    const x0 = x;
    x += face.adv[i] * k;
    out.push({ ch: draw, x: x0, x1: x, s: c.s });
    if (c.ch === ' ') x += ws;
    prev = i;
    prevFace = face;
  }
  return out;
}

// ---- saltos de línea ---------------------------------------------------------------

const txIsBreakAfter = (ch) => ch === '-' || ch === '\u2013' || ch === '\u2014';

/**
 * Divide en párrafos (\n) y cada párrafo en trozos entre puntos de corte.
 * Cada trozo: { cs, sep } con sep = lo que hay entre él y el siguiente:
 *   ' '   espacio (se puede cortar; si no se corta, se dibuja)
 *   ''    corte permitido sin espacio (después de - – —)
 *   'shy' guion opcional (si se corta ahí se dibuja «-»)
 */
function txParagraphs(chars) {
  const paras = [[]];
  for (const c of chars) {
    if (c.ch === '\n') paras.push([]);
    else paras[paras.length - 1].push(c);
  }
  return paras.map((para) => {
    const pieces = [];
    let word = [];
    const flushWord = () => {
      if (!word.length) return;
      let cur = [];
      for (const c of word) {
        if (c.ch === '\u00ad') {
          if (cur.length) pieces.push({ cs: cur, sep: 'shy' });
          cur = [];
          continue;
        }
        cur.push(c);
        if (txIsBreakAfter(c.ch)) {
          pieces.push({ cs: cur, sep: '' });
          cur = [];
        }
      }
      if (cur.length) pieces.push({ cs: cur, sep: ' ' });
      else if (pieces.length) pieces[pieces.length - 1].sep = ' ';
      word = [];
    };
    for (const c of para) {
      if (c.ch === ' ') {
        flushWord();
        // el espacio conserva su estilo (subrayado entre dos palabras subrayadas, no al final)
        const lastPiece = pieces[pieces.length - 1];
        if (lastPiece && !lastPiece.spc) lastPiece.spc = c;
      } else word.push(c);
    }
    flushWord();
    return pieces;
  });
}

/** Caracteres de una línea hecha con los trozos [a, b) y si se cortó al final. */
function txLineChars(pieces, a, b, broken) {
  const out = [];
  for (let k = a; k < b; k++) {
    out.push(...pieces[k].cs);
    const last = pieces[k].cs[pieces[k].cs.length - 1];
    if (k < b - 1 && pieces[k].sep === ' ') out.push(pieces[k].spc || { ch: ' ', s: last.s });
  }
  if (broken && b > a && pieces[b - 1].sep === 'shy') out.push({ ch: '-', s: out[out.length - 1].s });
  return out;
}

const txText = (cs) => cs.map((c) => c.ch).join('');

/** Parte una palabra demasiado larga en trozos que quepan (wrap: 'anywhere'). */
function txSplitWord(faces, piece, size, ls, maxW) {
  const out = [];
  let cur = [];
  for (const c of piece.cs) {
    if (cur.length && txWidth(faces, [...cur, c], size, ls) > maxW + TX_EPS) {
      out.push({ cs: cur, sep: '' });
      cur = [c];
    } else cur.push(c);
  }
  out.push({ cs: cur, sep: piece.sep });
  return out;
}

/**
 * Reparte los párrafos en líneas a un tamaño dado (voraz: cada línea admite
 * todos los trozos que quepan). Devuelve [{ cs, w, para, first, last, pieces, a, b }].
 */
function txBreak(faces, paras, o, size) {
  const ls = o.letterSpacing * size;
  const maxW = o.wrap === 'none' || o.cw == null ? Infinity : o.cw;
  const lines = [];
  paras.forEach((src, p) => {
    let pieces = src;
    if (o.wrap === 'anywhere' && maxW < Infinity) {
      pieces = [];
      for (const pc of src) {
        if (txWidth(faces, pc.cs, size, ls) > maxW + TX_EPS) pieces.push(...txSplitWord(faces, pc, size, ls, maxW));
        else pieces.push(pc);
      }
    }
    if (!pieces.length) {
      lines.push({ cs: [], w: 0, para: p, first: true, last: true, pieces, a: 0, b: 0 });
      return;
    }
    let a = 0;
    let first = true;
    while (a < pieces.length) {
      let b = a + 1;
      while (b < pieces.length) {
        const cand = txLineChars(pieces, a, b + 1, b + 1 < pieces.length);
        if (txWidth(faces, cand, size, ls) > maxW + TX_EPS) break;
        b++;
      }
      const cs = txLineChars(pieces, a, b, b < pieces.length);
      lines.push({ cs, w: txWidth(faces, cs, size, ls), para: p, first, last: b >= pieces.length, pieces, a, b });
      first = false;
      a = b;
    }
  });
  return lines;
}

/** Alto del bloque de líneas (con el espacio entre párrafos). */
function txBlockHeight(lines, o, size) {
  const lh = size * o.lineHeight;
  let h = lines.length * lh;
  for (let k = 1; k < lines.length; k++) if (lines[k].first) h += o.paragraphSpacing * size;
  return h;
}

/** ¿Caben las líneas? Devuelve { fits, wide, tall, many }. */
function txCheck(lines, o, size) {
  const wide = o.cw != null && lines.some((l) => l.w > o.cw + TX_EPS);
  const many = o.maxLines != null && lines.length > o.maxLines;
  const tall = o.ch != null && txBlockHeight(lines, o, size) > o.ch + TX_EPS;
  return { fits: !wide && !many && !tall, wide, tall, many };
}

/** Caracteres que quedan desde la línea l (para `rest`): sus trozos y los párrafos siguientes. */
function txRestChars(paras, lines, l) {
  if (l >= lines.length) return [];
  const out = [];
  const piecesChars = (pieces, from) => {
    for (let k = from; k < pieces.length; k++) {
      out.push(...pieces[k].cs);
      const last = pieces[k].cs[pieces[k].cs.length - 1];
      if (k < pieces.length - 1) {
        if (pieces[k].sep === ' ') out.push(pieces[k].spc || { ch: ' ', s: last.s });
        else if (pieces[k].sep === 'shy') out.push({ ch: '\u00ad', s: last.s });
      }
    }
  };
  // los trozos de la línea pueden ser los partidos por 'anywhere': se usan tal cual
  piecesChars(lines[l].pieces, lines[l].a);
  for (let p = lines[l].para + 1; p < paras.length; p++) {
    out.push({ ch: '\n', s: 0 });
    piecesChars(paras[p], 0);
  }
  return out;
}

/** Recorta una línea con «…» hasta que quepa en maxW. Devuelve { cs, cut } (cut: lo quitado). */
function txEllipsize(faces, cs, size, ls, maxW, always) {
  if (!always && txWidth(faces, cs, size, ls) <= maxW + TX_EPS) return { cs, cut: [] };
  let n = cs.length;
  while (n > 0) {
    const kept = cs.slice(0, n);
    while (kept.length && (kept[kept.length - 1].ch === ' ' || kept[kept.length - 1].ch === '-')) kept.pop();
    const s = kept.length ? kept[kept.length - 1].s : 0;
    const cand = [...kept, { ch: '\u2026', s }];
    if (txWidth(faces, cand, size, ls) <= maxW + TX_EPS) return { cs: cand, cut: cs.slice(n) };
    n--;
  }
  const dots = [{ ch: '\u2026', s: cs[0] ? cs[0].s : 0 }];
  return { cs: txWidth(faces, dots, size, ls) <= maxW + TX_EPS ? dots : [], cut: cs };
}

/** Cara de cada estilo: la negrita y la cursiva cambian de cara. */
export function txStyleFaces(o, styles) {
  return styles.map((st) => `${o.family}-${st.b ? 700 : o.weight}-${st.i ? 'italic' : o.fontStyle}`);
}

/**
 * Maqueta un texto.
 * @param {object} fonts  datos de src/fonts/metrics.json
 * @param {{x,y,w,h}} box  caja (w/h null: automático)
 * @param {string} content
 * @param {object} o  opciones ya validadas y con sus valores por defecto
 */
export function txLayout(fonts, box, content, o) {
  const parsed = txParse(content, o.markup, o.iconWidths || {});
  const faceKeys = txStyleFaces(o, parsed.styles);
  const faces = faceKeys.map((k) => txFace(fonts, k));
  const base = txFace(fonts, o.face);
  const [pt, pr, pb, pl] = o.padding;
  const opt = {
    ...o,
    cw: box.w == null ? null : Math.max(0, box.w - pl - pr),
    ch: box.h == null ? null : Math.max(0, box.h - pt - pb),
  };
  const paras = txParagraphs(parsed.chars);
  const empty = parsed.chars.length === 0;

  // 1) tamaño: el pedido, o el que buscan shrink / fit
  let size = o.size;
  let lines = txBreak(faces, paras, opt, size);
  let check = txCheck(lines, opt, size);
  let fitFailed = false;
  if (o.fit !== 'none' && !empty) {
    const lo = Math.min(o.minSize, o.fit === 'fit' ? o.maxSize : o.size);
    const hi = o.fit === 'fit' ? o.maxSize : o.size;
    const tryAt = (s) => {
      const ls = txBreak(faces, paras, opt, s);
      return { s, lines: ls, check: txCheck(ls, opt, s) };
    };
    let best = null;
    if (o.fit === 'shrink' && check.fits) best = { s: size, lines, check };
    else {
      const top = tryAt(hi);
      if (top.check.fits) best = top;
      else {
        // mayor tamaño de la rejilla lo + k·STEP que cabe (búsqueda binaria)
        const first = tryAt(lo);
        if (first.check.fits) {
          let a = 0;
          let b = Math.floor((hi - lo) / TX_STEP + TX_EPS);
          best = first;
          while (a < b) {
            const m = Math.ceil((a + b) / 2);
            const t = tryAt(lo + m * TX_STEP);
            if (t.check.fits) {
              a = m;
              best = t;
            } else b = m - 1;
          }
        } else {
          best = first;
          fitFailed = true;
        }
      }
    }
    size = best.s;
    lines = best.lines;
    check = best.check;
  }

  // 2) lo que sigue sin caber
  const ls = o.letterSpacing * size;
  const lh = size * o.lineHeight;
  let restChars = [];
  let truncated = false;
  if (!check.fits && o.overflow !== 'visible') {
    // líneas completas que caben en alto y en maxLines
    let keep = lines.length;
    if (o.maxLines != null) keep = Math.min(keep, o.maxLines);
    if (opt.ch != null) {
      let h = 0;
      let k = 0;
      for (; k < keep; k++) {
        h += lh + (k > 0 && lines[k].first ? o.paragraphSpacing * size : 0);
        if (h > opt.ch + TX_EPS) break;
      }
      keep = k;
    }
    const after = txRestChars(paras, lines, keep);
    if (o.overflow === 'ellipsis') {
      const shown = lines.slice(0, keep).map((l) => ({ ...l }));
      let cut = [];
      shown.forEach((l, k) => {
        const lastShown = k === shown.length - 1;
        const more = lastShown && keep < lines.length;
        if (opt.cw != null && (more || l.w > opt.cw + TX_EPS)) {
          const r = txEllipsize(faces, l.cs, size, ls, opt.cw, more);
          if (r.cs !== l.cs) {
            truncated = true;
            if (lastShown) cut = r.cut;
            l.cs = r.cs;
            l.w = txWidth(faces, l.cs, size, ls);
          }
        } else if (more) {
          l.cs = [...l.cs, { ch: '\u2026', s: l.cs.length ? l.cs[l.cs.length - 1].s : 0 }];
          l.w = txWidth(faces, l.cs, size, ls);
        }
      });
      if (keep < lines.length) truncated = true;
      if (truncated) {
        while (cut.length && cut[cut.length - 1].ch === '-') cut = cut.slice(0, -1);
        const sep = cut.length && after.length ? [{ ch: lines[keep].first ? '\n' : ' ', s: cut[cut.length - 1].s }] : [];
        restChars = [...cut, ...sep, ...after];
      }
      lines = shown;
    } else {
      truncated = keep < lines.length || check.wide;
      restChars = after;
      lines = lines.slice(0, keep);
    }
  }
  const overflow = !check.fits && o.overflow === 'visible';

  // 3) colocación
  const asc = (base.ascender * size) / base.upm;
  const desc = (-base.descender * size) / base.upm;
  const baseOff = (lh - (asc + desc)) / 2 + asc; // línea base dentro de la caja de línea
  const blockH = txBlockHeight(lines, o, size);
  let top;
  if (o.valign === 'baseline') top = box.y - baseOff;
  else if (box.h != null) {
    const cy = box.y + pt;
    top = o.valign === 'top' ? cy : o.valign === 'middle' ? cy + (opt.ch - blockH) / 2 : cy + opt.ch - blockH;
  } else top = o.valign === 'top' ? box.y + pt : o.valign === 'middle' ? box.y - blockH / 2 : box.y - pb - blockH;

  const out = [];
  let y = top;
  lines.forEach((l, k) => {
    if (k > 0 && l.first) y += o.paragraphSpacing * size;
    let x;
    let ws = 0;
    if (box.w != null) {
      const cx = box.x + pl;
      const free = opt.cw - l.w;
      if (o.align === 'center') x = cx + free / 2;
      else if (o.align === 'right') x = cx + free;
      else x = cx;
      if (o.align === 'justify' && !l.last && free > 0) {
        const spaces = l.cs.filter((c) => c.ch === ' ').length;
        if (spaces) ws = free / spaces;
      }
    } else {
      x = o.align === 'center' ? box.x - l.w / 2 : o.align === 'right' ? box.x - pr - l.w : box.x + pl;
    }
    out.push({ text: txText(l.cs), cs: l.cs, x, y: y + baseOff, width: ws ? opt.cw : l.w, ws });
    y += lh;
  });

  let bx = Infinity;
  let bw = 0;
  for (const l of out) bx = Math.min(bx, l.x);
  for (const l of out) bw = Math.max(bw, l.x + l.width - bx);
  if (!out.length) bx = box.w != null ? box.x + pl + (o.align === 'center' ? opt.cw / 2 : o.align === 'right' ? opt.cw : 0) : box.x;
  const bounds = { x: bx, y: top, w: bw, h: blockH };
  const last = out[out.length - 1];
  const end = last ? [last.x + last.width, last.y] : [bx, top + baseOff];
  const cbox = {
    x: box.w != null ? box.x + pl : bounds.x,
    y: box.h != null ? box.y + pt : bounds.y,
    w: opt.cw != null ? opt.cw : bounds.w,
    h: opt.ch != null ? opt.ch : bounds.h,
  };

  return {
    size,
    shrunk: size !== o.size,
    fits: check.fits,
    overflow,
    truncated,
    rest: txSerialize(restChars, parsed.styles, o.markup),
    lines: out,
    lineCount: out.length,
    bounds,
    box: cbox,
    end,
    styles: parsed.styles,
    faceKeys,
    plain: txText(parsed.chars),
    // para los avisos
    why: { ...check, fitFailed, open: parsed.open, unknownIcons: parsed.unknown },
    ascent: asc,
    descent: desc,
    letterSpacing: ls,
  };
}

/**
 * Datos para pintar una línea ya maquetada: el texto que se dibuja, la x de
 * cada carácter, tramos de estilo [[desde, estilo], …] y las rayas de
 * subrayado / tachado [[x0, x1, y, grosor, estilo], …] (relativas a la línea).
 */
export function txPaint(fonts, L, line) {
  const faces = L.faceKeys.map((k) => txFace(fonts, k));
  const g = txPlaceChars(faces, line.cs, L.size, L.letterSpacing, line.ws);
  const runs = [];
  g.forEach((c, j) => {
    if (!runs.length || runs[runs.length - 1][1] !== c.s) runs.push([j, c.s]);
  });
  const deco = [];
  const th = Math.max(0.5, L.size * 0.06);
  for (const kind of ['u', 's']) {
    let start = -1;
    for (let j = 0; j <= g.length; j++) {
      const on = j < g.length && L.styles[g[j].s][kind];
      const same = on && start >= 0 && g[j].s === g[start].s;
      if (start >= 0 && !same) {
        // un tramo seguido con la misma raya y el mismo estilo
        const y = kind === 'u' ? L.size * 0.14 : -L.size * 0.3;
        deco.push([g[start].x, g[j - 1].x1, y, th, g[start].s]);
        start = -1;
      }
      if (on && start < 0) start = j;
    }
  }
  const icons = g.filter((c) => c.icon).map((c) => ({ name: c.icon, x: c.x, w: c.x1 - c.x, s: c.s }));
  return { t: g.map((c) => c.ch).join(''), gx: g.map((c) => Math.round(c.x * 100) / 100), runs, deco, icons };
}

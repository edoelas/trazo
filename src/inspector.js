// Inspector del objeto seleccionado. Pensado para cambiar propiedades:
//  - Arriba, los avisos (la última edición que falló, el texto que no cabe,
//    los objetos que salen de una función o de un bucle) y una línea con el
//    origen: botones que llevan a la línea del código.
//  - Debajo, carpetas de Tweakpane con lo que se puede editar: los parámetros
//    de la forma, el estilo y las medidas. Los parámetros que no son literales
//    del código se ven en gris con un candado que explica por qué.
//  - Al final, plegado, lo calculado y la identidad del objeto.

import { Pane } from 'tweakpane';
import * as Essentials from '@tweakpane/plugin-essentials';
import { siblings, sharingOrigin, closedShape } from './core/scene.js';
import { CAP_LABELS, JOIN_LABELS, ALIGN_LABELS, parseDash, formatDash } from './stroke-options.js';
import { describeOrigin, outerCall, localTarget } from './core/edits.js';
import { cssToHex } from './color.js';
import { geometryParams } from './core/params.js';
import { CONVERT } from './core/constraints.js';
import { constraintList } from './core/sketch.js';
import { icon } from './icons.js';

const KIND_LABEL = {
  path: 'Trazo',
  point: 'Punto',
  guide: 'Guía',
  background: 'Fondo',
  text: 'Texto',
};

const PROPS = [
  ['fill', 'Relleno'],
  ['stroke', 'Línea'],
  ['strokeWidth', 'Grosor'],
  ['dash', 'Discontinua'],
  ['lineCap', 'Extremos'],
  ['lineJoin', 'Esquinas'],
  ['strokeAlign', 'Posición'],
];
const CHOICES = { lineCap: CAP_LABELS, lineJoin: JOIN_LABELS, strokeAlign: ALIGN_LABELS };

const SHAPE_TITLE = {
  point: 'Punto',
  line: 'Línea',
  polyline: 'Sucesión de líneas',
  polygon: 'Polígono',
  circle: 'Circunferencia',
  ellipse: 'Elipse',
  rect: 'Rectángulo',
  guide: 'Construcción',
  text: 'Texto',
  shape: 'Parámetros',
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtN = (v) => String(Math.round(v * 100) / 100);
/** Filas que ocupará un texto de solo lectura (aprox. 34 caracteres por fila). */
const rowsFor = (text) => Math.min(6, Math.max(1, Math.ceil(text.length / 34)));

export class Inspector {
  /**
   * @param {HTMLElement} el
   * @param {{ jump(line), style(item, prop, value, mode, phase), geometry(item, key, values, phase) }} cb
   */
  constructor(el, cb) {
    this.el = el;
    this.cb = cb;
    this.others = 0; // cuántos objetos más hay seleccionados
    this.propMode = {}; // dónde escribir cada propiedad de estilo, si hay dos sitios
    this.busy = false;
    this.deferred = null;
    this.message = '';
    this.pane = null;
    this.expanded = new Map(); // carpetas plegadas o abiertas por el usuario (por título)
    this.openWhy = null; // candado abierto (se conserva al volver a pintar)
    // al mostrarse o cambiar de ancho, los textos se reajustan
    let lastW = 0;
    new ResizeObserver(() => {
      if (el.offsetWidth !== lastW) {
        lastW = el.offsetWidth;
        this._fitTexts();
      }
    }).observe(el);
    // los botones que llevan a una línea del código llevan data-line
    el.addEventListener('click', (e) => {
      const cv = e.target.closest('[data-convert]');
      if (cv) this.cb.convert?.(Number(cv.dataset.convert));
      const a = e.target.closest('[data-line]');
      if (a) this.cb.jump(Number(a.dataset.line));
      const w = e.target.closest('[data-why]');
      if (w) {
        e.stopPropagation();
        this._toggleWhy(w.dataset.why);
      }
    });
  }

  /** Muestra una restricción keep…() (clave «id:n»); null vuelve al objeto/escena. */
  showConstraint(key, run) {
    this.consKey = key;
    this.deferred = [key ? { __cons: key } : null, run];
    if (!this.busy) this._rerender();
  }

  setMessage(text) {
    this.message = text || '';
    if (this.msgEl) {
      this.msgEl.querySelector('p').textContent = this.message;
      this.msgEl.hidden = !this.message;
    }
  }

  update(item, run) {
    if (!item && this.consKey && run && run.sketch) item = { __cons: this.consKey };
    else this.consKey = null;
    this.deferred = [item, run];
    if (this.busy) return;
    this._rerender();
  }

  _rerender() {
    if (!this.deferred) return;
    const [item, run] = this.deferred;
    const id = item ? (item.__cons ? `cons:${item.__cons}` : item.id) : null;
    const same = !!item && this.lastItemId === id;
    if (!same) {
      this.openWhy = null;
      this.propMode = {};
    }
    // al editar el mismo objeto, el panel se rehace sin moverse de donde estaba
    this.keepScroll = same ? this.el.scrollTop : 0;
    this.lastItemId = id;
    this.pane?.dispose();
    this.el.innerHTML = '<div class="insp-head"></div><div class="insp-tp"></div>';
    this.notes = [];
    if (this.others && item && !item.__cons) {
      this._note('info', `Y ${this.others === 1 ? 'otro objeto seleccionado' : `${this.others} objetos más seleccionados`}. Aquí ves el último elegido; Relleno y Trazo de la barra, arrastrar y Supr actúan sobre todos. Mayús+clic añade o quita.`);
    }
    this.origin = null;
    this.convert = null;
    this.reasons = new Map();
    this.whyBlade = null;
    const cons = item && item.__cons ? constraintList(run).find((c) => c.key === item.__cons) || null : undefined;
    const title = cons !== undefined ? `Restricción${cons ? ' · ' + cons.label : ''}` : item ? this._title(item, run) : 'Escena';
    const what = document.getElementById('details-what');
    if (what) what.textContent = title;
    this.pane = new Pane({ container: this.el.lastChild });
    this.pane.registerPlugin(Essentials);
    this.pane.element.dataset.kind = cons !== undefined ? 'constraint' : item ? item.kind : 'scene';
    if (cons !== undefined) this._buildConstraint(cons, run);
    else if (item) this._build(item, run);
    else this._buildEmpty(run);
    this._renderHead();
    if (this.openWhy) {
      const k = this.openWhy;
      this.openWhy = null;
      this._toggleWhy(k);
    }
    this.el.scrollTop = this.keepScroll;
    this._fitTexts();
  }

  /** Los textos de solo lectura ocupan justo lo que necesitan. */
  _fitTexts() {
    requestAnimationFrame(() => {
      if (!this.el.offsetWidth) return; // oculto (móvil, otra pestaña): al mostrarse
      for (const ta of this.el.querySelectorAll('.insp-text textarea')) {
        ta.style.height = 'auto';
        ta.style.height = ta.scrollHeight + 2 + 'px';
      }
      if (this.keepScroll) this.el.scrollTop = this.keepScroll;
      this.keepScroll = 0;
    });
  }

  _title(item, run) {
    const libShape = item.lib ? [...item.stack].map((id) => run.calls.get(id)).filter((c) => c && !c.__lib).pop() : null;
    const call = run.calls.get(item.loc);
    const name = call && call.__name ? ` ${call.__name}` : '';
    if (libShape) return `${libShape.callee.name}()${name}`;
    return (item.kind === 'path' && item.closed ? 'Forma' : KIND_LABEL[item.kind] || item.kind) + name;
  }

  /** Carpeta que recuerda si el usuario la plegó. */
  _folder(parent, title, { expanded = true, key = title } = {}) {
    const f = parent.addFolder({ title, expanded: this.expanded.has(key) ? this.expanded.get(key) : expanded });
    f.on('fold', (ev) => this.expanded.set(key, ev.expanded));
    return f;
  }

  /** Aviso para la cabecera: kind 'warn' (algo va mal) o 'info' (conviene saberlo). */
  _note(kind, text, links = []) {
    this.notes.push({ kind, text, links });
  }

  /** Cabecera: aviso de la última edición, avisos del objeto y su origen. */
  _renderHead() {
    const link = (l) => `<button type="button" class="insp-link" data-line="${l.line}" title="Ir a la línea ${l.line}">${esc(l.text)}</button>`;
    const note = (n, extra = '') =>
      `<div class="insp-note" data-kind="${n.kind}"${extra}>${icon(n.kind === 'warn' ? 'warning' : 'info')}<p>${esc(n.text)}${n.links.length ? ' ' + n.links.map(link).join(' ') : ''}</p></div>`;
    let html = note({ kind: 'warn', text: this.message, links: [] }, ' data-msg role="alert"');
    html += this.notes.map((n) => note(n)).join('');
    if (this.origin) {
      const [first, ...rest] = this.origin;
      html += `<div class="insp-origin" data-group="origin"><span class="insp-origin-l">Creado en</span> ${link(first)}${rest.map((l) => `<span class="insp-origin-sep">desde</span> ${link(l)}`).join('')}</div>`;
    }
    if (this.convert) {
      const c = this.convert;
      html += `<div class="insp-convert"><button type="button" data-convert="${c.id}" title="Cambia la llamada por ${c.to}()">${icon(c.to === 'segment' || c.to === 'circleAround' ? 'construction' : 'toolLine')} ${esc(c.label)}</button></div>`;
    }
    const head = this.el.firstChild;
    head.innerHTML = html;
    head.hidden = !html;
    this.msgEl = head.querySelector('[data-msg]');
    this.msgEl.hidden = !this.message;
  }

  /** Texto de solo lectura (para avisos y explicaciones). */
  _text(parent, label, text, cls = '') {
    const b = parent.addBinding({ text }, 'text', { readonly: true, multiline: true, rows: rowsFor(text), label, interval: 0 });
    b.element.classList.add('insp-text');
    if (!label) b.element.classList.add('insp-full');
    if (cls) b.element.classList.add(cls);
    return b;
  }

  /** Botón que lleva a una línea del código. */
  _jump(parent, label, title, line) {
    const b = parent.addButton({ label, title });
    if (line) b.element.dataset.line = String(line);
    b.element.classList.add('insp-jump');
    return b;
  }

  /** Una restricción del boceto: su valor, lo que relaciona, si se cumple. */
  _buildConstraint(c, run) {
    const p = this.pane;
    if (!c) {
      this._text(p, '', 'Esta restricción ya no está en el código.', 'insp-help');
      return;
    }
    if (run.sketch.unstable) this._note('warn', 'Las restricciones cambian según dónde quedan los puntos (dependen de un if o de una medida): el motor no ha podido dejarlas quietas.');
    else if (!c.ok) this._note('warn', `No se cumple (se desvía ${fmtN(c.residual)}): choca con otras restricciones. Quita alguna o cambia su valor.`);
    if (c.line) this.origin = [{ text: `keep${c.raw.kind.charAt(0).toUpperCase() + c.raw.kind.slice(1)}() · línea ${c.line}`, line: c.line }];
    const f = this._folder(p, c.label, { key: 'cons' });
    f.element.dataset.group = 'constraint';
    if (c.value != null) {
      const label = c.kind === 'angle' ? 'ángulo (°)' : 'distancia';
      const b = f.addBinding({ v: c.value }, 'v', { label, disabled: !c.valueEdit, format: fmtN, min: c.kind === 'distance' ? 0 : undefined });
      b.element.dataset.cons = 'value';
      b.on('change', (ev) => {
        if (!ev.last) this._begin();
        this.cb.constraintValue(c.key, ev.value, ev.last ? 'end' : 'input');
        if (ev.last) this._finish();
      });
      if (!c.valueEdit) this._explain(f, b, 'cons.value', [c.reason], label);
    }
    this._text(f, 'relaciona', c.names);
    this._text(f, 'estado', c.ok ? 'se cumple' : `no se cumple (desvío ${fmtN(c.residual)})`, c.ok ? '' : 'insp-bad');
    const del = f.addButton({ title: 'Quitar restricción', label: '' });
    del.element.classList.add('insp-full', 'insp-danger');
    del.element.dataset.cons = 'delete';
    del.on('click', () => this.cb.constraintDelete(c.key));
    const sk = run.sketch;
    const free = sk.total;
    this._text(p, '', `Dibujo: ${sk.constraints.length} restricción${sk.constraints.length === 1 ? '' : 'es'}${free == null ? '' : ` · ${free === 0 ? 'todo definido' : `${free === 1 ? "queda 1 grado" : `quedan ${free} grados`} de libertad`}`}. Los puntos libres que mueve el motor son los point(x, y) con números escritos; sus números son la posición de partida.`, 'insp-help');
  }

  _buildEmpty(run) {
    const n = run && run.scene ? run.scene.items.filter((i) => !i.guide).length : 0;
    const p = this.pane;
    p.addBinding({ n }, 'n', { readonly: true, label: 'objetos', format: (v) => String(v), interval: 0 }).element.classList.add('insp-text');
    this._text(
      p,
      '',
      'Haz clic en un objeto del visor para ver de qué línea viene, su geometría y su estilo. Los puntos creados con point(x, y) se pueden arrastrar.',
      'insp-help',
    );
  }

  _build(item, run) {
    const L = (loc) => run.calls.get(loc)?.loc.start.line;

    // ---- origen (cabecera): solo el código del usuario, la biblioteca no se muestra
    const isLib = (id) => !!run.calls.get(id)?.__lib;
    const chain = [...item.stack, item.loc].filter((id) => !isLib(id));
    const libCall = item.lib ? run.calls.get(chain[chain.length - 1]) : null; // p. ej. circle(...)
    const creator = chain[chain.length - 1];
    const creatorText = item.lib ? `${libCall?.callee.name}()` : `${item.op}()`;
    const conv = libCall && chain.length === 1 ? CONVERT[libCall.callee.name] : null;
    if (conv) this.convert = { id: creator, label: conv.label, to: conv.to };
    this.origin = [
      { text: `${creatorText} · línea ${L(creator)}`, line: L(creator) },
      ...chain
        .slice(0, -1)
        .reverse()
        .map((loc) => ({ text: `${run.calls.get(loc)?.callee.name || '?'}() · línea ${L(loc)}`, line: L(loc) })),
    ];

    // ---- avisos: de dónde salen los cambios que se hagan aquí
    const outer = item.kind === 'guide' ? null : outerCall(item, run);
    // una llamada directa a la biblioteca (rect(), circle()…) no necesita aviso
    const userFnsAll = chain.slice(0, item.lib ? -1 : undefined).filter((id) => id !== item.loc);
    if (outer && (!item.lib || userFnsAll.length)) {
      const userFns = chain.slice(0, item.lib ? -1 : undefined).filter((id) => id !== item.loc);
      const fnName = userFns.length ? run.calls.get(userFns[userFns.length - 1])?.callee.name : null;
      const by = item.lib
        ? `Dibujado por ${libCall?.callee.name}() de la biblioteca estándar${fnName ? `, desde tu función ${fnName}()` : ''}.`
        : `Dibujado por la función ${fnName || ''}().`;
      this._note('info', `${by} Supr borra la llamada ${outer.name}() de la línea ${outer.line}, no la función.`);
    }
    const sib = siblings(run.scene, item);
    if (sib.length > 1) {
      const loops = item.iter.filter(([lid]) => !run.loops.get(lid)?.__lib);
      const where = loops.map(([lid, n]) => `vuelta ${n + 1} del bucle de la línea ${run.loops.get(lid).loc.start.line}`).join(', ');
      this._note(
        'info',
        `Esta línea crea ${sib.length} objetos${where ? ' (este es la ' + where + ')' : ''}: cambiarla los cambia a todos.`,
        loops.map(([lid]) => {
          const line = run.loops.get(lid).loc.start.line;
          return { text: `bucle · línea ${line}`, line };
        }),
      );
    }

    // ---- propiedades: la forma, el estilo y las medidas
    const g = item.kind === 'background' ? null : geometryParams(item, run);
    if (g) this._geometry(item, g);
    if (item.kind !== 'point' && item.kind !== 'guide') this._style(item, run, sib);
    if (g && g.measures.length) {
      const mf = this._folder(this.pane, 'Medidas');
      mf.element.dataset.group = 'measures';
      for (const r of g.measures) this._row(item, mf, r);
    }

    // ---- más información (plegada): lo calculado y la identidad
    const cf = this._folder(this.pane, 'Más información', { expanded: false, key: 'info' });
    cf.element.dataset.group = 'info';
    for (const r of g ? g.info : []) {
      if (!r.transform) {
        this._row(item, cf, r);
        continue;
      }
      for (const t of r.transform) {
        const b = this._jump(cf, r.label, `${t.text} · línea ${t.line}`, t.line);
        this._explain(cf, b, `${r.key}.${t.line}`, [r.reason], r.label);
      }
    }
    cf.addBinding({ id: item.id }, 'id', { readonly: true, label: 'identidad', interval: 0 }).element.classList.add('insp-text', 'insp-id');
  }

  // ---- geometría --------------------------------------------------------------------

  /** Un parámetro: punto 2D, o uno o varios números. */
  _row(item, parent, r) {
    const emit = (key, vals, last) => {
      if (!last) this._begin();
      this.cb.geometry(item, key, vals.slice(), last ? 'end' : 'input');
      if (last) this._finish();
    };
    const vals = r.fields.map((f) => f.v);
    const reasons = [r.reason, ...r.fields.filter((f) => !f.editable).map((f) => f.reason)];
    const isPoint = r.fields.length === 2 && r.fields[0].name === 'x' && r.fields[1].name === 'y';
    const all = r.fields.every((f) => f.editable);
    const none = r.fields.every((f) => !f.editable);
    if (isPoint && (all || none)) {
      const b = parent.addBinding({ p: { x: vals[0], y: vals[1] } }, 'p', {
        label: r.label,
        disabled: none,
        picker: 'popup',
        x: { format: fmtN },
        y: { format: fmtN, inverted: true },
      });
      b.element.dataset.geo = r.key;
      b.on('change', (ev) => emit(r.key, [ev.value.x, ev.value.y], ev.last));
      if (none) this._explain(parent, b, r.key, reasons, r.label);
      return;
    }
    r.fields.forEach((f, n) => {
      const multi = r.fields.length > 1;
      const label = !multi ? r.label : isPoint ? `${r.label}.${f.name}` : /^h\d/.test(r.key) ? f.name : `${r.label} ${f.name}`;
      const opts = { label, disabled: !f.editable, format: fmtN };
      if (f.min != null) opts.min = f.min;
      if (f.step != null) opts.step = f.step;
      const b = parent.addBinding({ v: f.v }, 'v', opts);
      b.element.dataset.geo = r.key;
      b.element.dataset.f = String(n);
      b.on('change', (ev) => {
        vals[n] = ev.value;
        emit(r.key, vals, ev.last);
      });
      if (!f.editable) this._explain(parent, b, `${r.key}.${n}`, [r.reason, f.reason], label);
    });
  }

  /** La forma: sus parámetros (y los vértices, en una subcarpeta). */
  _geometry(item, g) {
    if (item.kind === 'guide') {
      const what = { segment: 'Segmento', line: 'Recta', ray: 'Semirrecta', circle: 'Circunferencia' }[item.shape] || 'Guía';
      this._note('info', `${what} de construcción: no se pinta ni se exporta. Sirve para calcular puntos (cortes, paralelas, tangentes…). En el visor se ve en discontinua; «Ver construcción» la oculta.`);
    }
    if (!g.rows.length && g.type !== 'text') return;
    const vertexRows = g.rows.filter((r) => /^(vértice|control) /.test(r.label) || /^h\d+\.\d+$/.test(r.key));
    const otherRows = g.rows.filter((r) => !vertexRows.includes(r));
    const main = this._folder(this.pane, g.fn ? `${SHAPE_TITLE[g.type]} · ${g.fn}()` : SHAPE_TITLE[g.type], { key: 'shape' });
    main.element.dataset.group = 'geometry';
    main.element.dataset.shape = g.type;
    if (g.type === 'text') this._textInfo(main, item);
    for (const r of g.type === 'line' ? g.rows : otherRows) this._row(item, main, r);
    if (g.type !== 'line' && vertexRows.length && !otherRows.length && g.type !== 'text') {
      // solo vértices: van directamente en la carpeta de la forma
      main.element.dataset.group = 'vertices';
      for (const r of vertexRows) this._row(item, main, r);
    } else if (g.type !== 'line' && vertexRows.length) {
      const nv = vertexRows.filter((r) => !/^control /.test(r.label)).length;
      const vf = this._folder(main, `Vértices (${nv})`, { key: 'vertices', expanded: vertexRows.length <= 12 });
      vf.element.dataset.group = 'vertices';
      for (const r of vertexRows) this._row(item, vf, r);
    }
  }

  /** Texto: fuente y maquetación, y aviso si no cabe. */
  _textInfo(parent, item) {
    const fam = { sans: 'Inter', serif: 'Source Serif 4', condensed: 'Roboto Condensed', mono: 'JetBrains Mono' }[item.family] || item.family;
    const font = `${fam} · ${item.weight === 700 ? 'negrita' : 'normal'}${item.fontStyle === 'italic' ? ' · cursiva' : ''}`;
    const line = (label, v) => parent.addBinding({ v }, 'v', { readonly: true, label, interval: 0 }).element.classList.add('insp-text');
    line('fuente', font);
    const lay = [`${item.align}`, item.valign, item.fit !== 'none' ? `fit: ${item.fit}` : null, item.overflowMode !== 'visible' ? `overflow: ${item.overflowMode}` : null, item.markup ? 'marcado' : null]
      .filter(Boolean)
      .join(' · ');
    line('ajuste', lay);
    if (!item.fits) {
      const what = item.overflow ? 'se sale de la caja (marca roja en el visor)' : item.overflowMode === 'ellipsis' ? 'se ha cortado con «…»' : 'se ha recortado';
      this._note('warn', `El texto no cabe: ${what}. Usa fit: 'shrink' para reducirlo, agranda la caja o acorta el texto. La consola dice por qué.`);
    }
  }

  // ---- estilo -----------------------------------------------------------------------

  // Cada propiedad dice dónde se escribe su cambio y a cuántos objetos llega.
  // Solo si hay dos sitios posibles (la llamada que crea el objeto y otro donde
  // se define el valor: un fill(), un stroke() o el parámetro de una función)
  // se ofrecen los dos, cada uno con su línea y su alcance; por defecto, el que
  // cambia menos objetos.
  _style(item, run, sib) {
    const sf = this._folder(this.pane, 'Estilo');
    sf.element.dataset.group = 'style';
    const bg = item.kind === 'background';
    const objs = (n) => (n === 1 ? '1 objeto' : `${n} objetos`);
    const t = bg ? null : localTarget(item, run);
    const here = t
      ? {
          where: `${t.call.callee.name || '?'}() · línea ${t.call.loc.start.line}`,
          line: t.call.loc.start.line,
          n: sib.filter((it) => {
            const u = localTarget(it, run);
            return u && u.call === t.call && u.idx === t.idx;
          }).length || 1,
        }
      : null;
    // lo que no cambia nada en este objeto no se ofrece: sin línea, nada de la
    // línea; los extremos, en líneas abiertas o discontinuas; dentro y fuera, en figuras cerradas
    const lined = !!item.style.stroke && item.style.strokeWidth > 0;
    const props = bg
      ? PROPS.slice(0, 1)
      : PROPS.filter(([p]) => {
          if (p === 'fill' || p === 'stroke' || p === 'strokeWidth') return true;
          if (!lined) return false;
          if (p === 'lineCap') return !closedShape(item) || !!item.style.dash;
          if (p === 'strokeAlign') return closedShape(item);
          return true;
        });
    props.forEach(([prop, label], k) => {
      const value = item.style[prop];
      const f = item.from[prop];
      const o = describeOrigin(item, prop, run);
      const inCall = o.via === 'opts' && t && o.target === t.call && !o.param; // ya está en la propia llamada
      const def =
        o.possible && !inCall
          ? {
              where: o.param ? `${o.fn}() · línea ${o.paramLine}` : f.via === 'opts' ? `opciones · línea ${o.line}` : `${run.trace[f.op].op}() · línea ${o.line}`,
              line: o.param ? o.paramLine : o.line,
              n: bg ? 1 : this._originCount(item, prop, o, run),
            }
          : null;
      let mode = null;
      if (bg) mode = o.possible ? 'origin' : null;
      else if (here && def && !bg) mode = this.propMode[prop] || (def.n < here.n ? 'origin' : 'local');
      else if (here) mode = 'local';
      else if (def) mode = 'origin';
      const locked = mode ? null : o.reason || 'No se puede cambiar desde aquí';
      const send = (v, last) => {
        if (!last) this._begin();
        this.cb.style(item, prop, v, mode, last ? 'end' : 'input');
        if (last) this._finish();
      };
      if (k > 0) sf.addBlade({ view: 'separator' });

      let blade;
      if (prop === 'strokeWidth') {
        blade = sf.addBinding({ v: value }, 'v', { label, min: 0, step: 0.5, disabled: !!locked });
        blade.on('change', (ev) => send(ev.value, ev.last));
      } else if (prop === 'dash') {
        // en veces el grosor: «3, 2» es 3 dibujado y 2 vacío; vacío es continua
        const obj = { v: formatDash(value) };
        blade = sf.addBinding(obj, 'v', { label, disabled: !!locked });
        blade.element.title = 'Longitudes en veces el grosor, alternando dibujado y vacío: «3, 2». Vacío: continua. El botón Trazo de la barra tiene patrones habituales.';
        const input = blade.element.querySelector('input');
        if (input) input.placeholder = 'continua · p. ej. 3, 2';
        blade.on('change', (ev) => {
          let d;
          try {
            d = parseDash(ev.value);
          } catch (e) {
            this.setMessage(`Discontinua: ${e.message}`);
            return;
          }
          this.cb.style(item, prop, d, mode, 'end');
        });
      } else if (CHOICES[prop]) {
        const options = Object.fromEntries(Object.entries(CHOICES[prop]).map(([v, l]) => [l, v]));
        blade = sf.addBinding({ v: value }, 'v', { label, options, disabled: !!locked });
        blade.on('change', (ev) => this.cb.style(item, prop, ev.value, mode, 'end'));
      } else {
        const obj = { color: value ? cssToHex(value) || '#000000' : '#000000', none: !value };
        blade = sf.addBinding(obj, 'color', { label, disabled: !!locked || obj.none });
        blade.on('change', (ev) => send(ev.value, ev.last));
        const none = sf.addBinding(obj, 'none', { label: prop === 'fill' ? 'sin relleno' : 'sin línea', disabled: !!locked });
        none.element.dataset.none = prop;
        none.element.classList.add('insp-sub-blade');
        none.on('change', (ev) => this.cb.style(item, prop, ev.value ? null : obj.color, mode, 'end'));
      }
      blade.element.dataset.prop = prop;
      if (locked) {
        this._explain(sf, blade, 'style.' + prop, [locked], label);
        return;
      }

      if (here && def && !bg) {
        // dos sitios: se elige, viendo la línea y el alcance de cada uno
        const cells = [
          { value: 'local', ...here, tip: `Escribe ${prop} en las opciones de ${here.where}: cambia ${objs(here.n)}` },
          { value: 'origin', ...def, tip: `Cambia el valor en ${def.where}: cambia ${objs(def.n)}` },
        ];
        const grid = sf.addBlade({
          view: 'radiogrid',
          groupName: 'insp-target-' + prop,
          size: [2, 1],
          cells: (x) => ({ title: cells[x].where, value: cells[x].value }),
          label: '',
          value: mode,
        });
        grid.element.dataset.modes = prop;
        grid.element.classList.add('insp-full', 'insp-target');
        grid.element.querySelectorAll('label').forEach((l, n) => {
          const c = cells[n];
          l.dataset.mode = c.value;
          l.title = c.tip;
          const b = l.querySelector('.tp-radv_b');
          if (b) b.innerHTML = `<span class="insp-mode-t">cambia ${esc(objs(c.n))}</span><span class="insp-mode-s">${esc(c.where)}</span>`;
        });
        grid.on('change', (ev) => {
          this.propMode[prop] = ev.value;
          setTimeout(() => this._rerender(), 0);
        });
      } else {
        // un solo sitio: se dice cuál (y lleva a la línea)
        const w = mode === 'local' ? here : def;
        const jb = this._jump(sf, '', `se escribe en ${w.where} · ${objs(w.n)}`, w.line);
        jb.element.classList.add('insp-where', 'insp-full');
      }
    });
  }

  /** Objetos que cambian si se cambia esta propiedad donde se define. */
  _originCount(item, prop, origin, run) {
    let share = sharingOrigin(run.scene, run.trace, item, prop);
    // si llega por un parámetro, solo cuenta lo que sale de la misma llamada
    if (origin.param) share = share.filter((it) => describeOrigin(it, prop, run).node === origin.node);
    return share.length;
  }

  /** A cuántos objetos llega un cambio. */
  _scope(parent, text) {
    const b = parent.addBinding({ n: text }, 'n', { readonly: true, label: '', interval: 0 });
    b.element.classList.add('insp-text', 'insp-full', 'insp-scope');
    return b;
  }

  // ---- candados ---------------------------------------------------------------------

  /** Candado junto a la etiqueta de un control bloqueado; el motivo se abre debajo. */
  _explain(parent, blade, key, reasons, label) {
    reasons = [...new Set(reasons.filter(Boolean))];
    if (!reasons.length) return;
    const el = blade.element;
    el.classList.add('insp-locked');
    el.title = reasons.join('\n');
    const lbl = el.querySelector('.tp-lblv_l') || el;
    lbl.insertAdjacentHTML(
      'beforeend',
      `<button type="button" class="insp-lock" data-why="${esc(key)}" aria-expanded="false" aria-label="Por qué no se puede cambiar ${esc(label)}" title="Por qué no se puede cambiar">${icon('lock')}</button>`,
    );
    this.reasons.set(key, { parent, blade, label, reasons });
  }

  _toggleWhy(key) {
    const info = this.reasons && this.reasons.get(key);
    const was = this.openWhy;
    if (this.whyBlade) {
      this.whyBlade.dispose();
      this.whyBlade = null;
    }
    for (const b of this.el.querySelectorAll('button[data-why]')) b.setAttribute('aria-expanded', 'false');
    this.openWhy = null;
    if (!info || was === key) return;
    const index = info.parent.children.indexOf(info.blade) + 1;
    const text = info.reasons.join(' · ');
    const b = info.parent.addBinding({ text }, 'text', { readonly: true, multiline: true, rows: rowsFor(text), label: '', interval: 0, index });
    b.element.classList.add('insp-text', 'insp-full', 'insp-why');
    this.whyBlade = b;
    this.openWhy = key;
    this.el.querySelector(`button[data-why="${CSS.escape(key)}"]`)?.setAttribute('aria-expanded', 'true');
    this._fitTexts();
  }

  _begin() {
    this.busy = true;
  }

  _finish() {
    this.busy = false;
    setTimeout(() => this._rerender(), 0);
  }
}

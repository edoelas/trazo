// Inspector del objeto seleccionado. Tres bloques plegables:
//  - Geometría: los parámetros de la forma y sus medidas (Tweakpane). En la
//    cabecera, la línea del código que la crea.
//  - Estilo: Relleno en una línea (activar, color, dónde se escribe) y Trazo
//    igual, con grosor, discontinua, extremos, esquinas y posición debajo.
//    El botoncito del final de cada línea dice dónde se escribe el cambio
//    («objeto»: en la llamada que lo crea; «origen»: en el fill()/stroke() o
//    el parámetro donde se define) y a cuántos objetos llega; si hay dos
//    sitios posibles, un clic cambia de uno a otro.
//  - Más información (plegado): de dónde viene, avisos de función o bucle,
//    lo calculado y la identidad.
// Arriba, solo los avisos que importan (la última edición que falló, el texto
// que no cabe, la selección múltiple).

import { Pane } from 'tweakpane';
import { siblings, sharingOrigin, closedShape } from './core/scene.js';
import { CAP_LABELS, JOIN_LABELS, ALIGN_LABELS, CAP_ICON, JOIN_ICON, ALIGN_ICON, DASH_PRESETS, dashSample, parseDash, formatDash, dashPreset } from './stroke-options.js';
import { describeOrigin, outerCall, localTarget } from './core/edits.js';
import { cssToHex } from './color.js';
import { geometryParams } from './core/params.js';
import { constraintList } from './core/sketch.js';
import { icon } from './icons.js';
import { escapeHtml as esc } from './html.js';

const KIND_LABEL = {
  path: 'Trazo',
  point: 'Punto',
  guide: 'Guía',
  background: 'Fondo',
  text: 'Texto',
};

const STROKE_PROPS = ['stroke', 'strokeWidth', 'dash', 'lineCap', 'lineJoin', 'strokeAlign'];
const DEFAULT_HEX = { fill: '#cccccc', stroke: '#000000' };

const fmtN = (v) => String(Math.round(v * 100) / 100);
const objs = (n) => (n === 1 ? '1 objeto' : `${n} objetos`);
/** Enlace a una línea del código ({ text, line }). */
const linkHtml = (l) => `<button type="button" class="insp-link" data-line="${l.line}" title="Ir a la línea ${l.line}">${esc(l.text)}</button>`;
/** Filas que ocupará un texto de solo lectura (aprox. 34 caracteres por fila). */
const rowsFor = (text) => Math.min(6, Math.max(1, Math.ceil(text.length / 34)));

export class Inspector {
  /**
   * @param {HTMLElement} el
   * @param {{
   *   jump(line: number): void,
   *   style(item, prop: string, value, mode: 'local'|'origin', phase: 'input'|'end'): void,
   *   geometry(item, key: string, values: number[], phase: 'input'|'end'): void,
   *   convert?(itemId, on): void,
   *   constraintValue(key: string, value: number, phase: 'input'|'end'): void,
   *   constraintDelete(key: string): void,
   * }} cb  phase 'input': mientras se arrastra (el panel no se rehace); 'end': al soltar
   */
  constructor(el, cb) {
    this.el = el;
    this.cb = cb;
    this.others = 0; // cuántos objetos más hay seleccionados
    this.groupMode = {}; // dónde escribir el relleno y el trazo, si hay dos sitios ('local' | 'origin')
    this.busy = false;
    this.deferred = null;
    this.message = '';
    this.panes = []; // un Tweakpane por bloque
    this.expanded = new Map(); // bloques plegados o abiertos por el usuario
    this.openWhy = null; // candado abierto (se conserva al volver a pintar)
    this.customDash = false; // el campo de patrón a mano, abierto
    this.lastColor = {}; // último color de relleno y trazo, para volver a activarlos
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
      if (cv) this.cb.convert?.(cv.dataset.convert, cv.dataset.on === '1');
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
      this.groupMode = {};
      this.customDash = false;
    }
    // al editar el mismo objeto, el panel se rehace sin moverse de donde estaba
    this.keepScroll = same ? this.el.scrollTop : 0;
    const focusKey = same ? document.activeElement?.closest?.('#inspector [data-key]')?.dataset.key : null;
    this.lastItemId = id;
    for (const p of this.panes) p.dispose();
    this.panes = [];
    this.el.innerHTML = '<div class="insp-head"></div><div class="insp-body"></div>';
    this.body = this.el.lastChild;
    this.notes = [];
    this.infoNotes = [];
    if (this.others && item && !item.__cons) {
      this._note('info', `Y ${this.others === 1 ? 'otro objeto seleccionado' : `${this.others} objetos más seleccionados`}: aquí ves el último. Relleno y Trazo de la barra, arrastrar y Supr actúan sobre todos.`);
    }
    this.origin = null;
    this.reasons = new Map();
    this.whyBlade = null;
    const cons = item && item.__cons ? constraintList(run).find((c) => c.key === item.__cons) || null : undefined;
    const title = cons !== undefined ? `Restricción${cons ? ' · ' + cons.label : ''}` : item ? this.title(item, run) : 'Escena';
    const what = document.getElementById('details-what');
    if (what) what.textContent = title;
    this.body.dataset.kind = cons !== undefined ? 'constraint' : item ? item.kind : 'scene';
    if (cons !== undefined) this._buildConstraint(cons, run);
    else if (item) this._build(item, run);
    else this._buildEmpty(run);
    this._renderHead();
    if (this.openWhy) {
      const k = this.openWhy;
      this.openWhy = null;
      this._toggleWhy(k);
    }
    if (focusKey) this.el.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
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

  /** Nombre del objeto para el usuario: «circle()», «Forma», «Texto»… */
  title(item, run) {
    const libShape = item.lib ? [...item.stack].map((id) => run.calls.get(id)).filter((c) => c && !c.__lib).pop() : null;
    const call = run.calls.get(item.loc);
    const name = call && call.__name ? ` ${call.__name}` : '';
    if (libShape) return `${libShape.callee.name}()${name}`;
    return (item.kind === 'path' && item.closed ? 'Forma' : KIND_LABEL[item.kind] || item.kind) + name;
  }

  // ---- bloques ----------------------------------------------------------------------

  /** Bloque plegable con título; devuelve su cuerpo. `aside`: HTML a la derecha del título. */
  _section(key, title, { open = true, aside = '' } = {}) {
    const isOpen = this.expanded.has(key) ? this.expanded.get(key) : open;
    const s = document.createElement('section');
    s.className = 'insp-sec';
    s.dataset.group = key;
    if (!isOpen) s.classList.add('closed');
    s.innerHTML = `<div class="insp-sec-h"><button type="button" class="insp-sec-t" aria-expanded="${isOpen}">${icon('caret')}<span>${esc(title)}</span></button>${aside}</div><div class="insp-sec-b"></div>`;
    const t = s.querySelector('.insp-sec-t');
    t.addEventListener('click', () => {
      const closed = s.classList.toggle('closed');
      t.setAttribute('aria-expanded', String(!closed));
      this.expanded.set(key, !closed);
      if (!closed) this._fitTexts();
    });
    this.body.appendChild(s);
    return s.lastChild;
  }

  /** Tweakpane dentro de un bloque. */
  _paneIn(container) {
    const host = document.createElement('div');
    host.className = 'insp-tp';
    container.appendChild(host);
    const p = new Pane({ container: host });
    this.panes.push(p);
    return p;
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

  /** Nota para «Más información» (contexto, no urgente). */
  _infoNote(text, links = []) {
    this.infoNotes.push({ kind: 'info', text, links });
  }

  _noteHtml(n, extra = '') {
    return `<div class="insp-note" data-kind="${n.kind}"${extra}>${icon(n.kind === 'warn' ? 'warning' : 'info')}<p>${esc(n.text)}${n.links.length ? ' ' + n.links.map(linkHtml).join(' ') : ''}</p></div>`;
  }

  /** Cabecera: el aviso de la última edición y los avisos del objeto. */
  _renderHead() {
    let html = this._noteHtml({ kind: 'warn', text: this.message, links: [] }, ' data-msg role="alert"');
    html += this.notes.map((n) => this._noteHtml(n)).join('');
    const head = this.el.firstChild;
    head.innerHTML = html;
    this.msgEl = head.querySelector('[data-msg]');
    this.msgEl.hidden = !this.message;
    head.hidden = !this.message && !this.notes.length;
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
    const aside = c && c.line ? this._lineLink(`${run.calls.get(c.raw.id)?.callee?.name || 'keep'}()`, c.line) : '';
    const p = this._paneIn(this._section('constraint', c ? c.label : 'Restricción', { aside }));
    if (!c) {
      this._text(p, '', 'Esta restricción ya no está en el código.', 'insp-help');
      return;
    }
    if (run.sketch.unstable) this._note('warn', 'Las restricciones cambian según dónde quedan los puntos (dependen de un if o de una medida): el motor no ha podido dejarlas quietas.');
    else if (!c.ok) this._note('warn', `No se cumple (se desvía ${fmtN(c.residual)}): choca con otras restricciones. Quita alguna o cambia su valor.`);
    if (c.value != null) {
      const label = c.kind === 'angle' ? 'ángulo (°)' : 'distancia';
      const b = p.addBinding({ v: c.value }, 'v', { label, disabled: !c.valueEdit, format: fmtN, min: c.kind === 'distance' ? 0 : undefined });
      b.element.dataset.cons = 'value';
      b.on('change', (ev) => {
        if (!ev.last) this._begin();
        this.cb.constraintValue(c.key, ev.value, ev.last ? 'end' : 'input');
        if (ev.last) this._finish();
      });
      if (!c.valueEdit) this._explain(p, b, 'cons.value', [c.reason], label);
    }
    if (c.drivenEdit) {
      // cota de referencia: solo mide; si no, manda (el motor la cumple)
      const d = p.addBinding({ v: c.driven }, 'v', { label: 'de referencia' });
      d.element.dataset.cons = 'driven';
      d.on('change', () => this.cb.constraintDriven(c.key));
    }
    if (c.printEdit) {
      // cota imprimible: se pinta en el dibujo y sale en el PNG
      const pr = p.addBinding({ v: c.print }, 'v', { label: 'imprimir la cota' });
      pr.element.dataset.cons = 'print';
      pr.on('change', (ev) => this.cb.constraintPrint(c.key, ev.value));
    }
    this._text(p, 'relaciona', c.names);
    this._text(p, 'estado', c.driven ? 'solo mide (no mueve nada)' : c.ok ? 'se cumple' : `no se cumple (desvío ${fmtN(c.residual)})`, c.ok ? '' : 'insp-bad');
    const del = p.addButton({ title: 'Quitar restricción', label: '' });
    del.element.classList.add('insp-full', 'insp-danger');
    del.element.dataset.cons = 'delete';
    del.on('click', () => this.cb.constraintDelete(c.key));
    const sk = run.sketch;
    const free = sk.total;
    this._text(p, '', `Dibujo: ${sk.constraints.length} restricción${sk.constraints.length === 1 ? '' : 'es'}${free == null ? '' : ` · ${free === 0 ? 'todo definido' : `${free === 1 ? 'queda 1 grado' : `quedan ${free} grados`} de libertad`}`}. Los puntos libres que mueve el motor son los point(x, y) con números escritos; sus números son la posición de partida.`, 'insp-help');
  }

  _buildEmpty(run) {
    const n = run && run.scene ? run.scene.items.filter((i) => !i.guide).length : 0;
    const p = this._paneIn(this._section('scene', 'Escena'));
    p.addBinding({ n }, 'n', { readonly: true, label: 'objetos', format: (v) => String(v), interval: 0 }).element.classList.add('insp-text');
    this._text(p, '', 'Haz clic en un objeto del visor para ver de qué línea viene, su geometría y su estilo. Los puntos creados con point(x, y) se pueden arrastrar.', 'insp-help');
  }

  _lineLink(text, line) {
    return line ? `<button type="button" class="insp-sec-link" data-line="${line}" title="Ir a la línea ${line}">${esc(text)} · línea ${line}</button>` : '';
  }

  _build(item, run) {
    const L = (loc) => run.calls.get(loc)?.loc.start.line;

    // ---- origen: solo el código del usuario, la biblioteca no se muestra
    const isLib = (id) => !!run.calls.get(id)?.__lib;
    const chain = [...item.stack, item.loc].filter((id) => !isLib(id));
    const libCall = item.lib ? run.calls.get(chain[chain.length - 1]) : null; // p. ej. circle(...)
    const creator = chain[chain.length - 1];
    const creatorText = item.lib ? `${libCall?.callee.name}()` : `${item.op}()`;
    // «Pasar a construcción / a trazo»: cualquier figura con estilo propio escribible
    // (las entradas de una booleana no: son de construcción mientras la booleana las use)
    const conv = item.kind === 'path' && item.consumedBy == null && localTarget(item, run) ? { id: item.id, on: !item.construction } : null;
    this.origin = [
      { text: `${creatorText} · línea ${L(creator)}`, line: L(creator) },
      ...chain
        .slice(0, -1)
        .reverse()
        .map((loc) => ({ text: `${run.calls.get(loc)?.callee.name || '?'}() · línea ${L(loc)}`, line: L(loc) })),
    ];

    // ---- contexto: de dónde salen los cambios que se hagan aquí (en «Más información»)
    const outer = item.kind === 'guide' ? null : outerCall(item, run);
    const userFns = chain.slice(0, item.lib ? -1 : undefined).filter((id) => id !== item.loc);
    if (outer && (!item.lib || userFns.length)) {
      const fnName = userFns.length ? run.calls.get(userFns[userFns.length - 1])?.callee.name : null;
      const by = item.lib
        ? `Dibujado por ${libCall?.callee.name}() de la biblioteca estándar${fnName ? `, desde tu función ${fnName}()` : ''}.`
        : `Dibujado por la función ${fnName || ''}().`;
      this._infoNote(`${by} Supr borra la llamada ${outer.name}() de la línea ${outer.line}, no la función.`);
    }
    const sib = siblings(run.scene, item);
    if (sib.length > 1) {
      const loops = item.iter.filter(([lid]) => !run.loops.get(lid)?.__lib);
      const where = loops.map(([lid, n]) => `vuelta ${n + 1} del bucle de la línea ${run.loops.get(lid).loc.start.line}`).join(', ');
      this._infoNote(
        `Esta línea crea ${sib.length} objetos${where ? ' (este es la ' + where + ')' : ''}: cambiarla los cambia a todos.`,
        loops.map(([lid]) => {
          const line = run.loops.get(lid).loc.start.line;
          return { text: `bucle · línea ${line}`, line };
        }),
      );
    }
    if (item.kind === 'guide') {
      const what = { segment: 'Segmento', line: 'Recta', ray: 'Semirrecta', circle: 'Circunferencia' }[item.shape] || 'Guía';
      this._infoNote(`${what} de construcción: no se pinta ni se exporta. Sirve para calcular puntos (cortes, paralelas, tangentes…). En el visor se ve en discontinua; «Ver construcción» la oculta.`);
    }

    // ---- bloques
    const g = item.kind === 'background' ? null : geometryParams(item, run);
    if (g) this._geometry(item, g, this._lineLink(creatorText, L(creator)), conv);
    if (item.kind !== 'point' && item.kind !== 'guide') this._style(item, run, sib);
    this._info(item, g);
  }

  // ---- geometría --------------------------------------------------------------------

  /** Un parámetro: punto 2D, o uno o varios números. plain: nunca se edita (sin candado; el motivo, al pasar el ratón). */
  _row(item, parent, r, { plain = false } = {}) {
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
      if (none) plain ? (b.element.title = reasons.filter(Boolean).join('\n')) : this._explain(parent, b, r.key, reasons, r.label);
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
      if (!f.editable && plain) b.element.title = [r.reason, f.reason].filter(Boolean).join('\n');
      else if (!f.editable) this._explain(parent, b, `${r.key}.${n}`, [r.reason, f.reason], label);
    });
  }

  /**
   * Bloque Geometría: solo lo que se podría editar (parámetros, vértices y medidas como la longitud
   * o el diámetro). Si en este caso no se puede (viene de un bucle, una función o una cuenta), sale
   * desactivado con su candado. Lo que nunca se edita (área, perímetro…) va en «Más información».
   */
  _geometry(item, g, aside, conv) {
    const measures = g.measures.filter((r) => !r.derived);
    if (!g.rows.length && !measures.length) return;
    const sec = this._section('geometry', 'Geometría', { aside });
    sec.parentElement.dataset.shape = g.type;
    const p = this._paneIn(sec);
    const vertexRows = g.rows.filter((r) => /^(vértice|control) /.test(r.label) || /^h\d+\.\d+$/.test(r.key));
    const otherRows = g.rows.filter((r) => !vertexRows.includes(r));
    for (const r of g.type === 'line' ? g.rows : otherRows) this._row(item, p, r);
    if (g.type !== 'line' && vertexRows.length) {
      if (!otherRows.length && vertexRows.length <= 12) {
        // solo unos pocos vértices: directamente en el bloque
        const vf = p.addFolder({ title: '', expanded: true });
        vf.element.classList.add('insp-flat');
        vf.element.dataset.group = 'vertices';
        for (const r of vertexRows) this._row(item, vf, r);
      } else {
        const nv = vertexRows.filter((r) => !/^control /.test(r.label)).length;
        const vf = this._folder(p, `Vértices (${nv})`, { key: 'vertices', expanded: vertexRows.length <= 12 });
        vf.element.dataset.group = 'vertices';
        for (const r of vertexRows) this._row(item, vf, r);
      }
    }
    if (measures.length) {
      if (g.rows.length) p.addBlade({ view: 'separator' });
      for (const r of measures) this._row(item, p, r);
    }
    if (conv) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'insp-convert';
      b.dataset.convert = conv.id;
      b.dataset.on = conv.on ? '1' : '0';
      b.title = conv.on ? 'Escribe construction: true en su estilo: no se pinta y se ve con H' : 'Quita construction de su estilo: vuelve a pintarse';
      b.innerHTML = `${icon(conv.on ? 'construction' : 'toolLine')} ${conv.on ? 'Pasar a construcción' : 'Pasar a trazo'}`;
      sec.appendChild(b);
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

  // ---- más información --------------------------------------------------------------

  _info(item, g) {
    const sec = this._section('info', 'Más información', { open: false });
    let html = '';
    if (this.origin) {
      const [first, ...rest] = this.origin;
      html += `<div class="insp-origin" data-group="origin"><span class="insp-origin-l">Creado en</span> ${linkHtml(first)}${rest.map((l) => `<span class="insp-origin-sep">desde</span> ${linkHtml(l)}`).join('')}</div>`;
    }
    html += this.infoNotes.map((n) => this._noteHtml(n)).join('');
    if (html) sec.insertAdjacentHTML('beforeend', `<div class="insp-info">${html}</div>`);
    const p = this._paneIn(sec);
    if (item.kind === 'text') this._textInfo(p, item);
    for (const r of g ? g.measures.filter((m) => m.derived) : []) this._row(item, p, r, { plain: true });
    for (const r of g ? g.info : []) {
      if (!r.transform) {
        this._row(item, p, r, { plain: true });
        continue;
      }
      for (const t of r.transform) {
        const b = this._jump(p, r.label, `${t.text} · línea ${t.line}`, t.line);
        if (r.reason) b.element.title = r.reason;
      }
    }
    p.addBinding({ id: item.id }, 'id', { readonly: true, label: 'identidad', interval: 0 }).element.classList.add('insp-text', 'insp-id');
  }

  // ---- estilo -----------------------------------------------------------------------

  // Cada propiedad puede escribirse en la llamada que crea el objeto («objeto») o
  // donde se define su valor: un fill(), un stroke() o el parámetro de una función
  // («origen»). Relleno y Trazo eligen cada uno dónde escribir (por defecto, el
  // sitio que cambia menos objetos); cada propiedad del trazo usa ese sitio si
  // puede y, si no, el otro.
  _style(item, run, sib) {
    const sec = this._section('style', 'Estilo');
    const bg = item.kind === 'background';
    const t = bg ? null : localTarget(item, run);
    const here = t
      ? {
          where: `${t.call.callee.name || '?'}() · línea ${t.call.loc.start.line}`,
          line: t.call.loc.start.line,
          n:
            sib.filter((it) => {
              const u = localTarget(it, run);
              return u && u.call === t.call && u.idx === t.idx;
            }).length || 1,
        }
      : null;
    // dónde se define cada propiedad (si no es la propia llamada)
    const defs = {};
    const reasons = {};
    for (const prop of bg ? ['fill'] : ['fill', ...STROKE_PROPS]) {
      const f = item.from[prop];
      const o = describeOrigin(item, prop, run);
      const inCall = o.via === 'opts' && t && o.target === t.call && !o.param;
      defs[prop] =
        o.possible && !inCall
          ? {
              where: o.param ? `${o.fn}() · línea ${o.paramLine}` : f.via === 'opts' ? `opciones · línea ${o.line}` : `${run.trace[f.op].op}() · línea ${o.line}`,
              line: o.param ? o.paramLine : o.line,
              n: bg ? 1 : this._originCount(item, prop, o, run),
            }
          : null;
      reasons[prop] = o.reason || 'No se puede cambiar desde aquí';
    }
    // dónde escribe cada grupo y cada propiedad
    const groupInfo = (g, lead) => {
      const def = defs[lead];
      const two = !!(here && def);
      const pref = this.groupMode[g] || (two ? (def.n < here.n ? 'origin' : 'local') : here ? 'local' : def ? 'origin' : null);
      return { two, pref, def };
    };
    const gi = { fill: groupInfo('fill', 'fill'), stroke: bg ? null : groupInfo('stroke', 'stroke') };
    const modeOf = (prop) => {
      const g = prop === 'fill' ? gi.fill : gi.stroke;
      if (!g || !g.pref) return null;
      if (g.pref === 'origin' && defs[prop]) return 'origin';
      if (here) return 'local';
      return defs[prop] ? 'origin' : null;
    };
    this._styleModes = Object.fromEntries((bg ? ['fill'] : ['fill', ...STROKE_PROPS]).map((p) => [p, modeOf(p)]));

    const s = item.style;
    const lined = !!s.stroke && s.strokeWidth > 0;
    const closed = closedShape(item);
    let html = this._colorRow('fill', bg ? 'Fondo' : 'Relleno', s.fill, this._scopeChip('fill', gi.fill, here, reasons.fill));
    if (!bg) {
      html += this._colorRow('stroke', 'Trazo', s.stroke, this._scopeChip('stroke', gi.stroke, here, reasons.stroke));
      if (s.stroke) {
        const dis = (p) => (this._styleModes[p] ? '' : ` disabled title="${esc(reasons[p])}"`);
        const preset = dashPreset(s.dash);
        const custom = this.customDash || preset === 'custom';
        html += `<div class="insp-srow insp-sub" data-prop="strokeWidth"><span class="insp-sl">Grosor</span><input type="number" class="insp-num" data-key="strokeWidth" min="0" step="0.5" value="${s.strokeWidth}" aria-label="Grosor"${dis('strokeWidth')}>`;
        html += `<div class="insp-seg insp-dashes${lined ? '' : ' insp-idle'}" data-prop="dash" role="radiogroup" aria-label="Discontinua">${DASH_PRESETS.map(
          (p) => `<button type="button" class="insp-opt" role="radio" aria-checked="${!custom && p.id === preset}" data-key="dash-${p.id}" data-dash="${p.id}" title="${esc(p.label)}${p.dash ? ` · ${p.dash.join(', ')}` : ''}"${dis('dash')}>${dashSample(p.dash, { width: 30 })}</button>`,
        ).join('')}<button type="button" class="insp-opt" role="radio" aria-checked="${custom}" data-key="dash-custom" data-dash="custom" title="Patrón a mano"${dis('dash')}>${icon('pencil')}</button></div></div>`;
        if (custom) {
          html += `<div class="insp-srow insp-sub" data-prop="dash-text"><span class="insp-sl">Patrón</span><input type="text" class="insp-dash" data-key="dash-text" value="${esc(formatDash(s.dash))}" placeholder="continua · p. ej. 3, 2" spellcheck="false" title="Longitudes en veces el grosor, alternando dibujado y vacío: «3, 2». Vacío: continua." aria-label="Patrón de discontinua"${dis('dash')}></div>`;
        }
        // extremos (en líneas abiertas o discontinuas), esquinas y, en figuras cerradas, la posición
        const groups = [];
        if (!closed || s.dash) groups.push(['lineCap', 'Extremos', CAP_LABELS, CAP_ICON]);
        groups.push(['lineJoin', 'Esquinas', JOIN_LABELS, JOIN_ICON]);
        if (closed) groups.push(['strokeAlign', 'Posición', ALIGN_LABELS, ALIGN_ICON]);
        html += `<div class="insp-shape insp-sub${lined ? '' : ' insp-idle'}">${groups
          .map(
            ([prop, label, labels, icons]) =>
              `<div class="insp-g" data-prop="${prop}"><span>${label}</span><div class="insp-seg" role="radiogroup" aria-label="${label}">${Object.entries(labels)
                .map(([k, l]) => `<button type="button" class="insp-opt" role="radio" aria-checked="${k === s[prop]}" data-key="${prop}-${k}" data-choice="${prop}" data-value="${k}" title="${label}: ${esc(l)} · '${k}'"${dis(prop)}>${icon(icons[k])}</button>`)
                .join('')}</div></div>`,
          )
          .join('')}</div>`;
      }
    }
    sec.insertAdjacentHTML('beforeend', `<div class="insp-style">${html}</div>`);
    this._wireStyle(sec, item);
  }

  /** Línea de color: activar, color y dónde se escribe. */
  _colorRow(prop, label, value, chip) {
    const on = !!value;
    const hex = on ? cssToHex(value) || '#000000' : this.lastColor[prop] || DEFAULT_HEX[prop];
    if (on) this.lastColor[prop] = hex;
    const dis = this._styleModes[prop] ? '' : ' disabled';
    return (
      `<div class="insp-srow" data-prop="${prop}"><span class="insp-sl">${label}</span>` +
      `<input type="checkbox" class="insp-on" data-key="${prop}-on" data-on="${prop}"${on ? ' checked' : ''}${dis} aria-label="${label}: ${on ? 'quitar' : 'poner'}" title="${on ? 'Quitar' : 'Poner'} ${label.toLowerCase()}">` +
      `<label class="insp-color${on ? '' : ' off'}"><input type="color" data-key="${prop}-color" data-color="${prop}" value="${hex}"${on && !dis ? '' : ' disabled'} aria-label="Color de ${label.toLowerCase()}"><span class="insp-hex">${on ? hex : 'ninguno'}</span></label>` +
      `<span class="insp-grow"></span>${chip}</div>`
    );
  }

  /** Botoncito «objeto · n» / «origen · n»: dónde se escribe y a cuántos objetos llega. */
  _scopeChip(g, info, here, reason) {
    if (!info || !info.pref) {
      return `<button type="button" class="insp-scope" data-scope="${g}" data-why="style.${g}" aria-expanded="false" title="${esc(reason)}" aria-label="Por qué no se puede cambiar">${icon('lock')}</button>`;
    }
    const mode = info.pref === 'origin' && info.def ? 'origin' : here ? 'local' : 'origin';
    const at = mode === 'local' ? here : info.def;
    const other = mode === 'local' ? info.def : here;
    const label = mode === 'local' ? 'objeto' : 'origen';
    const tip = `Se escribe en ${at.where}: cambia ${objs(at.n)}.${info.two ? `\nClic: escribir en ${other.where} (${objs(other.n)}).` : '\nClic: ir a la línea.'}`;
    return `<button type="button" class="insp-scope${info.two ? ' two' : ''}" data-key="scope-${g}" data-scope="${g}" data-mode="${mode}" ${info.two ? '' : `data-line="${at.line}" `}title="${esc(tip)}" aria-label="${esc(tip)}">${label}<b>${at.n}</b>${info.two ? '<i aria-hidden="true">⇄</i>' : ''}</button>`;
  }

  /** Eventos del bloque Estilo (delegados en el bloque). */
  _wireStyle(sec, item) {
    const send = (prop, value, phase) => {
      const mode = this._styleModes[prop];
      if (!mode) return;
      this.cb.style(item, prop, value, mode, phase);
    };
    // mientras se arrastra un color o se escribe un número, el panel no se rehace (perdería el foco)
    sec.addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.color) {
        this._begin();
        el.closest('.insp-color').querySelector('.insp-hex').textContent = el.value;
        send(el.dataset.color, el.value, 'input');
      } else if (el.dataset.key === 'strokeWidth') {
        const n = Number(el.value);
        if (!Number.isFinite(n) || n < 0) return;
        this._begin();
        send('strokeWidth', n, 'input');
      }
    });
    sec.addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.on) {
        const p = el.dataset.on;
        const color = sec.querySelector(`[data-color="${p}"]`).value;
        send(p, el.checked ? color : null, 'end');
      } else if (el.dataset.color) {
        this.lastColor[el.dataset.color] = el.value;
        send(el.dataset.color, el.value, 'end');
        this._finish();
      } else if (el.dataset.key === 'strokeWidth') {
        const n = Number(el.value);
        if (Number.isFinite(n) && n >= 0) send('strokeWidth', n, 'end');
        this._finish();
      } else if (el.dataset.key === 'dash-text') {
        let d;
        try {
          d = parseDash(el.value);
        } catch (err) {
          this.setMessage(`Discontinua: ${err.message}`);
          return;
        }
        this.setMessage('');
        send('dash', d, 'end');
      }
    });
    // un color que se movió y volvió al de antes no manda «change»: al salir del campo se suelta
    sec.addEventListener('focusout', (e) => {
      if (this.busy && (e.target.dataset.color || e.target.dataset.key === 'strokeWidth')) this._finish();
    });
    sec.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !sec.contains(b)) return;
      if (b.dataset.scope && b.classList.contains('two')) {
        const g = b.dataset.scope;
        this.groupMode[g] = b.dataset.mode === 'local' ? 'origin' : 'local';
        setTimeout(() => this._rerender(), 0);
      } else if (b.dataset.dash) {
        if (b.dataset.dash === 'custom') {
          this.customDash = true;
          setTimeout(() => {
            this._rerender();
            this.el.querySelector('[data-key="dash-text"]')?.focus();
          }, 0);
          return;
        }
        this.customDash = false;
        send('dash', DASH_PRESETS.find((x) => x.id === b.dataset.dash).dash, 'end');
      } else if (b.dataset.choice) {
        send(b.dataset.choice, b.dataset.value, 'end');
      }
    });
    // el motivo de un grupo bloqueado se abre debajo de su línea
    for (const g of ['fill', 'stroke']) {
      const chip = sec.querySelector(`.insp-scope[data-why="style.${g}"]`);
      if (chip) this.reasons.set(`style.${g}`, { html: true, row: chip.closest('.insp-srow'), reasons: [chip.title] });
    }
  }

  /** Objetos que cambian si se cambia esta propiedad donde se define. */
  _originCount(item, prop, origin, run) {
    let share = sharingOrigin(run.scene, run.trace, item, prop);
    // si llega por un parámetro, solo cuenta lo que sale de la misma llamada
    if (origin.param) share = share.filter((it) => describeOrigin(it, prop, run).node === origin.node);
    return share.length;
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
      this.whyBlade.dispose ? this.whyBlade.dispose() : this.whyBlade.remove();
      this.whyBlade = null;
    }
    for (const b of this.el.querySelectorAll('[data-why]')) b.setAttribute('aria-expanded', 'false');
    this.openWhy = null;
    if (!info || was === key) return;
    const text = info.reasons.join(' · ');
    if (info.html) {
      // línea de estilo (no es de Tweakpane): un párrafo debajo
      const p = document.createElement('p');
      p.className = 'insp-why-p insp-why';
      p.textContent = text;
      info.row.after(p);
      this.whyBlade = p;
    } else {
      const index = info.parent.children.indexOf(info.blade) + 1;
      const b = info.parent.addBinding({ text }, 'text', { readonly: true, multiline: true, rows: rowsFor(text), label: '', interval: 0, index });
      b.element.classList.add('insp-text', 'insp-full', 'insp-why');
      this.whyBlade = b;
    }
    this.openWhy = key;
    this.el.querySelector(`[data-why="${CSS.escape(key)}"]`)?.setAttribute('aria-expanded', 'true');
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

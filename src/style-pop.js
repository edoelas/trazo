// Ventanitas de los botones Relleno y Trazo de la barra.
//
// Con un objeto seleccionado, cada cambio se escribe al momento en su estilo
// propio ({ fill, stroke, dash, … } de la llamada que lo crea). Sin selección
// sirven para escribir código: se eligen los valores y «Escribir en el código»
// añade fill(…), stroke(…), dash(…)… donde está el cursor, así afectan a lo que
// se dibuje después.
//
// El trazo enseña una vista previa con el patrón de discontinuas a escala del
// grosor, los extremos, las esquinas y si la línea va sobre el borde, por
// dentro o por fuera (con el borde marcado en fino para comparar).

import { icon } from './icons.js';
import { cssToHex } from './color.js';
import { DEFAULT_STYLE } from './core/scene.js';
import { CAP_LABELS, JOIN_LABELS, ALIGN_LABELS, DASH_PRESETS, parseDash, formatDash, dashPreset } from './stroke-options.js';
import { formatStyleValue } from './core/edits.js';
import { dashPattern } from './render/canvas.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const CAP_ICON = { butt: 'capButt', round: 'capRound', square: 'capSquare' };
const JOIN_ICON = { miter: 'joinMiter', round: 'joinRound', bevel: 'joinBevel' };
const ALIGN_ICON = { center: 'alignCenter', inside: 'alignInside', outside: 'alignOutside' };

/** Muestra pequeña de un patrón (para los botones de patrones habituales). */
function dashSample(dash) {
  const w = 3;
  const da = dash ? dash.map((x) => Math.max(x * w, 0.01)).join(' ') : 'none';
  return `<svg class="sp-sample" viewBox="0 0 40 10" aria-hidden="true"><line x1="3" y1="5" x2="37" y2="5" stroke="currentColor" stroke-width="${w}" stroke-linecap="${dash && dash.includes(0) ? 'round' : 'butt'}" stroke-dasharray="${da}"/></svg>`;
}

export class StylePop {
  /**
   * @param {{ target: () => ({ item, where, reason } | null), apply: (prop, value) => void, insert: (code: string) => void }} cb
   *   target: el objeto seleccionado y dónde se escribe su estilo (null: sin selección)
   */
  constructor(cb) {
    this.cb = cb;
    this.el = document.createElement('div');
    this.el.id = 'style-pop';
    this.el.setAttribute('role', 'dialog');
    this.el.hidden = true;
    document.body.appendChild(this.el);
    this.kind = null;
    this.btn = null;
    // valores elegidos sin selección (para escribir en el código) y cuáles se tocaron
    this.draft = { ...DEFAULT_STYLE, fill: '#f2cc8f', stroke: '#264653', strokeWidth: 2 };
    this.dirty = new Set();
    this.el.addEventListener('input', (e) => this._onInput(e, false));
    this.el.addEventListener('change', (e) => this._onInput(e, true));
    this.el.addEventListener('click', (e) => this._onClick(e));
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        const b = this.btn;
        this.close();
        b?.focus();
      }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!this.el.hidden && !this.el.contains(e.target) && !(this.btn && this.btn.contains(e.target))) this.close();
    });
    window.addEventListener('resize', () => this.close());
  }

  get open() {
    return !this.el.hidden;
  }

  toggle(kind, btn) {
    if (this.open && this.kind === kind) return this.close();
    this.kind = kind;
    this.btn = btn;
    this.dirty.clear();
    this.render();
    this.el.hidden = false;
    this._place();
    this.el.querySelector('input, button.sp-opt')?.focus({ preventScroll: true });
    this.cb.changed?.();
  }

  close() {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.kind = null;
    this.btn = null;
    this.cb.changed?.();
  }

  /** La selección o el dibujo cambiaron: se vuelve a pintar con los valores nuevos (sin perder el foco de un campo). */
  refresh() {
    if (!this.open) return;
    const a = document.activeElement;
    if (a && this.el.contains(a) && (a.tagName === 'INPUT' && a.type !== 'checkbox' && a.type !== 'color')) {
      this._preview();
      return;
    }
    const key = a && this.el.contains(a) ? a.dataset.key || a.dataset.prop : null;
    this.render();
    if (key) this.el.querySelector(`[data-key="${key}"], [data-prop="${key}"]`)?.focus({ preventScroll: true });
  }

  _place() {
    const r = (this.btn || document.body).getBoundingClientRect();
    const w = this.el.offsetWidth;
    this.el.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - w - 4))}px`;
    this.el.style.top = `${Math.min(r.bottom + 4, Math.max(4, window.innerHeight - this.el.offsetHeight - 4))}px`;
  }

  /** Valores que se enseñan: los del objeto seleccionado o el borrador. */
  _values() {
    const t = this.cb.target();
    return t && t.item ? { ...DEFAULT_STYLE, ...t.item.style } : this.draft;
  }

  render() {
    const t = this.cb.target();
    const v = this._values();
    const fill = this.kind === 'fill';
    this.el.setAttribute('aria-label', fill ? 'Relleno' : 'Trazo');
    const where = t && t.item
      ? t.reason
        ? `<p class="sp-where sp-warn">${esc(t.reason)}</p>`
        : `<p class="sp-where">Seleccionado: se escribe al momento en <b>${esc(t.where)}</b></p>`
      : `<p class="sp-where">Sin selección: elige y escribe ${fill ? '<code>fill()</code>' : '<code>stroke()</code>, <code>dash()</code>…'} donde está el cursor (afecta a lo que se dibuje después)</p>`;
    const locked = !!(t && t.item && t.reason);
    let body = '';
    if (fill) {
      body += this._colorRow('fill', 'Color', v.fill, 'Sin relleno');
    } else {
      const lined = !!v.stroke && v.strokeWidth > 0;
      body += this._colorRow('stroke', 'Color', v.stroke, 'Sin línea');
      body += `<label class="sp-row"><span class="sp-l">Grosor</span><input type="number" class="sp-num" data-prop="strokeWidth" min="0" step="0.5" value="${v.strokeWidth}"></label>`;
      body += `<div class="sp-block${lined ? '' : ' sp-dim'}">`;
      const preset = dashPreset(v.dash);
      body += `<div class="sp-row sp-top"><span class="sp-l">Discontinua</span><div class="sp-presets" role="radiogroup" aria-label="Patrones habituales">${DASH_PRESETS.map(
        (p) => `<button type="button" class="sp-opt sp-preset" role="radio" aria-checked="${p.id === preset}" data-key="dash-${p.id}" data-dash="${p.id}" title="${esc(p.label)}${p.dash ? ` · ${p.dash.join(', ')}` : ''}">${dashSample(p.dash)}</button>`,
      ).join('')}</div></div>`;
      body += `<label class="sp-row"><span class="sp-l"></span><input type="text" class="sp-text" data-prop="dash" value="${esc(formatDash(v.dash))}" placeholder="continua · p. ej. 3, 2" spellcheck="false" aria-label="Patrón: longitudes en veces el grosor"></label>`;
      body += `<p class="sp-help">En veces el grosor: <code>3, 2</code> es 3 dibujado, 2 vacío, y se repite. Un <code>0</code> con extremo redondo es un punto.</p>`;
      // con un objeto seleccionado, en gris lo que no le cambia nada
      const it = t && t.item;
      const closed = it ? it.kind === 'text' || (it.kind === 'path' && it.closed) : null;
      body += this._choiceRow('lineCap', 'Extremos', CAP_LABELS, CAP_ICON, v.lineCap, closed === true && !v.dash ? 'Una figura cerrada continua no tiene extremos (sí los tienen sus discontinuas)' : '');
      body += this._choiceRow('lineJoin', 'Esquinas', JOIN_LABELS, JOIN_ICON, v.lineJoin);
      body += this._choiceRow('strokeAlign', 'Posición', ALIGN_LABELS, ALIGN_ICON, v.strokeAlign, closed === false ? 'Una línea abierta no tiene dentro ni fuera: va siempre centrada' : '');
      body += `<svg class="sp-preview" viewBox="0 0 220 70" aria-label="Vista previa"></svg>`;
      body += `</div>`;
    }
    const foot = t && t.item ? '' : `<div class="sp-foot"><span class="sp-code"></span><button type="button" class="sp-insert" data-key="insert">Escribir en el código</button></div>`;
    this.el.innerHTML = `<div class="sp-head">${icon(fill ? 'fillTool' : 'strokeTool')}<b>${fill ? 'Relleno' : 'Trazo'}</b><button type="button" class="sp-close" data-key="close" aria-label="Cerrar">${icon('close')}</button></div>${where}<fieldset class="sp-body"${locked ? ' disabled' : ''}>${body}</fieldset>${foot}`;
    this._preview();
  }

  _colorRow(prop, label, value, noneLabel) {
    const hex = value ? cssToHex(value) || '#000000' : this.draft[prop] && cssToHex(this.draft[prop]) || '#000000';
    return `<div class="sp-row"><span class="sp-l">${label}</span><input type="color" class="sp-color" data-prop="${prop}" value="${hex}"${value ? '' : ' disabled'} aria-label="${label}"><label class="sp-check"><input type="checkbox" data-none="${prop}"${value ? '' : ' checked'}> ${noneLabel}</label></div>`;
  }

  _choiceRow(prop, label, labels, icons, value, idle = '') {
    return `<div class="sp-row${idle ? ' sp-idle' : ''}"${idle ? ` title="${esc(idle)}"` : ''}><span class="sp-l">${label}</span><div class="sp-seg" role="radiogroup" aria-label="${label}">${Object.entries(labels)
      .map(([k, l]) => `<button type="button" class="sp-opt" role="radio" aria-checked="${k === value}" data-key="${prop}-${k}" data-choice="${prop}" data-value="${k}" title="${esc(l)} · '${k}'">${icon(icons[k])}<span>${esc(l)}</span></button>`)
      .join('')}</div></div>`;
  }

  /** Un valor cambió: al objeto seleccionado o al borrador. */
  _set(prop, value) {
    const t = this.cb.target();
    if (t && t.item) {
      if (!t.reason) this.cb.apply(prop, value);
    } else {
      this.draft[prop] = value;
      this.dirty.add(prop);
    }
  }

  _onInput(e, final) {
    const el = e.target;
    const prop = el.dataset.prop;
    if (el.dataset.none) {
      if (!final) return;
      const p = el.dataset.none;
      const color = this.el.querySelector(`input[type=color][data-prop="${p}"]`);
      color.disabled = el.checked;
      this._set(p, el.checked ? null : color.value);
      this._afterLocal();
      return;
    }
    if (!prop) return;
    if (prop === 'dash') {
      if (!final) return;
      let d;
      try {
        d = parseDash(el.value);
        el.setCustomValidity('');
      } catch (err) {
        el.setCustomValidity(err.message);
        el.reportValidity();
        return;
      }
      this._set('dash', d);
      this._afterLocal();
      return;
    }
    if (prop === 'strokeWidth') {
      const n = Number(el.value);
      if (!Number.isFinite(n) || n < 0) return;
      if (!final) {
        if (!this._has()) this.draft.strokeWidth = n;
        this._preview(n);
        return;
      }
      this._set('strokeWidth', n);
      this._afterLocal();
      return;
    }
    // color: se escribe al soltar (el selector manda muchos «input» mientras se arrastra)
    if (!final) return;
    this._set(prop, el.value);
    this._afterLocal();
  }

  _onClick(e) {
    const b = e.target.closest('button');
    if (!b || !this.el.contains(b)) return;
    if (b.dataset.key === 'close') return this.close();
    if (b.dataset.key === 'insert') return this._insert();
    if (b.dataset.dash) {
      const p = DASH_PRESETS.find((x) => x.id === b.dataset.dash);
      this._set('dash', p.dash);
      // un patrón de puntos necesita extremos redondos o cuadrados para verse
      if (p.dash && p.dash.includes(0) && this._values().lineCap === 'butt') this._set('lineCap', 'round');
      this._afterLocal();
      return;
    }
    if (b.dataset.choice) {
      this._set(b.dataset.choice, b.dataset.value);
      this._afterLocal();
    }
  }

  _has() {
    const t = this.cb.target();
    return !!(t && t.item);
  }

  /** Sin selección no llega una nueva ejecución: se pinta al momento. */
  _afterLocal() {
    if (!this._has()) this.render();
  }

  /** Código que escribirían los valores tocados (sin selección). */
  code() {
    const order = this.kind === 'fill' ? ['fill'] : ['stroke', 'strokeWidth', 'dash', 'lineCap', 'lineJoin', 'strokeAlign'];
    return order
      .filter((p) => this.dirty.has(p))
      .map((p) => `${p}(${formatStyleValue(p, this.draft[p])});`)
      .join('\n');
  }

  _insert() {
    const code = this.code() || (this.kind === 'fill' ? `fill(${formatStyleValue('fill', this.draft.fill)});` : `stroke(${formatStyleValue('stroke', this.draft.stroke)});`);
    this.cb.insert(code);
    this.dirty.clear();
    this.close();
  }

  _preview(width) {
    const code = this.el.querySelector('.sp-code');
    if (code) {
      const c = this.code();
      code.textContent = c ? c.split('\n').join(' ') : 'elige algún valor';
    }
    const svg = this.el.querySelector('.sp-preview');
    if (!svg) return;
    const v = this._values();
    // a escala del grosor, pero siempre visible
    const w = Math.max(3, Math.min(width ?? v.strokeWidth, 12));
    const color = v.stroke || 'currentColor';
    const da = v.dash ? dashPattern(v.dash, w, v.lineCap).join(' ') : 'none';
    const common = `stroke="${color}" stroke-linecap="${v.lineCap}" stroke-linejoin="${v.lineJoin}" stroke-miterlimit="10" stroke-dasharray="${da}" fill="none"`;
    // izquierda: línea abierta con una esquina (extremos y esquinas); derecha: figura cerrada (posición)
    const open = `<polyline points="16,58 56,14 96,58" stroke-width="${w}" ${common}/>`;
    const rect = 'M130,18 H202 V54 H130 Z';
    const fill = v.fill && this.kind !== 'fill' ? v.fill : 'none';
    const align = v.strokeAlign || 'center';
    const clip = align === 'inside' ? 'url(#sp-in)' : align === 'outside' ? 'url(#sp-out)' : null;
    svg.innerHTML = `<defs><clipPath id="sp-in"><path d="${rect}"/></clipPath><clipPath id="sp-out"><path clip-rule="evenodd" d="M0,0 H220 V70 H0 Z ${rect}"/></clipPath></defs>
      ${v.stroke && v.strokeWidth > 0 ? open : ''}
      <path d="${rect}" fill="${fill}" stroke="none"/>
      ${v.stroke && v.strokeWidth > 0 ? `<path d="${rect}" stroke-width="${align === 'center' ? w : w * 2}" ${common}${clip ? ` clip-path="${clip}"` : ''}/>` : ''}
      <path d="${rect}" class="sp-edge" fill="none"/>`;
  }
}

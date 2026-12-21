// Ventanitas de los botones Relleno y Trazo de la barra.
//
// No tocan los objetos (para eso está Detalles): se eligen los valores y
// «Escribir en el código» añade una línea fill(…), stroke(…), dash(…)… donde
// está el cursor, el estilo por defecto de lo que se dibuje a partir de ahí sin
// estilo propio.
//
// El trazo enseña una vista previa con el patrón de discontinuas a escala del
// grosor, los extremos, las esquinas y si la línea va sobre el borde, por
// dentro o por fuera (con el borde marcado en fino para comparar).

import { icon } from './icons.js';
import { escapeHtml as esc } from './html.js';
import { cssToHex } from './color.js';
import { DEFAULT_STYLE } from './core/scene.js';
import { CAP_LABELS, JOIN_LABELS, ALIGN_LABELS, CAP_ICON, JOIN_ICON, ALIGN_ICON, DASH_PRESETS, parseDash, formatDash, dashOptions, choiceOptions } from './stroke-options.js';
import { formatStyleValue } from './core/edits.js';
import { dashPattern } from './render/canvas.js';



export class StylePop {
  /**
   * @param {{ insert: (code: string) => void, changed?: () => void }} cb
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
    // valores elegidos (para escribir en el código) y cuáles se tocaron
    this.draft = { ...DEFAULT_STYLE, fill: '#f2cc8f', stroke: '#264653', strokeWidth: 2 };
    this.dirty = new Set();
    // último color de cada uno, para recuperarlo al volver a poner la casilla
    this.lastColor = { fill: this.draft.fill, stroke: this.draft.stroke };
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
    this.el.querySelector('input')?.focus({ preventScroll: true });
    this.cb.changed?.();
  }

  close() {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.kind = null;
    this.btn = null;
    this.cb.changed?.();
  }

  _place() {
    const r = (this.btn || document.body).getBoundingClientRect();
    const w = this.el.offsetWidth;
    this.el.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - w - 4))}px`;
    this.el.style.top = `${Math.min(r.bottom + 4, Math.max(4, window.innerHeight - this.el.offsetHeight - 4))}px`;
  }

  _values() {
    return this.draft;
  }

  render() {
    const v = this._values();
    const fill = this.kind === 'fill';
    this.el.setAttribute('aria-label', fill ? 'Relleno' : 'Trazo');
    const where = `<p class="sp-where">Escribe ${fill ? '<code>fill()</code>' : '<code>stroke()</code>, <code>dash()</code>…'} donde está el cursor: el estilo por defecto de lo que se dibuje después. Para cambiar un objeto, usa Detalles.</p>`;
    // las mismas filas y botoneras que Estilo en Detalles
    const row = (label, inner) => `<div class="prop-row"><span class="prop-l">${label}</span>${inner}</div>`;
    let body = '';
    if (fill) {
      body += this._colorRow('fill', 'Color', v.fill);
    } else {
      const lined = !!v.stroke && v.strokeWidth > 0;
      body += this._colorRow('stroke', 'Color', v.stroke);
      body += row('Grosor', `<input type="number" class="prop-num" data-prop="strokeWidth" min="0" step="0.5" value="${v.strokeWidth}" aria-label="Grosor">`);
      body += `<div class="prop-list${lined ? '' : ' prop-idle'}">`;
      body += row('Discontinua', dashOptions(v.dash));
      body += row('Patrón', `<input type="text" class="prop-text sp-text" data-prop="dash" value="${esc(formatDash(v.dash))}" placeholder="continua · p. ej. 3, 2" spellcheck="false" aria-label="Patrón: longitudes en veces el grosor">`);
      body += row('', `<p class="sp-help">En veces el grosor: <code>3, 2</code> es 3 dibujado, 2 vacío, y se repite. Un <code>0</code> con extremo redondo es un punto.</p>`);
      body += row('Extremos', choiceOptions('lineCap', 'Extremos', CAP_LABELS, CAP_ICON, v.lineCap));
      body += row('Esquinas', choiceOptions('lineJoin', 'Esquinas', JOIN_LABELS, JOIN_ICON, v.lineJoin));
      body += row('Posición', choiceOptions('strokeAlign', 'Posición', ALIGN_LABELS, ALIGN_ICON, v.strokeAlign));
      body += `<svg class="sp-preview" viewBox="0 0 220 70" aria-label="Vista previa"></svg>`;
      body += `</div>`;
    }
    const foot = `<div class="sp-foot"><span class="sp-code"></span><button type="button" class="btn sp-insert" data-key="insert">Escribir en el código</button></div>`;
    this.el.innerHTML = `<div class="sp-head">${icon(fill ? 'fillTool' : 'strokeTool')}<b>${fill ? 'Relleno' : 'Trazo'}</b><button type="button" class="icon-btn small sp-close" data-key="close" aria-label="Cerrar">${icon('close')}</button></div>${where}<fieldset class="sp-body prop-list">${body}</fieldset>${foot}`;
    this._preview();
  }

  /** Línea de color, como en Detalles: casilla (poner o quitar), muestra y código. */
  _colorRow(prop, label, value) {
    const on = !!value;
    const hex = (on ? cssToHex(value) : cssToHex(this.lastColor[prop] || '')) || '#000000';
    if (on) this.lastColor[prop] = hex;
    const what = prop === 'fill' ? 'relleno' : 'línea';
    return (
      `<div class="prop-row"><span class="prop-l">${label}</span>` +
      `<input type="checkbox" class="prop-on" data-key="${prop}-on" data-on="${prop}"${on ? ' checked' : ''} aria-label="${on ? 'Quitar' : 'Poner'} ${what}" title="${on ? 'Quitar' : 'Poner'} ${what}">` +
      `<label class="prop-color${on ? '' : ' off'}"><input type="color" data-prop="${prop}" value="${hex}"${on ? '' : ' disabled'} aria-label="${label}"><span class="prop-hex">${on ? hex : 'ninguno'}</span></label></div>`
    );
  }

  /** Un valor cambió en el borrador. */
  _set(prop, value) {
    this.draft[prop] = value;
    this.dirty.add(prop);
  }

  _onInput(e, final) {
    const el = e.target;
    const prop = el.dataset.prop;
    if (el.dataset.on) {
      if (!final) return;
      const p = el.dataset.on;
      const color = this.el.querySelector(`input[type=color][data-prop="${p}"]`);
      this._set(p, el.checked ? color.value : null);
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
        this.draft.strokeWidth = n;
        this._preview(n);
        return;
      }
      this._set('strokeWidth', n);
      this._afterLocal();
      return;
    }
    // color: se escribe al soltar (el selector manda muchos «input» mientras se arrastra);
    // mientras, solo cambia el código que se ve junto a la muestra
    if (!final) {
      const hexEl = el.closest('.prop-color')?.querySelector('.prop-hex');
      if (hexEl) hexEl.textContent = el.value;
      return;
    }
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

  /** El borrador no cambia el dibujo: se pinta al momento, sin perder el foco (Esc sigue cerrando la ventanita). */
  _afterLocal() {
    const a = document.activeElement;
    const key = a && this.el.contains(a) ? a.dataset.key || a.dataset.prop : null;
    this.render();
    if (key) this.el.querySelector(`[data-key="${key}"], [data-prop="${key}"]`)?.focus({ preventScroll: true });
  }

  /** Código que escribirían los valores tocados. */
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

// Visor: pinta la escena, permite seleccionar objetos, arrastrar tiradores y
// crear objetos con herramientas. No edita el código: avisa a quien lo usa
// mediante callbacks y es main.js quien traduce cada gesto en una edición.
// Las partes grandes van aparte, como métodos que se añaden a la clase: los
// gestos del ratón y del dedo (viewer-input.js), las cotas y marcas de las
// restricciones (viewer-dims.js) y las reglas, la rejilla y las líneas guía
// (viewer-rulers.js).

import { renderScene, hitPath, isFillable, setMatrix } from './render/canvas.js';
import { apply, invert, multiply } from './core/scene.js';
import { nearestTarget, drawSnap, SNAP_KINDS } from './core/snap.js';
import { readPalette, viewerTheme } from './palette.js';
import { HIT_R, MULTI } from './viewer-util.js';
import { inputMethods } from './viewer-input.js';
import { dimsMethods } from './viewer-dims.js';
import { rulerMethods } from './viewer-rulers.js';

const HANDLE_R = 5;

// Colores del visor: los del tema activo (palette.js); main.js los cambia al
// cambiar de tema
const defaultTheme = () => viewerTheme(readPalette());
const PAD = 24;
const RULER = 20; // grosor de las reglas (px CSS, × ui)
const PREVIEW_TOP = 40; // en la previsualización, sitio para su franja de datos (px CSS)
const LINE_SNAP = 6; // distancia de atracción a una recta de construcción (px CSS)
const GEOM_SNAP = 9; // distancia de atracción a vértices, centros, medios y cortes (px CSS)


export class Viewer {
  /**
   * @param {HTMLElement} container
   * @param {object} cb callbacks (main.js los implementa; los marcados con ? son opcionales):
   *   selección: select(id|null, { add }), selectBox(rect), status(text)
   *   tiradores: canEdit(item, anchorKey) → { ok, reason }, specHandles?(item), dragStart(handle),
   *     drag(handle, localPoint), dragEnd(handle)
   *   mover la forma entera: moveStart?(id) → { ok, reason }, move(id, delta)
   *   herramientas: tool(kind, points), toolPoints?(kind, count), toolPreview?(kind, points)
   *   restricciones: pick?(point), pickPreview(point), dimSelect?(dim), consSelect?(key), dimEdit?(key, value) → { ok, reason }
   *   líneas guía: guideAdd(axis, v) → { ok, reason } (arrastrar desde una regla; luego son
   *     geometría de construcción como cualquier otra)
   */
  constructor(container, cb) {
    this.container = container;
    this.cb = cb;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'viewer-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.style.touchAction = 'none'; // los gestos táctiles los gestiona el visor
    this.touch = false; // último puntero táctil: radios de toque más grandes
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.scene = null;
    this.stale = false;
    this.selectedId = null;
    this.multi = new Set(); // los demás seleccionados (Mayús + clic, marco)
    this.marquee = null;
    this.highlight = new Set();
    this.hoverId = null;
    this.hoverHandle = null;
    this.tool = 'select';
    this.toolPts = [];
    this.mouse = null;
    this.view = { s: 1, ox: 0, oy: 0, user: false };
    this.editCache = new Map();
    this.labels = () => null;
    this.snapTargets = [];
    this.snapCurves = [];
    this.opts = { grid: true, snap: true, snapGeom: true, gridSize: 10, showHidden: false, showConstruction: true, rulers: true, dims: true };
    this.preview = false; // previsualización: solo lo que se exporta, sin editar
    this.dims = []; // cotas de las restricciones (constraintDims)
    this.selectedDim = null; // clave de la restricción elegida (se dibuja resaltada)
    this._dimHits = [];
    this._dimLines = [];
    this.consMarks = []; // marcas de las restricciones sin cota (constraintMarks)
    this.consRefs = new Map(); // lo que relaciona cada restricción
    this._consHits = [];
    this._hoverCons = null;
    this._iconImgs = new Map();
    this.guideDrag = null; // guía que se crea desde una regla: { axis: 'x' | 'y', v, out (soltar = no crear) }
    this.theme = defaultTheme();
    this.dpr = window.devicePixelRatio || 1;

    new ResizeObserver(() => this.resize()).observe(container);
    this._bindEvents();
  }

  // ---- estado ----------------------------------------------------------------

  setScene(scene, { stale = false } = {}) {
    if (scene) {
      const first = !this.scene;
      this.scene = scene;
      this._lines = null; // rectas de construcción para el imán (se calculan al usarlas)
      this.editCache.clear();
      // La vista está en coordenadas del mundo: cambiar el tamaño del documento
      // no mueve el dibujo, así que solo se encuadra la primera vez.
      if (first) this.fit();
    }
    this.stale = stale;
    if (this.drag && (!this.scene || !this.scene.byId.has(this.drag.itemId))) this.drag = null;
    this.draw();
  }

  setSelection(id, others = []) {
    this.selectedId = id;
    this.multi = new Set(others);
    this.draw();
  }

  /** ¿Está seleccionado (el principal o uno de los demás)? */
  isSelected(id) {
    return id != null && (id === this.selectedId || this.multi.has(id));
  }

  /**
   * Capa de las restricciones (coordenadas del documento):
   * { picks: [{ point } | { circle, r } | { a, b }] }: los elementos elegidos, resaltados
   */
  setOverlay(o) {
    this.overlay = o;
    if (!o) this.hoverPick = null; // la geometría puede haber cambiado
    this.draw();
  }

  /**
   * Regiones de Construir formas: { items (las figuras, en orden), sigs (las
   * elegidas: bit i = dentro de la figura i), hover (la del puntero) } o null.
   */
  setRegions(r) {
    this.regions = r;
    this.draw();
  }

  setHighlight(ids) {
    this.highlight = ids;
    this.draw();
  }

  setTheme(theme) {
    this.theme = { ...defaultTheme(), ...theme };
    this.draw();
  }

  setOptions(opts) {
    const rulers = this.opts.rulers;
    this.opts = { ...this.opts, ...opts };
    if (rulers !== this.opts.rulers && !this.view.user && this.scene) this.fit();
    this.draw();
  }

  /** Grosor de las reglas en px CSS (0 si están ocultas). */
  rulerSize() {
    return this.opts.rulers && !this.preview ? RULER * this.theme.ui : 0;
  }

  /**
   * Previsualización: el dibujo exactamente como se exporta (sin rejilla,
   * reglas, cotas del visor, construcción, tiradores ni selección) y sin editar;
   * arrastrar mueve la vista. Al salir se recupera la vista de antes.
   */
  setPreview(on) {
    on = !!on;
    if (on === this.preview) return;
    this.preview = on;
    if (on) {
      this._viewBefore = { ...this.view };
      this.toolPts = [];
      this.guideDrag = null;
      this.marquee = null;
      this.hoverId = null;
      this.hoverHandle = null;
      this.mouseSnap = null;
      this.canvas.style.cursor = 'grab';
      this.fit();
    } else {
      const v = this._viewBefore;
      this._viewBefore = null;
      this.canvas.style.cursor = this.tool === 'select' ? 'default' : 'crosshair';
      if (v && v.user) {
        this.view = v;
        this.draw();
      } else this.fit();
    }
  }

  /**
   * Ajuste a la rejilla y a la geometría (Alt invierte la rejilla y desactiva el
   * imán mientras se pulsa). Con el imán, los puntos del dibujo atraen y, si no
   * hay ninguno cerca, el punto se pega a la línea guía (guideX / guideY) más
   * cercana a menos de LINE_SNAP píxeles.
   */
  snap(doc, ev, { lines = true, geometry = true } = {}) {
    // imán a la geometría (Alt lo desactiva mientras se pulsa): el punto exacto,
    // con lo que es (vértice, centro…) y, si lo tiene, el nombre de su variable
    if (geometry && this.opts.snapGeom && !(ev && ev.altKey)) {
      const t = this._geomSnap(doc);
      // al dibujar (no al arrastrar), también sobre un lado o una circunferencia
      if (!this.drag && this.tool !== 'select') {
        const s = drawSnap(t, this.snapCurves, doc, (GEOM_SNAP * this.theme.ui * (this.touch ? 2 : 1)) / this.view.s);
        if (s) return s;
      } else if (t) return { x: t.x, y: t.y, snap: t };
    }
    const on = this.opts.snap !== !!(ev && ev.altKey);
    const g = this.opts.gridSize;
    const out = on ? { x: Math.round(doc.x / g) * g, y: Math.round(doc.y / g) * g } : { x: Math.round(doc.x), y: Math.round(doc.y) };
    if (lines && geometry && this.opts.snapGeom && !(ev && ev.altKey)) {
      const p = this._lineSnap(doc, out);
      if (p) return p;
    }
    return out;
  }

  /**
   * Sobre la línea guía más cercana a doc (no una que se mueve): la proyección de q (el
   * punto ya ajustado a la rejilla), así en una guía vertical se conserva la y
   * de la rejilla. null si no hay ninguna cerca.
   */
  _lineSnap(doc, q) {
    if (!this.scene || !(this.opts.showConstruction || this.opts.showHidden)) return null;
    if (!this._lines) {
      this._lines = [];
      for (const it of this.scene.items) {
        const hc = it.handleCall != null && this.scene.hcalls ? this.scene.hcalls[it.handleCall] : null;
        if (it.kind !== 'guide' || !it.a || !it.b || !hc || (hc.fn !== 'guideX' && hc.fn !== 'guideY')) continue;
        const a = apply(it.matrix, it.a);
        const b = apply(it.matrix, it.b);
        const n = Math.hypot(b.x - a.x, b.y - a.y);
        if (n) this._lines.push({ id: it.id, a, ux: (b.x - a.x) / n, uy: (b.y - a.y) / n, len: n, shape: it.shape });
      }
    }
    const lim = (LINE_SNAP * this.theme.ui * (this.touch ? 2 : 1)) / this.view.s;
    const along = (l, p) => {
      const t = (p.x - l.a.x) * l.ux + (p.y - l.a.y) * l.uy;
      return l.shape === 'segment' ? Math.max(0, Math.min(l.len, t)) : l.shape === 'ray' ? Math.max(0, t) : t;
    };
    let best = null;
    let bd = lim;
    const moving = this.drag ? this.drag.ids || new Set([this.drag.itemId]) : null;
    for (const l of this._lines) {
      if (moving && moving.has(l.id)) continue;
      const t = along(l, doc);
      const d = Math.hypot(doc.x - (l.a.x + t * l.ux), doc.y - (l.a.y + t * l.uy));
      if (d <= bd) {
        bd = d;
        best = l;
      }
    }
    if (!best) return null;
    const t = along(best, q);
    const r = (v) => Math.round(v * 100) / 100;
    return { x: r(best.a.x + t * best.ux), y: r(best.a.y + t * best.uy), snap: { kind: 'line' } };
  }

  /** Puntos de atracción del dibujo (los calcula la aplicación en cada ejecución). */
  setSnapTargets(list, curves = []) {
    this.snapTargets = list || [];
    this.snapCurves = curves || [];
  }

  _geomSnap(doc) {
    const r = (GEOM_SNAP * this.theme.ui * (this.touch ? 2 : 1)) / this.view.s;
    if (this.drag) return nearestTarget(this.drag.targets || [], doc, r);
    // los puntos ya marcados con la herramienta también atraen (cerrar, volver a uno)
    const own = this.toolPts.map((p) => ({ x: p.x, y: p.y, kind: p.snap?.kind || 'vertex', name: p.snap?.name, at: p.snap?.at }));
    return nearestTarget(own.length ? [...this.snapTargets, ...own] : this.snapTargets, doc, r);
  }

  /** clicks: herramientas de formas (círculo, rectángulo…) que terminan con ese número de clics */
  setTool(tool, { clicks = 0 } = {}) {
    this.tool = tool;
    this.toolClicks = clicks;
    this.toolPts = [];
    this.hoverPick = null;
    this.canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair';
    this._toolChanged();
  }

  resize() {
    const r = this.container.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.canvas.style.width = r.width + 'px';
    this.canvas.style.height = r.height + 'px';
    if (!this.view.user) this.fit();
    else this.draw();
  }

  fit() {
    const r = this.container.getBoundingClientRect();
    const b = this.scene ? this.scene.bounds : { x: 0, y: 0, w: 600, h: 400 };
    const R = this.rulerSize();
    const top = this.preview ? PREVIEW_TOP : R;
    const w = r.width - R;
    const h = r.height - top;
    const s = Math.max(0.05, Math.min((w - 2 * PAD) / b.w, (h - 2 * PAD) / b.h));
    this.view = { s, ox: R + (w - b.w * s) / 2 - b.x * s, oy: top + (h - b.h * s) / 2 - b.y * s, user: false };
    this.draw();
  }

  /** documento -> píxeles del canvas */
  base() {
    const { s, ox, oy } = this.view;
    const d = this.dpr;
    return [s * d, 0, 0, s * d, ox * d, oy * d];
  }

  toDoc(ev) {
    const r = this.canvas.getBoundingClientRect();
    const { s, ox, oy } = this.view;
    return { x: (ev.clientX - r.left - ox) / s, y: (ev.clientY - r.top - oy) / s };
  }

  // ---- tiradores -------------------------------------------------------------

  handles() {
    if (!this.scene) return [];
    const out = [];
    const sel = this.selectedId && this.scene.byId.get(this.selectedId);
    // Los puntos sueltos solo se ven con "geometría oculta" o si están seleccionados
    if (this.opts.showHidden) {
      for (const item of this.scene.items) if (item.kind === 'point') out.push(this._handle(item, 0, true));
    } else if (sel && sel.kind === 'point') {
      out.push(this._handle(sel, 0, true));
    }
    if (!sel) return out;
    // Tiradores declarados por la función de la biblioteca (centro y radio…);
    // si no los hay, los puntos de la forma
    const spec = this.cb.specHandles ? this.cb.specHandles(sel) : [];
    if (spec.length) spec.forEach((h) => out.push(this._specHandle(sel, h)));
    else if (sel.kind !== 'point') sel.anchors.forEach((a, k) => !a.calc && out.push(this._handle(sel, k, false)));
    return out;
  }

  _specHandle(item, h) {
    const key = `${item.id}/${h.key}`;
    if (!this.editCache.has(key)) this.editCache.set(key, this.cb.canEdit(item, h.key));
    const ed = this.editCache.get(key);
    const p = apply(item.matrix, h);
    return {
      itemId: item.id,
      anchorIndex: h.key,
      x: p.x,
      y: p.y,
      guide: false,
      role: h.kind === 'value' ? 'value' : 'vertex',
      editable: ed.ok,
      reason: ed.reason,
      label: h.kind === 'value' ? h.label : this.labels(item, h) ?? h.label,
    };
  }

  _handle(item, k, guide) {
    const a = item.anchors[k];
    const key = `${item.id}/${k}`;
    if (!this.editCache.has(key)) this.editCache.set(key, this.cb.canEdit(item, k));
    const ed = this.editCache.get(key);
    const p = apply(item.matrix, a);
    return {
      itemId: item.id,
      anchorIndex: k,
      x: p.x,
      y: p.y,
      guide,
      role: a.role,
      editable: ed.ok,
      reason: ed.reason,
      label: this.labels(item, a),
      ref: a.ref ?? null,
    };
  }

  _handleAt(doc) {
    const r = (HIT_R * this.theme.ui * (this.touch ? 2.2 : 1)) / this.view.s;
    const hs = this.handles();
    // primero los del objeto seleccionado
    for (let i = hs.length - 1; i >= 0; i--) {
      const h = hs[i];
      if (Math.hypot(h.x - doc.x, h.y - doc.y) <= r) return h;
    }
    return null;
  }

  // ---- selección por clic ------------------------------------------------------

  itemAt(doc) {
    if (!this.scene) return null;
    const ctx = this.ctx;
    const base = this.base();
    const px = (doc.x * this.view.s + this.view.ox) * this.dpr;
    const py = (doc.y * this.view.s + this.view.oy) * this.dpr;
    if (this.opts.showHidden || this.opts.showConstruction) {
      const tol = (this.touch ? 16 : 6) * this.dpr;
      for (let i = this.scene.items.length - 1; i >= 0; i--) {
        const item = this.scene.items[i];
        if (item.kind === 'guide' && this._guideDistance(item, base, px, py) <= tol) return item;
      }
    }
    const showCons = this.opts.showHidden || this.opts.showConstruction;
    ctx.save();
    try {
      for (let i = this.scene.items.length - 1; i >= 0; i--) {
        const item = this.scene.items[i];
        if (item.guide) continue;
        if (item.kind === 'background') {
          const b = this.scene.bounds;
          if (this.scene.autoSize || (doc.x >= b.x && doc.y >= b.y && doc.x <= b.x + b.w && doc.y <= b.y + b.h)) return item;
          continue;
        }
        // construcción: solo si se ve, y solo por su contorno (no tapa lo de debajo)
        if (item.construction && !showCons) continue;
        const path = hitPath(item);
        if (!path) continue;
        const m = multiply(base, item.matrix);
        setMatrix(ctx, m);
        if (!item.construction && (item.kind === 'text' || (item.style.fill && isFillable(item))) && ctx.isPointInPath(path, px, py)) return item;
        const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
        ctx.lineWidth = Math.max(item.style.stroke && !item.construction ? item.style.strokeWidth : 0, ((this.touch ? 22 : 8) * this.dpr) / scale);
        if (ctx.isPointInStroke(path, px, py)) return item;
      }
    } finally {
      ctx.restore();
    }
    return null;
  }

  // ---- eventos -------------------------------------------------------------------

  /** Avisa de los puntos en curso (la interfaz muestra Terminar / Quitar último / Cancelar). */
  _toolChanged() {
    this.cb.toolPoints?.(this.tool, this.toolPts.length);
    this.draw();
  }

  /** Cancela la herramienta en curso (Esc). */
  cancelTool() {
    this.toolPts = [];
    this._toolChanged();
  }

  /** Termina varias líneas o polígono (Intro, doble clic o el botón Terminar). */
  finishTool() {
    if (MULTI[this.tool]) this._finishMulti();
  }

  /** Quita el último punto de la herramienta en curso (Retroceso). */
  undoToolPoint() {
    if (!this.toolPts.length) return false;
    this.toolPts.pop();
    this._toolChanged();
    return true;
  }

  /** Termina la herramienta de varios puntos: Intro, doble clic (o clic en el primero, polígono). */
  _finishMulti() {
    const { min, name } = MULTI[this.tool];
    if (this.toolPts.length >= min) this.cb.tool(this.tool, this.toolPts);
    else if (this.toolPts.length) this.cb.status(`${name} necesita al menos ${min} puntos`);
    this.toolPts = [];
    this._toolChanged();
  }

  // ---- dibujo --------------------------------------------------------------------

  draw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      this._draw();
    });
  }

  /** Previsualización: solo la hoja que se exporta (el PNG siempre lleva fondo), con su borde. */
  _drawPreview(base) {
    const { ctx } = this;
    const d = this.dpr;
    const T = this.theme;
    const B = this.scene.bounds;
    const p0 = apply(base, { x: B.x, y: B.y });
    const p1 = apply(base, { x: B.x + B.w, y: B.y + B.h });
    ctx.save();
    setMatrix(ctx, base);
    ctx.beginPath();
    ctx.rect(B.x, B.y, B.w, B.h);
    ctx.clip();
    renderScene(ctx, this.scene, { base });
    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineWidth = T.line * d;
    ctx.strokeStyle = T.docBorder;
    ctx.strokeRect(Math.round(p0.x) - 0.5, Math.round(p0.y) - 0.5, p1.x - p0.x + 1, p1.y - p0.y + 1);
  }

  _draw() {
    const { ctx, canvas } = this;
    const d = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const T = this.theme;
    ctx.fillStyle = T.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!this.scene) return;
    const base = this.base();
    const B = this.scene.bounds;
    const docRect = () => {
      setMatrix(ctx, base);
      ctx.beginPath();
      ctx.rect(B.x, B.y, B.w, B.h);
    };

    if (this.preview) {
      this._drawPreview(base);
      return;
    }
    const p0 = apply(base, { x: B.x, y: B.y });
    ctx.save();
    ctx.globalAlpha = this.stale ? 0.45 : 1;
    if (this.scene.autoSize) {
      // Sin size(): el dibujo ocupa todo el visor; el PNG usa el contenido + margen
      const inv = invert(base);
      const a = apply(inv, { x: 0, y: 0 });
      const z = apply(inv, { x: canvas.width, y: canvas.height });
      renderScene(ctx, this.scene, { base, area: { x: a.x, y: a.y, w: z.x - a.x, h: z.y - a.y }, printDims: false });
    } else {
      // Con size(): una hoja con borde; lo de fuera se recorta, como en el PNG
      docRect();
      ctx.clip();
      renderScene(ctx, this.scene, { base, printDims: false });
    }
    ctx.restore();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineWidth = T.line * d;
    if (this.scene.autoSize) {
      // zona que se exportará, discreta
      ctx.strokeStyle = T.exportZone;
      ctx.setLineDash([4 * d, 4 * d]);
      ctx.strokeRect(Math.round(p0.x) + 0.5, Math.round(p0.y) + 0.5, B.w * base[0], B.h * base[3]);
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = T.docBorder;
      ctx.strokeRect(Math.round(p0.x) - 0.5, Math.round(p0.y) - 0.5, B.w * base[0] + 1, B.h * base[3] + 1);
    }

    if (this.opts.grid) this._grid(base);
    this._drawGuideLines(base);

    // geometría de construcción: discontinua con «Ver construcción» o «geometría oculta», o la seleccionada
    const selItem = this.selectedId && this.scene.byId.get(this.selectedId);
    for (const item of this.scene.items) {
      if (item.kind !== 'guide' && !item.construction) continue;
      const isSel = item === selItem;
      if (!this.opts.showHidden && !this.opts.showConstruction && !isSel && !this.highlight.has(item.id)) continue;
      const color = isSel ? T.accent : this.highlight.has(item.id) ? T.highlight : T.accent;
      if (item.construction) {
        // una figura de construcción: su contorno, fino y discontinuo
        ctx.save();
        ctx.globalAlpha = isSel || this.highlight.has(item.id) ? 1 : 0.6;
        this._outline(item, color, T.line, [6, 4]);
        ctx.restore();
        continue;
      }
      this._drawGuide(item, base, color, isSel ? 2 * T.line : T.line, isSel ? [] : [6, 4], isSel || this.highlight.has(item.id) ? 1 : 0.6);
    }

    if (this.opts.dims) {
      this._drawDims();
      this._drawConstraints();
    } else {
      this._dimHits = [];
      this._dimLines = [];
      this._consHits = [];
    }

    // resaltados
    for (const id of this.highlight) this._outline(this.scene.byId.get(id), T.highlight, 2 * T.line, []);
    if (this.hoverId && this.hoverId !== this.selectedId) this._outline(this.scene.byId.get(this.hoverId), T.accent, T.line, []);
    const sel = this.selectedId && this.scene.byId.get(this.selectedId);
    for (const id of this.multi) this._outline(this.scene.byId.get(id), T.accent, 2 * T.line, [6, 4]);
    if (sel) this._outline(sel, T.accent, 2 * T.line, [6, 4]);
    if (this.marquee) {
      const a = apply(base, this.marquee.a);
      const b = apply(base, this.marquee.b);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = T.accent;
      ctx.globalAlpha = 0.12;
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = T.accent;
      ctx.lineWidth = this.dpr;
      ctx.setLineDash([4 * this.dpr, 3 * this.dpr]);
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y));
      ctx.restore();
    }

    // textos que no caben: marca roja en la esquina de su caja (como en maquetación)
    for (const item of this.scene.items) if (item.kind === 'text' && !item.fits) this._overflowMark(item, base, item === sel);

    // líneas de control de las Bézier del objeto seleccionado
    if (sel && sel.kind === 'path') this._controlLines(sel, base);

    // tiradores
    for (const h of this.handles()) this._drawHandle(h, base);

    // vista previa de herramientas
    if (this.toolPts.length) {
      const pts = [...this.toolPts, ...(this.mouseSnap ? [this.mouseSnap] : [])];
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.strokeStyle = this.theme.accent;
      ctx.lineWidth = 1.5 * d;
      ctx.setLineDash([5 * d, 4 * d]);
      // las formas (círculo, rectángulo…) se ven tal como quedarán
      const shapes = this.toolClicks && this.cb.toolPreview ? this.cb.toolPreview(this.tool, pts) : null;
      ctx.beginPath();
      if (shapes) {
        const sc = Math.hypot(base[0], base[1]);
        for (const sh of shapes) {
          if (sh.poly) {
            sh.poly.forEach((p, k) => {
              const q = apply(base, p);
              k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
            });
            if (sh.closed) ctx.closePath();
          } else if (sh.circle) {
            const q = apply(base, sh.circle);
            ctx.moveTo(q.x + sh.r * sc, q.y);
            ctx.arc(q.x, q.y, sh.r * sc, 0, Math.PI * 2);
          } else if (sh.ellipse) {
            const q = apply(base, sh.ellipse);
            ctx.moveTo(q.x + sh.rx * sc, q.y);
            ctx.ellipse(q.x, q.y, sh.rx * sc, sh.ry * sc, 0, 0, Math.PI * 2);
          }
        }
      } else {
        pts.forEach((p, k) => {
          const q = apply(base, p);
          k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
        });
      }
      ctx.stroke();
      if (this.tool === 'polygon' && pts.length >= 3) {
        // el lado que pondrá close(), más tenue
        ctx.globalAlpha = 0.45;
        ctx.beginPath();
        const a = apply(base, pts[pts.length - 1]);
        const b = apply(base, pts[0]);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.setLineDash([]);
      for (const p of this.toolPts) this._dot(apply(base, p), this.theme.accent);
    }
    this._drawOverlay(base);
    const picking = this.tool === 'constrain' || this.tool === 'shapes'; // eligen, no ponen puntos: sin imán
    if (this.mouseSnap?.snap && (this.drag || (this.tool !== 'select' && !picking))) this._snapMark(this.mouseSnap.snap, base);
    else if (this.tool !== 'select' && !picking && this.mouseSnap) {
      const q = apply(base, this.mouseSnap);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.strokeStyle = this.theme.accent;
      ctx.lineWidth = 1.5 * d;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 4 * d, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = `${11 * d * this.theme.ui}px system-ui, sans-serif`;
      ctx.fillStyle = this.theme.accent;
      ctx.fillText(`${this.mouseSnap.x}, ${this.mouseSnap.y}`, q.x + 8 * d, q.y + 16 * d);
    }
    this._rulers(base);
  }

  /** Marca del imán: cuadrado (vértice o punto), círculo (centro), triángulo (medio) o aspa (corte), con su nombre. */
  _snapMark(t, base) {
    const { ctx } = this;
    const d = this.dpr;
    const q = apply(base, t);
    const r = 6 * d * this.theme.ui;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = this.theme.highlight || this.theme.accent;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 2 * d;
    ctx.beginPath();
    if (t.kind === 'center') ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
    else if (t.kind === 'side' || t.kind === 'circle') {
      // sobre un lado o una circunferencia: un rombo
      ctx.moveTo(q.x, q.y - r);
      ctx.lineTo(q.x + r, q.y);
      ctx.lineTo(q.x, q.y + r);
      ctx.lineTo(q.x - r, q.y);
      ctx.closePath();
    }
    else if (t.kind === 'midpoint') {
      ctx.moveTo(q.x, q.y - r);
      ctx.lineTo(q.x + r, q.y + r * 0.8);
      ctx.lineTo(q.x - r, q.y + r * 0.8);
      ctx.closePath();
    } else if (t.kind === 'intersection') {
      ctx.moveTo(q.x - r, q.y - r);
      ctx.lineTo(q.x + r, q.y + r);
      ctx.moveTo(q.x + r, q.y - r);
      ctx.lineTo(q.x - r, q.y + r);
    } else ctx.rect(q.x - r, q.y - r, 2 * r, 2 * r);
    ctx.stroke();
    const label = t.name ? `${t.name} · ${SNAP_KINDS[t.kind]}` : SNAP_KINDS[t.kind];
    ctx.font = `${11 * d * this.theme.ui}px system-ui, sans-serif`;
    const tx = q.x + r + 5 * d;
    const ty = q.y - r - 3 * d;
    const w = ctx.measureText(label).width;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = this.theme.bg;
    ctx.fillRect(tx - 3 * d, ty - 11 * d * this.theme.ui, w + 6 * d, 14 * d * this.theme.ui);
    ctx.globalAlpha = 1;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fillText(label, tx, ty);
    ctx.restore();
  }

  _drawOverlay(base) {
    const o = this.overlay;
    const T = this.theme;
    const { ctx } = this;
    const d = this.dpr;
    const shape = (s, color, width, dash = []) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width * d;
      ctx.setLineDash(dash.map((v) => v * d));
      if (s.point) {
        const q = apply(base, s.point);
        ctx.beginPath();
        ctx.arc(q.x, q.y, (HANDLE_R + 4) * T.ui * d, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.circle) {
        const q = apply(base, s.circle);
        ctx.beginPath();
        ctx.arc(q.x, q.y, s.r * Math.hypot(base[0], base[1]), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const a = apply(base, s.a);
        const b = apply(base, s.b);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    };
    if (this.tool === 'constrain' && this.hoverPick) shape(this.hoverPick, T.accent, 2 * T.line, [4, 3]);
    if (this.tool === 'shapes' && this.regions) this._drawRegions(base);
    if (!o) return;
    for (const s of o.picks || []) shape(s, T.accent, 4 * T.line);
  }

  /**
   * Construir formas: las regiones elegidas, rellenas del color de acento; la
   * del puntero, más suave; y el contorno de las figuras, discontinuo. Cada
   * región se pinta recortando: dentro de las figuras de su firma y fuera de
   * las demás.
   */
  _drawRegions(base) {
    const { items, sigs, hover } = this.regions;
    const { ctx, canvas } = this;
    const T = this.theme;
    const paths = items.map((it) => {
      const path = it && hitPath(it);
      if (!path) return null;
      const p = new Path2D();
      p.addPath(path, new DOMMatrix(multiply(base, it.matrix)));
      return p;
    });
    const fill = (sig, alpha, color = T.accent) => {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      paths.forEach((p, i) => {
        if (!p) return;
        if (sig & (1 << i)) ctx.clip(p, 'nonzero');
        else {
          // fuera de la figura: el lienzo entero menos ella
          const out = new Path2D();
          out.rect(0, 0, canvas.width, canvas.height);
          out.addPath(p);
          ctx.clip(out, 'evenodd');
        }
      });
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    };
    // velo sobre lo que no se ha elegido, para que lo elegido se vea con su
    // color; las regiones no se solapan, así que el velo no se acumula
    const all = (1 << paths.length) - 1;
    for (let s = 1; s <= all; s++) if (!sigs.includes(s)) fill(s, 0.6, T.bg);
    for (const s of sigs) fill(s, 0.2);
    if (hover) fill(hover, sigs.includes(hover) ? 0.3 : 0.4);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = T.accent;
    ctx.lineWidth = T.line * this.dpr;
    ctx.setLineDash([4 * this.dpr, 3 * this.dpr]);
    for (const p of paths) if (p) ctx.stroke(p);
    ctx.restore();
  }

  /** Texto que no cabe: caja en rojo (si está seleccionado) y un «+» en su esquina. */
  _overflowMark(item, base, selected) {
    const { ctx } = this;
    const d = this.dpr;
    const T = this.theme;
    const m = multiply(base, item.matrix);
    const b = item.box && item.box.w != null && item.box.h != null ? item.box : item.bounds;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = T.overflow;
    ctx.fillStyle = T.overflow;
    if (selected || item.overflow) {
      const p = new Path2D();
      p.rect(b.x, b.y, b.w, b.h);
      const q = new Path2D();
      q.addPath(p, new DOMMatrix(m));
      ctx.lineWidth = T.line * d;
      ctx.setLineDash([3 * d, 3 * d]);
      ctx.stroke(q);
      ctx.setLineDash([]);
    }
    const c = apply(m, { x: b.x + b.w, y: b.y + b.h });
    const s = 9 * d * (T.ui || 1);
    ctx.fillRect(c.x - s, c.y - s, s, s);
    ctx.strokeStyle = T.onAccent;
    ctx.lineWidth = 1.5 * d;
    ctx.beginPath();
    ctx.moveTo(c.x - s / 2, c.y - s + 2 * d);
    ctx.lineTo(c.x - s / 2, c.y - 2 * d);
    ctx.moveTo(c.x - s + 2 * d, c.y - s / 2);
    ctx.lineTo(c.x - 2 * d, c.y - s / 2);
    ctx.stroke();
    ctx.restore();
  }

  _outline(item, color, width, dash) {
    if (!item || item.kind === 'background' || item.guide) return;
    const path = hitPath(item);
    if (!path) return;
    const m = multiply(this.base(), item.matrix);
    const p = new Path2D();
    p.addPath(path, new DOMMatrix(m));
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = color;
    ctx.lineWidth = width * this.dpr;
    ctx.setLineDash(dash.map((v) => v * this.dpr));
    ctx.stroke(p);
    ctx.setLineDash([]);
  }

  _controlLines(item, base) {
    const { ctx } = this;
    const m = multiply(base, item.matrix);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = this.theme.accent;
    ctx.lineWidth = this.dpr;
    let prev = null;
    for (const s of item.segs) {
      if (s.type === 'C') {
        this._seg(apply(m, prev), apply(m, s.c1));
        this._seg(apply(m, s.p), apply(m, s.c2));
      } else if (s.type === 'Q') {
        this._seg(apply(m, prev), apply(m, s.c));
        this._seg(apply(m, s.p), apply(m, s.c));
      }
      if (s.p) prev = s.p;
    }
  }

  _seg(a, b) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  _drawHandle(h, base) {
    const { ctx } = this;
    const d = this.dpr;
    const q = apply(base, h);
    const hot = this.hoverHandle && this.hoverHandle.itemId === h.itemId && this.hoverHandle.anchorIndex === h.anchorIndex;
    const selected = h.itemId === this.selectedId;
    const T = this.theme;
    const R = HANDLE_R * T.ui;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    if (h.role === 'control') ctx.rect(q.x - R * d, q.y - R * d, 2 * R * d, 2 * R * d);
    else if (h.role === 'value') {
      const k = (hot ? R + 2.5 : R + 1.5) * d;
      ctx.moveTo(q.x, q.y - k);
      ctx.lineTo(q.x + k, q.y);
      ctx.lineTo(q.x, q.y + k);
      ctx.lineTo(q.x - k, q.y);
      ctx.closePath();
    } else ctx.arc(q.x, q.y, (hot ? R + 1.5 : R) * d, 0, Math.PI * 2);
    const dof = h.ref != null && this.pointDof ? this.pointDof.get(h.ref) : undefined;
    if (h.editable && dof === 0) {
      // definido del todo por las restricciones (como en CAD)
      ctx.fillStyle = T.defined;
      ctx.fill();
      ctx.strokeStyle = T.accentDark;
    } else if (h.editable) {
      ctx.fillStyle = selected || hot ? T.accent : T.handleFill;
      ctx.fill();
      ctx.strokeStyle = T.accentDark;
    } else {
      ctx.fillStyle = T.handleOff;
      ctx.fill();
      ctx.strokeStyle = T.disabled;
    }
    ctx.lineWidth = 1.5 * d * T.line;
    ctx.stroke();
    if (h.label) {
      ctx.font = `${11 * d * T.ui}px system-ui, sans-serif`;
      ctx.fillStyle = T.accentDark;
      ctx.strokeStyle = T.labelHalo;
      ctx.lineWidth = 3 * d;
      ctx.strokeText(h.label, q.x + (R + 3) * d, q.y - (R + 2) * d);
      ctx.fillText(h.label, q.x + (R + 3) * d, q.y - (R + 2) * d);
    }
  }

  _dofText(h) {
    const dof = h.ref != null && this.pointDof ? this.pointDof.get(h.ref) : undefined;
    if (dof == null) return '';
    return dof === 0 ? ' · definido del todo por las restricciones' : dof === 1 ? ' · las restricciones le dejan 1 grado de libertad (se mueve por una línea)' : '';
  }

  _dot(q, color) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(q.x, q.y, 4 * this.dpr, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

Object.assign(Viewer.prototype, inputMethods, dimsMethods, rulerMethods);

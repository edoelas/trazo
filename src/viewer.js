// Visor: pinta la escena, permite seleccionar objetos, arrastrar tiradores y
// crear objetos con herramientas. No edita el código: avisa a quien lo usa
// mediante callbacks y es main.js quien traduce cada gesto en una edición.

import { renderScene, hitPath, isFillable, setMatrix } from './render/canvas.js';
import { apply, invert, multiply } from './core/scene.js';
import { nearestTarget, SNAP_KINDS } from './core/snap.js';
import { iconDataUrl } from './icons.js';

const HANDLE_R = 5;
const HIT_R = 9;

// Colores del visor; main.js los sustituye por los del tema activo
const DEFAULT_THEME = {
  bg: '#2a2b2e',
  docBorder: '#555555',
  gridMinor: 'rgba(128,140,160,0.16)',
  gridMajor: 'rgba(78,161,255,0.28)',
  gridAxis: 'rgba(78,161,255,0.55)',
  accent: '#4ea1ff',
  accentDark: '#1b5fb3',
  highlight: '#ffb02e',
  defined: '#1f9d55', // punto definido del todo por las restricciones
  handleFill: '#ffffff',
  disabled: '#888888',
  labelHalo: 'rgba(255,255,255,0.9)',
  ruler: '#202124',
  rulerFg: '#9aa0aa',
  rulerLine: '#3a3c40',
  guideLine: '#ff4fd8',
  overflow: '#e5484d',
  ui: 1, // escala de tiradores y textos (modo de visión reducida)
  line: 1, // grosor de los resaltados (alto contraste)
};
const PAD = 24;
const RULER = 20; // grosor de las reglas (px CSS, × ui)
const GUIDE_HIT = 4; // distancia para tocar una línea guía (px CSS)
const GUIDE_SNAP = 6; // distancia de atracción a una línea guía (px CSS)
const GEOM_SNAP = 9; // distancia de atracción a vértices, centros, medios y cortes (px CSS)

/** Paso «bonito» (1, 2, 5 × 10ⁿ) para que las marcas queden a ≥ min unidades. */
function niceStep(min) {
  const e = Math.pow(10, Math.floor(Math.log10(min)));
  for (const m of [1, 2, 5, 10]) if (m * e >= min) return m * e;
  return 10 * e;
}
const fmt = (v) => String(Math.round(v * 100) / 100);

// Herramientas de varios puntos: se terminan con Intro o doble clic
const MULTI = {
  polyline: { min: 2, name: 'Una línea de varios tramos' },
  polygon: { min: 3, name: 'Un polígono' },
};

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
   *   líneas guía: canEditGuide?(index), guideAdd / guideMove / guideRemove / guideClear → { ok, reason }
   *     (las tres primeras se llaman desde _guideEdit)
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
    this.opts = { grid: true, snap: true, snapGeom: true, gridSize: 10, showHidden: false, showConstruction: true, rulers: true, guideLines: true, lockGuides: false, dims: true };
    this.dims = []; // cotas de las restricciones (constraintDims)
    this.selectedDim = null; // clave de la restricción elegida (se dibuja resaltada)
    this._dimHits = [];
    this._dimLines = [];
    this.consMarks = []; // marcas de las restricciones sin cota (constraintMarks)
    this.consRefs = new Map(); // lo que relaciona cada restricción
    this._consHits = [];
    this._hoverCons = null;
    this._iconImgs = new Map();
    /** Líneas guía de las reglas: { axis: 'x' (vertical, en x = v) | 'y' (horizontal), v } */
    this.guideLines = [];
    this.guideDrag = null; // { index | -1 (nueva), axis, v, out (soltar = quitar) }
    this.hoverGuide = -1;
    this.theme = { ...DEFAULT_THEME };
    this.dpr = window.devicePixelRatio || 1;

    new ResizeObserver(() => this.resize()).observe(container);
    this._bindEvents();
  }

  // ---- estado ----------------------------------------------------------------

  setScene(scene, { stale = false } = {}) {
    if (scene) {
      const first = !this.scene;
      this.scene = scene;
      // las líneas guía vienen del código (guideX / guideY)
      if (!this.guideDrag) this.setGuideLines(scene.guideLines, { draw: false });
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

  setHighlight(ids) {
    this.highlight = ids;
    this.draw();
  }

  setTheme(theme) {
    this.theme = { ...DEFAULT_THEME, ...theme };
    this.draw();
  }

  setOptions(opts) {
    const rulers = this.opts.rulers;
    this.opts = { ...this.opts, ...opts };
    if (rulers !== this.opts.rulers && !this.view.user && this.scene) this.fit();
    this.draw();
  }

  /**
   * Líneas guía de la escena (guideX / guideY del código). Los gestos no las
   * cambian aquí: avisan con cb.guideAdd(axis, v), cb.guideMove(index, v),
   * cb.guideRemove(index) y cb.guideClear(), que devuelven { ok, reason }, y
   * el código nuevo trae las guías nuevas.
   */
  setGuideLines(list, { draw = true } = {}) {
    this.guideLines = (Array.isArray(list) ? list : []).map((g) => ({ axis: g.axis, v: g.v }));
    if (draw) this.draw();
  }

  /** Pide un cambio de guías; si se puede, lo refleja ya (el código llega después). */
  _guideEdit(name, args, local, okMsg) {
    const r = this.cb[name] ? this.cb[name](...args) : { ok: false, reason: 'Sin código que editar' };
    if (r && r.ok) {
      local();
      this.cb.status(okMsg);
    } else this.cb.status(r?.reason || '');
    this.draw();
    return !!(r && r.ok);
  }

  /** Grosor de las reglas en px CSS (0 si están ocultas). */
  rulerSize() {
    return this.opts.rulers ? RULER * this.theme.ui : 0;
  }

  /**
   * Ajuste a la rejilla y a las líneas guía (Alt invierte la opción mientras se
   * pulsa). Las guías atraen si están a menos de GUIDE_SNAP píxeles.
   */
  snap(doc, ev, { guides = true, geometry = true } = {}) {
    // imán a la geometría (Alt lo desactiva mientras se pulsa): el punto exacto,
    // con lo que es (vértice, centro…) y, si lo tiene, el nombre de su variable
    if (geometry && this.opts.snapGeom && !(ev && ev.altKey)) {
      const t = this._geomSnap(doc);
      if (t) return { x: t.x, y: t.y, snap: t };
    }
    const on = this.opts.snap !== !!(ev && ev.altKey);
    if (!on) return { x: Math.round(doc.x), y: Math.round(doc.y) };
    const g = this.opts.gridSize;
    const out = { x: Math.round(doc.x / g) * g, y: Math.round(doc.y / g) * g };
    if (guides && this.opts.guideLines) {
      const lim = GUIDE_SNAP / this.view.s;
      for (const axis of ['x', 'y']) {
        let best = lim;
        for (const gl of this.guideLines) {
          const dist = Math.abs(gl.v - doc[axis]);
          if (gl.axis === axis && dist <= best) {
            best = dist;
            out[axis] = gl.v;
          }
        }
      }
    }
    return out;
  }

  /** Puntos de atracción del dibujo (los calcula la aplicación en cada ejecución). */
  setSnapTargets(list) {
    this.snapTargets = list || [];
  }

  _geomSnap(doc) {
    const r = (GEOM_SNAP * this.theme.ui * (this.touch ? 2 : 1)) / this.view.s;
    if (this.drag) return nearestTarget(this.drag.targets || [], doc, r);
    // los puntos ya marcados con la herramienta también atraen (cerrar, volver a uno)
    const own = this.toolPts.map((p) => ({ x: p.x, y: p.y, kind: p.snap?.kind || 'vertex', name: p.snap?.name, at: p.snap?.at }));
    return nearestTarget(own.length ? [...this.snapTargets, ...own] : this.snapTargets, doc, r);
  }

  /** Línea guía bajo el puntero (índice o -1). */
  _guideAt(doc) {
    if (!this.opts.guideLines || this.opts.lockGuides) return -1;
    const lim = ((this.touch ? 2.5 : 1) * GUIDE_HIT) / this.view.s;
    let best = -1;
    let bd = lim;
    this.guideLines.forEach((g, k) => {
      const dist = Math.abs(doc[g.axis] - g.v);
      if (dist <= bd) {
        bd = dist;
        best = k;
      }
    });
    return best;
  }

  /** ¿Sobre qué regla está el punto (px CSS del canvas)? 'top' | 'left' | 'corner' | null */
  _rulerAt(lx, ly) {
    const R = this.rulerSize();
    if (!R) return null;
    if (lx < R && ly < R) return 'corner';
    if (ly < R) return 'top';
    if (lx < R) return 'left';
    return null;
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
    const w = r.width - R;
    const h = r.height - R;
    const s = Math.max(0.05, Math.min((w - 2 * PAD) / b.w, (h - 2 * PAD) / b.h));
    this.view = { s, ox: R + (w - b.w * s) / 2 - b.x * s, oy: R + (h - b.h * s) / 2 - b.y * s, user: false };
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
    else if (sel.kind !== 'point') sel.anchors.forEach((_, k) => out.push(this._handle(sel, k, false)));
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
        const path = hitPath(item);
        if (!path) continue;
        const m = multiply(base, item.matrix);
        setMatrix(ctx, m);
        if ((item.kind === 'text' || (item.style.fill && isFillable(item))) && ctx.isPointInPath(path, px, py)) return item;
        const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
        ctx.lineWidth = Math.max(item.style.stroke ? item.style.strokeWidth : 0, ((this.touch ? 22 : 8) * this.dpr) / scale);
        if (ctx.isPointInStroke(path, px, py)) return item;
      }
    } finally {
      ctx.restore();
    }
    return null;
  }

  // ---- eventos -------------------------------------------------------------------

  _bindEvents() {
    const c = this.canvas;
    let down = null;
    let spaceDown = false;

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && document.activeElement === c) {
        spaceDown = true;
        e.preventDefault();
      }
      if (document.activeElement !== c) return;
      if (e.key === 'Escape') {
        if (this.tool === 'select') this.cb.select(null);
        this.cancelTool();
      }
      if (e.key === 'Enter' && MULTI[this.tool]) {
        e.preventDefault();
        this._finishMulti();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') spaceDown = false;
    });

    // Gestos táctiles: dos dedos = pellizco para zoom + arrastre para mover.
    const pointers = new Map();
    let pinch = null;
    let lastTap = null;
    const local = (e) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const startPinch = () => {
      const [a, b] = [...pointers.values()];
      // un segundo dedo termina el arrastre en curso (de un punto o de la forma entera)
      if (down && (down.mode === 'drag' || down.mode === 'move') && this.drag) {
        this.cb.dragEnd(this.drag);
        this.drag = null;
        this.mouseSnap = null;
      }
      down = null;
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view: { ...this.view } };
    };
    const movePinch = () => {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const v0 = pinch.view;
      const s = Math.min(40, Math.max(0.05, (v0.s * d) / pinch.d));
      const wx = (pinch.mid.x - v0.ox) / v0.s;
      const wy = (pinch.mid.y - v0.oy) / v0.s;
      this.view = { s, ox: mid.x - wx * s, oy: mid.y - wy * s, user: true };
      this.draw();
    };

    // líneas guía: arrastrar desde una regla crea una; arrastrar una la mueve
    const guideValue = (e, axis) => this.snap(this.toDoc(e), e, { guides: false })[axis];
    const startGuide = (e, index, axis) => {
      this.guideDrag = { index, axis, v: guideValue(e, axis), out: index < 0 };
      down = { mode: 'guide' };
      this.hoverGuide = -1;
      this._guideStatus();
      this.draw();
    };
    const fromRuler = (e) => {
      const p = local(e);
      const zone = this._rulerAt(p.x, p.y);
      if (!zone) return false;
      if (zone === 'corner' || !this.opts.guideLines) down = { mode: 'none' };
      else startGuide(e, -1, zone === 'top' ? 'y' : 'x');
      return true;
    };

    c.addEventListener('pointerdown', (e) => {
      c.focus();
      this.touch = e.pointerType === 'touch';
      const doc = this.toDoc(e);
      c.setPointerCapture(e.pointerId);
      if (e.pointerType === 'touch') {
        pointers.set(e.pointerId, local(e));
        if (pointers.size === 2) {
          startPinch();
          return;
        }
        if (pointers.size > 2 || pinch) return;
        if (fromRuler(e)) return;
        if (this.tool !== 'select') {
          // con el dedo, el punto se pone al levantarlo (así arrastrar mueve la vista)
          down = { mode: 'tool-tap', x: e.clientX, y: e.clientY, view: { ...this.view }, p: this.snap(doc, e), raw: doc };
          return;
        }
      }
      if (e.button === 1 || spaceDown) {
        down = { mode: 'pan', x: e.clientX, y: e.clientY, view: { ...this.view } };
        return;
      }
      if (e.button !== 0) return;
      if (fromRuler(e)) return;
      const ch = this.tool === 'select' ? this._consAt(local(e)) : null;
      if (ch) {
        e.preventDefault();
        down = { mode: 'none' };
        this.cb.consSelect?.(ch.cons);
        return;
      }
      const dh = this.tool === 'select' ? this._dimHit(local(e)) : null;
      if (dh) {
        // clic: elige la cota; en el número de la ya elegida (o doble clic), se edita.
        // Tras el pointerdown el lienzo recupera el foco: el campo se abre después
        e.preventDefault();
        const dm = this.dims[dh.k];
        down = { mode: 'none' };
        const again = dh.label && dm.cons && dm.cons === this.selectedDim;
        if (again || (dh.label && e.detail >= 2)) setTimeout(() => this.editDim(dh.k), 0);
        else {
          this.cb.dimSelect?.(dm);
          this.cb.status(dm.editable ? `Cota ${dm.text} (línea ${dm.line}): clic en el número para cambiarla` : dm.reason || `Cota ${dm.text}`);
        }
        return;
      }
      if (this.tool !== 'select') {
        this._toolClick(this.snap(doc, e), doc);
        return;
      }
      const h = this._handleAt(doc);
      if (h) {
        if (!h.editable) {
          this.cb.status(h.reason);
          down = { mode: 'none' };
          if (h.guide) this.cb.select(h.itemId);
          return;
        }
        const item = this.scene.byId.get(h.itemId);
        const same = (t) => t.itemId === h.itemId || Math.hypot(t.x - h.x, t.y - h.y) < 1e-6;
        this.drag = { itemId: h.itemId, anchorIndex: h.anchorIndex, inv: invert(item.matrix), targets: this.snapTargets.filter((t) => !same(t)) };
        down = { mode: 'drag' };
        if (h.guide) this.cb.select(h.itemId);
        this.cb.dragStart(h);
        return;
      }
      const gi = this._guideAt(doc);
      if (gi >= 0) {
        const can = this.cb.canEditGuide ? this.cb.canEditGuide(gi) : { ok: true };
        if (!can.ok) {
          this.cb.status(can.reason);
          down = { mode: 'none' };
          return;
        }
        startGuide(e, gi, this.guideLines[gi].axis);
        return;
      }
      // sobre una figura: arrastrarla la mueve entera (en pantallas táctiles,
      // solo si ya está seleccionada: si no, arrastrar mueve la vista)
      const under = this.cb.moveStart ? this.itemAt(doc) : null;
      const add = e.shiftKey || e.ctrlKey || e.metaKey;
      if (under && (!this.touch || this.isSelected(under.id))) {
        down = { mode: 'maybe-move', x: e.clientX, y: e.clientY, view: { ...this.view }, doc, itemId: under.id, add };
        return;
      }
      // Mayús + arrastrar en el fondo: marco de selección
      if (!under && e.shiftKey && this.cb.selectBox) {
        down = { mode: 'marquee', x: e.clientX, y: e.clientY, doc };
        this.marquee = { a: doc, b: doc };
        return;
      }
      down = { mode: 'maybe-pan', x: e.clientX, y: e.clientY, view: { ...this.view }, doc, add };
    });

    c.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' && pointers.has(e.pointerId)) {
        pointers.set(e.pointerId, local(e));
        if (pinch && pointers.size >= 2) {
          movePinch();
          return;
        }
        if (pinch) return;
      }
      const doc = this.toDoc(e);
      this.mouse = doc;
      if (down && down.mode === 'guide' && this.guideDrag) {
        const g = this.guideDrag;
        const p = local(e);
        const r = c.getBoundingClientRect();
        g.v = guideValue(e, g.axis);
        // soltarla sobre una regla (o fuera del visor) la quita
        g.out = !!this._rulerAt(p.x, p.y) || p.x < 0 || p.y < 0 || p.x > r.width || p.y > r.height;
        this._guideStatus();
        this.draw();
        return;
      }
      if (!down) {
        const p = local(e);
        const zone = this._rulerAt(p.x, p.y);
        if (zone) {
          c.style.cursor = zone === 'corner' || !this.opts.guideLines ? 'default' : zone === 'top' ? 'row-resize' : 'col-resize';
          if (this.mouseSnap || this.hoverId || this.hoverGuide >= 0) {
            this.mouseSnap = null;
            this.hoverId = null;
            this.hoverGuide = -1;
            this.cb.status(this.opts.guideLines && zone !== 'corner' ? 'Arrastra desde la regla para crear una línea guía' : '');
            this.draw();
          }
          this._inRuler = true;
          return;
        }
        if (this._inRuler) {
          this._inRuler = false;
          this.cb.status('');
          if (this.tool !== 'select') c.style.cursor = 'crosshair';
        }
      }
      if (down && (down.mode === 'maybe-move' || down.mode === 'move')) {
        if (down.mode === 'maybe-move') {
          const slop = e.pointerType === 'touch' ? 10 : 4;
          if (Math.hypot(e.clientX - down.x, e.clientY - down.y) <= slop) return;
          const res = this.cb.moveStart(down.itemId);
          if (!res.ok) {
            this.cb.status(res.reason);
            down.mode = 'none';
            return;
          }
          const ids = new Set(res.itemIds || [down.itemId]);
          const own = (t) => ids.has(t.itemId) || res.points.some((q) => Math.hypot(q.x - t.x, q.y - t.y) < 1e-6);
          this.drag = { itemId: down.itemId, move: true, ref: res.ref, start: down.doc, targets: this.snapTargets.filter((t) => !own(t)) };
          down.mode = 'move';
          // si era de la selección, se mueve toda; si no, pasa a ser la selección
          if (!this.isSelected(down.itemId)) this.cb.select(down.itemId);
          c.style.cursor = 'move';
        }
        // el punto de referencia de la figura (su primer punto) es el que atrae el imán
        const target = { x: this.drag.ref.x + doc.x - this.drag.start.x, y: this.drag.ref.y + doc.y - this.drag.start.y };
        const sn = this.snap(target, e);
        this.mouseSnap = sn;
        this.cb.move(this.drag.itemId, { x: sn.x - this.drag.ref.x, y: sn.y - this.drag.ref.y });
        return;
      }
      if (down && down.mode === 'marquee') {
        this.marquee = { a: down.doc, b: doc };
        this.draw();
        return;
      }
      this.mouseSnap = this.snap(doc, e);
      if (down && (down.mode === 'pan' || down.mode === 'maybe-pan' || down.mode === 'tool-tap')) {
        const dx = e.clientX - down.x;
        const dy = e.clientY - down.y;
        const slop = e.pointerType === 'touch' ? 10 : 4;
        if ((down.mode === 'maybe-pan' || down.mode === 'tool-tap') && Math.hypot(dx, dy) > slop) down.mode = 'pan';
        if (down.mode === 'pan') {
          this.view = { ...down.view, ox: down.view.ox + dx, oy: down.view.oy + dy, user: true };
          this.draw();
        }
        return;
      }
      if (down && down.mode === 'drag' && this.drag) {
        const item = this.scene.byId.get(this.drag.itemId);
        if (item) this.drag.inv = invert(item.matrix);
        const local = apply(this.drag.inv, this.snap(doc, e));
        this.cb.drag(this.drag, local);
        return;
      }
      if (down && down.mode === 'none') return; // conserva el aviso del clic
      if (this.tool === 'select') {
        const ch = this._consAt(local(e));
        if (ch) {
          c.style.cursor = 'pointer';
          if (this._hoverCons !== ch.cons) {
            this._hoverCons = ch.cons;
            this.draw();
          }
          this.cb.status(`${ch.mark.label}${ch.mark.line ? ` (línea ${ch.mark.line})` : ''}: clic para elegirla y ver a qué se aplica`);
          return;
        }
        if (this._hoverCons) {
          this._hoverCons = null;
          this.draw();
        }
        const dh = this._dimHit(local(e));
        if (dh) {
          const dm = this.dims[dh.k];
          const sel = dm.cons && dm.cons === this.selectedDim;
          c.style.cursor = dh.label && sel && dm.editable ? 'text' : 'pointer';
          if (this.hoverId !== undefined) {
            this.hoverId = undefined; // al salir de la cota se vuelve a calcular el aviso
            this.hoverHandle = null;
            this.draw();
          }
          this.cb.status(!dm.editable ? dm.reason : sel ? `Cota ${dm.text} (línea ${dm.line}): clic en el número para cambiarla` : `Cota ${dm.text} (línea ${dm.line}): clic para elegirla, doble clic en el número para cambiarla`);
          return;
        }
        const h = this._handleAt(doc);
        const gi = h ? -1 : this._guideAt(doc);
        const hoverId = h || gi >= 0 ? null : this.itemAt(doc)?.id ?? null;
        c.style.cursor = h
          ? h.editable
            ? 'grab'
            : 'not-allowed'
          : gi >= 0
            ? this.guideLines[gi].axis === 'x'
              ? 'col-resize'
              : 'row-resize'
            : hoverId
              ? this.cb.moveStart
                ? 'move'
                : 'pointer'
              : 'default';
        if (
          hoverId !== this.hoverId ||
          gi !== this.hoverGuide ||
          h?.itemId !== this.hoverHandle?.itemId ||
          h?.anchorIndex !== this.hoverHandle?.anchorIndex
        ) {
          this.hoverId = hoverId;
          this.hoverHandle = h;
          this.hoverGuide = gi;
          this.cb.status(
            h
              ? h.editable
                ? h.role === 'value'
                  ? `Arrastra para cambiar ${h.label} en el código`
                  : `Arrastra para cambiar las coordenadas en el código${this._dofText(h)}`
                : h.reason
              : gi >= 0
                ? this._guideHover(gi)
                : '',
          );
          this.draw();
        }
      } else {
        if (this.tool === 'constrain' && this.cb.pickPreview) this.hoverPick = this.cb.pickPreview(doc);
        this.draw(); // cursor de la herramienta
      }
    });

    const end = (e) => {
      if (e.pointerType === 'touch') {
        pointers.delete(e.pointerId);
        if (pinch) {
          if (pointers.size < 2) pinch = null;
          down = null;
          return;
        }
        if (!this.touch) return;
      }
      if (!down) return;
      if (down.mode === 'guide') {
        this._endGuide(e.type === 'pointerup');
        down = null;
        return;
      }
      if (down.mode === 'tool-tap' && e.type === 'pointerup') {
        // doble toque: termina varias líneas / polígono
        const now = performance.now();
        const dbl = lastTap && now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
        lastTap = dbl ? null : { t: now, x: e.clientX, y: e.clientY };
        if (dbl && MULTI[this.tool] && this.toolPts.length) this._finishMulti();
        else this._toolClick(down.p, down.raw);
        this.mouseSnap = null;
      }
      if (down.mode === 'maybe-pan') {
        const item = this.itemAt(down.doc);
        if (!(down.add && !item)) this.cb.select(item ? item.id : null, { add: down.add });
      }
      if (down.mode === 'maybe-move') this.cb.select(down.itemId, { add: down.add });
      if (down.mode === 'marquee') {
        const m = this.marquee;
        this.marquee = null;
        this.draw();
        if (m && Math.hypot(m.a.x - m.b.x, m.a.y - m.b.y) * this.view.s > 3) {
          this.cb.selectBox({ x: Math.min(m.a.x, m.b.x), y: Math.min(m.a.y, m.b.y), w: Math.abs(m.a.x - m.b.x), h: Math.abs(m.a.y - m.b.y) });
        }
      }
      if (down.mode === 'move' && this.drag) {
        this.cb.dragEnd(this.drag);
        this.drag = null;
        this.mouseSnap = null;
        c.style.cursor = 'move';
      }
      if (down.mode === 'drag' && this.drag) {
        this.cb.dragEnd(this.drag);
        this.drag = null;
      }
      down = null;
      try {
        c.releasePointerCapture(e.pointerId);
      } catch {}
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);

    c.addEventListener('dblclick', (e) => {
      if (MULTI[this.tool] && !this.touch) this._finishMulti();
      else if (this.tool === 'select') {
        const gi = this._guideAt(this.toDoc(e));
        if (gi >= 0) this.editGuide(gi);
      }
    });

    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = c.getBoundingClientRect();
        const mx = e.clientX - r.left;
        const my = e.clientY - r.top;
        const k = Math.exp(-e.deltaY * 0.0015);
        const s = Math.min(40, Math.max(0.05, this.view.s * k));
        const f = s / this.view.s;
        this.view = { s, ox: mx - (mx - this.view.ox) * f, oy: my - (my - this.view.oy) * f, user: true };
        this.draw();
      },
      { passive: false },
    );

    c.addEventListener('pointerleave', () => {
      this.mouse = null;
      this.mouseSnap = null;
      this._inRuler = false;
      if (this.hoverGuide >= 0) {
        this.hoverGuide = -1;
        this.draw();
      }
      if (this.tool !== 'select') this.draw();
      if (this.hoverId) {
        this.hoverId = null;
        this.draw();
      }
    });
  }

  _guideHover(k) {
    const can = this.cb.canEditGuide ? this.cb.canEditGuide(k) : { ok: true };
    const g = this.guideLines[k];
    const name = `${g.axis === 'x' ? 'guideX' : 'guideY'}(${fmt(g.v)})`;
    return can.ok ? `${name} · arrástrala para moverla, a la regla para quitarla · doble clic para escribir su posición` : `${name} · ${can.reason}`;
  }

  _guideStatus() {
    const g = this.guideDrag;
    if (!g) return;
    const what = g.axis === 'x' ? 'vertical' : 'horizontal';
    this.cb.status(
      g.out
        ? g.index < 0
          ? `Arrastra fuera de la regla para crear una línea guía ${what}`
          : 'Suelta aquí para quitar la línea guía'
        : `Línea guía ${what}: ${g.axis} = ${fmt(g.v)}`,
    );
  }

  _endGuide(commit) {
    const g = this.guideDrag;
    this.guideDrag = null;
    if (!g) return;
    const fn = g.axis === 'x' ? 'guideX' : 'guideY';
    if (!commit || (g.out && g.index < 0)) {
      this.cb.status('');
    } else if (g.out) {
      this._guideEdit('guideRemove', [g.index], () => this.guideLines.splice(g.index, 1), `Línea guía quitada del código · Ctrl+Z para deshacer`);
    } else if (g.index < 0) {
      this._guideEdit(
        'guideAdd',
        [g.axis, g.v],
        () => this.guideLines.push({ axis: g.axis, v: g.v }),
        `Añadido ${fn}(${fmt(g.v)}) al código · arrástrala a la regla para quitarla`,
      );
    } else if (g.v !== this.guideLines[g.index]?.v) {
      this._guideEdit('guideMove', [g.index, g.v], () => (this.guideLines[g.index] = { axis: g.axis, v: g.v }), `${fn}(${fmt(g.v)})`);
    } else this.cb.status('');
    this.draw();
  }

  /** Campo para escribir la posición exacta de una línea guía. */
  editGuide(index) {
    const g = this.guideLines[index];
    if (!g) return;
    const can = this.cb.canEditGuide ? this.cb.canEditGuide(index) : { ok: true };
    if (!can.ok) {
      this.cb.status(can.reason);
      return;
    }
    this._guideInput?.remove();
    const input = document.createElement('input');
    input.type = 'number';
    input.step = 'any';
    input.className = 'guide-input';
    input.value = fmt(g.v);
    input.setAttribute('aria-label', `Posición de la línea guía (${g.axis})`);
    const R = this.rulerSize();
    const pos = g.axis === 'x' ? this.view.ox + g.v * this.view.s : this.view.oy + g.v * this.view.s;
    if (g.axis === 'x') {
      input.style.left = `${Math.max(R, pos + 6)}px`;
      input.style.top = `${R + 6}px`;
    } else {
      input.style.left = `${R + 6}px`;
      input.style.top = `${Math.max(R, pos + 6)}px`;
    }
    this.container.appendChild(input);
    this._guideInput = input;
    let done = false;
    const close = (commit) => {
      if (done) return;
      done = true;
      const v = Number(input.value);
      if (commit && input.value.trim() !== '' && Number.isFinite(v) && v !== g.v && this.guideLines[index] === g) {
        this._guideEdit('guideMove', [index, v], () => (g.v = v), `${g.axis === 'x' ? 'guideX' : 'guideY'}(${fmt(v)})`);
      }
      input.remove();
      this._guideInput = null;
      this.canvas.focus();
      this.draw();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') close(true);
      if (e.key === 'Escape') close(false);
    });
    input.addEventListener('blur', () => close(true));
    input.focus();
    input.select();
  }

  /** Quita del código todas las líneas guía que se puedan. */
  clearGuideLines() {
    if (!this.guideLines.length) return { ok: false, reason: 'No hay líneas guía' };
    const r = this.cb.guideClear ? this.cb.guideClear() : { ok: false, reason: '' };
    this.cb.status(r.reason || '');
    return r;
  }

  /** Cotas de las restricciones: [{ kind, …, text, editable, reason }] (coordenadas del documento). */
  setDims(list) {
    this.dims = Array.isArray(list) ? list : [];
    if (this._dimInput && !this.dims[this._dimInput.k]) this._dimInput.close(false);
    this.draw();
  }

  /** Grados de libertad que el motor deja a cada punto libre: Map(acción point -> 0 | 1 | 2). */
  setPointDof(map) {
    this.pointDof = map || new Map();
    this.draw();
  }

  /** Marcas de las restricciones y lo que relaciona cada una: { marks, refs } (ver constraintMarks). */
  setConstraints({ marks = [], refs = new Map() } = {}) {
    this.consMarks = marks;
    this.consRefs = refs;
    this.draw();
  }

  setSelectedDim(key) {
    if (this.selectedDim === key) return;
    this.selectedDim = key;
    this.draw();
  }

  /** Marca de restricción en (x, y) (px CSS del visor): { cons, mark } o null. */
  _consAt(q) {
    if (!this.opts.dims) return null;
    const pad = this.touch ? 6 : 2;
    // la última pintada queda encima
    for (let i = this._consHits.length - 1; i >= 0; i--) {
      const r = this._consHits[i];
      if (q.x >= r.x - pad && q.x <= r.x + r.w + pad && q.y >= r.y - pad && q.y <= r.y + r.h + pad) return r;
    }
    return null;
  }

  /** Imagen de un icono en unos colores (se carga una vez; al cargar, se repinta). */
  _iconImage(name, color, accent, bg) {
    const key = `${name}|${color}|${accent}|${bg}`;
    let img = this._iconImgs.get(key);
    if (!img) {
      img = new Image();
      img.onload = () => this.draw();
      img.src = iconDataUrl(name, { color, accent, bg });
      this._iconImgs.set(key, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  /**
   * Restricciones sin cota: una marca con su icono junto a lo que relacionan.
   * La elegida (o la señalada con el ratón) resalta además sus lados, puntos y
   * circunferencias, para ver contra qué se aplica.
   */
  _drawConstraints() {
    const { ctx } = this;
    const T = this.theme;
    const ui = T.ui || 1;
    const { s, ox, oy } = this.view;
    const S = (p) => ({ x: ox + p.x * s, y: oy + p.y * s });
    this._consHits = [];
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.setLineDash([]);
    const refs = (key, alpha) => {
      const g = key && this.consRefs.get(key);
      if (!g) return;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = T.accent;
      ctx.fillStyle = T.accent;
      ctx.lineWidth = 3 * T.line;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const sg of g.segs) {
        const a = S(sg.a);
        const b = S(sg.b);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      for (const c of g.circles) {
        const q = S(c.c);
        ctx.moveTo(q.x + Math.abs(c.r) * s, q.y);
        ctx.arc(q.x, q.y, Math.abs(c.r) * s, 0, Math.PI * 2);
      }
      ctx.stroke();
      for (const p of g.pts) {
        const q = S(p);
        ctx.beginPath();
        ctx.arc(q.x, q.y, 5 * ui, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    refs(this.selectedDim, 1);
    if (this._hoverCons !== this.selectedDim) refs(this._hoverCons, 0.55);

    const size = 18 * ui;
    const gap = 10 * ui;
    // no pisan otras marcas ni el número de las cotas (se pintan antes)
    const placed = this._dimHits.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h }));
    const clash = (r) => placed.some((q) => r.x < q.x + q.w + 2 && q.x < r.x + r.w + 2 && r.y < q.y + q.h + 2 && q.y < r.y + r.h + 2);
    for (const m of this.consMarks) {
      const p = S(m.at);
      let r;
      // separada del dibujo; si pisa otra marca, un poco más allá
      for (let k = 0; k < 8; k++) {
        const dist = gap + size / 2 + k * (size + 3);
        r = { x: p.x + m.n.x * dist - size / 2, y: p.y + m.n.y * dist - size / 2, w: size, h: size };
        if (!clash(r)) break;
      }
      placed.push(r);
      const on = m.cons === this.selectedDim || m.cons === this._hoverCons;
      const col = m.bad ? T.overflow : on ? T.accent : T.dim || T.accent;
      ctx.fillStyle = on ? col : T.labelHalo;
      ctx.strokeStyle = col;
      ctx.lineWidth = T.line;
      ctx.beginPath();
      ctx.roundRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 4 * ui);
      ctx.fill();
      ctx.stroke();
      const fg = on ? T.handleFill : col;
      const img = this._iconImage(m.icon, fg, fg, on ? col : T.labelHalo);
      if (img) ctx.drawImage(img, r.x + 2 * ui, r.y + 2 * ui, r.w - 4 * ui, r.h - 4 * ui);
      this._consHits.push({ ...r, cons: m.cons, mark: m });
    }
    ctx.restore();
  }

  /**
   * Cota en (x, y) (px CSS del visor): { k, label } (label: sobre su número) o
   * null. También vale pinchar su línea, sus flechas o su arco, pero no las
   * líneas de referencia ni lo que está junto a los puntos medidos.
   */
  _dimHit(q) {
    if (!this.opts.dims) return null;
    const pad = this.touch ? 8 : 3;
    const h = this._dimHits.find((r) => q.x >= r.x - pad && q.x <= r.x + r.w + pad && q.y >= r.y - pad && q.y <= r.y + r.h + pad);
    if (h) return { k: h.k, label: true };
    const tol = this.touch ? 10 : 5;
    // junto a un punto medido manda el punto (para moverlo o elegir su figura)
    const near = this.touch ? 16 : 8;
    if (this._dimLines.some((g) => (g.ends || []).some((p) => Math.hypot(q.x - p.x, q.y - p.y) <= near))) return null;
    for (const g of this._dimLines) {
      for (const [a, b] of g.segs) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(q.x - (a.x + t * dx), q.y - (a.y + t * dy)) <= tol) return { k: g.k, label: false };
      }
      if (g.arc) {
        const { c, r, a0, a1 } = g.arc;
        if (Math.abs(Math.hypot(q.x - c.x, q.y - c.y) - r) > tol) continue;
        // ¿el ángulo del punto cae dentro del arco?
        const ang = Math.atan2(q.y - c.y, q.x - c.x);
        const span = a1 - a0 || 1e-9;
        let rel = (ang - a0) / span;
        for (const k of [-2, -1, 1, 2]) {
          const alt = (ang + k * 2 * Math.PI - a0) / span;
          if (Math.abs(alt - 0.5) < Math.abs(rel - 0.5)) rel = alt;
        }
        if (rel >= -0.05 && rel <= 1.05) return { k: g.k, label: false };
      }
    }
    return null;
  }

  _drawDims() {
    const { ctx } = this;
    const d = this.dpr;
    const T = this.theme;
    const { s, ox, oy } = this.view;
    const S = (p) => ({ x: ox + p.x * s, y: oy + p.y * s });
    const ui = T.ui || 1;
    const color = T.dim || '#2fb8ff';
    this._dimHits = [];
    this._dimLines = [];
    ctx.save();
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.lineWidth = 1 * T.line;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.setLineDash([]);
    ctx.font = `${12 * ui}px system-ui, sans-serif`;
    const arrow = (tip, ang) => {
      const L = 7 * ui;
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(tip.x - L * Math.cos(ang - 0.35), tip.y - L * Math.sin(ang - 0.35));
      ctx.lineTo(tip.x - L * Math.cos(ang + 0.35), tip.y - L * Math.sin(ang + 0.35));
      ctx.closePath();
      ctx.fill();
    };
    const label = (k, dm, at) => {
      const w = ctx.measureText(dm.text).width + 8 * ui;
      const h = 16 * ui;
      const r = { k, x: at.x - w / 2, y: at.y - h / 2, w, h };
      ctx.fillStyle = T.labelHalo;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      const col = ctx.strokeStyle;
      ctx.fillStyle = dm.editable || dm.bad ? col : T.disabled;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(dm.text, at.x, at.y + 0.5);
      ctx.fillStyle = col;
      this._dimHits.push(r);
    };
    // rectángulos de las etiquetas ya puestas: una cota que pisaría otra se aleja
    const placed = [];
    const boxAt = (dm, at) => {
      const w = ctx.measureText(dm.text).width + 8 * ui;
      const h = 16 * ui;
      return { x: at.x - w / 2, y: at.y - h / 2, w, h };
    };
    const clash = (r) => placed.some((q) => r.x < q.x + q.w + 2 && q.x < r.x + r.w + 2 && r.y < q.y + q.h + 2 && q.y < r.y + r.h + 2);
    const dashed = (segs) => {
      if (!segs || !segs.length) return;
      ctx.globalAlpha = 0.7;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      for (const x of segs) {
        const p = S(x.a);
        const q = S(x.b);
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    };
    this.dims.forEach((dm, k) => {
      if (this._dimInput && this._dimInput.k === k) return;
      // en conflicto: rojo; elegida: color de selección y más gruesa
      const col = dm.bad ? T.overflow : dm.cons && dm.cons === this.selectedDim ? T.accent : color;
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = (dm.cons && dm.cons === this.selectedDim ? 2 : 1) * T.line;
      // las de referencia (solo miden), más tenues
      ctx.globalAlpha = dm.driven && dm.cons !== this.selectedDim ? 0.6 : 1;
      if (dm.kind === 'linear') {
        const A = S(dm.a);
        const B = S(dm.b);
        const len = Math.hypot(B.x - A.x, B.y - A.y);
        if (len < 2) return;
        const ux = (B.x - A.x) / len;
        const uy = (B.y - A.y) / len;
        const ang = Math.atan2(uy, ux);
        const L = 7 * ui;
        const tw = ctx.measureText(dm.text).width + 8 * ui;
        const short = len < tw + 2 * L + 6 * ui; // no cabe el número entre las flechas
        // cota desplazada a un lado (por fuera de la figura), con líneas de referencia;
        // si su etiqueta pisa otra, un escalón más lejos
        const side = dm.side ?? 1;
        let off = 0;
        let at = null;
        let A2 = A;
        let B2 = B;
        for (let step = 0; step < 5; step++) {
          off = side ? side * (18 + step * 18) * ui : step * 18 * ui;
          A2 = { x: A.x + uy * off, y: A.y - ux * off };
          B2 = { x: B.x + uy * off, y: B.y - ux * off };
          at = short ? { x: B2.x + ux * (tw / 2 + L + 6 * ui), y: B2.y + uy * (tw / 2 + L + 6 * ui) } : { x: (A2.x + B2.x) / 2, y: (A2.y + B2.y) / 2 };
          if (!clash(boxAt(dm, at))) break;
        }
        dashed(dm.ext);
        if (off) {
          const sg = Math.sign(off);
          ctx.globalAlpha = 0.7;
          ctx.beginPath();
          ctx.moveTo(A.x + uy * 3 * sg, A.y - ux * 3 * sg);
          ctx.lineTo(A2.x + uy * 4 * sg, A2.y - ux * 4 * sg);
          ctx.moveTo(B.x + uy * 3 * sg, B.y - ux * 3 * sg);
          ctx.lineTo(B2.x + uy * 4 * sg, B2.y - ux * 4 * sg);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        // solo la línea de cota (con sus flechas) elige la cota, no las de referencia
        const ext = short ? L + 8 * ui : 0;
        this._dimLines.push({ k, segs: [[{ x: A2.x - ux * ext, y: A2.y - uy * ext }, { x: B2.x + ux * ext, y: B2.y + uy * ext }]], ends: [A, B] });
        if (short) {
          // flechas por fuera, apuntando hacia dentro
          ctx.moveTo(A2.x - ux * (L + 8 * ui), A2.y - uy * (L + 8 * ui));
          ctx.lineTo(B2.x + ux * (L + 8 * ui), B2.y + uy * (L + 8 * ui));
          ctx.stroke();
          arrow(B2, ang + Math.PI);
          arrow(A2, ang);
        } else {
          ctx.moveTo(A2.x, A2.y);
          ctx.lineTo(B2.x, B2.y);
          ctx.stroke();
          arrow(B2, ang);
          arrow(A2, ang + Math.PI);
        }
        label(k, dm, at);
        placed.push(boxAt(dm, at));
      } else if (dm.kind === 'angle') {
        const C = S(dm.c);
        let r = Math.max(22 * ui, Math.min(48 * ui, dm.len * s * 0.6));
        const ccw = dm.a1 < dm.a0;
        const mid = (dm.a0 + dm.a1) / 2;
        // la etiqueta, en la bisectriz; si cae sobre otra, el arco se abre más
        let at = null;
        for (let step = 0; step < 5; step++) {
          const lr = r + 14 * ui;
          at = { x: C.x + lr * Math.cos(mid), y: C.y + lr * Math.sin(mid) };
          if (!clash(boxAt(dm, at))) break;
          r += 16 * ui;
        }
        dashed(dm.ext);
        this._dimLines.push({ k, segs: [], arc: { c: C, r, a0: dm.a0, a1: dm.a1 }, ends: [C] });
        ctx.beginPath();
        ctx.arc(C.x, C.y, r, dm.a0, dm.a1, ccw);
        ctx.stroke();
        // flechas en los dos extremos del arco, como en un plano
        const tip1 = { x: C.x + r * Math.cos(dm.a1), y: C.y + r * Math.sin(dm.a1) };
        const tip0 = { x: C.x + r * Math.cos(dm.a0), y: C.y + r * Math.sin(dm.a0) };
        if (Math.abs(dm.a1 - dm.a0) * r > 22 * ui) {
          arrow(tip1, dm.a1 + (ccw ? -Math.PI / 2 : Math.PI / 2));
          arrow(tip0, dm.a0 + (ccw ? Math.PI / 2 : -Math.PI / 2));
        }
        label(k, dm, at);
        placed.push(boxAt(dm, at));
      }
      ctx.globalAlpha = 1;
    });
    ctx.restore();
  }

  /** Campo para escribir el valor de una cota (se escribe en el código). */
  editDim(k) {
    const dm = this.dims[k];
    const hit = this._dimHits.find((r) => r.k === k);
    if (!dm || !hit) return;
    this.cb.dimSelect?.(dm);
    if (!dm.editable) {
      this.cb.status(dm.reason || 'Esta cota no se puede cambiar desde el visor');
      return;
    }
    this._dimInput?.close(false);
    const input = document.createElement('input');
    input.type = 'number';
    input.step = 'any';
    if (dm.min != null) input.min = String(dm.min);
    input.className = 'guide-input dim-input';
    input.value = fmt(dm.value);
    input.setAttribute('aria-label', dm.kind === 'angle' ? 'Ángulo (grados)' : 'Distancia');
    input.style.left = `${Math.max(0, hit.x + hit.w / 2 - 45)}px`;
    input.style.top = `${Math.max(0, hit.y + hit.h / 2 - 14)}px`;
    this.container.appendChild(input);
    let done = false;
    const close = (commit) => {
      if (done) return;
      done = true;
      const v = Number(input.value);
      this._dimInput = null;
      input.remove();
      if (commit && input.value.trim() !== '' && Number.isFinite(v) && v !== dm.value) {
        const r = this.cb.dimEdit ? this.cb.dimEdit(k, v) : { ok: false, reason: '' };
        this.cb.status(r.ok ? `Cota cambiada en el código (línea ${dm.line}) · Ctrl+Z para deshacer` : r.reason);
      }
      this.canvas.focus();
      this.draw();
    };
    this._dimInput = { k, close };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') close(true);
      if (e.key === 'Escape') close(false);
    });
    input.addEventListener('blur', () => close(true));
    this.draw();
    input.focus();
    input.select();
  }

  _drawGuideLines(base) {
    if (!this.opts.guideLines) return;
    const { ctx, canvas } = this;
    const d = this.dpr;
    const T = this.theme;
    const list = this.guideLines.map((g, k) => ({ ...g, k }));
    const g = this.guideDrag;
    if (g) {
      if (g.index >= 0) list[g.index] = null;
      if (!g.out) list.push({ axis: g.axis, v: g.v, k: -2 });
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const gl of list) {
      if (!gl) continue;
      const active = gl.k === -2 || gl.k === this.hoverGuide;
      ctx.strokeStyle = T.guideLine;
      ctx.globalAlpha = active ? 1 : 0.8;
      ctx.lineWidth = (active ? 2 : 1) * T.line * d;
      ctx.beginPath();
      if (gl.axis === 'x') {
        const px = Math.round(gl.v * base[0] + base[4]) + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, canvas.height);
      } else {
        const py = Math.round(gl.v * base[3] + base[5]) + 0.5;
        ctx.moveTo(0, py);
        ctx.lineTo(canvas.width, py);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // etiqueta de la guía que se arrastra
    if (g && !g.out) {
      const R = this.rulerSize() * d;
      const text = `${g.axis} = ${fmt(g.v)}`;
      ctx.font = `${11 * d * T.ui}px system-ui, sans-serif`;
      const w = ctx.measureText(text).width + 8 * d;
      const h = 16 * d * T.ui;
      const px = g.axis === 'x' ? g.v * base[0] + base[4] + 6 * d : R + 6 * d;
      const py = g.axis === 'y' ? g.v * base[3] + base[5] + 6 * d : R + 6 * d;
      ctx.fillStyle = T.guideLine;
      ctx.fillRect(px, py, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px + 4 * d, py + h / 2);
      ctx.textBaseline = 'alphabetic';
    }
  }

  /** Reglas superior e izquierda, en unidades del documento. */
  _rulers(base) {
    const R = this.rulerSize();
    if (!R) return;
    const { ctx, canvas } = this;
    const d = this.dpr;
    const T = this.theme;
    const Rd = R * d;
    const s = base[0];
    const W = canvas.width;
    const H = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = T.ruler;
    ctx.fillRect(0, 0, W, Rd);
    ctx.fillRect(0, 0, Rd, H);

    // tramo que ocupa el documento
    const B = this.scene.bounds;
    ctx.fillStyle = T.gridMinor;
    ctx.fillRect(Math.max(Rd, B.x * s + base[4]), 0, B.w * s, Rd);
    ctx.fillRect(0, Math.max(Rd, B.y * s + base[5]), Rd, B.h * s);

    // marcas: etiquetas cada ≥ 56 px, subdivisiones de ≥ 5 px
    const major = niceStep((56 * d * T.ui) / s);
    const lead = Math.round(major / Math.pow(10, Math.floor(Math.log10(major))));
    let minor = major / (lead === 2 ? 4 : 10);
    if (minor * s < 5 * d) minor = major / (lead === 2 ? 2 : 5);
    if (minor * s < 5 * d) minor = major / (lead === 5 ? 5 : 2);
    if (minor * s < 5 * d) minor = major;
    const half = major / 2;
    const near = (v, m) => Math.abs(v / m - Math.round(v / m)) < 1e-6;
    ctx.strokeStyle = T.rulerFg;
    ctx.fillStyle = T.rulerFg;
    ctx.lineWidth = d;
    ctx.font = `${9.5 * d * T.ui}px system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    const ticks = (off, len) => {
      const out = [];
      const v0 = Math.floor((Rd - off) / s / minor) * minor;
      const v1 = (len - off) / s;
      for (let k = 0, v = v0; v <= v1 && k < 2000; k++, v = v0 + k * minor) {
        const pos = Math.round(v * s + off) + 0.5;
        if (pos < Rd) continue;
        out.push({ v, pos, kind: near(v, major) ? 'major' : near(v, half) ? 'half' : 'minor' });
      }
      return out;
    };
    const tl = { major: 1, half: 0.45, minor: 0.25 };
    ctx.beginPath();
    for (const t of ticks(base[4], W)) {
      ctx.moveTo(t.pos, Rd);
      ctx.lineTo(t.pos, Rd - Rd * tl[t.kind]);
    }
    for (const t of ticks(base[5], H)) {
      ctx.moveTo(Rd, t.pos);
      ctx.lineTo(Rd - Rd * tl[t.kind], t.pos);
    }
    ctx.stroke();
    for (const t of ticks(base[4], W)) if (t.kind === 'major') ctx.fillText(fmt(t.v), t.pos + 3 * d, 2 * d);
    for (const t of ticks(base[5], H)) {
      if (t.kind !== 'major') continue;
      ctx.save();
      ctx.translate(2 * d, t.pos - 3 * d);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(fmt(t.v), 0, 0);
      ctx.restore();
    }
    ctx.textBaseline = 'alphabetic';

    // posiciones de las líneas guía
    if (this.opts.guideLines) {
      ctx.fillStyle = T.guideLine;
      const g = this.guideDrag;
      const marks = this.guideLines.filter((_, k) => !g || k !== g.index);
      if (g && !g.out) marks.push(g);
      for (const gl of marks) {
        const pos = gl.axis === 'x' ? gl.v * s + base[4] : gl.v * s + base[5];
        if (pos < Rd) continue;
        ctx.beginPath();
        if (gl.axis === 'x') {
          ctx.moveTo(pos - 4 * d, Rd);
          ctx.lineTo(pos + 4 * d, Rd);
          ctx.lineTo(pos, Rd - 6 * d);
        } else {
          ctx.moveTo(Rd, pos - 4 * d);
          ctx.lineTo(Rd, pos + 4 * d);
          ctx.lineTo(Rd - 6 * d, pos);
        }
        ctx.fill();
      }
    }

    // posición del puntero
    if (this.mouse && !this._inRuler) {
      ctx.strokeStyle = T.accent;
      ctx.lineWidth = d;
      const mx = Math.round(this.mouse.x * s + base[4]) + 0.5;
      const my = Math.round(this.mouse.y * s + base[5]) + 0.5;
      ctx.beginPath();
      if (mx >= Rd) {
        ctx.moveTo(mx, 0);
        ctx.lineTo(mx, Rd);
      }
      if (my >= Rd) {
        ctx.moveTo(0, my);
        ctx.lineTo(Rd, my);
      }
      ctx.stroke();
    }

    // bordes y esquina
    ctx.fillStyle = T.ruler;
    ctx.fillRect(0, 0, Rd, Rd);
    ctx.strokeStyle = T.rulerLine;
    ctx.lineWidth = d;
    ctx.beginPath();
    ctx.moveTo(Rd - 0.5, 0);
    ctx.lineTo(Rd - 0.5, H);
    ctx.moveTo(0, Rd - 0.5);
    ctx.lineTo(W, Rd - 0.5);
    ctx.stroke();
  }

  _toolClick(p, raw = p) {
    if (this.tool === 'constrain') {
      this.cb.pick?.(raw);
      return;
    }
    if (this.tool === 'point') {
      this.cb.tool('point', [p]);
    } else if (this.tool === 'line') {
      this.toolPts.push(p);
      if (this.toolPts.length === 2) {
        this.cb.tool('line', this.toolPts);
        this.toolPts = [];
      }
    } else if (this.toolClicks) {
      this.toolPts.push(p);
      if (this.toolPts.length >= this.toolClicks) {
        const pts = this.toolPts;
        this.toolPts = [];
        this.cb.tool(this.tool, pts);
      }
    } else if (MULTI[this.tool]) {
      const first = this.toolPts[0];
      if (this.tool === 'polygon' && first && this.toolPts.length >= 3 && Math.hypot(first.x - p.x, first.y - p.y) * this.view.s < HIT_R * (this.touch ? 2.2 : 1)) {
        this._finishMulti();
        return;
      }
      const last = this.toolPts[this.toolPts.length - 1];
      if (!last || last.x !== p.x || last.y !== p.y) this.toolPts.push(p);
    }
    this._toolChanged();
  }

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

    const p0 = apply(base, { x: B.x, y: B.y });
    ctx.save();
    ctx.globalAlpha = this.stale ? 0.45 : 1;
    if (this.scene.autoSize) {
      // Sin size(): el dibujo ocupa todo el visor; el PNG usa el contenido + margen
      const inv = invert(base);
      const a = apply(inv, { x: 0, y: 0 });
      const z = apply(inv, { x: canvas.width, y: canvas.height });
      renderScene(ctx, this.scene, { base, area: { x: a.x, y: a.y, w: z.x - a.x, h: z.y - a.y } });
    } else {
      // Con size(): una hoja con borde; lo de fuera se recorta, como en el PNG
      docRect();
      ctx.clip();
      renderScene(ctx, this.scene, { base });
    }
    ctx.restore();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineWidth = T.line * d;
    if (this.scene.autoSize) {
      // zona que se exportará, discreta
      ctx.strokeStyle = 'rgba(120,130,150,0.5)';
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
      if (item.kind !== 'guide') continue;
      const isSel = item === selItem;
      if (!this.opts.showHidden && !this.opts.showConstruction && !isSel && !this.highlight.has(item.id)) continue;
      const color = isSel ? T.accent : this.highlight.has(item.id) ? T.highlight : T.accent;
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
    if (this.mouseSnap?.snap && (this.drag || (this.tool !== 'select' && this.tool !== 'constrain'))) this._snapMark(this.mouseSnap.snap, base);
    else if (this.tool !== 'select' && this.tool !== 'constrain' && this.mouseSnap) {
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
    if (!o) return;
    for (const s of o.picks || []) shape(s, T.accent, 4 * T.line);
  }

  _grid(base) {
    const { ctx, canvas } = this;
    const d = this.dpr;
    const s = base[0]; // píxeles de canvas por unidad
    let step = this.opts.gridSize;
    while (step * s < 8 * d) step *= 5; // no más denso que 8 px
    const major = step * 5;
    const x0 = Math.floor(-base[4] / s / step) * step;
    const y0 = Math.floor(-base[5] / s / step) * step;
    const x1 = (canvas.width - base[4]) / s;
    const y1 = (canvas.height - base[5]) / s;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineWidth = 1;
    for (const pass of ['minor', 'major']) {
      ctx.beginPath();
      for (let x = x0; x <= x1; x += step) {
        const isMajor = Math.abs(x / major - Math.round(x / major)) < 1e-9;
        if ((pass === 'major') !== isMajor) continue;
        const px = Math.round(x * s + base[4]) + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, canvas.height);
      }
      for (let y = y0; y <= y1; y += step) {
        const isMajor = Math.abs(y / major - Math.round(y / major)) < 1e-9;
        if ((pass === 'major') !== isMajor) continue;
        const py = Math.round(y * s + base[5]) + 0.5;
        ctx.moveTo(0, py);
        ctx.lineTo(canvas.width, py);
      }
      ctx.strokeStyle = pass === 'major' ? this.theme.gridMajor : this.theme.gridMinor;
      ctx.stroke();
    }
    // ejes del documento
    ctx.strokeStyle = this.theme.gridAxis;
    ctx.beginPath();
    ctx.moveTo(Math.round(base[4]) + 0.5, 0);
    ctx.lineTo(Math.round(base[4]) + 0.5, canvas.height);
    ctx.moveTo(0, Math.round(base[5]) + 0.5);
    ctx.lineTo(canvas.width, Math.round(base[5]) + 0.5);
    ctx.stroke();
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
    ctx.strokeStyle = '#ffffff';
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

  /** Guía en píxeles del canvas: segmento, recta (de lado a lado) o circunferencia. */
  _guideGeometry(item, base) {
    const m = multiply(base, item.matrix);
    if (item.shape === 'circle') {
      const c = apply(m, item.c);
      const sx = Math.hypot(m[0], m[1]);
      const sy = Math.hypot(m[2], m[3]);
      return { circle: true, c, rx: item.r * sx, ry: item.r * sy, m };
    }
    const a = apply(m, item.a);
    const b = apply(m, item.b);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    if (item.shape === 'segment') return { a, b };
    // lo bastante largo para cruzar el canvas desde donde esté a
    const D = Math.hypot(this.canvas.width, this.canvas.height) + Math.hypot(a.x - this.canvas.width / 2, a.y - this.canvas.height / 2);
    const t0 = item.shape === 'ray' ? 0 : -D;
    return { a: { x: a.x + ux * t0, y: a.y + uy * t0 }, b: { x: a.x + ux * D, y: a.y + uy * D } };
  }

  _drawGuide(item, base, color, width, dash, alpha) {
    const { ctx } = this;
    const g = this._guideGeometry(item, base);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width * this.dpr;
    ctx.setLineDash(dash.map((v) => v * this.dpr));
    ctx.beginPath();
    if (g.circle) {
      const m = g.m;
      const p = new Path2D();
      p.arc(item.c.x, item.c.y, item.r, 0, Math.PI * 2);
      const q = new Path2D();
      q.addPath(p, new DOMMatrix(m));
      ctx.stroke(q);
    } else {
      ctx.moveTo(g.a.x, g.a.y);
      ctx.lineTo(g.b.x, g.b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Distancia (px del canvas) de (px, py) a la guía. */
  _guideDistance(item, base, px, py) {
    const g = this._guideGeometry(item, base);
    if (g.circle) {
      const r = (g.rx + g.ry) / 2;
      return Math.abs(Math.hypot(px - g.c.x, py - g.c.y) - r);
    }
    const dx = g.b.x - g.a.x;
    const dy = g.b.y - g.a.y;
    const L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - g.a.x) * dx + (py - g.a.y) * dy) / L2));
    return Math.hypot(px - (g.a.x + t * dx), py - (g.a.y + t * dy));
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
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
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

// Gestos en el visor (ratón, dedo y teclado): seleccionar, arrastrar tiradores
// y figuras, el marco de selección, mover y ampliar la vista, las líneas guía
// desde las reglas y los clics de las herramientas de dibujo. Métodos de Viewer
// (viewer.js los añade a la clase): this es el visor.
import { apply, invert } from './core/scene.js';
import { angleSectorAt } from './core/sketch.js';
import { HIT_R, MULTI } from './viewer-util.js';

export const inputMethods = {
  _bindEvents() {
    const c = this.canvas;
    let down = null;
    let spaceDown = false;

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && document.activeElement === c) {
        spaceDown = true;
        e.preventDefault();
      }
      // Esc e Intro: en la tabla de atajos (ui/keys.js)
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

    // líneas guía: arrastrar desde una regla escribe una guideX / guideY (después es
    // geometría de construcción: se mueve, se borra y se restringe como cualquier otra)
    const guideValue = (e, axis) => this.snap(this.toDoc(e), e, { lines: false })[axis];
    const startGuide = (e, axis) => {
      this.guideDrag = { axis, v: guideValue(e, axis), out: true };
      down = { mode: 'guide' };
      this._guideStatus();
      this.draw();
    };
    const fromRuler = (e) => {
      const p = local(e);
      const zone = this._rulerAt(p.x, p.y);
      if (!zone) return false;
      if (zone === 'corner') down = { mode: 'none' };
      else startGuide(e, zone === 'top' ? 'y' : 'x');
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
        if (this.preview) {
          down = { mode: 'pan', x: e.clientX, y: e.clientY, view: { ...this.view } };
          return;
        }
        if (fromRuler(e)) return;
        if (this.tool !== 'select') {
          // con el dedo, el punto se pone al levantarlo (así arrastrar mueve la vista)
          down = { mode: 'tool-tap', x: e.clientX, y: e.clientY, view: { ...this.view }, p: this.snap(doc, e), raw: doc };
          return;
        }
      }
      if (e.button === 1 || spaceDown || (this.preview && e.button === 0)) {
        down = { mode: 'pan', x: e.clientX, y: e.clientY, view: { ...this.view } };
        if (this.preview) c.style.cursor = 'grabbing';
        return;
      }
      if (this.preview) return;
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
        // clic: elige la cota; en el número de la ya elegida (o doble clic), se edita
        // al soltar (si no se ha arrastrado). Arrastrar el número de un ángulo lo
        // lleva a otro sector del cruce (ver angleSideEdits)
        e.preventDefault();
        const dm = this.dims[dh.k];
        const again = dh.label && dm.cons && dm.cons === this.selectedDim;
        down = { mode: 'dim', k: dh.k, x: e.clientX, y: e.clientY, label: dh.label, edit: again || (dh.label && e.detail >= 2) };
        if (!down.edit) {
          this.cb.dimSelect?.(dm);
          this.cb.status(dm.editable ? `Cota ${dm.text} (línea ${dm.line}): clic en el número para cambiarla${dm.sideEdits ? '; arrástralo para cambiarla de lado' : ''}` : dm.reason || `Cota ${dm.text}`);
        }
        return;
      }
      if (this.tool === 'shapes') {
        // Construir formas: clic elige o quita la región; arrastrar sigue igual
        this.cb.shapes?.down(doc, e.altKey);
        down = { mode: 'shapes' };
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
      if (this.preview) {
        // solo se mueve la vista
        if (down && down.mode === 'pan') {
          this.view = { ...down.view, ox: down.view.ox + e.clientX - down.x, oy: down.view.oy + e.clientY - down.y, user: true };
          this.draw();
        } else if (!down) c.style.cursor = 'grab';
        return;
      }
      if (down && down.mode === 'guide' && this.guideDrag) {
        const g = this.guideDrag;
        const p = local(e);
        const r = c.getBoundingClientRect();
        g.v = guideValue(e, g.axis);
        // soltarla sobre una regla (o fuera del visor) no la crea
        g.out = !!this._rulerAt(p.x, p.y) || p.x < 0 || p.y < 0 || p.x > r.width || p.y > r.height;
        this._guideStatus();
        this.draw();
        return;
      }
      if (!down) {
        const p = local(e);
        const zone = this._rulerAt(p.x, p.y);
        if (zone) {
          c.style.cursor = zone === 'corner' ? 'default' : zone === 'top' ? 'row-resize' : 'col-resize';
          if (this.mouseSnap || this.hoverId) {
            this.mouseSnap = null;
            this.hoverId = null;
            this.cb.status(zone !== 'corner' ? 'Arrastra desde la regla para crear una línea guía' : '');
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
          this.drag = { itemId: down.itemId, ids, move: true, ref: res.ref, start: down.doc, targets: this.snapTargets.filter((t) => !own(t)) };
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
      if (down && down.mode === 'dim') {
        // el número de un ángulo, arrastrado: el arco se ve en el sector de debajo
        const dm = this.dims[down.k];
        const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > (e.pointerType === 'touch' ? 10 : 4);
        if (dm && dm.kind === 'angle' && dm.sector && dm.sideEdits && down.label && (moved || this._dimDrag)) {
          const sec = angleSectorAt(dm.sector, doc);
          if (sec) {
            this._dimDrag = { k: down.k, ...sec };
            c.style.cursor = 'grabbing';
            this.cb.status('Suelta para poner la cota en este sector (se reescribe el orden de los puntos de sus lados)');
            this.draw();
          }
        }
        return;
      }
      if (down && down.mode === 'shapes') {
        this.cb.shapes?.paint(doc); // arrastrar por encima: más regiones (o quitarlas)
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
          const side = dm.sideEdits ? '; arrastra el número para cambiarla de lado' : '';
          this.cb.status(!dm.editable ? dm.reason : sel ? `Cota ${dm.text} (línea ${dm.line}): clic en el número para cambiarla${side}` : `Cota ${dm.text} (línea ${dm.line}): clic para elegirla, doble clic en el número para cambiarla${side}`);
          return;
        }
        const h = this._handleAt(doc);
        const hoverId = h ? null : this.itemAt(doc)?.id ?? null;
        c.style.cursor = h ? (h.editable ? 'grab' : 'not-allowed') : hoverId ? (this.cb.moveStart ? 'move' : 'pointer') : 'default';
        if (
          hoverId !== this.hoverId ||
          h?.itemId !== this.hoverHandle?.itemId ||
          h?.anchorIndex !== this.hoverHandle?.anchorIndex
        ) {
          this.hoverId = hoverId;
          this.hoverHandle = h;
          this.cb.status(
            h
              ? h.editable
                ? h.role === 'value'
                  ? `Arrastra para cambiar ${h.label} en el código`
                  : `Arrastra para cambiar las coordenadas en el código${this._dofText(h)}`
                : h.reason
              : '',
          );
          this.draw();
        }
      } else {
        if (this.tool === 'constrain' && this.cb.pickPreview) this.hoverPick = this.cb.pickPreview(doc);
        if (this.tool === 'shapes') this.cb.shapes?.hover(doc);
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
      if (down.mode === 'shapes') this.cb.shapes?.up();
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
      if (down.mode === 'dim') {
        const dd = this._dimDrag;
        this._dimDrag = null;
        const k = down.k;
        if (dd && e.type === 'pointerup') {
          const r = this.cb.dimSide ? this.cb.dimSide(dd.k, dd.su, dd.sv) : { ok: false, reason: '' };
          this.cb.status(r.ok ? (r.changed ? `Cota cambiada de lado: se ha reescrito el orden de los puntos (línea ${this.dims[k]?.line}) · Ctrl+Z para deshacer` : 'La cota ya estaba en ese sector') : r.reason);
        } else if (!dd && down.edit && e.type === 'pointerup') {
          // tras soltar, el lienzo recupera el foco: el campo se abre después
          setTimeout(() => this.editDim(k), 0);
        }
        this.draw();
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
      if (this.tool !== 'select') this.draw();
      if (this.hoverId) {
        this.hoverId = null;
        this.draw();
      }
    });
  },

  _toolClick(p, raw = p) {
    if (this.tool === 'constrain') {
      this.cb.pick?.(raw);
      return;
    }
    if (this.tool === 'shapes') {
      // con el dedo: un toque elige o quita la región
      this.cb.shapes?.down(raw, false);
      this.cb.shapes?.up();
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
  },
};

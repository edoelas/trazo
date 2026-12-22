// Cotas y marcas de las restricciones en el visor: dibujarlas, acertar con el
// puntero en una y cambiar su valor en el sitio. Métodos de Viewer (viewer.js
// los añade a la clase): this es el visor.
import { iconDataUrl } from './icons.js';
import { fmt } from './viewer-util.js';

export const dimsMethods = {
  /** Cotas de las restricciones: [{ kind, …, text, editable, reason }] (coordenadas del documento). */
  setDims(list) {
    this.dims = Array.isArray(list) ? list : [];
    if (this._dimInput && !this.dims[this._dimInput.k]) this._dimInput.close(false);
    this.draw();
  },

  /** Grados de libertad que el motor deja a cada punto libre: Map(acción point -> 0 | 1 | 2). */
  setPointDof(map) {
    this.pointDof = map || new Map();
    this.draw();
  },

  /** Marcas de las restricciones y lo que relaciona cada una: { marks, refs } (ver constraintMarks). */
  setConstraints({ marks = [], refs = new Map() } = {}) {
    this.consMarks = marks;
    this.consRefs = refs;
    this.draw();
  },

  setSelectedDim(key) {
    if (this.selectedDim === key) return;
    this.selectedDim = key;
    this.draw();
  },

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
  },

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
  },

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
  },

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
  },

  _drawDims() {
    const { ctx } = this;
    const d = this.dpr;
    const T = this.theme;
    const { s, ox, oy } = this.view;
    const S = (p) => ({ x: ox + p.x * s, y: oy + p.y * s });
    const ui = T.ui || 1;
    const color = T.dim;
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
      const col = ctx.strokeStyle;
      // las que salen en la imagen ({ print: true }): la etiqueta rellena
      ctx.fillStyle = dm.print ? col : T.labelHalo;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      ctx.fillStyle = dm.print ? T.labelHalo : dm.editable || dm.bad ? col : T.disabled;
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
      // arrastrando el número de un ángulo: se ve en el sector de debajo del puntero
      const dd = this._dimDrag;
      if (dd && dd.k === k && dm.kind === 'angle' && dm.sector) {
        const u = { x: dd.su * dm.sector.u.x, y: dd.su * dm.sector.u.y };
        const v = { x: dd.sv * dm.sector.v.x, y: dd.sv * dm.sector.v.y };
        const a0 = Math.atan2(u.y, u.x);
        const delta = Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y);
        dm = { ...dm, a0, a1: a0 + delta, ext: [], text: `${fmt(Math.round(Math.abs(delta) * 1800 / Math.PI) / 10)}°` };
      }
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
        // un ángulo estrecho, con el arco más abierto: que se vea (como mucho, 120 px)
        r = Math.max(r, Math.min(120 * ui, (28 * ui) / Math.max(1e-3, Math.abs(dm.a1 - dm.a0))));
        const ccw = dm.a1 < dm.a0;
        const mid = (dm.a0 + dm.a1) / 2;
        // la etiqueta, en la bisectriz y fuera del arco (tan lejos como mide en esa
        // dirección, para no taparlo); si cae sobre otra, el arco se abre más
        const half = boxAt(dm, { x: 0, y: 0 });
        let at = null;
        for (let step = 0; step < 5; step++) {
          const lr = r + 4 * ui + Math.abs(Math.cos(mid)) * (half.w / 2) + Math.abs(Math.sin(mid)) * (half.h / 2);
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
  },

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
  },
};

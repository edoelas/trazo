// Reglas, rejilla y líneas guía del visor (las de las reglas y las de
// construcción). Métodos de Viewer (viewer.js los añade a la clase): this es el
// visor.
import { apply, multiply } from './core/scene.js';
import { niceStep, fmt } from './viewer-util.js';

export const rulerMethods = {
  /** ¿Sobre qué regla está el punto (px CSS del canvas)? 'top' | 'left' | 'corner' | null */
  _rulerAt(lx, ly) {
    const R = this.rulerSize();
    if (!R) return null;
    if (lx < R && ly < R) return 'corner';
    if (ly < R) return 'top';
    if (lx < R) return 'left';
    return null;
  },

  _guideStatus() {
    const g = this.guideDrag;
    if (!g) return;
    const what = g.axis === 'x' ? 'vertical' : 'horizontal';
    this.cb.status(g.out ? `Arrastra fuera de la regla para crear una línea guía ${what}` : `Línea guía ${what}: ${g.axis} = ${fmt(g.v)}`);
  },

  _endGuide(commit) {
    const g = this.guideDrag;
    this.guideDrag = null;
    if (!g) return;
    if (commit && !g.out) {
      const fn = g.axis === 'x' ? 'guideX' : 'guideY';
      const r = this.cb.guideAdd ? this.cb.guideAdd(g.axis, g.v) : { ok: false, reason: 'Sin código que editar' };
      this.cb.status(r && r.ok ? `Añadido ${fn}(${fmt(g.v)}) al código: es geometría de construcción (Supr la borra)` : r?.reason || '');
    } else this.cb.status('');
    this.draw();
  },

  /** La guía que se está creando desde una regla (las del código se pintan como construcción). */
  _drawGuideLines(base) {
    const { ctx, canvas } = this;
    const d = this.dpr;
    const T = this.theme;
    const g = this.guideDrag;
    const list = g && !g.out ? [g] : [];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const gl of list) {
      ctx.strokeStyle = T.guideLine;
      ctx.lineWidth = 2 * T.line * d;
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
      ctx.fillStyle = T.onAccent;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px + 4 * d, py + h / 2);
      ctx.textBaseline = 'alphabetic';
    }
  },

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

    // posición de la guía que se está creando
    {
      ctx.fillStyle = T.guideLine;
      const g = this.guideDrag;
      const marks = g && !g.out ? [g] : [];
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
  },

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
  },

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
  },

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
  },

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
  },
};

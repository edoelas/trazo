// Panel «Escena»: el árbol de objetos (ver core/tree.js) como lista desplegable.
//
// Clic en un objeto: se selecciona (como en el visor). Clic en un grupo: se
// resaltan en el visor todos sus objetos. Doble clic: va a la línea del código.
// Un objeto se despliega en sus partes (core/tree.js, itemParts): un enlace
// (↪) a cada punto que usa, que al elegirlo selecciona ese punto, y sus
// valores como atributos, que seleccionan el objeto.
// Pasar el ratón resalta lo que hay debajo. Flechas: moverse; → / ← despliegan
// y pliegan. Lo desplegado se recuerda por clave (estable entre ejecuciones).

import { buildTree, pathTo, itemParts } from './core/tree.js';
import { icon } from './icons.js';
import { escapeHtml as esc } from './html.js';
import { constraintList } from './core/sketch.js';

const MAX_CHILDREN = 300; // por grupo; el resto se resume en una fila

/** Tiene algo que desplegar (las partes de un objeto aún sin calcular cuentan). */
const hasKids = (n) => n.children.length > 0 || (n.lazy && !n.loaded);

export class SceneTree {
  /**
   * @param {HTMLElement} el
   * @param {{ onSelect(id: string|null): void, onGroup(node: object|null): void,
   *           onHover(ids: string[]|null): void, onReveal(line: number): void }} cb
   */
  constructor(el, cb) {
    this.el = el;
    this.cb = cb;
    this.root = null;
    this.byKey = new Map();
    this.open = new Set(); // grupos desplegados
    this.selected = null; // id del objeto seleccionado
    this.multi = new Set(); // los demás seleccionados (Mayús o Ctrl + clic)
    this.active = null; // clave del grupo elegido
    this.focusKey = null;
    this.dirty = true;
    this.run = null;
    el.setAttribute('role', 'tree');
    el.setAttribute('aria-label', 'Objetos de la escena');
    el.addEventListener('click', (e) => this._click(e));
    el.addEventListener('dblclick', (e) => this._dbl(e));
    el.addEventListener('keydown', (e) => this._key(e));
    el.addEventListener('pointerover', (e) => {
      const row = e.target.closest('.tr-row');
      if (row && e.pointerType === 'mouse') this.cb.onHover(this.byKey.get(row.dataset.key)?.ids ?? null);
    });
    el.addEventListener('pointerleave', () => this.cb.onHover(null));
  }

  /** Nueva ejecución: se reconstruye el árbol (y se pinta si está a la vista). */
  update(run) {
    this.run = run;
    this.root = null;
    this.dirty = true;
    this.render();
  }

  /** Objeto seleccionado en el visor: se despliega hasta él y se muestra. */
  setSelection(id, others = []) {
    this.selected = id;
    this.multi = new Set(others);
    if (id) this.active = null;
    this._ensureTree();
    if (id && this.root) for (const k of pathTo(this.root, id) || []) this.open.add(k);
    if (id) this.focusKey = id;
    this.dirty = true;
    this.render();
    if (id) this._scrollTo(id);
  }

  /** Restricción elegida desde el visor (clave «id:n»), o ninguna. */
  setConstraint(key) {
    this.active = key ? `cons:${key}` : this.active && this.active.startsWith('cons:') ? null : this.active;
    if (key) {
      this.selected = null;
      this.open.add('cons');
      this.focusKey = `cons:${key}`;
    }
    this.dirty = true;
    this.render();
    if (key) this._scrollTo(`cons:${key}`);
  }

  /** Deja de resaltar el grupo elegido. */
  clearGroup() {
    if (!this.active) return;
    this.active = null;
    this.dirty = true;
    this.render();
  }

  /** Grupo elegido (null: ninguno). */
  get activeNode() {
    return this.active ? this.byKey.get(this.active) || null : null;
  }

  /** Pinta si hace falta y el panel se ve (oculto, espera a mostrarse). */
  render() {
    if (!this.dirty || !this.el.offsetParent) return;
    this.dirty = false;
    this._ensureTree();
    const rows = [];
    this.byKey = new Map();
    const root = this.root;
    if (!root || !root.children.length) {
      this.el.innerHTML = `<p class="tr-empty">${this.run && this.run.scene ? 'No hay objetos.' : 'Sin dibujo todavía.'}</p>`;
      return;
    }
    if (this.active && !this._find(root, this.active)) this.active = null;
    const walk = (n, depth) => {
      const kids = n.children.length > MAX_CHILDREN ? n.children.slice(0, MAX_CHILDREN) : n.children;
      for (const c of kids) {
        this.byKey.set(c.key, c);
        if (c.lazy && !c.loaded && this.open.has(c.key)) this._load(c);
        rows.push(this._row(c, depth));
        if (c.children.length && this.open.has(c.key)) walk(c, depth + 1);
      }
      if (n.children.length > MAX_CHILDREN) rows.push(`<div class="tr-more" style="--d:${depth}">… y ${n.children.length - MAX_CHILDREN} más</div>`);
    };
    walk(root, 0);
    if (!this.focusKey || !this.byKey.has(this.focusKey)) this.focusKey = root.children[0].key;
    this.el.innerHTML = rows.join('');
    const f = this._rowEl(this.focusKey);
    if (f) f.tabIndex = 0;
  }

  _ensureTree() {
    if (!this.root && this.run) {
      this.root = buildTree(this.run);
      // las restricciones del boceto, arriba del todo
      const list = this.run.sketch && !this.run.error ? constraintList(this.run) : [];
      if (list.length && this.root) {
        const sk = this.run.sketch;
        const bad = list.filter((c) => !c.ok).length;
        const children = list.map((c) => ({
          type: 'constraint',
          key: `cons:${c.key}`,
          consKey: c.key,
          label: c.label,
          name: c.text,
          detail: c.names,
          tags: c.ok ? [] : ['no se cumple'],
          bad: !c.ok,
          icon: c.icon,
          line: c.line,
          ids: c.ids,
          children: [],
        }));
        const free = sk.total == null ? '' : sk.total === 0 ? 'todo definido' : `${sk.total} grado${sk.total === 1 ? "" : "s"} de libertad`;
        this.root.children.unshift({
          type: 'constraints',
          key: 'cons',
          label: 'Restricciones',
          name: '',
          detail: free,
          tags: bad ? [`${bad} no se cumple${bad === 1 ? '' : 'n'}`] : [],
          bad: bad > 0,
          icon: 'constrain',
          line: null,
          ids: [...new Set(list.flatMap((c) => c.ids))],
          children,
        });
        if (!this.openedCons) {
          this.open.add('cons');
          this.openedCons = true;
        }
      }
    }
  }

  /** Calcula las partes de un objeto (al desplegarlo por primera vez). */
  _load(n) {
    n.loaded = true;
    n.children = this.run ? itemParts(this.run, n.itemId) : [];
  }

  _find(n, key) {
    if (n.key === key) return n;
    for (const c of n.children) {
      const r = this._find(c, key);
      if (r) return r;
    }
    return null;
  }

  _row(n, depth) {
    const group = hasKids(n);
    const open = group && this.open.has(n.key);
    const sel = n.type === 'item' ? n.itemId === this.selected || this.multi.has(n.itemId) : n.key === this.active;
    const tags = n.tags.map((t) => `<span class="chip tr-tag">${esc(t)}</span>`).join('');
    const title = [n.type === 'link' ? `Enlace a ${n.detail}` : n.label, n.name, n.type === 'link' ? null : n.detail, ...n.tags, n.reason].filter(Boolean).join(' · ') + (n.line ? ` · línea ${n.line}` : '');
    return (
      `<div class="tr-row${sel ? ' sel' : ''}${group ? ' group' : ''}${n.bad ? ' bad' : ''}${n.type === 'constraint' ? ' cons' : ''}${n.type === 'link' || n.type === 'attr' ? ` ${n.type}` : ''}" role="treeitem" tabindex="-1" data-key="${esc(n.key)}"` +
      ` aria-level="${depth + 1}" aria-selected="${sel}"${group ? ` aria-expanded="${open}"` : ''} style="--d:${depth}" title="${esc(title)}">` +
      `<span class="chev tr-chev${group ? '' : ' leaf'}" aria-hidden="true"></span>` +
      `<span class="tr-ico">${icon(n.icon)}</span>` +
      (n.type === 'link'
        ? // «a → Punto a»: el parámetro y el objeto al que lleva
          `<span class="tr-label"><span class="tr-detail">${esc(n.label)} →</span> ${esc(n.detail)}${n.name ? ` <b>${esc(n.name)}</b>` : ''}${tags}</span>`
        : `<span class="tr-label">${esc(n.label)}${n.name ? ` <b>${esc(n.name)}</b>` : ''}${n.detail ? ` <span class="tr-detail">${esc(n.detail)}</span>` : ''}${tags}</span>`) +
      (group && n.type !== 'item' ? `<span class="chip tr-count">${n.type === 'constraints' ? n.children.length : n.ids.length}</span>` : '') +
      (n.line ? `<span class="tr-line">${n.line}</span>` : '') +
      `</div>`
    );
  }

  _rowEl(key) {
    return this.el.querySelector(`.tr-row[data-key="${CSS.escape(key)}"]`);
  }

  _scrollTo(key) {
    const r = this._rowEl(key);
    if (r) r.scrollIntoView({ block: 'nearest' });
  }

  _toggle(key, open = !this.open.has(key)) {
    if (open) this.open.add(key);
    else this.open.delete(key);
    this.dirty = true;
    this.render();
  }

  /** Elegir una fila: un objeto se selecciona; un grupo se resalta. */
  _choose(key, add = false) {
    const n = this.byKey.get(key);
    if (!n) return;
    this.focusKey = key;
    if (n.type === 'item' || n.type === 'link' || n.type === 'attr') {
      // un enlace selecciona el objeto al que lleva; un atributo, el suyo
      this.active = null;
      this.cb.onSelect(n.type === 'link' ? n.target : n.type === 'attr' ? n.owner : n.itemId, { add });
    } else if (n.type === 'constraint') {
      this.active = key;
      this.selected = null;
      this.cb.onConstraint(n);
      this.dirty = true;
      this.render();
    } else {
      this.active = key;
      this.selected = null;
      this.cb.onGroup(n);
      this.dirty = true;
      this.render();
    }
    // un enlace salta a su destino (la selección ya ha desplegado hasta él)
    const r = this._rowEl(n.type === 'link' ? this.focusKey : key);
    if (r) r.focus({ preventScroll: true });
  }

  _click(e) {
    const row = e.target.closest('.tr-row');
    if (!row) return;
    const key = row.dataset.key;
    if (e.target.closest('.tr-chev') && row.classList.contains('group')) {
      this.focusKey = key;
      this._toggle(key);
      this._rowEl(key)?.focus({ preventScroll: true });
      return;
    }
    this._choose(key, e.shiftKey || e.ctrlKey || e.metaKey);
  }

  _dbl(e) {
    const row = e.target.closest('.tr-row');
    if (!row || e.target.closest('.tr-chev')) return;
    const n = this.byKey.get(row.dataset.key);
    if (n && n.line) this.cb.onReveal(n.line);
  }

  _key(e) {
    const rows = [...this.el.querySelectorAll('.tr-row')];
    const i = rows.findIndex((r) => r.dataset.key === this.focusKey);
    const n = this.byKey.get(this.focusKey);
    const go = (k) => {
      const r = rows[Math.max(0, Math.min(rows.length - 1, k))];
      if (r) this._choose(r.dataset.key);
    };
    switch (e.key) {
      case 'ArrowDown':
        go(i + 1);
        break;
      case 'ArrowUp':
        go(i - 1);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(rows.length - 1);
        break;
      case 'ArrowRight':
        if (n && hasKids(n)) {
          if (!this.open.has(n.key)) this._toggle(n.key, true);
          else go(i + 1);
        }
        break;
      case 'ArrowLeft': {
        if (n && hasKids(n) && this.open.has(n.key)) this._toggle(n.key, false);
        else {
          // al grupo padre
          const level = Number(rows[i]?.getAttribute('aria-level'));
          for (let k = i - 1; k >= 0; k--) {
            if (Number(rows[k].getAttribute('aria-level')) < level) {
              go(k);
              break;
            }
          }
        }
        break;
      }
      case 'Enter':
        if (n && n.line) this.cb.onReveal(n.line);
        break;
      case 'Delete':
      case 'Backspace':
        if (n && n.type === 'constraint') this.cb.onConstraintDelete(n);
        else return;
        break;
      default:
        return;
    }
    e.preventDefault();
    this._rowEl(this.focusKey)?.focus({ preventScroll: true });
    this._scrollTo(this.focusKey);
  }
}

// Panel «Escena»: el árbol de objetos (ver core/tree.js) como lista desplegable.
//
// Clic en un objeto: se selecciona (como en el visor). Clic en un grupo: se
// resaltan en el visor todos sus objetos. Doble clic: va a la línea del código.
// Un objeto se despliega en sus partes (core/tree.js, itemParts): un enlace
// (↪) a cada punto que usa, que al elegirlo selecciona ese punto, y sus
// valores como atributos, que seleccionan el objeto. Una booleana enlaza a
// sus entradas y una restricción a lo que relaciona; un objeto enlaza a sus
// restricciones (elegir el enlace elige la restricción).
// Pasar el ratón resalta lo que hay debajo. Flechas: moverse; → / ← despliegan
// y pliegan. Lo desplegado se recuerda por clave (estable entre ejecuciones).
//
// El buscador filtra las filas (core/tree.js, filterTree): por nombre, por tipo
// o por sus marcas. Clic derecho (o la tecla de menú, o Mayús+F10) abre el menú
// de la fila: ir al código, ir a lo que enlaza, seleccionar lo que contiene,
// ponerle nombre, eliminar. Las filas de lo que dibuja la línea del cursor del
// editor se marcan (setCursor), como en el visor.

import { buildTree, pathTo, itemParts, constraintGroup, filterTree } from './core/tree.js';
import { icon } from './icons.js';
import { escapeHtml as esc } from './html.js';

const MAX_CHILDREN = 300; // por grupo; el resto se resume en una fila

/** Tiene algo que desplegar (las partes de un objeto aún sin calcular cuentan). */
const hasKids = (n) => n.children.length > 0 || (n.lazy && !n.loaded);

export class SceneTree {
  /**
   * @param {HTMLElement} el
   * @param {{ onSelect(id: string|null): void, onGroup(node: object|null): void,
   *           onHover(ids: string[]|null): void, onReveal(line: number): void,
   *           onConstraint(node): void, onConstraintDelete(node): void,
   *           onSelectMany(ids: string[]): void, onName(id: string): void,
   *           onDelete(id: string): void }} cb
   * @param {{ search?: HTMLInputElement, menu?: HTMLElement }} parts  el buscador y el menú contextual
   */
  constructor(el, cb, { search = null, menu = null } = {}) {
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
    this.query = ''; // lo que se busca
    this.filter = null; // el árbol filtrado (filterTree), si se busca algo
    this.fopen = null; // lo desplegado mientras se busca (empieza con lo que coincide)
    this.cursor = new Set(); // objetos de la línea del cursor del editor
    this.search = search;
    this.menu = menu;
    this.menuKey = null; // fila del menú contextual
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
    el.addEventListener('contextmenu', (e) => {
      const row = e.target.closest('.tr-row');
      if (!row) return;
      e.preventDefault();
      this.focusKey = row.dataset.key;
      this.openMenu(row.dataset.key, e.clientX, e.clientY);
    });
    if (search) {
      search.addEventListener('input', () => this.setQuery(search.value));
      search.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && search.value) {
          e.preventDefault();
          e.stopPropagation();
          search.value = '';
          this.setQuery('');
        } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
          // al árbol: a la primera fila que coincide
          e.preventDefault();
          const first = this.filter ? [...this.el.querySelectorAll('.tr-row.hit')][0] : this.el.querySelector('.tr-row');
          if (first) {
            this.focusKey = first.dataset.key;
            this._focusRow();
          }
        }
      });
    }
    if (menu) {
      menu.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (b) this._act(b.dataset.act);
      });
      menu.addEventListener('keydown', (e) => {
        const items = [...menu.querySelectorAll('button')];
        const k = items.indexOf(document.activeElement);
        if (e.key === 'Escape' || e.key === 'Tab') {
          e.preventDefault();
          this.closeMenu(true);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          items[(k + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
        }
      });
      document.addEventListener('pointerdown', (e) => {
        if (!menu.hidden && !menu.contains(e.target)) this.closeMenu();
      });
      window.addEventListener('resize', () => this.closeMenu());
    }
  }

  /** Lo que se busca ('' : nada, se ve el árbol entero). */
  setQuery(q) {
    this.query = q.trim();
    this.fopen = null;
    this.dirty = true;
    this.render();
    this.el.scrollTop = 0;
  }

  /** Objetos de la línea donde está el cursor del editor (null: ninguno). */
  setCursor(ids) {
    const next = new Set(ids || []);
    if (next.size === this.cursor.size && [...next].every((id) => this.cursor.has(id))) return;
    this.cursor = next;
    this._markCursor(true);
  }

  /** Lo desplegado: el del árbol entero o, si se busca, el de la búsqueda. */
  get _open() {
    return this.filter ? this.fopen : this.open;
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
    if (id && this.filter) for (const k of pathTo(this.filter.root, id) || []) this.fopen.add(k);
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
      this.fopen?.add('cons');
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
    this.filter = filterTree(this.root, this.query);
    if (this.filter && !this.fopen) this.fopen = new Set(this.filter.open);
    const root = this.filter ? this.filter.root : this.root;
    if (!root || !root.children.length) {
      const msg = this.filter ? `Nada coincide con «${esc(this.query)}».` : this.run && this.run.scene ? 'No hay objetos.' : 'Sin dibujo todavía.';
      this.el.innerHTML = `<p class="tr-empty">${msg}</p>`;
      return;
    }
    if (this.active && !this._find(this.root, this.active)) this.active = null;
    const open = this._open;
    const hits = this.filter ? this.filter.hits : null;
    // inHit: dentro de una fila que coincide (lo de fuera solo da contexto)
    const walk = (n, depth, inHit) => {
      const kids = n.children.length > MAX_CHILDREN ? n.children.slice(0, MAX_CHILDREN) : n.children;
      for (const c of kids) {
        this.byKey.set(c.key, c);
        if (c.lazy && !c.loaded && open.has(c.key)) this._load(c);
        const hit = !hits || inHit || hits.has(c.key);
        rows.push(this._row(c, depth, hits ? (hits.has(c.key) ? ' hit' : hit ? '' : ' ctx') : ''));
        if (c.children.length && open.has(c.key)) walk(c, depth + 1, hit);
      }
      if (n.children.length > MAX_CHILDREN) rows.push(`<div class="tr-more" style="--d:${depth}">… y ${n.children.length - MAX_CHILDREN} más</div>`);
    };
    walk(root, 0, false);
    if (!this.focusKey || !this.byKey.has(this.focusKey)) this.focusKey = root.children[0].key;
    this.el.innerHTML = rows.join('');
    const f = this._rowEl(this.focusKey);
    if (f) f.tabIndex = 0;
    this._markCursor(false);
  }

  /**
   * Marca las filas de lo que dibuja la línea del cursor: sus objetos o, si
   * están plegados, el grupo que los tiene. scroll: muestra la primera.
   */
  _markCursor(scroll) {
    const cur = this.cursor;
    let first = null;
    for (const r of this.el.querySelectorAll('.tr-row')) {
      const n = this.byKey.get(r.dataset.key);
      const on =
        !!n &&
        cur.size > 0 &&
        (n.type === 'item' ? cur.has(n.itemId) : n.type !== 'link' && n.type !== 'attr' && n.type !== 'constraint' && hasKids(n) && !this._open.has(n.key) && n.ids.some((id) => cur.has(id)));
      r.classList.toggle('at', on);
      if (on && !first) first = r;
    }
    if (scroll && first) first.scrollIntoView({ block: 'nearest' });
  }

  _ensureTree() {
    if (!this.root && this.run) {
      this.root = buildTree(this.run);
      // las restricciones del boceto, arriba del todo
      const cons = constraintGroup(this.run);
      if (cons && this.root) {
        this.root.children.unshift(cons);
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

  _row(n, depth, cls = '') {
    const group = hasKids(n);
    const open = group && this._open.has(n.key);
    const sel = n.type === 'item' ? n.itemId === this.selected || this.multi.has(n.itemId) : n.key === this.active;
    const tags = n.tags.map((t) => `<span class="chip tr-tag">${esc(t)}</span>`).join('');
    const title = [n.type === 'link' ? `Enlace a ${n.detail}` : n.label, n.name, n.type === 'link' ? null : n.detail, ...n.tags, n.reason].filter(Boolean).join(' · ') + (n.line ? ` · línea ${n.line}` : '');
    return (
      `<div class="tr-row${cls}${sel ? ' sel' : ''}${group ? ' group' : ''}${n.bad ? ' bad' : ''}${n.type === 'constraint' ? ' cons' : ''}${n.type === 'link' || n.type === 'attr' ? ` ${n.type}` : ''}" role="treeitem" tabindex="-1" data-key="${esc(n.key)}"` +
      ` aria-level="${depth + 1}" aria-selected="${sel}"${group ? ` aria-expanded="${open}"` : ''} style="--d:${depth}" title="${esc(title)}">` +
      `<span class="chev tr-chev${group ? '' : ' leaf'}" aria-hidden="true"></span>` +
      `<span class="tr-ico">${icon(n.icon)}</span>` +
      (n.type === 'link'
        ? // «a → Punto a»: el parámetro y el objeto al que lleva
          `<span class="tr-label"><span class="tr-detail">${esc(n.label)} →</span> ${esc(n.detail)}${n.name ? ` <b>${esc(n.name)}</b>` : ''}${tags}</span>`
        : `<span class="tr-label">${esc(n.label)}${n.name ? ` <b>${esc(n.name)}</b>` : ''}${n.detail ? ` <span class="tr-detail">${esc(n.detail)}</span>` : ''}${tags}</span>`) +
      (group && n.type !== 'item' && n.type !== 'constraint' ? `<span class="chip tr-count">${n.type === 'constraints' ? n.children.length : n.ids.length}</span>` : '') +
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

  _toggle(key, open = !this._open.has(key)) {
    if (open) this._open.add(key);
    else this._open.delete(key);
    this.dirty = true;
    this.render();
  }

  /** Elegir una fila: un objeto se selecciona; un grupo se resalta. */
  _choose(key, add = false) {
    const n = this.byKey.get(key);
    if (!n) return;
    this.focusKey = key;
    if (n.type === 'link' && n.consKey) {
      // enlace a una restricción: se elige esa restricción
      this.open.add('cons');
      this.fopen?.add('cons');
      this.dirty = true;
      this.render();
      return this._choose(`cons:${n.consKey}`);
    }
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
          if (!this._open.has(n.key)) this._toggle(n.key, true);
          else go(i + 1);
        }
        break;
      case 'ArrowLeft': {
        if (n && hasKids(n) && this._open.has(n.key)) this._toggle(n.key, false);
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
      case 'ContextMenu':
      case 'F10':
        if (e.key === 'F10' && !e.shiftKey) return;
        if (n) {
          e.preventDefault();
          const r = this._rowEl(n.key).getBoundingClientRect();
          this.openMenu(n.key, r.left + 24, r.bottom);
        }
        return;
      default:
        return;
    }
    e.preventDefault();
    this._focusRow();
  }

  _focusRow() {
    this._rowEl(this.focusKey)?.focus({ preventScroll: true });
    this._scrollTo(this.focusKey);
  }

  // ---- menú contextual de una fila ------------------------------------------------------

  /** Lo que se puede hacer con una fila: [acción, icono, texto]. */
  menuItems(n) {
    const out = [];
    if (n.line) out.push(['reveal', 'code', `Ir al código (línea ${n.line})`]);
    if (n.type === 'link') out.push(['go', 'goto', n.consKey ? 'Ir a la restricción' : `Ir a ${n.detail}${n.name ? ' ' + n.name : ''}`]);
    else if (n.type !== 'item' && n.type !== 'attr' && n.ids && n.ids.length) out.push(['pick', 'cursor', `Seleccionar sus objetos (${n.ids.length})`]);
    // sin nombre: una figura, o el grupo de las piezas de una booleana
    const id = n.type === 'item' ? n.itemId : n.type === 'group' && /\/b\d+(~\d+)?$/.test(n.key) ? n.ids[0] : null;
    if (id && !n.name && !/^pieza /.test(n.label)) out.push(['name', 'pencil', 'Ponerle nombre (const … =)']);
    if (n.type === 'item' && n.label !== 'Fondo') out.push(['delete', 'trash', 'Eliminar']);
    else if (n.type === 'constraint') out.push(['delete', 'trash', 'Quitar la restricción']);
    return out;
  }

  /** Abre el menú de la fila (key) en (x, y). */
  openMenu(key, x, y) {
    const n = this.byKey.get(key);
    if (!this.menu || !n) return;
    const items = this.menuItems(n);
    if (!items.length) return;
    this.menuKey = key;
    this.menu.innerHTML = items.map(([act, ico, label]) => `<button type="button" class="menu-item" role="menuitem" data-act="${act}">${icon(ico)}<b>${esc(label)}</b></button>`).join('');
    this.menu.hidden = false;
    const m = this.menu;
    m.style.left = `${Math.max(4, Math.min(x, window.innerWidth - m.offsetWidth - 4))}px`;
    m.style.top = `${Math.max(4, Math.min(y, window.innerHeight - m.offsetHeight - 4))}px`;
    m.querySelector('button').focus();
  }

  /** Cierra el menú (refocus: el foco vuelve a la fila). */
  closeMenu(refocus = false) {
    if (!this.menu || this.menu.hidden) return;
    this.menu.hidden = true;
    this.menuKey = null;
    if (refocus) this._focusRow();
  }

  _act(act) {
    const n = this.byKey.get(this.menuKey);
    this.closeMenu();
    if (!n) return;
    if (act === 'reveal') this.cb.onReveal(n.line);
    else if (act === 'go') this._choose(n.key);
    else if (act === 'pick') this.cb.onSelectMany([...n.ids]);
    else if (act === 'name') this.cb.onName(n.type === 'item' ? n.itemId : n.ids[0]);
    else if (act === 'delete') {
      if (n.type === 'constraint') this.cb.onConstraintDelete(n);
      else this.cb.onDelete(n.itemId);
    }
  }
}

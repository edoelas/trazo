// Menú «Insertar»: componentes de la biblioteca listos para usar. Se insertan
// detrás de la línea del cursor, centrados en lo que se ve del dibujo, y quedan
// seleccionados para ajustarlos en el visor o en Detalles.
import { icon } from '../icons.js';
import { INSERTS } from './tools.js';
import { CONS } from './draw-code.js';

/** Centro de lo que se ve del dibujo, redondeado a 10 (o [200, 200] si aún no se ve). */
export function visibleCenter(canvasRect, view) {
  if (canvasRect.width > 0 && canvasRect.height > 0 && view.s > 0) {
    const r10 = (n) => Math.round(n / 10) * 10;
    return [r10((canvasRect.width / 2 - view.ox) / view.s), r10((canvasRect.height / 2 - view.oy) / view.s)];
  }
  return [200, 200];
}

/** El código que se inserta; en modo Construcción, las figuras van como geometría de apoyo (los textos siempre se pintan). */
export function insertCode(id, center, code, construction) {
  const it = INSERTS.find((x) => x.id === id);
  if (!it) return null;
  const stmt = it.code(center, code);
  return construction && !['text', 'textBox', 'point'].includes(id) ? stmt.replace(/\);$/, `, ${CONS});`) : stmt;
}

/**
 * Monta el menú. De app usa: viewer, model, settings, setTool(tool),
 * insertAtCursor(stmt), isMobile(), setPane(p), hint(text) y syncToolbar().
 */
export function initInsertMenu(app) {
  const menu = document.querySelector('#insert-menu');
  menu.innerHTML = INSERTS.map(
    (it) => `<button type="button" class="menu-item" role="menuitem" data-insert="${it.id}">${icon(it.icon)}<b>${it.label}</b><span>${it.id === 'point' ? 'point' : it.id}()</span></button>`,
  ).join('');

  function toggle(show = menu.hidden) {
    menu.hidden = !show;
    if (show) {
      const btn = document.getElementById('insert') || document.querySelector('#toolbar');
      const r = btn.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(window.innerWidth - menu.offsetWidth - 8, r.left)) + 'px';
      menu.style.top = r.bottom + 6 + 'px';
      menu.querySelector('button').focus();
    }
    app.syncToolbar();
  }

  function insert(id) {
    const it = INSERTS.find((x) => x.id === id);
    if (!it) return;
    toggle(false);
    app.setTool('select');
    const center = visibleCenter(app.viewer.canvas.getBoundingClientRect(), app.viewer.view);
    app.insertAtCursor(insertCode(id, center, app.model.getValue(), app.settings.construction));
    if (app.isMobile()) app.setPane('view');
    app.hint(`${it.label} insertado · arrástralo en el visor o cambia sus valores en Detalles`);
  }

  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-insert]');
    if (b) insert(b.dataset.insert);
  });
  // el menú tiene sus propias teclas (ui/keys.js no las toca)
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button')];
    const k = items.indexOf(document.activeElement);
    const cols = 2;
    const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (e.key === 'Escape') {
      toggle(false);
      document.getElementById('insert')?.focus();
    } else if (move) {
      e.preventDefault();
      items[(k + move + items.length) % items.length].focus();
    }
    e.stopPropagation();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !e.target.closest('#insert-menu, #insert')) toggle(false);
  });

  return {
    toggle,
    get open() {
      return !menu.hidden;
    },
  };
}

// Móvil: un panel a la vez (Código / Dibujo / Detalles), el teclado que se abre
// y se cierra con un botón y la barra del trazo en curso (Terminar sin teclado).
import { setTyping, editorInput } from '../editor.js';

export const isMobile = () => window.matchMedia('(max-width: 760px)').matches;

/**
 * Monta las pestañas del móvil y el teclado. De app usa: editor, viewer y
 * sceneTree (solo cuando ya existen: se monta al arrancar, antes que ellos).
 */
export function initMobile(app) {
  const $ = (sel) => document.querySelector(sel);
  const { editor } = app;
  let pane = 'view';

  function setPane(p) {
    if (p !== 'code') setKeyboard(false);
    pane = p;
    $('main').dataset.pane = p;
    if (p === 'details') requestAnimationFrame(() => app.sceneTree.render());
    for (const b of document.querySelectorAll('#mobile-tabs [data-pane]')) {
      b.setAttribute('aria-pressed', String(b.dataset.pane === p));
      if (b.dataset.pane === p) delete b.dataset.dot;
    }
    $('#tip').hidden = true; // el tooltip (ui/toolbar.js) era de lo que ya no se ve
  }
  /** Punto en la pestaña: hay algo nuevo en ese panel (selección, error). */
  function markPane(p) {
    if (!isMobile() || p === pane) return;
    const b = document.querySelector(`#mobile-tabs [data-pane="${p}"]`);
    if (b) b.dataset.dot = '';
  }
  $('#mobile-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pane]');
    if (b) setPane(b.dataset.pane);
  });

  // Teclado: en la pestaña Código el dibujo ocupa la mitad de arriba y el código
  // la de abajo. Tocar el código coloca el cursor sin abrir el teclado (campo de
  // solo lectura); el botón lo abre. Con el teclado abierto la app se ajusta a la
  // parte visible y el código gana espacio.
  let kbdWanted = false;
  let fullH = 0; // alto visible sin teclado
  const vv = window.visualViewport;

  function keyboardShown() {
    if (!kbdWanted) return false;
    // sin visualViewport (o en un emulador) no se puede medir: se supone abierto
    return !vv || vv.height < fullH - 120 || !matchMedia('(pointer: coarse)').matches;
  }
  function setKeyboard(on) {
    const touch = matchMedia('(pointer: coarse)').matches;
    kbdWanted = on;
    const input = touch ? setTyping(editor, on) : editorInput(editor);
    // el teclado solo cambia al volver a enfocar el campo (iOS lo exige dentro del toque)
    if (input && document.activeElement === input) input.blur();
    if (on || input) editor.focus();
    syncKeyboard();
    onViewport();
  }
  function syncKeyboard() {
    const shown = keyboardShown();
    document.body.classList.toggle('kbd', shown);
    const b = $('#kbd-toggle');
    b.setAttribute('aria-pressed', String(kbdWanted));
    b.setAttribute('aria-label', kbdWanted ? 'Cerrar el teclado' : 'Abrir el teclado');
    b.dataset.tip = b.getAttribute('aria-label');
    if (shown) {
      setTimeout(() => {
        const pos = editor.getPosition();
        if (pos) editor.revealPositionInCenterIfOutsideViewport(pos);
      }, 60);
    }
  }
  function onViewport() {
    if (!vv) return;
    if (!kbdWanted || vv.height > fullH) fullH = Math.max(vv.height, kbdWanted ? 0 : vv.height);
    // la app ocupa exactamente la parte visible (iOS no la encoge solo al salir el teclado)
    if (kbdWanted && vv.scale === 1) document.documentElement.style.setProperty('--app-h', `${Math.round(vv.height)}px`);
    else document.documentElement.style.removeProperty('--app-h');
    const wasShown = document.body.classList.contains('kbd');
    // el teclado se cerró con el botón Atrás del sistema
    if (wasShown && kbdWanted && vv.height >= fullH - 120) setKeyboard(false);
    else syncKeyboard();
    if (document.body.classList.contains('kbd')) window.scrollTo(0, 0);
  }
  if (vv) {
    fullH = vv.height;
    vv.addEventListener('resize', onViewport);
    vv.addEventListener('scroll', onViewport);
    window.addEventListener('orientationchange', () => {
      fullH = 0;
      setTimeout(onViewport, 300);
    });
    onViewport();
  }
  // pointerdown + preventDefault: el botón no roba el foco al editor
  $('#kbd-toggle').addEventListener('pointerdown', (e) => e.preventDefault());
  $('#kbd-toggle').addEventListener('click', () => setKeyboard(!kbdWanted));
  setPane('view');
  editor.onDidBlurEditorText(() =>
    setTimeout(() => {
      if (kbdWanted && !editor.hasTextFocus()) {
        kbdWanted = false;
        if (matchMedia('(pointer: coarse)').matches) setTyping(editor, false);
        syncKeyboard();
      }
    }, 100),
  );
  syncKeyboard();

  // Barra del trazo en curso: Deshacer, Cancelar y Terminar sin teclado
  const DRAW_MIN = { line: 2, polyline: 2, polygon: 3 };
  function updateDrawBar(tool, n) {
    const bar = $('#draw-bar');
    if (!bar) return;
    bar.hidden = !(DRAW_MIN[tool] && n > 0);
    if (bar.hidden) return;
    $('#draw-count').textContent = `${n} punto${n === 1 ? '' : 's'}`;
    $('#draw-finish').hidden = tool === 'line';
    $('#draw-finish').disabled = n < DRAW_MIN[tool];
    $('#draw-finish').textContent = tool === 'polygon' ? 'Terminar · close()' : 'Terminar · end()';
  }
  $('#draw-undo').addEventListener('click', () => app.viewer.undoToolPoint());
  $('#draw-cancel').addEventListener('click', () => app.viewer.cancelTool());
  $('#draw-finish').addEventListener('click', () => app.viewer.finishTool());

  return {
    setPane,
    markPane,
    setKeyboard,
    updateDrawBar,
    /** El panel que se ve en el móvil: 'code', 'view' o 'details'. */
    get pane() {
      return pane;
    },
    get keyboard() {
      return kbdWanted;
    },
  };
}

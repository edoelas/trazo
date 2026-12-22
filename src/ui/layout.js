// Disposición de escritorio: el espacio de trabajo (una cabecera con los dibujos
// y, debajo, solo el código, código | dibujo o solo el dibujo), el lateral con
// los paneles abiertos y la barra de actividad, y los separadores que los
// redimensionan. En el móvil manda el CSS (pestañas, ver ui/mobile.js).

/**
 * Monta la disposición. De app usa: settings, saveSettings(), sceneTree,
 * syncToolbar(), syncSettingsPane(), isMobile(), setPane(p), viewer y editor.
 */
export function initLayout(app) {
  const $ = (sel) => document.querySelector(sel);
  const settings = () => app.settings;

  // Paneles del lateral, de arriba abajo. Escena, Detalles y Consola se recuerdan
  // (settings); la ayuda y los ajustes empiezan cerrados. w: peso por defecto en
  // el alto: los abiertos se reparten el lateral en proporción.
  const SIDE_PANES = [
    { key: 'tree', el: $('#tree-pane'), w: 1, label: 'la escena' },
    { key: 'details', el: $('#details'), w: 1.7, label: 'los detalles' },
    { key: 'quick', el: $('#quick-help'), w: 2, label: 'la ayuda rápida' },
    { key: 'ref', el: $('#help-ref'), w: 2, label: 'la referencia' },
    { key: 'prefs', el: $('#prefs-pane'), w: 2, label: 'los ajustes' },
    { key: 'console', el: $('#console-pane'), w: 0.6, label: 'la consola' },
  ];
  // los flotantes: la ayuda, la referencia y los ajustes
  const extraOpen = { quick: false, ref: false, prefs: false };
  const isExtra = (k) => k in extraOpen;
  const paneOpen = (k) => (isExtra(k) ? extraOpen[k] : settings()[k]);
  const paneW = (p) => settings().paneW?.[p.key] ?? p.w;
  // un separador encima de cada panel (salvo el primero); se ve si hay otro abierto encima
  for (const p of SIDE_PANES.slice(1)) {
    const sp = document.createElement('div');
    sp.id = `split-pane-${p.key}`;
    sp.className = 'splitter h';
    sp.setAttribute('role', 'separator');
    sp.setAttribute('aria-orientation', 'horizontal');
    sp.setAttribute('aria-label', `Redimensionar ${p.label}`);
    p.el.before(sp);
    p.split = sp;
  }

  function applyLayout() {
    const s = settings();
    const main = $('main');
    const work = s.work;
    const side = SIDE_PANES.some((p) => paneOpen(p.key));
    main.style.setProperty('--left', s.leftPct + '%');
    main.style.setProperty('--details-w', s.detailsW + 'px');
    const FILL = 'minmax(0, 1fr)';
    const code = work === 'view' ? '0' : work === 'code' ? FILL : 'var(--left)';
    const view = work === 'code' ? '0' : FILL;
    const split = work === 'both' ? 'var(--zone-w)' : '0'; // los separadores son la línea
    main.style.setProperty('--cols', [code, split, view, side ? 'var(--zone-w)' : '0', side ? 'var(--details-w)' : '0', 'var(--act-w)'].join(' '));
    main.dataset.work = work;
    main.classList.toggle('no-side', !side);
    const sb = $('#sidebar');
    let above = false;
    for (const p of SIDE_PANES) {
      const open = paneOpen(p.key);
      p.el.style.setProperty('--w', paneW(p));
      if (isExtra(p.key)) p.el.hidden = !open;
      if (p.split) p.split.hidden = !(open && above);
      above ||= open;
    }
    sb.classList.toggle('has-extra', Object.values(extraOpen).some(Boolean));
    sb.classList.toggle('no-tree', !s.tree);
    sb.classList.toggle('no-details', !s.details);
    sb.classList.toggle('no-console', !s.console);
    for (const b of document.querySelectorAll('#work-mode [data-mode]')) b.setAttribute('aria-checked', String(b.dataset.mode === work));
    requestAnimationFrame(() => app.sceneTree.render());
    app.syncToolbar();
  }

  /** Mostrar u ocultar un panel (Escena, Detalles, Consola). */
  function setPanel(key, open) {
    settings()[key] = open;
    app.saveSettings();
    applyLayout();
  }

  /**
   * Mostrar u ocultar un panel de ayuda o los ajustes ('quick', 'ref', 'prefs').
   * En el móvil se ven en la pestaña Detalles.
   */
  function togglePanel(key, show = !extraOpen[key]) {
    const el = SIDE_PANES.find((p) => p.key === key).el;
    const had = el.contains(document.activeElement);
    extraOpen[key] = show;
    if (show && key === 'prefs') app.syncSettingsPane();
    applyLayout();
    if (show) {
      if (app.isMobile()) app.setPane('details');
      // con teclado físico, la referencia se abre lista para buscar
      if (key === 'ref' && matchMedia('(pointer: fine)').matches) $('#ref-search').select();
    } else if (had) document.activeElement?.blur();
  }

  /** El panel flotante abierto (el que tiene el foco, si focused), o undefined. */
  const openExtra = ({ focused = false } = {}) => SIDE_PANES.find((p) => isExtra(p.key) && extraOpen[p.key] && (!focused || p.el.contains(document.activeElement)));

  /** Tras cambiar el tamaño de las zonas, el dibujo se vuelve a encuadrar. */
  function relayout() {
    app.saveSettings();
    applyLayout();
    requestAnimationFrame(() => app.viewer.fit());
  }

  /** Qué se ve en el centro: 'code', 'both' o 'view'. */
  function setWork(mode) {
    if (settings().work === mode) return;
    settings().work = mode;
    relayout();
    // el editor vuelve a medir su sitio al aparecer
    if (mode !== 'view') requestAnimationFrame(() => app.editor.layout());
  }

  /** La columna de detalles: se abre al seleccionar, se puede cerrar. */
  function openDetails(open) {
    if (settings().details === open) return;
    setPanel('details', open);
  }

  $('#details-close').addEventListener('click', () => (app.isMobile() ? app.setPane('view') : setPanel('details', false)));
  $('#tree-close').addEventListener('click', () => setPanel('tree', false));
  $('#console-close').addEventListener('click', () => setPanel('console', false));
  $('#quick-close').addEventListener('click', () => togglePanel('quick', false));
  $('#ref-close').addEventListener('click', () => togglePanel('ref', false));
  $('#prefs-close').addEventListener('click', () => togglePanel('prefs', false));
  for (const b of document.querySelectorAll('#work-mode [data-mode]')) b.addEventListener('click', () => setWork(b.dataset.mode));
  // flechas dentro del selector (es un grupo de opciones)
  $('#work-mode').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const modes = ['code', 'both', 'view'];
    const i = (modes.indexOf(settings().work) + (e.key === 'ArrowRight' ? 1 : 2)) % 3;
    setWork(modes[i]);
    $(`#work-mode [data-mode="${modes[i]}"]`).focus();
    e.preventDefault();
  });

  // Separadores arrastrables (editor | visor | lateral, y escena / detalles / consola)
  function splitter(el, onMove) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
      const move = (ev) => {
        onMove(ev);
        applyLayout();
      };
      const up = () => {
        el.classList.remove('dragging');
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        app.saveSettings();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
    });
  }
  splitter($('#split'), (ev) => {
    const r = $('main').getBoundingClientRect();
    // ancho del código: desde el borde exterior de su zona hasta el puntero
    const w = ev.clientX - r.left;
    settings().leftPct = Math.min(75, Math.max(15, (w / r.width) * 100));
  });
  // doble clic en el separador: mitad y mitad
  $('#split').addEventListener('dblclick', () => {
    const m = $('main').getBoundingClientRect();
    const center = ($('.left').getBoundingClientRect().left + $('.right').getBoundingClientRect().right) / 2;
    settings().leftPct = ((center - m.left) / m.width) * 100;
    relayout();
  });
  splitter($('#split-details'), (ev) => {
    const r = $('main').getBoundingClientRect();
    // desde el puntero hasta la barra de actividad
    settings().detailsW = Math.round(Math.min(r.width * 0.5, Math.max(220, $('#activity').getBoundingClientRect().left - ev.clientX)));
  });
  // Separadores del lateral: reparten entre los dos paneles que separan el alto
  // que ocupan juntos (los demás no cambian)
  for (const [i, p] of SIDE_PANES.entries()) {
    if (!p.split) continue;
    splitter(p.split, (ev) => {
      const a = SIDE_PANES.slice(0, i).reverse().find((q) => paneOpen(q.key));
      if (!a) return;
      const ra = a.el.getBoundingClientRect();
      const total = ra.height + p.el.getBoundingClientRect().height;
      const MIN = 60;
      const ha = Math.min(total - MIN, Math.max(MIN, ev.clientY - ra.top - 1));
      const sum = paneW(a) + paneW(p);
      const round = (x) => Math.round(x * 1000) / 1000;
      settings().paneW = { ...settings().paneW, [a.key]: round((sum * ha) / total), [p.key]: round((sum * (total - ha)) / total) };
    });
  }

  return { extraOpen, applyLayout, setPanel, togglePanel, openExtra, relayout, setWork, openDetails };
}

// Dibujos: una pestaña por dibujo y «+» para crear otro.
// Los dibujos se guardan solos en este navegador (docs.js). Cerrar una pestaña
// borra el dibujo; «Recuperar» (en la barra de estado y en el menú «+») lo
// devuelve a su sitio. También: abrir y descargar .js, soltar un archivo en la
// ventana y los enlaces para compartir (#code=…).
import { icon } from '../icons.js';
import { escapeHtml } from '../html.js';
import { fileName } from '../docs.js';
import { shareUrl, readShareHash } from '../share.js';
import { useLF } from '../editor.js';
import { EXAMPLES } from '../examples.js';

const NEW_DOC = ''; // sin size(): el lienzo se ajusta a lo que se dibuje

/**
 * Monta las pestañas. app da lo que necesitan de la página:
 * docs, editor, model, hint(text, action), saveFile(blob, name),
 * requestRun(immediate), resetForDoc() (deseleccionar, herramienta Seleccionar…),
 * fitOnNextRun() y updatePreviewBar().
 * current: el id del dibujo abierto al arrancar.
 */
export function initDocTabs(app, current) {
  const { docs, editor, model, hint } = app;
  const $ = (sel) => document.querySelector(sel);
  const docTabs = $('#doc-tabs');
  const newBtn = $('#doc-new');
  const newMenu = $('#new-menu');
  const tabMenu = $('#tab-menu');
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.js,.txt,.mjs,text/javascript,text/plain';
  fileInput.hidden = true;
  document.body.appendChild(fileInput);
  let currentDoc = current;
  let lastClosed = null; // el último dibujo cerrado (con su código), para «Recuperar»
  let renaming = null; // id del dibujo cuya pestaña se está renombrando
  let tabMenuFor = null; // id del dibujo del menú contextual

  const docName = () => docs.get(currentDoc)?.name || 'Dibujo';
  function syncDocName() {
    renderTabs();
    app.updatePreviewBar();
    document.title = `${docName()} · Trazo`;
  }

  function renderTabs() {
    docTabs.innerHTML = docs
      .tabs()
      .map((d) => {
        const cur = d.id === currentDoc;
        const name = escapeHtml(d.name);
        const label =
          renaming === d.id
            ? `<input class="dt-input" value="${name}" aria-label="Nombre del dibujo" spellcheck="false">`
            : `<span class="dt-name">${name}</span>`;
        return (
          `<div class="tab doc-tab${cur ? ' cur' : ''}" role="tab" aria-selected="${cur}" tabindex="${cur ? 0 : -1}" data-id="${d.id}" ` +
          `title="${name} · doble clic: renombrar · clic derecho: más opciones"><span class="dt-ico" aria-hidden="true">${icon('bezier')}</span>${label}` +
          `<button type="button" class="icon-btn small dt-close" tabindex="-1" aria-label="Cerrar ${name}" title="Cerrar">${icon('close')}</button></div>`
        );
      })
      .join('');
    const inp = docTabs.querySelector('.dt-input');
    if (inp) {
      inp.focus();
      inp.select();
    } else docTabs.querySelector('.doc-tab.cur')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const focusCurrentTab = () => docTabs.querySelector('.doc-tab.cur')?.focus();

  /** Abre otro dibujo: su código sustituye al del editor (el anterior ya está guardado). */
  function openDoc(id) {
    if (!docs.get(id)) return;
    docs.save(currentDoc, model.getValue());
    currentDoc = id;
    docs.setCurrent(id);
    app.resetForDoc();
    app.fitOnNextRun();
    model.setValue(docs.load(id)); // el historial de deshacer empieza de nuevo
    useLF(model);
    editor.revealLine(1); // el cursor queda al final (ver onDidChangeContent)
    app.requestRun(true);
    syncDocName();
  }

  function newDoc() {
    openDoc(docs.create('Dibujo', NEW_DOC));
    editor.setPosition({ lineNumber: model.getLineCount(), column: 1 });
    hint(`Dibujo nuevo «${docName()}»`);
  }

  function loadExample(id) {
    const ex = EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    // si ya se abrió y no se ha tocado, se vuelve a esa pestaña en vez de repetirla
    const again = docs.pristineExample(ex.id, ex.code);
    openDoc(again ? again.id : docs.create(ex.title, ex.code, { example: ex.id }));
    hint(`Ejemplo «${ex.title}» abierto en una pestaña nueva`);
  }

  /** Cierra la pestaña: borra el dibujo y abre el de al lado (o uno vacío si era el único). */
  function closeDoc(id) {
    const tabs = docs.tabs();
    const i = tabs.findIndex((d) => d.id === id);
    if (i < 0) return;
    lastClosed = docs.remove(id);
    if (id === currentDoc) {
      const next = tabs[i + 1] || tabs[i - 1];
      openDoc(next ? next.id : docs.create('Dibujo', NEW_DOC));
    } else renderTabs();
    hint(`Cerrado «${lastClosed.name}»`, { label: 'Recuperar', run: restoreClosed });
  }

  function restoreClosed() {
    if (!lastClosed) return;
    const id = docs.restore(lastClosed);
    lastClosed = null;
    openDoc(id);
    hint(`Recuperado «${docName()}»`);
  }

  function duplicateDoc(id) {
    const n = docs.duplicate(id);
    if (!n) return;
    openDoc(n);
    hint(`Copia «${docName()}» abierta en una pestaña nueva`);
  }

  function saveDocFile(id = currentDoc) {
    const code = id === currentDoc ? model.getValue() : docs.load(id);
    app.saveFile(new Blob([code], { type: 'text/javascript' }), fileName(docs.get(id)?.name));
  }

  async function openDocFile(file) {
    if (!file) return;
    if (file.size > 2e6) return hint('El archivo es demasiado grande para ser un dibujo');
    let text;
    try {
      text = await file.text();
    } catch (e) {
      return hint(`No se pudo leer «${file.name}»: ${e.message}`);
    }
    openDoc(docs.create(file.name.replace(/\.[^.]+$/, '') || 'Dibujo', text));
    hint(`Abierto «${file.name}» en una pestaña nueva`);
  }

  /** Copia un enlace que lleva dentro el código del dibujo: quien lo abre lo ve en una pestaña nueva. */
  async function copyShareLink(id = currentDoc) {
    const code = id === currentDoc ? model.getValue() : docs.load(id);
    const name = docs.get(id)?.name || '';
    let url;
    try {
      url = await shareUrl(location, code, name);
    } catch (e) {
      return hint(`No se pudo crear el enlace: ${e.message}`);
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // sin permiso para el portapapeles: se muestra para copiarlo a mano
      return hint('No se pudo copiar el enlace: cópialo de aquí', { label: 'Ver enlace', run: () => window.prompt('Enlace del dibujo', url) });
    }
    hint(url.length > 8000 ? `Enlace de «${name}» copiado (es muy largo: algunos sitios podrían cortarlo)` : `Enlace de «${name}» copiado: quien lo abra verá el dibujo`);
  }

  /** Si la página se abrió con un enlace compartido (#code=…), abre ese dibujo en una pestaña nueva. */
  async function openShared() {
    let shared;
    try {
      shared = await readShareHash(location.hash);
    } catch (e) {
      history.replaceState(null, '', location.pathname + location.search);
      return hint(e.message);
    }
    if (!shared) return;
    // se quita del # para que recargar no lo abra otra vez
    history.replaceState(null, '', location.pathname + location.search);
    docs.save(currentDoc, model.getValue());
    const again = docs.list().find((d) => docs.load(d.id) === shared.code);
    openDoc(again ? again.id : docs.create(shared.name || 'Compartido', shared.code));
    hint(again ? `«${docName()}» ya estaba abierto` : `Dibujo compartido «${docName()}» abierto en una pestaña nueva`);
  }
  openShared();
  window.addEventListener('hashchange', openShared);

  fileInput.addEventListener('change', () => {
    openDocFile(fileInput.files[0]);
    fileInput.value = '';
  });
  // soltar un .js en la ventana lo abre como dibujo nuevo
  window.addEventListener('dragover', (e) => {
    if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (!f || !/\.(m?js|txt)$/i.test(f.name)) return;
    e.preventDefault();
    openDocFile(f);
  });

  // Renombrar en la propia pestaña
  function startRename(id) {
    renaming = id;
    renderTabs();
  }
  function finishRename(save) {
    const inp = docTabs.querySelector('.dt-input');
    if (!renaming || !inp) return;
    if (save) docs.rename(renaming, inp.value);
    renaming = null; // antes de repintar: quitar el campo dispara su focusout
    syncDocName();
    focusCurrentTab();
  }

  docTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.doc-tab');
    if (!tab || e.target.closest('.dt-input')) return;
    if (e.target.closest('.dt-close')) closeDoc(tab.dataset.id);
    else if (tab.dataset.id !== currentDoc) openDoc(tab.dataset.id);
  });
  docTabs.addEventListener('auxclick', (e) => {
    const tab = e.target.closest('.doc-tab');
    if (tab && e.button === 1) closeDoc(tab.dataset.id); // botón central, como en el navegador
  });
  docTabs.addEventListener('dblclick', (e) => {
    const tab = e.target.closest('.doc-tab');
    if (tab && !e.target.closest('.dt-close, .dt-input')) startRename(tab.dataset.id);
  });
  docTabs.addEventListener('contextmenu', (e) => {
    const tab = e.target.closest('.doc-tab');
    if (!tab || e.target.closest('.dt-input')) return;
    e.preventDefault();
    const r = tab.getBoundingClientRect();
    // con la tecla de menú no hay posición del puntero: bajo la pestaña
    openTabMenu(tab.dataset.id, e.clientX || r.left, e.clientX ? e.clientY : r.bottom);
  });
  // las pestañas tienen sus propias teclas (ui/keys.js no las toca)
  docTabs.addEventListener('keydown', (e) => {
    if (e.target.closest('.dt-input')) {
      // preventDefault: si no, el mismo Enter llegaría a la pestaña que recibe el foco
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        finishRename(e.key === 'Enter');
      }
      return;
    }
    const tabs = docs.tabs();
    const i = tabs.findIndex((d) => d.id === currentDoc);
    const go = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (go != null) {
      e.preventDefault();
      const t = tabs[Math.max(0, Math.min(tabs.length - 1, go))];
      if (t.id !== currentDoc) openDoc(t.id);
      focusCurrentTab();
    } else if (e.key === 'F2' || e.key === 'Enter') {
      e.preventDefault();
      startRename(currentDoc);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      closeDoc(currentDoc);
      focusCurrentTab();
    }
  });
  docTabs.addEventListener('focusout', (e) => {
    if (e.target.closest?.('.dt-input')) setTimeout(() => finishRename(true), 0);
  });
  // la rueda del ratón desplaza las pestañas en horizontal
  docTabs.addEventListener(
    'wheel',
    (e) => {
      if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      docTabs.scrollLeft += e.deltaY;
      e.preventDefault();
    },
    { passive: false },
  );

  // Menús emergentes de las pestañas: «+» (nuevo dibujo) y el contextual
  function placeMenu(menu, x, y) {
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4))}px`;
  }
  function menuKeys(menu, e, close) {
    const items = [...menu.querySelectorAll('button')];
    const k = items.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(k + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    }
  }

  function toggleNewMenu(show = newMenu.hidden) {
    newMenu.hidden = !show;
    newBtn.setAttribute('aria-expanded', String(show));
    if (!show) return;
    closeTabMenu();
    const item = (attrs, title, text) => `<button type="button" class="menu-item" role="menuitem" ${attrs}><b>${title}</b><span>${text}</span></button>`;
    newMenu.innerHTML =
      item('data-new="empty"', 'Vacío', 'Sin código: el lienzo se ajusta a lo que dibujes') +
      '<div class="menu-label sec-title">A partir de un ejemplo</div>' +
      EXAMPLES.map((ex) => item(`data-new="ex:${ex.id}"`, escapeHtml(ex.title), escapeHtml(ex.text))).join('') +
      '<hr class="sep">' +
      item('data-new="file"', 'Abrir un archivo .js…', 'De tu equipo (también puedes soltarlo en la ventana)') +
      (lastClosed ? item('data-new="restore"', `Recuperar «${escapeHtml(lastClosed.name)}»`, 'El último dibujo cerrado') : '');
    const r = newBtn.getBoundingClientRect();
    placeMenu(newMenu, r.left, r.bottom + 4);
    newMenu.querySelector('button').focus();
  }
  newBtn.addEventListener('click', () => toggleNewMenu());
  newMenu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-new]');
    if (!b) return;
    const what = b.dataset.new;
    toggleNewMenu(false);
    if (what === 'empty') newDoc();
    else if (what === 'file') fileInput.click();
    else if (what === 'restore') restoreClosed();
    else loadExample(what.slice(3));
  });
  newMenu.addEventListener('keydown', (e) =>
    menuKeys(newMenu, e, () => {
      toggleNewMenu(false);
      newBtn.focus();
    }),
  );

  function openTabMenu(id, x, y) {
    toggleNewMenu(false);
    tabMenuFor = id;
    const item = (act, ico, label) => `<button type="button" class="menu-item" role="menuitem" data-act="${act}">${icon(ico)}<b>${label}</b></button>`;
    tabMenu.innerHTML =
      item('rename', 'pencil', 'Renombrar') + item('dup', 'copy', 'Duplicar') + item('save', 'download', 'Descargar .js') + item('link', 'link', 'Copiar enlace') + '<hr class="sep">' + item('close', 'close', 'Cerrar');
    tabMenu.hidden = false;
    placeMenu(tabMenu, x, y);
    tabMenu.querySelector('button').focus();
  }
  function closeTabMenu() {
    tabMenu.hidden = true;
    tabMenuFor = null;
  }
  tabMenu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    const id = tabMenuFor;
    if (!b || !id) return;
    closeTabMenu();
    const act = b.dataset.act;
    if (act === 'rename') startRename(id);
    else if (act === 'dup') duplicateDoc(id);
    else if (act === 'save') saveDocFile(id);
    else if (act === 'link') copyShareLink(id);
    else if (act === 'close') closeDoc(id);
  });
  tabMenu.addEventListener('keydown', (e) =>
    menuKeys(tabMenu, e, () => {
      closeTabMenu();
      focusCurrentTab();
    }),
  );
  document.addEventListener('pointerdown', (e) => {
    // el visor no toma el foco: sin esto, Supr tras tocar una figura cerraría la pestaña
    if (docTabs.contains(document.activeElement) && !docTabs.contains(e.target)) document.activeElement.blur();
    if (!newMenu.hidden && !newMenu.contains(e.target) && !newBtn.contains(e.target)) toggleNewMenu(false);
    if (!tabMenu.hidden && !tabMenu.contains(e.target)) closeTabMenu();
  });
  window.addEventListener('resize', () => {
    toggleNewMenu(false);
    closeTabMenu();
  });
  syncDocName();

  return {
    /** El id del dibujo abierto. */
    get current() {
      return currentDoc;
    },
    docName,
    toggleNewMenu,
  };
}

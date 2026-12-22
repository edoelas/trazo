// La barra de herramientas de arriba y la barra de actividad (borde derecho):
// los botones, sus desplegables de formas de dibujar, los tooltips con el
// atajo y la sección de Ajustes que elige qué botones se ven. Qué hace cada
// botón lo decide quien llama (main.js): aquí solo se pinta y se reparte.
//
// Cada acción es { id, icon, label, short?, key?, pressed?(), run(), variants? }.
// Los grupos de la barra son { id, title, items, mobile? } o 'spacer'.
import { icon } from '../icons.js';
import { keyLabel } from './keys.js';

/**
 * Monta las barras. De app usa: settings y saveSettings().
 * - groups: los grupos de la barra de arriba;
 * - activity: los botones de la barra de actividad (help: true, en el segundo bloque);
 * - extra: acciones sin botón (solo atajo);
 * - slotVariant(slot): la forma elegida en un botón con desplegable.
 */
export function initToolbar(app, { groups, activity, extra = [], slotVariant }) {
  const $ = (sel) => document.querySelector(sel);
  const bar = $('#toolbar');

  // todas las acciones, con el grupo en el que salen en la ayuda de los atajos
  const actions = [
    ...groups.filter((g) => g !== 'spacer').flatMap((g) => g.items.flatMap((a) => (a.variants ? [a, ...a.variants] : [a])).map((a) => ((a.group ??= g.title), a))),
    ...activity.map((a) => ((a.group ??= 'Paneles'), a)),
    ...extra,
  ];
  const find = (id) => actions.find((a) => a.id === id);

  const button = (a) =>
    `<button class="icon-btn" id="${a.id}" aria-label="${a.label}" data-tip="${a.label}" data-key="${keyLabel(a.key || '')}" ${a.pressed ? 'aria-pressed="false"' : ''}>${icon(a.icon)}</button>`;

  // la barra de actividad: dos bloques, los paneles del lateral y la ayuda
  $('#activity').innerHTML = [activity.filter((a) => !a.help), activity.filter((a) => a.help)].map((g) => `<div class="tb-group">${g.map(button).join('')}</div>`).join('');
  for (const a of activity) $('#' + a.id).addEventListener('click', () => a.run());

  // La barra se pinta según los ajustes: settings.tbHidden guarda los grupos y
  // botones ocultos (así los botones nuevos aparecen sin tocar nada). Los atajos
  // funcionan aunque el botón esté oculto.
  const visible = (id) => !app.settings.tbHidden.includes(id);
  function render(doSync = true) {
    const shown = groups
      .map((g) => (g === 'spacer' || g.mobile ? g : { ...g, items: g.items.filter((a) => visible(a.id)) }))
      .filter((g) => g === 'spacer' || g.mobile || (visible(g.id) && g.items.length));
    bar.innerHTML =
      '<span class="brand">Traz<b>o</b></span>' +
      shown
        .map((g) => {
          if (g === 'spacer') return '<span class="spacer"></span>';
          const items = g.items
            .map((a) => {
              const btn = button(a);
              if (!a.variants) return btn;
              return `<div class="tb-split">${btn}<button type="button" class="tb-more" data-more="${a.id}" aria-haspopup="menu" aria-expanded="false" aria-label="${a.slot?.more || `Otras formas: ${a.short}`}" data-tip="${a.slot?.more || `${a.short}: otras formas de dibujar`}">${icon('caret')}</button></div>`;
            })
            .join('');
          return `<div class="tb-group${g.mobile ? ' tb-mobile' : ''}" role="group" aria-label="${g.title}" data-group="${g.id}">${items}</div>`;
        })
        .join('');
    if (doSync) sync();
  }

  /** Los botones que se quedan pulsados (herramienta, rejilla…) según el estado. */
  function sync() {
    for (const a of actions) if (a.pressed) document.getElementById(a.id)?.setAttribute('aria-pressed', String(!!a.pressed()));
  }

  bar.addEventListener('click', (e) => {
    const more = e.target.closest('[data-more]');
    if (more) {
      toggleVariantMenu(more);
      return;
    }
    const b = e.target.closest('button[id]');
    const a = b && find(b.id);
    if (a) a.run();
  });
  // si no cabe, se desplaza en horizontal; la rueda también la mueve
  bar.addEventListener(
    'wheel',
    (e) => {
      if (bar.scrollWidth <= bar.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      bar.scrollLeft += e.deltaY;
      e.preventDefault();
    },
    { passive: false },
  );

  // Desplegable de formas de dibujar (junto a los botones con flecha)
  const variantMenu = document.createElement('div');
  variantMenu.id = 'variant-menu';
  variantMenu.className = 'menu';
  variantMenu.setAttribute('role', 'menu');
  variantMenu.hidden = true;
  document.body.appendChild(variantMenu);
  let variantFor = null;
  function closeVariantMenu() {
    if (variantMenu.hidden) return;
    variantMenu.hidden = true;
    variantFor?.setAttribute('aria-expanded', 'false');
    variantFor = null;
  }
  function toggleVariantMenu(btn) {
    if (variantFor === btn) return closeVariantMenu();
    closeVariantMenu();
    const a = find(btn.dataset.more);
    if (!a || !a.variants) return;
    const cur = slotVariant(a.slot);
    variantMenu.innerHTML = a.variants
      .map(
        (v) =>
          `<button type="button" class="menu-item" role="menuitemradio" aria-checked="${v === cur}" data-variant="${v.id}">${icon(v.icon)}<b>${v.short}</b><span>${v.help}</span>${v.key ? `<kbd>${v.key}</kbd>` : ''}</button>`,
      )
      .join('');
    variantMenu.hidden = false;
    const r = btn.parentElement.getBoundingClientRect();
    const w = variantMenu.offsetWidth;
    variantMenu.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - w - 4))}px`;
    variantMenu.style.top = `${r.bottom + 4}px`;
    btn.setAttribute('aria-expanded', 'true');
    variantFor = btn;
    variantMenu.querySelector('[aria-checked="true"]')?.focus();
  }
  variantMenu.addEventListener('click', (e) => {
    const it = e.target.closest('[data-variant]');
    if (!it) return;
    const v = find(it.dataset.variant);
    closeVariantMenu();
    v?.run();
  });
  // el menú tiene sus propias teclas (ui/keys.js no las toca)
  variantMenu.addEventListener('keydown', (e) => {
    const items = [...variantMenu.querySelectorAll('.menu-item')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      const b = variantFor;
      closeVariantMenu();
      b?.focus();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!variantMenu.hidden && !variantMenu.contains(e.target) && !e.target.closest('[data-more]')) closeVariantMenu();
  });
  window.addEventListener('resize', closeVariantMenu);

  // Tooltip con nombre y atajo (ratón y teclado), para cualquier [data-tip]
  const tip = $('#tip');
  function showTip(el) {
    tip.querySelector('.tip-label').textContent = el.dataset.tip;
    tip.querySelector('.tip-key').textContent = el.dataset.key || '';
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    if (el.closest('#activity')) {
      // barra de actividad: a la izquierda del botón
      tip.style.left = Math.max(4, r.left - w - 8) + 'px';
      tip.style.top = r.top + r.height / 2 - tip.offsetHeight / 2 + 'px';
      return;
    }
    tip.style.left = Math.max(4, Math.min(window.innerWidth - w - 4, r.left + r.width / 2 - w / 2)) + 'px';
    tip.style.top = r.bottom + 6 + 'px';
  }
  const hideTip = () => (tip.hidden = true);
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return; // en pantallas táctiles no hay «pasar por encima»
    const el = e.target.closest?.('[data-tip]');
    if (el) showTip(el);
    else hideTip();
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el && el.matches(':focus-visible')) showTip(el);
  });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('pointerdown', hideTip);

  // Ajustes de la barra: una casilla por sección y, dentro, una por botón
  const settingsBox = $('#set-toolbar');
  function renderSettings() {
    settingsBox.innerHTML = groups
      .filter((g) => g !== 'spacer' && !g.mobile)
      .map((g) => {
        const on = visible(g.id);
        return `<div class="tb-config-group" data-tb-group="${g.id}">
        <label class="tb-config-title"><input type="checkbox" data-tb="${g.id}" ${on ? 'checked' : ''} /> ${g.title}</label>
        <div class="tb-config-items">${g.items
          .map(
            (a) =>
              `<label class="tb-config-item" title="${a.label}"><input type="checkbox" data-tb="${a.id}" ${visible(a.id) ? 'checked' : ''} ${!on ? 'disabled' : ''} />${icon(a.icon)}<span>${a.short || a.label.replace(/ \(.*\)$|:.*$/, '')}</span></label>`,
          )
          .join('')}</div>
      </div>`;
      })
      .join('');
  }
  settingsBox.addEventListener('change', (e) => {
    const id = e.target.dataset.tb;
    if (!id) return;
    const hidden = new Set(app.settings.tbHidden);
    if (e.target.checked) hidden.delete(id);
    else hidden.add(id);
    app.settings.tbHidden = [...hidden];
    app.saveSettings();
    render();
    if (groups.some((g) => g.id === id)) renderSettings(); // activa o desactiva sus botones
  });
  $('#reset-toolbar').addEventListener('click', () => {
    app.settings.tbHidden = ['insert'];
    app.saveSettings();
    render();
    renderSettings();
  });

  render(false); // quien llama aún no tiene todo lo que miran los pressed(): sync() llega después
  return {
    actions,
    render,
    sync,
    renderSettings,
    closeVariantMenu,
    get variantOpen() {
      return !variantMenu.hidden;
    },
  };
}

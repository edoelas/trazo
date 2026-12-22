// Referencia de la API (F2): generada de las declaraciones y del JSDoc
// (api.d.js), con un buscador.
import { escapeHtml } from '../html.js';

// en las descripciones, las llamadas como point(x, y) se ven como código
const prose = (t) => escapeHtml(t).replace(/\b([a-zA-Z][\w.]*\((?:[^()]|\([^()]*\))*\))/g, '<code>$1</code>');

function entry(e) {
  const args = e.params.map((p) => `<span class="${p.optional ? 'opt' : ''}">${escapeHtml(p.optional ? `[${p.name}]` : p.name)}</span>`).join(', ');
  const search = `${e.name} ${e.description} ${e.handles}`.toLowerCase();
  return (
    `<div class="ref-fn" data-search="${escapeHtml(search)}">` +
    `<code class="ref-sig"><b>${escapeHtml(e.name)}</b>(${args})</code>` +
    (e.description ? `<p>${prose(e.description)}</p>` : '') +
    (e.examples.length ? `<pre class="ref-ex">${escapeHtml(e.examples.join('\n'))}</pre>` : '') +
    (e.handles ? `<p class="note ref-handles">Tiradores: ${escapeHtml(e.handles)}</p>` : '') +
    `</div>`
  );
}
const group = (g) => `<section class="ref-group"><h3 class="sec-title">${escapeHtml(g.title)}</h3>${g.note ? `<p class="note ref-note">${prose(g.note)}</p>` : ''}${g.entries.map(entry).join('')}</section>`;

/** El HTML de toda la referencia y cuántas funciones tiene. */
export function referenceHtml(reference) {
  const html = reference.map((p) => `<section class="ref-part"><h2>${p.title}</h2><p class="note ref-note">${prose(p.note)}</p>${p.groups.map(group).join('')}</section>`).join('');
  const total = reference.reduce((n, p) => n + p.groups.reduce((m, g) => m + g.entries.length, 0), 0);
  return { html, total };
}

/** ¿Encaja la búsqueda? Cada palabra tiene que aparecer en el nombre, la descripción o los tiradores. */
export const matchesSearch = (search, query) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => search.includes(w));

/** Pinta la referencia en su panel y monta el buscador. */
export function initReference(reference) {
  const $ = (sel) => document.querySelector(sel);
  const body = $('#help-body');
  const { html, total } = referenceHtml(reference);
  body.innerHTML = html;
  const count = $('#ref-count');
  count.textContent = `${total} funciones`;
  $('#ref-search').addEventListener('input', (e) => {
    const q = e.target.value;
    const any = q.trim().length > 0;
    let shown = 0;
    for (const fn of body.querySelectorAll('.ref-fn')) {
      const hit = matchesSearch(fn.dataset.search, q);
      fn.hidden = !hit;
      if (hit) shown++;
    }
    for (const sec of body.querySelectorAll('.ref-group, .ref-part')) sec.hidden = !sec.querySelector('.ref-fn:not([hidden])');
    body.classList.toggle('filtered', any);
    $('#ref-empty').hidden = shown > 0;
    count.textContent = any ? `${shown} de ${total}` : `${total} funciones`;
  });
}

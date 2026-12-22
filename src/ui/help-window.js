// Una copia de un panel de ayuda en una ventana aparte, para tenerla al lado
// mientras se dibuja. Es una copia estática: con los mismos estilos y tema, sin
// la búsqueda; la referencia va entera aunque se esté filtrando.
import { escapeHtml } from '../html.js';

/** Abre la ventana con el panel; null si el navegador no la dejó abrir. */
export function openHelpWindow(pane, title) {
  const w = window.open('', '_blank', 'popup,width=620,height=800');
  if (!w) return null;
  const body = pane.querySelector('.pane-body').cloneNode(true);
  for (const el of body.querySelectorAll('.ref-fn, .ref-group, .ref-part')) el.hidden = false;
  body.querySelector('#ref-empty')?.remove();
  for (const el of body.querySelectorAll('[id]')) el.removeAttribute('id');
  body.querySelector('.filtered')?.classList.remove('filtered');
  // estilos: los <style> (desarrollo) y las hojas enlazadas, con su dirección completa
  const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')]
    .map((n) => (n.tagName === 'LINK' ? `<link rel="stylesheet" href="${escapeHtml(n.href)}">` : n.outerHTML))
    .join('');
  const attrs = [...document.documentElement.attributes].map((a) => ` ${a.name}="${escapeHtml(a.value)}"`).join('');
  w.document.open();
  w.document.write(
    `<!DOCTYPE html><html${attrs}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)} · Trazo</title>${styles}</head>` +
      `<body class="help-window"><h1 class="help-window-title">${escapeHtml(title)}</h1>${body.outerHTML}</body></html>`,
  );
  w.document.close();
  return w;
}

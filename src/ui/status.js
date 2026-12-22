// Barra de estado (el resultado de la ejecución y los avisos breves) y consola.
import { escapeHtml } from '../html.js';

/** Monta la barra de estado y la consola. De app usa: lastRun y revealLine(line). */
export function initStatus(app) {
  const $ = (sel) => document.querySelector(sel);
  let hintTimer = null;

  /** Aviso breve en la barra de estado; `action` ({ label, run }) añade un botón (p. ej. «Recuperar»). */
  function hint(text, action) {
    const el = $('#hint');
    // el texto va aparte: si no cabe se recorta (completo al pasar el ratón) y el botón sigue a la vista
    el.textContent = '';
    el.title = text || '';
    if (text) {
      const t = document.createElement('span');
      t.className = 'hint-text';
      t.textContent = text;
      el.append(t);
    }
    if (text && action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-sm hint-act';
      b.textContent = action.label;
      b.addEventListener('click', () => {
        hint('');
        action.run();
      });
      el.append(b);
    }
    clearTimeout(hintTimer);
    if (text) hintTimer = setTimeout(() => ((el.textContent = ''), (el.title = '')), action ? 10000 : 6000);
  }

  // Un fallo del programa (no del dibujo ni una edición imposible): se avisa en
  // la interfaz, no solo en la consola del navegador.
  function internalError(e, what) {
    console.error(e);
    hint(`Error interno al ${what}: ${e?.message || e}`, { label: 'Entendido', run: () => {} });
  }

  function setStatus(text, error = false) {
    const el = $('#status');
    el.textContent = text;
    el.classList.toggle('error', error);
  }

  function setRunning(on) {
    $('#status').classList.toggle('running', on);
  }

  function showConsole(logs, error) {
    const el = $('#console');
    const run = app.lastRun;
    const line = (loc) => (loc != null && run ? run.calls.get(loc)?.loc.start.line : null);
    const rows = logs.map((l) => {
      const ln = line(l.loc);
      return `<div class="log ${l.level}">${ln ? `<a class="link" data-line="${ln}">${ln}</a>` : '<span></span>'}<pre>${escapeHtml(l.text)}</pre></div>`;
    });
    if (error) {
      rows.push(
        `<div class="log error">${error.line ? `<a class="link" data-line="${error.line}">${error.line}</a>` : '<span></span>'}<pre>${escapeHtml(
          `${error.name}: ${error.message}`,
        )}</pre></div>`,
      );
    }
    $('#sidebar').classList.toggle('has-logs', rows.length > 0);
    const nWarn = logs.filter((l) => l.level === 'warn').length;
    const nErr = logs.filter((l) => l.level === 'error').length + (error ? 1 : 0);
    const nMsg = logs.length - nWarn - logs.filter((l) => l.level === 'error').length;
    const plural = (n, one, many) => n && `${n} ${n === 1 ? one : many}`;
    const parts = [plural(nErr, 'error', 'errores'), plural(nWarn, 'aviso', 'avisos'), plural(nMsg, 'mensaje', 'mensajes')].filter(Boolean);
    const info = $('#console-info');
    info.textContent = parts.join(' · ');
    info.classList.toggle('has-error', nErr > 0);
    info.classList.toggle('has-warn', !nErr && nWarn > 0);
    el.innerHTML = rows.join('') || '<div class="log muted"><span></span><pre>Consola vacía · escribe aquí con console.log(...)</pre></div>';
    el.scrollTop = el.scrollHeight;
  }
  $('#console').addEventListener('click', (e) => {
    const a = e.target.closest('[data-line]');
    if (a) app.revealLine(Number(a.dataset.line));
  });

  return { hint, internalError, setStatus, setRunning, showConsole };
}

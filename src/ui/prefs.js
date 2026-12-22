// Panel de Ajustes: tema, contraste, tamaño, margen y cotas del PNG, rejilla,
// escala de exportación y (lo pinta ui/toolbar.js) qué botones se ven.

/**
 * Monta el panel. De app usa: settings, saveSettings(), applyAppearance(),
 * applyViewOptions(), requestRun(), updatePreviewBar() y renderToolbarSettings().
 */
export function initPrefs(app) {
  const $ = (sel) => document.querySelector(sel);
  const pane = $('#prefs-pane');
  const s = () => app.settings;

  /** Pone en el panel los valores actuales. */
  function sync() {
    pane.querySelectorAll('[name="theme"]').forEach((r) => r.setAttribute('aria-checked', String(r.value === s().theme)));
    $('#set-contrast').checked = s().contrast;
    $('#set-large').checked = s().large;
    $('#set-margin').value = s().margin;
    $('#set-dims').value = s().dimScale;
    $('#set-grid-size').value = String(s().gridSize);
    $('#set-scale').value = String(s().scale);
    app.renderToolbarSettings();
  }

  pane.querySelectorAll('[name="theme"]').forEach((r) =>
    r.addEventListener('click', () => {
      s().theme = r.value;
      s().themeChosen = true;
      sync();
      app.applyAppearance();
    }),
  );
  $('#set-contrast').addEventListener('change', (e) => {
    s().contrast = e.target.checked;
    app.saveSettings();
    app.applyAppearance();
  });
  $('#set-large').addEventListener('change', (e) => {
    s().large = e.target.checked;
    app.saveSettings();
    app.applyAppearance();
  });
  $('#set-margin').addEventListener('input', (e) => {
    const m = Number(e.target.value);
    if (!Number.isFinite(m) || m < 0) return;
    s().margin = m;
    app.saveSettings();
    // la escena se construye siempre igual (runner): se vuelve a ejecutar con el margen nuevo
    app.requestRun();
  });
  $('#set-dims').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (!Number.isFinite(v) || v <= 0) return;
    s().dimScale = v;
    app.saveSettings();
    app.requestRun();
  });
  $('#set-grid-size').addEventListener('change', (e) => {
    s().gridSize = Number(e.target.value);
    app.saveSettings();
    app.applyViewOptions();
  });
  $('#set-scale').addEventListener('change', (e) => {
    s().scale = Number(e.target.value);
    app.saveSettings();
    app.updatePreviewBar();
  });

  return { sync };
}

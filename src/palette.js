// La paleta de la interfaz: una sola fuente, las variables CSS del tema
// (src/style.css). El visor (canvas) y el editor (Monaco) no entienden
// variables CSS, así que las leen de aquí y no llevan colores propios.

const TOKENS = [
  'bg', 'panel', 'panel-2', 'field', 'hover', 'sel', 'line', 'zone', 'edge', 'muted', 'text', 'ink',
  'accent', 'accent-dark', 'dim', 'mark', 'warn', 'error', 'logo', 'guide', 'syn-kw', 'syn-str',
];

const camel = (s) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase());

/** Los colores del tema activo: { bg, panel, panel2, …, synKw, synStr, dark, contrast, lineW }. */
export function readPalette(root = document.documentElement) {
  const cs = getComputedStyle(root);
  const p = Object.fromEntries(TOKENS.map((n) => [camel(n), cs.getPropertyValue(`--${n}`).trim()]));
  p.dark = cs.colorScheme === 'dark' || root.dataset.theme === 'dark';
  p.contrast = root.dataset.contrast === 'high';
  p.lineW = Number(cs.getPropertyValue('--v-line').trim()) || 1; // grosor de las líneas del visor
  return p;
}

/** #rrggbb (o #rgb) con transparencia a (0–1): #rrggbbaa, que entienden el canvas y Monaco. */
export function alpha(hex, a) {
  let h = String(hex).trim().replace(/^#/, '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return hex;
  return `#${h}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0')}`;
}

/** Colores del visor a partir de la paleta. */
export function viewerTheme(p, ui = 1) {
  const hc = p.contrast;
  return {
    bg: p.bg,
    docBorder: p.muted,
    gridMinor: alpha(p.text, hc ? 0.28 : 0.08),
    gridMajor: alpha(p.accent, hc ? 0.55 : 0.22),
    gridAxis: alpha(p.accent, hc ? 1 : 0.55),
    accent: p.accent,
    accentDark: p.accentDark,
    onAccent: p.dark ? p.bg : p.field, // texto e iconos sobre un acento
    highlight: p.warn,
    defined: p.accentDark, // punto definido del todo por las restricciones
    handleFill: p.field,
    handleOff: alpha(p.field, 0.35), // tirador que no se puede mover
    disabled: p.edge,
    labelHalo: p.panel,
    ruler: p.panel2,
    rulerFg: p.muted,
    rulerLine: p.zone,
    guideLine: p.guide,
    dim: p.dim,
    overflow: p.error,
    exportZone: alpha(p.muted, 0.5),
    line: p.lineW,
    ui,
  };
}

/** Tema de Monaco a partir de la paleta (claro u oscuro; el alto contraste usa los de Monaco). */
export function editorTheme(p) {
  const c = (x) => String(x).replace(/^#/, '');
  return {
    base: p.dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: c(p.synKw) },
      { token: 'string', foreground: c(p.synStr) },
      { token: 'number', foreground: c(p.warn) },
      { token: 'comment', foreground: c(p.muted), fontStyle: 'italic' },
      { token: 'identifier', foreground: c(p.text) },
      { token: 'type.identifier', foreground: c(p.accent) },
      { token: 'delimiter', foreground: c(p.muted) },
      { token: 'regexp', foreground: c(p.guide) },
    ],
    colors: {
      'editor.background': p.panel,
      'editor.foreground': p.text,
      'editor.lineHighlightBackground': p.panel2,
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': alpha(p.mark, 0.55),
      'editor.inactiveSelectionBackground': alpha(p.mark, 0.3),
      'editorCursor.foreground': p.dark ? p.warn : p.text,
      'editorLineNumber.foreground': p.edge,
      'editorLineNumber.activeForeground': p.muted,
      'editorIndentGuide.background1': p.line,
      'editorWidget.background': p.panel2,
      'editorWidget.border': p.ink,
      'editorSuggestWidget.background': p.panel,
      'editorSuggestWidget.border': p.ink,
      // la sugerencia elegida, como lo elegido en las listas (--sel); en el
      // oscuro, --hover, porque --sel apenas se distingue del fondo del panel
      'editorSuggestWidget.selectedBackground': p.dark ? p.hover : p.sel,
      'editorSuggestWidget.selectedForeground': p.text,
      'editorSuggestWidget.highlightForeground': p.accent,
      'editorSuggestWidget.focusHighlightForeground': p.accent,
      'list.activeSelectionBackground': p.dark ? p.hover : p.sel,
      'list.activeSelectionForeground': p.text,
      'list.hoverBackground': p.hover,
      'editorHoverWidget.background': p.panel,
      'editorHoverWidget.border': p.ink,
      'scrollbarSlider.background': alpha(p.edge, 0.4),
      'scrollbarSlider.hoverBackground': alpha(p.edge, 0.6),
    },
  };
}

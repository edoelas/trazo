// Monaco: configuración, autocompletado de la API, selector de color en línea
// y utilidades para aplicar ediciones generadas por el visor.

import * as monaco from './monaco.js';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';
import { API_DTS } from './api.d.js';
import { parseColor, formatColor } from './color.js';
import { mergeInserts } from './core/edits.js';

self.MonacoEnvironment = {
  getWorker(_id, label) {
    if (label === 'typescript' || label === 'javascript') return new TsWorker();
    return new EditorWorker();
  },
};

const js = monaco.typescript.javascriptDefaults;
js.setCompilerOptions({
  target: monaco.typescript.ScriptTarget.ES2020,
  allowNonTsExtensions: true,
  lib: ['es2020'], // sin DOM: el código no corre en la página
  checkJs: false,
});
js.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: true }); // los errores los da la ejecución
js.addExtraLib(API_DTS, 'ts:filename/trazo.d.ts');

// Selector de color en cada cadena que sea un color CSS
const STRING_RE = /(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
monaco.languages.registerColorProvider('javascript', {
  provideDocumentColors(model) {
    const out = [];
    const text = model.getValue();
    for (const m of text.matchAll(STRING_RE)) {
      const c = parseColor(m[2]);
      if (!c) continue;
      const start = model.getPositionAt(m.index + 1);
      const end = model.getPositionAt(m.index + 1 + m[2].length);
      out.push({
        color: { red: c.r / 255, green: c.g / 255, blue: c.b / 255, alpha: c.a },
        range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
      });
    }
    return out;
  },
  provideColorPresentations(_model, info) {
    const { red, green, blue, alpha } = info.color;
    return [{ label: formatColor({ r: red * 255, g: green * 255, b: blue * 255, a: alpha }) }];
  },
});

const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** Elemento que recibe el texto (y abre el teclado virtual). */
export function editorInput(editor) {
  return editor.getDomNode()?.querySelector('textarea');
}

/**
 * Táctil: con `false` el campo de texto oculto es de solo lectura, así que tocar el código mueve el
 * cursor sin sacar el teclado (inputmode="none" hace que iOS muestre sus propios controles).
 */
export function setTyping(editor, on) {
  const input = editorInput(editor);
  if (input) input.readOnly = !on;
  return input;
}

// Temas del editor a juego con la interfaz: papel crema y tinta (claro) y su
// versión de noche (oscuro). Los de alto contraste son los de Monaco.
const MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
monaco.editor.defineTheme('trazo-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'keyword', foreground: 'b5543c' },
    { token: 'string', foreground: '5f8a4e' },
    { token: 'number', foreground: 'a8741a' },
    { token: 'comment', foreground: '9e978b', fontStyle: 'italic' },
    { token: 'identifier', foreground: '2f2b27' },
    { token: 'type.identifier', foreground: '3f6a99' },
    { token: 'delimiter', foreground: '6e685f' },
    { token: 'regexp', foreground: 'c2569b' },
  ],
  colors: {
    'editor.background': '#faf9f6',
    'editor.foreground': '#2f2b27',
    'editor.lineHighlightBackground': '#f1eee5',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#efd88999',
    'editor.inactiveSelectionBackground': '#efd88955',
    'editorCursor.foreground': '#2f2b27',
    'editorLineNumber.foreground': '#bdb7ab',
    'editorLineNumber.activeForeground': '#6e685f',
    'editorIndentGuide.background1': '#e9e6df',
    'editorWidget.background': '#f0eee8',
    'editorWidget.border': '#2f2b27',
    'editorSuggestWidget.background': '#faf9f6',
    'editorSuggestWidget.border': '#2f2b27',
    // la sugerencia elegida, como lo elegido en las listas (--key-down): gris, con el texto normal
    'editorSuggestWidget.selectedBackground': '#e3ded3',
    'editorSuggestWidget.selectedForeground': '#2f2b27',
    'editorSuggestWidget.highlightForeground': '#3d6690',
    'editorSuggestWidget.focusHighlightForeground': '#3d6690',
    'list.activeSelectionBackground': '#e3ded3',
    'list.activeSelectionForeground': '#2f2b27',
    'list.hoverBackground': '#eceae4',
    'editorHoverWidget.background': '#faf9f6',
    'editorHoverWidget.border': '#2f2b27',
    'scrollbarSlider.background': '#aaa49866',
    'scrollbarSlider.hoverBackground': '#aaa49899',
  },
});
monaco.editor.defineTheme('trazo-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'keyword', foreground: 'e8977c' },
    { token: 'string', foreground: 'a9c98f' },
    { token: 'number', foreground: 'f0c24b' },
    { token: 'comment', foreground: '857f75', fontStyle: 'italic' },
    { token: 'identifier', foreground: 'ece7de' },
    { token: 'type.identifier', foreground: '8fb3dc' },
    { token: 'delimiter', foreground: 'a39d93' },
    { token: 'regexp', foreground: 'e47cc0' },
  ],
  colors: {
    'editor.background': '#282522',
    'editor.foreground': '#ece7de',
    'editor.lineHighlightBackground': '#322e2a',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#c9ad5555',
    'editorCursor.foreground': '#f0c24b',
    'editorLineNumber.foreground': '#5c564e',
    'editorLineNumber.activeForeground': '#a39d93',
    'editorIndentGuide.background1': '#37332f',
    'editorWidget.background': '#302d29',
    'editorWidget.border': '#0c0b0a',
    'editorSuggestWidget.background': '#282522',
    // la elegida, en gris (el de pulsado del oscuro apenas se distingue del fondo)
    'editorSuggestWidget.selectedBackground': '#433e38',
    'editorSuggestWidget.selectedForeground': '#ece7de',
    'editorSuggestWidget.highlightForeground': '#8fb2d8',
    'editorSuggestWidget.focusHighlightForeground': '#8fb2d8',
    'list.activeSelectionBackground': '#433e38',
    'list.activeSelectionForeground': '#ece7de',
    'list.hoverBackground': '#37332f',
    'editorHoverWidget.background': '#282522',
    'scrollbarSlider.background': '#5c564e66',
  },
});

export function createEditor(container, value) {
  const editor = monaco.editor.create(container, {
    value,
    language: 'javascript',
    theme: 'trazo-light',
    fontFamily: MONO,
    automaticLayout: true,
    minimap: { enabled: false },
    fontSize: 14,
    tabSize: 2,
    scrollBeyondLastLine: false,
    renderLineHighlight: 'line',
    colorDecorators: true,
    glyphMargin: false,
    fixedOverflowWidgets: true,
    // en pantallas táctiles, un <textarea> clásico: el teclado virtual se controla mejor
    editContext: !TOUCH,
  });
  useLF(editor.getModel());
  // la fuente llega después que el editor: que vuelva a medir los caracteres
  document.fonts?.ready.then(() => monaco.editor.remeasureFonts());
  // táctil: tocar el código no abre el teclado (se abre con su botón)
  if (TOUCH) setTyping(editor, false);
  return editor;
}

/**
 * Saltos de línea siempre \n: el código se analiza y se edita por
 * desplazamientos. Sin esto, un código vacío toma el del sistema (\r\n en
 * Windows) y un .js abierto, el que traiga.
 */
export function useLF(model) {
  model.setEOL(monaco.editor.EndOfLineSequence.LF);
}

/** Tema y tamaño de letra del editor según los ajustes de apariencia. */
export function setEditorAppearance(editor, { dark, contrast, large }) {
  monaco.editor.setTheme(contrast ? (dark ? 'hc-black' : 'hc-light') : dark ? 'trazo-dark' : 'trazo-light');
  editor.updateOptions({ fontSize: large ? 18 : 14, lineHeight: large ? 27 : 0 });
}

/** Aplica cambios {start,end,text} expresados como desplazamientos. */
export function applyOffsetEdits(editor, edits, source = 'trazo') {
  const model = editor.getModel();
  const ops = mergeInserts(edits).map((e) => {
    const a = model.getPositionAt(e.start);
    const b = model.getPositionAt(e.end);
    return {
      range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column),
      text: e.text,
      forceMoveMarkers: true,
    };
  });
  editor.executeEdits(source, ops);
}

export function setErrorMarker(editor, err) {
  const model = editor.getModel();
  if (!err || !err.line) {
    monaco.editor.setModelMarkers(model, 'trazo', []);
    return;
  }
  const line = Math.min(err.line, model.getLineCount());
  monaco.editor.setModelMarkers(model, 'trazo', [
    {
      severity: monaco.MarkerSeverity.Error,
      message: err.message,
      startLineNumber: line,
      startColumn: err.column || model.getLineFirstNonWhitespaceColumn(line) || 1,
      endLineNumber: line,
      endColumn: model.getLineMaxColumn(line),
    },
  ]);
}

export function lineRangeDecoration(fromLine, toLine, className, hover) {
  return {
    range: new monaco.Range(fromLine, 1, toLine, 1),
    options: { isWholeLine: true, className, hoverMessage: hover ? { value: hover } : undefined },
  };
}

export { monaco };

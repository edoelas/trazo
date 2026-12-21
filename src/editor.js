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
    { token: 'comment', foreground: 'a39682', fontStyle: 'italic' },
    { token: 'identifier', foreground: '3b302a' },
    { token: 'type.identifier', foreground: '3f6a99' },
    { token: 'delimiter', foreground: '6b5e52' },
    { token: 'regexp', foreground: 'c2569b' },
  ],
  colors: {
    'editor.background': '#fbf7ef',
    'editor.foreground': '#3b302a',
    'editor.lineHighlightBackground': '#f6e7c4',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#f3d27a99',
    'editor.inactiveSelectionBackground': '#f3d27a55',
    'editorCursor.foreground': '#3b302a',
    'editorLineNumber.foreground': '#c2b59e',
    'editorLineNumber.activeForeground': '#6b5e52',
    'editorIndentGuide.background1': '#ece3d0',
    'editorWidget.background': '#f4ecdc',
    'editorWidget.border': '#3b302a',
    'editorSuggestWidget.background': '#fbf7ef',
    'editorSuggestWidget.border': '#3b302a',
    'editorSuggestWidget.selectedBackground': '#f3d27a',
    'editorHoverWidget.background': '#fbf7ef',
    'editorHoverWidget.border': '#3b302a',
    'scrollbarSlider.background': '#b3a58c66',
    'scrollbarSlider.hoverBackground': '#b3a58c99',
  },
});
monaco.editor.defineTheme('trazo-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'keyword', foreground: 'e8977c' },
    { token: 'string', foreground: 'a9c98f' },
    { token: 'number', foreground: 'f0c24b' },
    { token: 'comment', foreground: '8b7f70', fontStyle: 'italic' },
    { token: 'identifier', foreground: 'ede3d1' },
    { token: 'type.identifier', foreground: '8fb3dc' },
    { token: 'delimiter', foreground: 'a6998a' },
    { token: 'regexp', foreground: 'e47cc0' },
  ],
  colors: {
    'editor.background': '#2a2420',
    'editor.foreground': '#ede3d1',
    'editor.lineHighlightBackground': '#352d27',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#7a632699',
    'editorCursor.foreground': '#f0c24b',
    'editorLineNumber.foreground': '#5e5248',
    'editorLineNumber.activeForeground': '#a6998a',
    'editorIndentGuide.background1': '#3b332d',
    'editorWidget.background': '#332c27',
    'editorWidget.border': '#0e0b09',
    'editorSuggestWidget.background': '#2a2420',
    'editorSuggestWidget.selectedBackground': '#7a6326',
    'editorHoverWidget.background': '#2a2420',
    'scrollbarSlider.background': '#5e524866',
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

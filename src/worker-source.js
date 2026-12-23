// Código del Worker de blob: (Runner, modo "blob"). Un Worker creado desde un
// blob: no puede importar módulos, así que lleva pegado el código de los
// módulos del núcleo que usa la ejecución, sin import/export.
//
// WORKER_MODULES es la única lista de esos módulos, en orden: cada uno solo
// puede usar lo que define él o los anteriores. test/worker-source.test.js
// monta este código y lo ejecuta: si runtime.js empieza a importar un módulo
// que no está aquí, el test falla (antes, el fallo solo se veía en el navegador).

import textSource from './core/text.js?raw';
import geomSource from './core/geom.js?raw';
import kindsSource from './core/kinds.js?raw';
import solverSource from './core/solver.js?raw';
import figureSource from './core/figure.js?raw';
import runtimeSource from './core/runtime.js?raw';
import pathBoolSource from 'path-bool/dist/path-bool.js?raw';
import booleanSource from './core/boolean.js?raw';
import { wrapperSource, libLines } from './core/runtime.js';

export const WORKER_MODULES = [
  ['text.js', textSource],
  ['geom.js', geomSource],
  ['kinds.js', kindsSource],
  ['solver.js', solverSource],
  ['figure.js', figureSource],
  ['runtime.js', runtimeSource],
];

/** El módulo sin import ni export (solo admite «import … from '…';», «export function/const/class» y «export { … };»). */
export function classic(src) {
  return src
    .replace(/^import [^;]*;\r?$/gm, '')
    .replace(/^export\s*\{[^}]*\};?\r?$/gm, '')
    .replace(/^\/\/# sourceMappingURL=.*$/gm, '')
    .replace(/^export\s+/gm, '');
}

/** El módulo en su propio ámbito: solo salen los nombres que exporta (así no pisa los del núcleo). */
export function scoped(src, names) {
  const list = names.join(', ');
  return `const { ${list} } = (() => {\n${classic(src)}\nreturn { ${list} };\n})();`;
}

export const RUNTIME_CLASSIC = WORKER_MODULES.map(([, src]) => classic(src)).join('\n');

// Las booleanas (path-bool, unos 170 KB, y boolean.js): cada una en su ámbito, y
// solo cuando el código las usa (el Worker de blob se crea en cada ejecución)
export const BOOLEAN_CLASSIC = [scoped(pathBoolSource, ['PathBoolean', 'PathBooleanOperation', 'FillRule']), scoped(booleanSource, ['booleanOp'])].join('\n');
const USES_BOOLEANS = /\b(union|subtract|intersection|exclude)\b/;

/**
 * Código completo del Worker: el núcleo, el código del usuario envuelto y el
 * mensaje de vuelta. dual: el programa para las derivadas exactas
 * (compileDual), que va envuelto como una segunda función (aquí no hay eval).
 */
export function blobWorkerSource(names, code, lib, userStart, dual = null) {
  const core = USES_BOOLEANS.test(code) || USES_BOOLEANS.test(lib) ? `${RUNTIME_CLASSIC}\n${BOOLEAN_CLASSIC}` : RUNTIME_CLASSIC;
  const pre = `${core}\nonmessage = (__ev) => {\nconst __res = runSketch({ fonts: __ev.data.fonts, pointVars: __ev.data.pointVars, numArgs: __ev.data.numArgs }, \n`;
  const lineOffset = pre.split('\n').length - 1 + libLines(lib);
  return (
    pre +
    wrapperSource(names, code, lib) +
    `, { lineOffset: ${lineOffset}, userStart: ${userStart}, pin: __ev.data.pin${dual ? `, dual: { code: ${wrapperSource(names, dual.code, dual.lib)} }` : ''} });\npostMessage(__res);\n};\n//# sourceURL=trazo-sketch.js\n`
  );
}

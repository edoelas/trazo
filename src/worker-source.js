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
import { wrapperSource, libLines } from './core/runtime.js';

export const WORKER_MODULES = [
  ['text.js', textSource],
  ['geom.js', geomSource],
  ['kinds.js', kindsSource],
  ['solver.js', solverSource],
  ['figure.js', figureSource],
  ['runtime.js', runtimeSource],
];

/** El módulo sin import ni export (solo admite «import … from '…';» y «export function/const/class»). */
export function classic(src) {
  return src.replace(/^import [^;]*;\r?$/gm, '').replace(/^export\s+/gm, '');
}

export const RUNTIME_CLASSIC = WORKER_MODULES.map(([, src]) => classic(src)).join('\n');

/** Código completo del Worker: el núcleo, el código del usuario envuelto y el mensaje de vuelta. */
export function blobWorkerSource(names, code, lib, userStart) {
  const pre = `${RUNTIME_CLASSIC}\nonmessage = (__ev) => {\nconst __res = runSketch({ fonts: __ev.data.fonts, pointVars: __ev.data.pointVars, numArgs: __ev.data.numArgs }, \n`;
  const lineOffset = pre.split('\n').length - 1 + libLines(lib);
  return (
    pre +
    wrapperSource(names, code, lib) +
    `, { lineOffset: ${lineOffset}, userStart: ${userStart}, pin: __ev.data.pin });\npostMessage(__res);\n};\n//# sourceURL=trazo-sketch.js\n`
  );
}

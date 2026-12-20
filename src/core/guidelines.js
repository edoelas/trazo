// Líneas guía: guideX(x) / guideY(y) son rectas de construcción de la
// biblioteca estándar (src/std/geometria.js) y se tratan como cualquier otra
// geometría auxiliar: se eligen, se mueven (su tirador coordx / coordy), se
// borran y se restringen igual. Lo único propio es crearlas arrastrando desde
// una regla del visor: aquí se escribe esa llamada.

import { insertStatement, formatNumber } from './edits.js';

const FN = { x: 'guideX', y: 'guideY' };

/** Crear: inserta guideX(v) / guideY(v) donde está el cursor (at); sin cursor, al final. */
export function addGuideLineEdits(axis, v, run, decimals = 2, at = null) {
  const { ast, code } = run;
  const stmt = `${FN[axis]}(${formatNumber(v, decimals)});`;
  return insertStatement(ast, code, at ?? code.length, stmt);
}

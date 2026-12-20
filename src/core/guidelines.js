// Líneas guía escritas en el código: guideX(x) / guideY(y).
//
// El visor las crea, las mueve y las quita; aquí se traduce cada gesto en una
// edición del código: insertar una llamada, cambiar su literal o borrarla.
// Igual que con los puntos, solo se tocan literales: una guía calculada
// (guideX(w / 2)) se ve, pero no se arrastra.

import {
  EditNotPossible,
  resolveNumberArg,
  deleteCallEdits,
  statementOf,
  insertStatement,
  formatNumber,
  lineOf,
} from './edits.js';

const FN = { x: 'guideX', y: 'guideY' };

/** Comprobaciones comunes: la guía debe venir de una única llamada del usuario. */
function ownCall(gl, run) {
  const call = run.calls.get(gl.loc);
  if (!call) throw new EditNotPossible('No se encuentra la llamada en el código');
  const twins = run.scene.guideLines.filter((g) => g.loc === gl.loc);
  if (twins.length > 1) {
    throw new EditNotPossible(`La línea ${lineOf(call)} crea ${twins.length} guías (bucle o función): cámbiala en el código`);
  }
  return call;
}

/** ¿Se puede mover? { ok, reason } */
export function guideLineTarget(gl, run) {
  try {
    ownCall(gl, run);
    resolveNumberArg(gl.loc, gl.stack, 0, run, 'La posición de esta guía');
    return { ok: true };
  } catch (e) {
    if (e instanceof EditNotPossible) return { ok: false, reason: e.message };
    throw e;
  }
}

/** Mover: reescribe el literal de guideX/guideY. */
export function moveGuideLineEdits(gl, v, run, decimals = 2) {
  ownCall(gl, run);
  const node = resolveNumberArg(gl.loc, gl.stack, 0, run, 'La posición de esta guía');
  return [{ start: node.start, end: node.end, text: formatNumber(v, decimals) }];
}

/** Quitar: borra la sentencia (o la llamada a la función que la crea). */
export function deleteGuideLineEdits(gl, run) {
  ownCall(gl, run);
  if (gl.stack.length) {
    const call = run.calls.get(gl.loc);
    throw new EditNotPossible(`Esta guía se crea dentro de una función (línea ${lineOf(call)}): quítala en el código`);
  }
  return deleteCallEdits([gl.loc], run);
}

/** Quitar todas las que se puedan; devuelve { edits, skipped }. */
export function deleteAllGuideLinesEdits(run) {
  const edits = [];
  let skipped = 0;
  const seen = new Set();
  for (const gl of run.scene.guideLines) {
    if (seen.has(gl.loc)) continue;
    seen.add(gl.loc);
    try {
      if (gl.stack.length) throw new EditNotPossible('');
      edits.push(...deleteCallEdits([gl.loc], run));
    } catch (e) {
      if (!(e instanceof EditNotPossible)) throw e;
      skipped++;
    }
  }
  return { edits, skipped };
}

/**
 * Crear: inserta guideX(v) / guideY(v) donde está el cursor (at); sin cursor,
 * en el nivel superior, junto a las demás guías, o después de size().
 */
export function addGuideLineEdits(axis, v, run, decimals = 2, at = null) {
  const { ast, code } = run;
  const stmt = `${FN[axis]}(${formatNumber(v, decimals)});`;
  if (at != null) return insertStatement(ast, code, at, stmt); // donde está el cursor
  const top = (loc) => {
    const call = run.calls.get(loc);
    const found = call && statementOf(ast, call);
    return found && ast.body.includes(found.stmt) ? found.stmt : null;
  };
  let anchor = null;
  for (const gl of run.scene.guideLines) {
    const st = !gl.stack.length && top(gl.loc);
    if (st && (!anchor || st.start > anchor.start)) anchor = st;
  }
  if (!anchor) {
    for (const e of run.trace) {
      if (e.op !== 'size' || e.stack.length) continue;
      anchor = top(e.loc);
      if (anchor) break;
    }
  }
  return insertStatement(ast, code, anchor ? anchor.end : -1, stmt);
}

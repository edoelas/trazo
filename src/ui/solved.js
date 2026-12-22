// Números que ha cambiado el motor. Si las restricciones mandan sobre un número
// escrito (el ancho de un rect, la x de un point) porque lo cambian o lo fijan
// del todo, el editor lo tacha, pone detrás el valor calculado y dice qué
// restricción manda: cambiarlo ahí no tendría efecto (docs/DISENO.md §4.3). Se
// escribe con la acción rápida (Ctrl+.) o con «Escribir los valores resueltos»
// del menú del editor.
import { monaco } from '../editor.js';
import { solvedLiterals } from '../core/sketch.js';
import { alpha } from '../palette.js';

/** El texto al pasar el ratón por un número marcado. */
export function solvedHover(m) {
  const head = `**Vale ${m.text}.** ${m.why}`;
  // el mismo número llega a varias figuras: al cambiarlo, cambian todas
  const shared = m.shared ? `\n\n**Lo usan ${m.shared} figuras** (un bucle, varias llamadas o una constante): es un solo número en el código, así que cambian todas. Para cambiar solo una, dale su propio número.` : '';
  if (!m.changed) return `${head}: cambiarlo aquí no tiene efecto; cambia la restricción.${shared}`;
  return `${head}; el código aún dice ${m.was}. Escríbelo con la acción rápida (Ctrl+.).${shared}`;
}

/** Monta las marcas en el editor. De app usa: editor, model, palette y applyEdits(edits, opts). */
export function initSolved(app) {
  const { editor, model } = app;
  let ids = []; // decoraciones del modelo, en el mismo orden que marks
  let marks = [];

  /** Pone las marcas de una ejecución (si aún corresponde al código). */
  function mark(run) {
    if (run.version !== model.getVersionId()) return; // el código ya cambió: la próxima ejecución las pone
    marks = solvedLiterals(run);
    ids = model.deltaDecorations(
      ids,
      marks.map((m) => {
        const a = model.getPositionAt(m.start);
        const b = model.getPositionAt(m.end);
        const range = new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column);
        const common = { hoverMessage: { value: solvedHover(m) }, stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges };
        // ya dice lo que vale (p. ej. tras arrastrar, el motor lo reescribió): solo el recuadro azul
        if (!m.changed) return { range, options: { ...common, inlineClassName: 'solved-same' } };
        return {
          range,
          options: {
            ...common,
            inlineClassName: 'solved-literal',
            after: { content: `→ ${m.text}`, inlineClassName: 'solved-after' },
            // también en la barra de desplazamiento, para verlas en un código largo
            overviewRuler: { color: alpha(app.palette.error, 0.8), position: monaco.editor.OverviewRulerLane.Right },
          },
        };
      }),
    );
  }

  /** Ediciones que escriben los valores calculados que no coinciden, donde están ahora las marcas (i: solo esa). */
  function edits(i = null) {
    const out = [];
    ids.forEach((id, k) => {
      const r = model.getDecorationRange(id);
      if (!r || !marks[k].changed || (i != null && k !== i)) return;
      out.push({ start: model.getOffsetAt(r.getStartPosition()), end: model.getOffsetAt(r.getEndPosition()), text: marks[k].text });
    });
    return out;
  }

  function write(i = null) {
    const list = edits(i);
    if (!list.length) return;
    editor.pushUndoStop();
    app.applyEdits(list, { writing: true });
    editor.pushUndoStop();
  }

  monaco.languages.registerCodeActionProvider('javascript', {
    provideCodeActions(m, range) {
      const actions = [];
      if (m !== model) return { actions, dispose() {} };
      const cmd = (title, args) => ({ title, kind: 'quickfix', isPreferred: args.length === 1, command: { id: writeCmd, title, arguments: args } });
      ids.forEach((id, k) => {
        const r = model.getDecorationRange(id);
        if (r && marks[k].changed && monaco.Range.areIntersectingOrTouching(r, range)) actions.push(cmd(`Escribir el valor resuelto (${marks[k].text})`, [k]));
      });
      if (actions.length && marks.filter((x) => x.changed).length > 1) actions.push(cmd('Escribir todos los valores resueltos', []));
      return { actions, dispose() {} };
    },
  });
  const writeCmd = editor.addCommand(0, (_ctx, k) => write(k ?? null));
  editor.addAction({
    id: 'trazo.writeSolved',
    label: 'Escribir los valores resueltos por las restricciones',
    contextMenuGroupId: '1_modification',
    run: () => write(),
  });

  return { mark };
}

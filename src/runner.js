// Gestiona las ejecuciones: instrumenta en el hilo principal, ejecuta en un
// Worker y construye la escena. Solo hay una ejecución en marcha; si llegan
// peticiones mientras tanto, se ejecuta únicamente la última.
//
// Modo "blob" (por defecto): cada ejecución crea un Worker a partir de un
// blob: que contiene la API y el código del usuario ya envuelto en una función.
// No usa eval, así funciona también en páginas con una política de seguridad
// que lo prohíbe (como las páginas publicadas en claude.ai).
// Modo "eval": un Worker fijo que evalúa el código; se usa si el navegador no
// permite crear Workers desde blob:.

import { SketchSyntaxError } from './core/instrument.js';
import { compile, compileDual, userError } from './core/program.js';
import { buildScene } from './core/scene.js';
import { attachHandles } from './core/handles.js';
import { attachPrintDims, PRINT_DIM_FACE } from './core/printdims.js';
import { createRuntime } from './core/runtime.js';
import { blobWorkerSource } from './worker-source.js';
import EvalWorker from './worker.js?worker';
import { workerFonts, loadOutlines } from './fonts.js';

const TIMEOUT_MS = 3000;
const NAMES = createRuntime().names;

export class Runner {
  constructor(onResult, { margin = () => undefined, dimScale = () => 1 } = {}) {
    this.onResult = onResult;
    this.margin = margin;
    this.dimScale = dimScale;
    this.mode = 'blob';
    this.evalWorker = null;
    this.busy = false;
    this.pending = null;
    this.seq = 0;
  }

  get idle() {
    return !this.busy && !this.pending;
  }

  /** pin: puntos que el motor de restricciones debe mover lo menos posible (los que se arrastran). */
  request(code, version, { pin = [] } = {}) {
    this.pending = { code, version, pin };
    if (!this.busy) this._next();
  }

  _next() {
    const req = this.pending;
    this.pending = null;
    if (!req) return;
    this.busy = true;

    let ins;
    try {
      ins = compile(req.code);
    } catch (e) {
      const err =
        e instanceof SketchSyntaxError
          ? { name: 'SyntaxError', message: e.message, line: e.line, column: e.column, loc: null }
          : { name: e.name, message: e.message, line: null, loc: null };
      this._finish({ version: req.version, code: req.code, syntaxError: true, error: err });
      return;
    }
    // el programa para las derivadas exactas (solo si hay restricciones)
    ins.dual = compileDual(req.code);
    this._execute(req, ins);
  }

  _execute(req, ins) {
    const base = { version: req.version, code: req.code, ast: ins.ast, calls: ins.calls, loops: ins.loops, fns: ins.fns, nums: ins.nums };
    const started = performance.now();
    const id = ++this.seq;
    let worker;
    let url = null;
    let done = false;

    const cleanup = () => {
      done = true;
      clearTimeout(timer);
      if (this.mode === 'blob' || !this.evalWorker) worker?.terminate();
      if (url) URL.revokeObjectURL(url);
    };

    const fail = (message) => {
      this._finish({ ...base, trace: [], logs: [], hcalls: [], scopes: [], scene: null, error: { name: 'Error', message, line: null, loc: null } });
    };

    const timer = setTimeout(() => {
      if (done) return;
      cleanup();
      if (this.mode === 'eval') {
        this.evalWorker?.terminate();
        this.evalWorker = null;
      }
      fail(`La ejecución tardó más de ${TIMEOUT_MS / 1000} s y se detuvo`);
    }, TIMEOUT_MS);

    const onMessage = async (ev) => {
      if (done || (ev.data.id !== undefined && ev.data.id !== id)) return;
      cleanup();
      const { trace, logs } = ev.data;
      const hcalls = ev.data.hcalls || [];
      const scopes = ev.data.scopes || [];
      const sketch = ev.data.sketch || null;
      let error = userError(ev.data.error, ins.lib);
      let scene = null;
      try {
        scene = buildScene(trace, { margin: this.margin(), lib: ins.lib.ids });
        attachHandles(scene, hcalls);
      } catch (e) {
        // fallo del programa, no del dibujo: se enseña como error para no ver
        // una imagen vacía sin explicación
        console.error(e);
        scene = null;
        error = error || { name: 'Error', message: `Error interno al construir la escena: ${e.message}` };
      }
      // las letras se dibujan con los contornos de la fuente: cargar los que falten
      if (scene) {
        const faces = new Set(scene.items.filter((it) => it.kind === 'text').flatMap((it) => (it.styles || []).map((st) => st.face).concat(it.face)));
        // el número de las cotas imprimibles también son letras (Inter)
        if ((sketch?.constraints || []).some((c) => c.print)) faces.add(PRINT_DIM_FACE);
        if (faces.size) {
          try {
            await loadOutlines([...faces]);
          } catch (e) {
            logs.push({ level: 'error', text: `No se pudieron cargar las fuentes: ${e.message}`, loc: null });
          }
        }
      }
      if (this.notice) {
        logs.unshift({ level: 'warn', text: this.notice, loc: null });
        this.notice = null;
      }
      const run = { ...base, trace, logs, error, scene, hcalls, scopes, sketch, pointVars: ins.pointVars, pin: req.pin };
      // las cotas imprimibles son parte del dibujo (y del tamaño automático)
      try {
        attachPrintDims(run, this.margin(), this.dimScale(), workerFonts());
      } catch (e) {
        console.error(e);
      }
      this._finish({ ...run, ms: performance.now() - started });
    };

    // refused: el navegador no deja crear el Worker (al crearlo, o un error sin
    // mensaje: no llegó a cargar, p. ej. por la política de seguridad). Solo
    // entonces se pasa al modo eval, y se avisa. Un error con mensaje es un
    // fallo del código del Worker: se muestra, no se esconde cambiando de modo.
    const onError = (ev, refused = !ev.message) => {
      if (done) return;
      ev.preventDefault?.();
      cleanup();
      if (this.mode === 'blob' && refused) {
        this.mode = 'eval';
        this.notice = 'El navegador no deja crear Workers desde blob: el código se ejecuta en modo eval';
        this._execute(req, ins);
      } else {
        fail(`No se pudo ejecutar el código: ${ev.message || 'error del Worker'}`);
      }
    };

    try {
      if (this.mode === 'blob') {
        url = URL.createObjectURL(new Blob([blobWorkerSource(NAMES, ins.code, ins.lib.code, ins.lib.nextId, ins.dual)], { type: 'text/javascript' }));
        worker = new Worker(url);
      } else {
        if (!this.evalWorker) this.evalWorker = new EvalWorker();
        worker = this.evalWorker;
      }
    } catch (e) {
      onError({ message: e.message }, true);
      return;
    }
    worker.onmessage = onMessage;
    worker.onerror = onError;
    const fonts = workerFonts();
    // «@n»: el point(…) que empieza en la posición n del código (los ids cambian
    // si la edición añade líneas antes)
    const pin = (req.pin || []).map((p) => {
      if (typeof p !== 'string' || p[0] !== '@') return p;
      const at = Number(p.slice(1));
      const id = ins.pointVars.find((v) => ins.calls.get(v)?.start === at);
      return id == null ? null : String(id);
    }).filter((p) => p != null);
    const sk = { pointVars: ins.pointVars, numArgs: ins.numArgs, pin };
    if (this.mode === 'eval') worker.postMessage({ id, code: ins.code, lib: ins.lib.code, userStart: ins.lib.nextId, fonts, ...sk, ...(ins.dual ? { dual: ins.dual } : {}) });
    else worker.postMessage({ fonts, ...sk });
  }

  _finish(run) {
    this.busy = false;
    try {
      this.onResult(run);
    } finally {
      if (this.pending) this._next();
    }
  }
}

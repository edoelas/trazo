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
import { compile, userError } from './core/program.js';
import { buildScene } from './core/scene.js';
import { attachHandles } from './core/handles.js';
import { createRuntime, wrapperSource, libLines } from './core/runtime.js';
import solverSource from './core/solver.js?raw';
import runtimeSource from './core/runtime.js?raw';
import textSource from './core/text.js?raw';
import figureSource from './core/figure.js?raw';
import EvalWorker from './worker.js?worker';
import { workerFonts, loadOutlines } from './fonts.js';

const TIMEOUT_MS = 3000;
// El Worker de blob: no puede importar módulos, así que lleva el código del
// maquetador y del runtime pegados, sin import/export.
const classic = (src) => src.replace(/^import [^;]*;$/gm, '').replace(/^export\s+/gm, '');
const RUNTIME_CLASSIC = [textSource, solverSource, figureSource, runtimeSource].map(classic).join('\n');
const NAMES = createRuntime().names;

function blobWorkerSource(code, lib, userStart) {
  const pre = `${RUNTIME_CLASSIC}\nonmessage = (__ev) => {\nconst __res = runSketch({ fonts: __ev.data.fonts, pointVars: __ev.data.pointVars }, \n`;
  const lineOffset = pre.split('\n').length - 1 + libLines(lib);
  return (
    pre +
    wrapperSource(NAMES, code, lib) +
    `, { lineOffset: ${lineOffset}, userStart: ${userStart}, pin: __ev.data.pin });\npostMessage(__res);\n};\n//# sourceURL=trazo-sketch.js\n`
  );
}

export class Runner {
  constructor(onResult, { margin = () => undefined } = {}) {
    this.onResult = onResult;
    this.margin = margin;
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
    this._execute(req, ins);
  }

  _execute(req, ins) {
    const base = { version: req.version, code: req.code, ast: ins.ast, calls: ins.calls, loops: ins.loops, fns: ins.fns };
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
      const error = userError(ev.data.error, ins.lib);
      let scene = null;
      try {
        scene = buildScene(trace, { margin: this.margin(), lib: ins.lib.ids });
        attachHandles(scene, hcalls);
      } catch (e) {
        console.error(e);
      }
      // las letras se dibujan con los contornos de la fuente: cargar los que falten
      if (scene) {
        const faces = new Set(scene.items.filter((it) => it.kind === 'text').flatMap((it) => (it.styles || []).map((st) => st.face).concat(it.face)));
        if (faces.size) {
          try {
            await loadOutlines([...faces]);
          } catch (e) {
            logs.push({ level: 'error', text: `No se pudieron cargar las fuentes: ${e.message}`, loc: null });
          }
        }
      }
      this._finish({ ...base, trace, logs, error, scene, hcalls, scopes, sketch, pointVars: ins.pointVars, pin: req.pin, ms: performance.now() - started });
    };

    const onError = (ev) => {
      if (done) return;
      ev.preventDefault?.();
      cleanup();
      if (this.mode === 'blob') {
        // El navegador no deja crear Workers desde blob: -> modo eval
        this.mode = 'eval';
        this._execute(req, ins);
      } else {
        fail(`No se pudo ejecutar el código: ${ev.message || 'error del Worker'}`);
      }
    };

    try {
      if (this.mode === 'blob') {
        url = URL.createObjectURL(new Blob([blobWorkerSource(ins.code, ins.lib.code, ins.lib.nextId)], { type: 'text/javascript' }));
        worker = new Worker(url);
      } else {
        if (!this.evalWorker) this.evalWorker = new EvalWorker();
        worker = this.evalWorker;
      }
    } catch (e) {
      onError({ message: e.message });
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
    const sk = { pointVars: ins.pointVars, pin };
    if (this.mode === 'eval') worker.postMessage({ id, code: ins.code, lib: ins.lib.code, userStart: ins.lib.nextId, fonts, ...sk });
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

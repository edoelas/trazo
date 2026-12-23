// Ejecuta el código del usuario fuera del hilo principal: un bucle infinito no
// bloquea la página (el hilo principal termina el Worker si tarda demasiado).
import { runSketch } from './core/runtime.js';

self.onmessage = (ev) => {
  const { id, code, lib, userStart, fonts, pointVars, numArgs, pin, dual } = ev.data;
  const result = runSketch({ fonts, pointVars, numArgs }, code, { lib, userStart, pin, ...(dual ? { dual } : {}) });
  self.postMessage({ id, ...result });
};

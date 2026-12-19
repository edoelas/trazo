import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  base: './', // rutas relativas: se puede servir desde cualquier carpeta
  resolve: {
    // acceso directo a los módulos ESM de Monaco (para cargar solo JavaScript)
    alias: { 'monaco-esm': fileURLToPath(new URL('./node_modules/monaco-editor/esm/vs', import.meta.url)) },
  },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 5000 },
  test: { include: ['test/**/*.test.js'] },
});

import { defineConfig, createServer } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const LLMS = { 'llms.txt': 'llmsTxt', 'llms-full.txt': 'llmsFull' };

/**
 * /llms.txt y /llms-full.txt (documentación para asistentes de IA): se generan
 * con src/llms.js, que lee la referencia, el README y los ejemplos. En
 * desarrollo se sirven al pedirlos; al compilar se escriben en dist/.
 */
function llms() {
  return {
    name: 'trazo-llms',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const name = Object.keys(LLMS).find((n) => req.url?.split('?')[0].endsWith(`/${n}`));
        if (!name) return next();
        try {
          const mod = await server.ssrLoadModule('/src/llms.js');
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(mod[LLMS[name]]());
        } catch (e) {
          next(e);
        }
      });
    },
    async generateBundle() {
      // un servidor aparte solo para cargar el módulo (con sus ?raw)
      const server = await createServer({ root, configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null } });
      try {
        const mod = await server.ssrLoadModule('/src/llms.js');
        for (const [fileName, fn] of Object.entries(LLMS)) this.emitFile({ type: 'asset', fileName, source: mod[fn]() });
      } finally {
        await server.close();
      }
    },
  };
}

export default defineConfig({
  base: './', // rutas relativas: se puede servir desde cualquier carpeta
  resolve: {
    // acceso directo a los módulos ESM de Monaco (para cargar solo JavaScript)
    alias: { 'monaco-esm': fileURLToPath(new URL('./node_modules/monaco-editor/esm/vs', import.meta.url)) },
  },
  plugins: [llms()],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 5000 },
  test: {
    include: ['test/**/*.test.js'],
    // con la cobertura activa (instrumentada) todo va unas tres veces más lento
    testTimeout: 20000,
    // npm run cobertura: cuánto del núcleo recorren los tests (informe en coverage/)
    coverage: { provider: 'v8', include: ['src/core/**'], reporter: ['text-summary', 'html', 'json-summary'] },
  },
});

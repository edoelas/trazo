// Galería de la biblioteca de tests de ejecución: una página con el SVG
// guardado de cada programa (test/corpus/__snapshots__/), su nombre y su
// código, para revisar de un vistazo lo que dibuja cada uno (por ejemplo, tras
// aceptar cambios con `npx vitest run test/corpus.test.js -u`).
//
//   npm run corpus:galeria   → test/corpus/galeria.html (no se sube: .gitignore)
import { readdirSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const corpus = join(root, 'test', 'corpus');
const shots = join(corpus, '__snapshots__');
const out = join(corpus, 'galeria.html');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : f.endsWith('.svg') ? [p] : [];
  });
}

if (!existsSync(shots)) {
  console.error('No hay SVG guardados: ejecuta antes `npx vitest run test/corpus.test.js`.');
  process.exit(1);
}

const groups = new Map();
for (const file of walk(shots).sort()) {
  const name = relative(shots, file).split(sep).join('/').slice(0, -4);
  const area = name.includes('/') ? name.split('/')[0] : '';
  const src = join(corpus, `${name}.js`);
  const code = existsSync(src) ? readFileSync(src, 'utf8') : null;
  if (!groups.has(area)) groups.set(area, []);
  groups.get(area).push({ name, code });
}

const cards = [...groups]
  .map(
    ([area, items]) =>
      `<h2 id="${esc(area)}">${esc(area)} <small>${items.length}</small></h2><div class="grid">` +
      items
        .map(
          (it) =>
            // cada dibujo como imagen aparte: dentro de la página, los id de sus clipPath se pisarían
            `<figure><div class="pic"><img src="__snapshots__/${esc(it.name)}.svg" alt=""></div><figcaption>${esc(it.name)}</figcaption>` +
            (it.code ? `<details><summary>código</summary><pre>${esc(it.code)}</pre></details>` : '') +
            `</figure>`,
        )
        .join('') +
      `</div>`,
  )
  .join('\n');

const total = [...groups.values()].reduce((n, g) => n + g.length, 0);
const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Trazo · galería de la biblioteca de tests</title>
<style>
body { font: 14px system-ui, sans-serif; margin: 24px; background: #f4f1ea; color: #222; }
h1 { font-size: 20px; margin: 0 0 4px; }
nav a { margin-right: 10px; }
h2 { font-size: 16px; margin: 28px 0 10px; border-bottom: 1px solid #ccc; padding-bottom: 4px; }
h2 small { color: #888; font-weight: normal; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; }
figure { margin: 0; background: #fff; border: 1px solid #ddd; border-radius: 8px; padding: 8px; }
.pic { display: grid; place-items: center; height: 200px; background: repeating-conic-gradient(#eee 0 25%, #fff 0 50%) 0 0 / 16px 16px; }
.pic img { max-width: 100%; max-height: 200px; }
figcaption { margin-top: 6px; font-family: ui-monospace, monospace; font-size: 12px; }
pre { font-size: 11px; white-space: pre-wrap; margin: 4px 0 0; }
summary { cursor: pointer; color: #666; font-size: 12px; }
</style></head><body>
<h1>Galería de la biblioteca de tests de ejecución</h1>
<p>${total} dibujos guardados en <code>test/corpus/__snapshots__/</code>.</p>
<nav>${[...groups.keys()].map((a) => `<a href="#${esc(a)}">${esc(a)}</a>`).join('')}</nav>
${cards}
</body></html>
`;
writeFileSync(out, html);
console.log(`Galería: ${relative(root, out)} (${total} dibujos)`);

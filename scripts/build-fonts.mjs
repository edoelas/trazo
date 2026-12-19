// Genera los datos de las fuentes incluidas (src/fonts/) a partir de los
// archivos de @fontsource. Se ejecuta a mano cuando cambian las fuentes:
//
//   node scripts/build-fonts.mjs
//
// Para cada cara (familia + peso + estilo) se guardan:
//   - métricas (src/fonts/metrics.json): avances, interletraje y métricas
//     verticales. Las usa el maquetador de texto dentro del Worker, así medir
//     no depende del navegador y da lo mismo en el visor, el PNG y los tests.
//   - contornos (src/fonts/outlines/<cara>.json): la forma de cada letra. Se
//     cargan bajo demanda en el hilo principal para convertir el texto en
//     trazos de Bézier, como el resto de figuras.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as opentype from 'opentype.js/dist/opentype.mjs';

const require = createRequire(import.meta.url);

export const FAMILIES = {
  sans: { name: 'Inter', pkg: 'inter' },
  serif: { name: 'Source Serif 4', pkg: 'source-serif-4' },
  condensed: { name: 'Roboto Condensed', pkg: 'roboto-condensed' },
  mono: { name: 'JetBrains Mono', pkg: 'jetbrains-mono' },
};
const WEIGHTS = [400, 700];
const STYLES = ['normal', 'italic'];

// Latín básico, Latín-1 y la tipografía habitual en español
let CHARS = '';
for (let c = 0x20; c <= 0x7e; c++) CHARS += String.fromCharCode(c);
for (let c = 0xa0; c <= 0xff; c++) CHARS += String.fromCharCode(c);
CHARS += '\u0152\u0153\u2013\u2014\u2018\u2019\u201a\u201c\u201d\u201e\u2022\u2026\u20ac\u2122\u2039\u203a\u2212';

const out = { chars: CHARS, faces: {} };
mkdirSync('src/fonts/outlines', { recursive: true });

const r = (v) => Math.round(v);

for (const [fam, { name, pkg }] of Object.entries(FAMILIES)) {
  for (const weight of WEIGHTS) {
    for (const style of STYLES) {
      const key = `${fam}-${weight}-${style}`;
      const file = require.resolve(`@fontsource/${pkg}/files/${pkg}-latin-${weight}-${style}.woff`);
      const buf = readFileSync(file);
      const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      const upm = font.unitsPerEm;
      const adv = [];
      const glyphs = [];
      const paths = {};
      const missing = [];
      for (const ch of CHARS) {
        const g = font.charToGlyph(ch);
        const ok = g && g.index !== 0;
        if (!ok && ch !== '\u00ad' && ch !== '\u00a0') missing.push(ch);
        glyphs.push(ok ? g : null);
        adv.push(ok ? r(g.advanceWidth) : ch === '\u00a0' ? r(font.charToGlyph(' ').advanceWidth) : 0);
        if (ok) {
          const d = g.path.commands
            .map((c) => {
              if (c.type === 'M' || c.type === 'L') return `${c.type}${r(c.x)} ${r(c.y)}`;
              if (c.type === 'Q') return `Q${r(c.x1)} ${r(c.y1)} ${r(c.x)} ${r(c.y)}`;
              if (c.type === 'C') return `C${r(c.x1)} ${r(c.y1)} ${r(c.x2)} ${r(c.y2)} ${r(c.x)} ${r(c.y)}`;
              return 'Z';
            })
            .join('');
          if (d) paths[ch] = d;
        }
      }
      // interletraje entre los caracteres del conjunto (se descartan los valores ínfimos)
      const kern = [];
      const min = upm * 0.008;
      for (let i = 0; i < glyphs.length; i++) {
        if (!glyphs[i]) continue;
        for (let j = 0; j < glyphs.length; j++) {
          if (!glyphs[j]) continue;
          const v = font.getKerningValue(glyphs[i], glyphs[j]);
          if (Math.abs(v) >= min) kern.push(i, j, r(v));
        }
      }
      const os2 = font.tables.os2;
      out.faces[key] = {
        family: name,
        upm,
        ascender: r(os2?.sTypoAscender ?? font.ascender),
        descender: r(os2?.sTypoDescender ?? font.descender),
        adv,
        kern,
      };
      writeFileSync(`src/fonts/outlines/${key}.json`, JSON.stringify({ upm, paths }));
      console.log(key, 'kern', kern.length / 3, missing.length ? 'faltan: ' + missing.join('') : '');
    }
  }
}
writeFileSync('src/fonts/metrics.json', JSON.stringify(out));

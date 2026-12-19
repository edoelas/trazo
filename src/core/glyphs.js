// Contornos de las letras de las fuentes incluidas (src/fonts/outlines/).
//
// Se registran cuando se cargan (en el navegador, bajo demanda; en los tests,
// directamente) y se usan para convertir el texto en trazos de Bézier.
// Coordenadas de la fuente: unidades por em, con la y hacia arriba.

const faces = new Map();

/** Convierte el contorno compacto «M10 20L…Q…C…Z» en órdenes [tipo, ...coords] (Q pasa a C). */
function parsePath(d) {
  const out = [];
  const re = /([MLQCZ])([^MLQCZ]*)/g;
  let m;
  let cx = 0;
  let cy = 0;
  while ((m = re.exec(d))) {
    const n = m[2].trim() ? m[2].trim().split(/\s+/).map(Number) : [];
    switch (m[1]) {
      case 'M':
      case 'L':
        out.push([m[1], n[0], n[1]]);
        [cx, cy] = n;
        break;
      case 'Q': {
        const [qx, qy, x, y] = n;
        out.push(['C', cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y]);
        cx = x;
        cy = y;
        break;
      }
      case 'C':
        out.push(['C', ...n]);
        cx = n[4];
        cy = n[5];
        break;
      default:
        out.push(['Z']);
    }
  }
  return out;
}

export function registerOutlines(key, data) {
  const glyphs = new Map();
  for (const [ch, d] of Object.entries(data.paths)) glyphs.set(ch, d);
  faces.set(key, { upm: data.upm, raw: glyphs, parsed: new Map() });
}

export function unitsPerEm(key) {
  return faces.get(key)?.upm ?? 1000;
}

export function hasOutlines(key) {
  return faces.has(key);
}

/** Órdenes del contorno de un carácter, o null (espacio, o cara sin cargar). */
export function glyphCommands(key, ch) {
  const f = faces.get(key);
  if (!f) return null;
  let p = f.parsed.get(ch);
  if (p === undefined) {
    const d = f.raw.get(ch);
    p = d ? parsePath(d) : null;
    f.parsed.set(ch, p);
  }
  return p;
}

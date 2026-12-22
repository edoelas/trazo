// Utilidades de color en el navegador: el propio Canvas sirve de intérprete de
// cualquier color CSS ("red", "#f80", "hsl(...)", ...).

let ctx = null; // se crea al usarlo (así el módulo se puede importar en los tests)
const cache = new Map();

/** @returns {{r:number,g:number,b:number,a:number}|null} r,g,b en 0..255, a en 0..1 */
export function parseColor(str) {
  if (typeof str !== 'string') return null;
  const key = str.trim().toLowerCase();
  if (!key || key.length > 40) return null;
  if (cache.has(key)) return cache.get(key);
  let res = null;
  ctx = ctx || document.createElement('canvas').getContext('2d');
  ctx.fillStyle = '#010203';
  ctx.fillStyle = key;
  const a = ctx.fillStyle;
  ctx.fillStyle = '#030201';
  ctx.fillStyle = key;
  const b = ctx.fillStyle;
  if (a === b) {
    if (a.startsWith('#')) {
      res = { r: parseInt(a.slice(1, 3), 16), g: parseInt(a.slice(3, 5), 16), b: parseInt(a.slice(5, 7), 16), a: 1 };
    } else {
      const m = a.match(/rgba?\(([^)]+)\)/);
      if (m) {
        const [r, g, bl, al = '1'] = m[1].split(',').map((s) => s.trim());
        res = { r: +r, g: +g, b: +bl, a: +al };
      }
    }
  }
  cache.set(key, res);
  return res;
}

function toHex({ r, g, b }) {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

export function cssToHex(str) {
  const c = parseColor(str);
  return c ? toHex(c) : null;
}

/** Formato que se escribe en el código al elegir un color. */
export function formatColor({ r, g, b, a = 1 }) {
  if (a >= 1) return toHex({ r, g, b });
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.round(a * 100) / 100})`;
}

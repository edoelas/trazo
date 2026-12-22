// Ayuda de los tests de exportación (no es un test).

/** Intérprete de colores para los tests (en el navegador lo hace el Canvas). */
export function testColor(css) {
  const names = { red: '#ff0000', blue: '#0000ff', black: '#000000', white: '#ffffff' };
  let s = String(css).trim().toLowerCase();
  s = names[s] || s;
  let m = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/);
  if (m) s = `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  m = s.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/);
  if (m) return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16), a: 1 };
  m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const [r, g, b, a = 1] = m[1].split(',').map(Number);
    return { r, g, b, a };
  }
  return null;
}

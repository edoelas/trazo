// Color: devuelven cadenas de color CSS.

/**
 * Color a partir de rojo, verde y azul (0-255) y opacidad (0-1).
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @param {number} [a] opacidad, 1 por defecto
 * @returns {Color}
 */
function rgb(r, g, b, a = 1) {
  return `rgba(${_numero(r, 'rgb', 'r')}, ${_numero(g, 'rgb', 'g')}, ${_numero(b, 'rgb', 'b')}, ${_numero(a, 'rgb', 'a')})`;
}

/**
 * Color a partir de tono (0-360), saturación y luminosidad (0-100) y opacidad (0-1).
 * @param {number} h
 * @param {number} s
 * @param {number} l
 * @param {number} [a] opacidad, 1 por defecto
 * @returns {Color}
 */
function hsl(h, s, l, a = 1) {
  return `hsla(${_numero(h, 'hsl', 'h')}, ${_numero(s, 'hsl', 's')}%, ${_numero(l, 'hsl', 'l')}%, ${_numero(a, 'hsl', 'a')})`;
}

// Texto: atajos sobre textBox(caja, texto, opciones), que es la orden del núcleo.

/**
 * Texto sin caja en la posición pos: no salta de línea salvo con \n. Con las
 * opciones por defecto, pos es el inicio de la línea base de la primera línea;
 * con align 'center' o 'right', su centro o su final.
 * @param {PointLike} pos posición (la y es la línea base)
 * @param {string} contenido el texto
 * @param {TextOptions} [opciones] tipografía, alineación y estilo (las mismas que textBox)
 * @returns {TextLayout} medidas del texto dibujado
 * @handle pos
 */
function text(pos, contenido, opciones) {
  _punto(pos, 'text', 'pos');
  return textBox(pos, contenido, opciones);
}

// Azar: usan Math.random(), que tiene semilla (mismo resultado en cada ejecución).

/**
 * Número al azar: random() de 0 a 1, random(max) de 0 a max, random(min, max).
 * @param {number} [min]
 * @param {number} [max]
 * @returns {number}
 */
function random(min, max) {
  if (min === undefined) return Math.random();
  if (max === undefined) return Math.random() * _numero(min, 'random', 'max');
  return _numero(min, 'random', 'min') + Math.random() * (_numero(max, 'random', 'max') - min);
}

/**
 * Un elemento de la lista elegido al azar.
 * @param {any[]} lista
 * @returns {any}
 */
function pick(lista) {
  if (!Array.isArray(lista) || !lista.length) throw new Error('pick(): necesita una lista con elementos');
  return lista[Math.floor(Math.random() * lista.length)];
}

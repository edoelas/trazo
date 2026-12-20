// Biblioteca estándar: funciones de uso frecuente escritas con el núcleo.
//
// Son código Trazo normal: se instrumentan como el del usuario (marcadas como
// biblioteca) y se ejecutan en un ámbito exterior al suyo. Así la traza solo
// contiene órdenes del núcleo, y la edición desde el visor funciona igual que
// con las funciones del usuario, sin tocar nunca este código.
//
// Convenciones de cada función que dibuja:
//   - el estilo es el último parámetro, opcional, y se pasa tal cual a
//     close(estilo) / end(estilo);
//   - los puntos que son vértices se pasan tal cual a begin / lineTo (así se
//     pueden arrastrar);
//   - se documenta con JSDoc: de ahí salen el autocompletado y la referencia;
//   - los argumentos que se pueden manipular en el visor se declaran con
//     @handle (ver src/core/handles.js): centro y radio de un círculo, etc.

import base from './_base.js?raw';
import formas from './formas.js?raw';
import puntos from './puntos.js?raw';
import geometria from './geometria.js?raw';
import color from './color.js?raw';
import azar from './azar.js?raw';
import texto from './texto.js?raw';

// Versión de la biblioteca (informativa, ver README): un cambio de comportamiento sube el número.
export const STD_VERSION = 6;

export const STD_MODULES = [
  { id: 'formas', title: 'Formas', source: formas },
  { id: 'puntos', title: 'Puntos y números', source: puntos },
  { id: 'geometria', title: 'Geometría (construcciones)', source: geometria },
  { id: 'texto', title: 'Texto', source: texto },
  { id: 'color', title: 'Color', source: color },
  { id: 'azar', title: 'Azar', source: azar },
];

export const STD_SOURCE = [base, ...STD_MODULES.map((m) => m.source)].join('\n');

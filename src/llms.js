// Documentación para asistentes de IA (llms.txt, https://llmstxt.org): cómo
// escribir dibujos de Trazo sin abrir la aplicación ni leer los ejemplos.
//
// Se genera al compilar (vite.config.js la publica como /llms.txt y
// /llms-full.txt) a partir de lo que ya existe, para que no se desfase:
//   - la referencia de la API (declaraciones del núcleo y JSDoc de la biblioteca);
//   - las secciones del README sobre el lenguaje (no las de la interfaz);
//   - algunos ejemplos completos.
// Solo las reglas de la cabecera están escritas aquí.

import README from '../README.md?raw';
import { REFERENCE, signature } from './api.d.js';
import { EXAMPLES } from './examples.js';

const SITE = 'https://edoelas.github.io/trazo/';
const REPO = 'https://github.com/edoelas/trazo';

const SUMMARY =
  'Trazo es un editor de imágenes estáticas por código: un programa JavaScript que usa una API de dibujo genera la imagen, y lo que se hace en el visor reescribe ese código. Incluye un motor de restricciones como el boceto de un CAD.';

// Lo imprescindible para escribir un dibujo que funcione y se pueda editar en el visor
const RULES = `## Reglas para escribir un dibujo

- El dibujo es un programa JavaScript que se ejecuta entero en cada cambio y da
  una **imagen estática** (no hay animación ni eventos). Corre en un Worker: sin
  DOM ni red, con un límite de 3 s. Todo JavaScript está disponible.
- **Coordenadas** en píxeles del documento: origen arriba a la izquierda, x hacia
  la derecha, y hacia abajo. Los ángulos van en grados, en sentido horario.
- **Documento:** \`size(ancho, alto)\` fija el lienzo; sin \`size()\` se ajusta a lo
  dibujado más un margen. \`background(color)\` lo rellena.
  \`options({ margin, dimScale, pngScale })\` fija lo que si no saldría de los Ajustes
  de cada navegador (margen sin \`size()\`, tamaño de las cotas imprimibles, escala
  del PNG): escríbelo para que el dibujo salga igual en cualquier sitio.
- **Estilo:** las órdenes globales (\`fill\`, \`stroke\`, \`strokeWidth\`, \`dash\`…)
  afectan a lo que se dibuje después; \`push()\` / \`pop()\` las guardan y
  recuperan. Las funciones que dibujan aceptan un estilo propio como último
  parámetro: \`circle([50, 50], 20, { fill: "teal" })\`. \`null\` es «ninguno».
- **Puntos:** \`[x, y]\`, \`{x, y}\` o \`point(x, y)\`. Para que un punto se pueda
  arrastrar en el visor y restringir, créalo con nombre y números escritos:
  \`const a = point(80, 120)\`. Un valor calculado (\`[x * 2, 0]\`) se dibuja pero
  no se arrastra.
- **Trazos:** la única figura del núcleo es \`begin(p)\` … \`lineTo(p)\` /
  \`curveTo(c1, c2, p)\` … \`end()\` (abierto) o \`close()\` (cerrado). Lo habitual
  es usar la biblioteca estándar (\`line\`, \`rect\`, \`circle\`, \`polygon\`…), que
  devuelve la figura con \`points\` y \`sides\`.
- **Restricciones:** las líneas \`keep…()\` (\`keepDistance\`, \`keepAngle\`,
  \`keepHorizontal\`…) declaran relaciones y el motor coloca los \`point()\` libres (con números escritos)
  para cumplirlas todas, estén donde estén en el programa. \`point(x, y, { fixed: true })\`
  no se mueve. Una \`const lado = 32\` usada solo como medida de figuras
  (\`rect(p, lado, 60)\`) también la cambia el motor; un \`point()\` con solo
  números y constantes (\`point(0, alto + 10)\`) queda fijo. Los puntos que calcula
  la biblioteca (\`midpoint\`, \`intersectionPoint\`…) también se restringen: el motor
  mueve aquello de lo que salen. También un \`point(a.x + 10, 0)\` escrito a mano o un punto que
  devuelve una función tuya: el motor sigue las cuentas y mueve \`a\`. Y un vértice de una booleana (\`u.pieces[0].points[2]\`): el motor mueve sus entradas; cada contorno empieza por la primera esquina de la primera figura que quede, pero si aparece un vértice antes, el índice pasa a ser otro, así que es mejor restringir las entradas o sus cruces (\`intersectionPoint\`). \`measureDistance\` / \`measureAngle\` solo miden. En \`keepAngle\`
  y \`measureAngle\`, el orden de los puntos de cada lado (\`[p, q]\`, de p hacia q)
  elige el sector del cruce que se acota. Las cotas con
  \`{ print: true }\` salen en la imagen, con un tamaño que crece con el dibujo.
- **Construcción:** cualquier figura con \`{ construction: true }\` (o tras
  \`construction(true)\`) no se pinta, pero se elige y se restringe. Las rectas
  infinitas (\`lineThrough\`, \`parallel\`, \`guideX\`…) son siempre construcción:
  sirven para calcular puntos (\`intersectionPoint\`) y para restringir.
- **Funciones propias:** recibe el estilo como último parámetro y pásalo a
  \`close(estilo)\` / \`end(estilo)\`; pasa los vértices tal cual a \`begin\` /
  \`lineTo\`. Así el visor puede editar cada llamada por separado.
- \`Math.random()\` tiene semilla (cada ejecución da el mismo dibujo) y
  \`console.log()\` escribe en la consola de Trazo.
`;

// Secciones del README sobre el lenguaje (sin las de la interfaz)
const README_SECTIONS = [
  { title: 'La API: un núcleo mínimo' },
  { title: 'Biblioteca estándar' },
  { title: 'Geometría de construcción', skip: ['Restricciones desde el visor'] },
  { title: 'Operaciones booleanas' },
  { title: 'Texto' },
  { title: 'Límites actuales' },
];

// Ejemplos completos que enseñan lo esencial
const EXAMPLE_IDS = ['primeros', 'trazos', 'booleanas', 'geometria', 'restricciones', 'plano'];

/**
 * Una sección de un Markdown: desde su título hasta el siguiente del mismo
 * nivel o superior, sin las subsecciones de `skip`.
 */
export function mdSection(md, title, skip = []) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const level = (l) => /^(#+)\s/.exec(l)?.[1].length ?? 0;
  const start = lines.findIndex((l) => level(l) && l.replace(/^#+\s+/, '') === title);
  if (start < 0) throw new Error(`El README no tiene la sección «${title}»`);
  const lv = level(lines[start]);
  const out = [];
  let skipping = 0; // nivel de la subsección que se salta
  let fence = false;
  for (let i = start; i < lines.length; i++) {
    const l = lines[i];
    if (/^```/.test(l)) fence = !fence;
    const h = fence || /^```/.test(l) ? 0 : level(l);
    if (i > start && h && h <= lv) break;
    if (h && skipping && h <= skipping) skipping = 0;
    if (h && skip.includes(l.replace(/^#+\s+/, ''))) skipping = h;
    if (!skipping) out.push(l);
  }
  return out.join('\n').trim();
}

const entryMd = (e) =>
  [
    `### \`${signature(e)}\``,
    e.description,
    e.examples.length ? '```js\n' + e.examples.join('\n') + '\n```' : '',
    e.handles ? `Tiradores en el visor: ${e.handles}.` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

function referenceMd() {
  return REFERENCE.map(
    (part) =>
      `## Referencia: ${part.title}\n\n${part.note}\n\n` +
      part.groups.map((g) => `### ${g.title}\n\n${g.note ? g.note + '\n\n' : ''}${g.entries.map(entryMd).join('\n\n').replace(/^### /gm, '#### ')}`).join('\n\n'),
  ).join('\n\n');
}

/** Índice breve: cada grupo con sus firmas. */
function indexMd() {
  return REFERENCE.map((part) => `### ${part.title}\n\n${part.groups.map((g) => `- ${g.title}: ${g.entries.map((e) => `\`${signature(e)}\``).join(', ')}`).join('\n')}`).join('\n\n');
}

/** /llms.txt: resumen, reglas, índice de la API y enlaces. */
export function llmsTxt() {
  return `# Trazo

> ${SUMMARY}

Todo lo necesario para escribir dibujos (reglas, API completa con
descripciones y ejemplos) está en un solo archivo: [llms-full.txt](llms-full.txt).

${RULES}
## API

Entre corchetes, los parámetros opcionales.

${indexMd()}

## Enlaces

- [llms-full.txt](llms-full.txt): reglas, guía del lenguaje, referencia completa y ejemplos
- [La aplicación](${SITE})
- [Código fuente y README](${REPO})
`;
}

/** /llms-full.txt: todo en un archivo. */
export function llmsFull() {
  const guide = README_SECTIONS.map(({ title, skip }) => mdSection(README, title, skip)).join('\n\n');
  const examples = EXAMPLE_IDS.map((id) => EXAMPLES.find((x) => x.id === id))
    .filter(Boolean)
    .map((x) => `## ${x.title}\n\n${x.text}.\n\n\`\`\`js\n${x.code.trim()}\n\`\`\``)
    .join('\n\n');
  return `# Trazo: guía completa para escribir dibujos

> ${SUMMARY}

Aplicación: ${SITE} · Código: ${REPO}

${RULES}
# Guía del lenguaje

${guide}

# Referencia de la API

Entre corchetes, los parámetros opcionales. Los tiradores son lo que se
puede arrastrar en el visor (y qué argumento reescribe).

${referenceMd()}

# Ejemplos

${examples}
`;
}

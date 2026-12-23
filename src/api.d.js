// Declaraciones de la API para el autocompletado de Monaco y la referencia.
//
// El núcleo es mínimo a propósito. Lo de uso frecuente (círculos,
// rectángulos, colores, interpolación…) está en la biblioteca estándar
// (src/std), y su documentación se genera aquí a partir de su JSDoc.

import * as acorn from 'acorn';
import { STD_MODULES } from './std/index.js';
import { describeHandles } from './core/handles.js';

const CORE_DTS = `
/** Punto con nombre: se ve en el visor como tirador y se puede arrastrar. */
interface Point { readonly x: number; readonly y: number }
/** Un punto: point(x, y), [x, y] o {x, y} */
type PointLike = Point | [number, number] | { x: number; y: number };
/** Color CSS: "red", "#ff8800", "rgba(0,0,0,0.5)", "hsl(200 70% 50%)" */
type Color = string;
/** Patrón de discontinuas en veces el grosor, alternando dibujado y vacío: [3, 2] → 3 dibujado, 2 vacío… null o []: continua. */
type Dash = number[] | null;
/** Extremos de una línea abierta: 'butt' recto, 'round' redondeado (por defecto), 'square' cuadrado (sobresale medio grosor). */
type LineCap = 'butt' | 'round' | 'square';
/** Esquinas: 'miter' en pico, 'round' redondeadas (por defecto), 'bevel' cortadas. */
type LineJoin = 'miter' | 'round' | 'bevel';
/** Dónde va la línea respecto al borde de una figura cerrada: 'center' sobre él (por defecto), 'inside' por dentro, 'outside' por fuera. */
type StrokeAlign = 'center' | 'inside' | 'outside';
/** Estilo propio de un trazo (tiene prioridad sobre fill(), stroke(), strokeWidth(), dash()…). null: ninguno. */
/** construction: true, geometría de construcción (no se pinta; se elige y se restringe). */
interface Style { fill?: Color | null; stroke?: Color | null; strokeWidth?: number; dash?: Dash; lineCap?: LineCap; lineJoin?: LineJoin; strokeAlign?: StrokeAlign; construction?: boolean }
/** Segmento de a a b (geometría). */
interface Segment { readonly kind: 'segment'; readonly a: PointLike; readonly b: PointLike }
/** Recta infinita que pasa por a y b (geometría). */
interface Line { readonly kind: 'line'; readonly a: PointLike; readonly b: PointLike }
/** Semirrecta que empieza en a y pasa por b (geometría). */
interface Ray { readonly kind: 'ray'; readonly a: PointLike; readonly b: PointLike }
/** Segmento, recta o semirrecta. */
type LineLike = Segment | Line | Ray;
/** Circunferencia de centro c y radio r (geometría). */
interface Circle { readonly kind: 'circle'; readonly c: PointLike; readonly r: number }
/** Lado de una figura, del punto a al b: recto ('segment') o curvo ('curve'). Los rectos sirven como lado en las restricciones y en las construcciones. */
interface FigureSide { readonly kind: 'segment' | 'curve'; readonly a: Point; readonly b: Point }
/** Lo que se dibuja con un trazo: sus puntos (el inicio y el final de cada tramo, en orden) y sus lados (del punto i al i + 1, y en uno cerrado, del último al primero). Sirven para restricciones y cotas: keepDistance(r.points[0], r.points[3], 80), keepHorizontal(r.sides[0]). */
interface Figure { readonly kind: 'figure'; readonly closed: boolean; readonly points: Point[]; readonly sides: FigureSide[] }
/** Resultado de una operación booleana: sus piezas, cada una una figura (un contorno exterior y sus agujeros). Cuántas hay puede cambiar al mover las entradas: recórrelas con for (const p of u.pieces). Se ordenan por el origen de sus vértices: cada contorno empieza por la primera esquina de la primera figura que quede (si no queda ninguna, por el primer cruce) y la primera pieza es la que tiene ese vértice. Se puede volver a combinar entero: subtract(u, c). */
interface Pieces { readonly kind: 'pieces'; readonly pieces: Figure[] }
/** Lo que combinan las operaciones booleanas: una figura cerrada (rect, circle, polygon, close()…) o el resultado de otra booleana. */
type Shape = Figure | Circle | Pieces;

/** Caja de un texto: [x, y, ancho, alto] o {x, y, w, h}. Ancho o alto null: automático. Un punto: texto sin caja. */
type TextBoxLike = [number, number, number | null, number | null] | { x: number; y: number; w?: number | null; h?: number | null } | PointLike;
/** Tipografía: las fuentes incluidas son 'sans' (Inter), 'serif' (Source Serif 4), 'condensed' (Roboto Condensed) y 'mono' (JetBrains Mono). */
interface FontOptions {
  /** 'sans' | 'serif' | 'condensed' | 'mono' (o su nombre). Por defecto 'sans'. */
  family?: string;
  /** Tamaño pedido en px (por defecto 16). Solo cambia con fit. */
  size?: number;
  /** 400 (normal) o 700 ('bold'); otros valores se redondean al más cercano. */
  weight?: number | 'normal' | 'bold';
  style?: 'normal' | 'italic';
  /** Alto de cada línea, multiplicando el tamaño (por defecto 1.2). */
  lineHeight?: number;
  /** Espacio extra entre letras, en em (0.05 = 5 % del tamaño). */
  letterSpacing?: number;
  /** Espacio extra después de cada párrafo (\n), en em. */
  paragraphSpacing?: number;
}
/** Opciones de textBox y text: tipografía, maquetación y estilo. */
interface TextOptions extends FontOptions {
  /** Margen interior: n, [vertical, horizontal] o [arriba, derecha, abajo, izquierda]. */
  padding?: number | [number, number] | [number, number, number, number];
  /** 'word' (por defecto): corta entre palabras; 'anywhere': parte las palabras que no caben solas; 'none': solo con \n. */
  wrap?: 'word' | 'anywhere' | 'none';
  /** Máximo de líneas: pasarse cuenta como «no cabe». */
  maxLines?: number | null;
  align?: 'left' | 'center' | 'right' | 'justify';
  /** 'top' (por defecto), 'middle', 'bottom' o 'baseline' (la y es la línea base de la primera línea). */
  valign?: 'top' | 'middle' | 'bottom' | 'baseline';
  /** 'none' (por defecto): respeta size; 'shrink': lo reduce hasta que quepa (≥ minSize); 'fit': el mayor tamaño que cabe, entre minSize y maxSize. */
  fit?: 'none' | 'shrink' | 'fit';
  /** Tamaño mínimo de shrink / fit (por defecto, la mitad de size). */
  minSize?: number;
  /** Tamaño máximo de fit (por defecto, el alto de la caja). */
  maxSize?: number;
  /** Lo que aún no cabe: 'visible' (por defecto: se sale y avisa), 'clip' (solo las líneas que caben, recortadas en la caja) o 'ellipsis' (termina en «…»). */
  overflow?: 'visible' | 'clip' | 'ellipsis';
  /**
   * Marcado dentro del texto (por defecto false: todo es literal):
   * **negrita**, *cursiva*, ~~tachado~~, __subrayado__, {color|texto} (se puede anidar)
   * y {:nombre:} (un icono de icons).
   * Con \\ delante, una marca se escribe tal cual.
   */
  markup?: boolean;
  /**
   * Iconos para {:nombre:} (necesita markup: true). Cada uno ocupa 1 em de ancho
   * (o width em), va pegado a su palabra y, tras maquetar, se llama a su función
   * con la caja que le toca (a la altura de las mayúsculas), entre push() y pop().
   * info.color es el color del texto en ese punto.
   * @example icons: { moneda: (c, info) => { fill("gold"); circle([c.cx, c.cy], c.h * 0.4); } }
   */
  icons?: Record<string, TextIconDraw | { draw: TextIconDraw; width?: number }>;
  /** Avisar en la consola si el texto no cabe (por defecto true). */
  warn?: boolean;
  fill?: Color | null;
  /** Contorno de las letras (el texto no hereda stroke()). */
  stroke?: Color | null;
  strokeWidth?: number;
  dash?: Dash;
  lineCap?: LineCap;
  lineJoin?: LineJoin;
  strokeAlign?: StrokeAlign;
}
/** Caja de un icono dentro del texto: esquina, tamaño y centro (sirve como punto). */
interface TextIconBox { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly cx: number; readonly cy: number }
/** Dibuja un icono en su caja. info: nombre, tamaño de letra, color del texto ahí, línea y orden. */
type TextIconDraw = (caja: TextIconBox, info: { name: string; size: number; color: Color | null; line: number; index: number }) => void;
/** Resultado de maquetar un texto (coordenadas antes de las transformaciones). */
interface TextLayout {
  /** Tamaño final (puede ser menor que el pedido con fit 'shrink'). */
  readonly size: number;
  /** El tamaño final no es el pedido. */
  readonly shrunk: boolean;
  /** Cabe en la caja sin salirse ni recortarse. */
  readonly fits: boolean;
  /** Se sale de la caja (overflow 'visible'). */
  readonly overflow: boolean;
  /** Se ha recortado o cortado con «…». */
  readonly truncated: boolean;
  /** Texto que no se ha dibujado ('' si se ve todo): para seguir en otra caja. */
  readonly rest: string;
  readonly lineCount: number;
  /** Cada línea: su texto, su inicio (x, y de la línea base) y su ancho. */
  readonly lines: { text: string; x: number; y: number; width: number }[];
  /** Lo que ocupa realmente el texto. */
  readonly bounds: { x: number; y: number; w: number; h: number };
  /** La caja útil (la caja menos el padding). */
  readonly box: { x: number; y: number; w: number; h: number };
  /** Final de la última línea, en su línea base. */
  readonly end: [number, number];
}

// ## Documento
/** Tamaño del documento en píxeles. Sin size(), el documento se ajusta al dibujo. */
declare function size(ancho: number, alto: number): void;
/** Rellena todo el documento con un color. */
declare function background(color: Color): void;
/**
 * Opciones que cambian la imagen exportada. Lo que no se escribe sale de
 * Ajustes (y puede cambiar en otro navegador): escríbelas para que el dibujo
 * salga siempre igual. margin: margen alrededor del contenido sin size();
 * dimScale: tamaño de las cotas imprimibles sobre el automático (1 = 100 %);
 * pngScale: escala del PNG (2 = el doble de píxeles).
 * @example options({ margin: 10, dimScale: 1.5, pngScale: 2 });
 */
declare function options(opciones: { margin?: number, dimScale?: number, pngScale?: number }): void;

// ## Estilo
// Afecta a los trazos que vienen después. null: ninguno.
/** Color de relleno para los trazos siguientes (null: sin relleno). */
declare function fill(color: Color | null): void;
/** Color de línea para los trazos siguientes (null: sin línea). */
declare function stroke(color: Color | null): void;
/** Grosor de línea para los trazos siguientes. */
declare function strokeWidth(grosor: number): void;
/**
 * Línea discontinua para los trazos siguientes: longitudes en veces el grosor,
 * alternando dibujado y vacío, que se repiten. null o []: continua.
 * Una lista impar se repite entera para completar el ciclo: [3, 2, 3] es 3 ·2· 3 ·3· 2 ·3·.
 * @example dash([3, 2])      // discontinua
 * @example dash([0, 2])      // puntos (con lineCap 'round')
 * @example dash([6, 2, 0, 2]) // raya y punto
 */
declare function dash(patron: Dash): void;
/** Extremos de las líneas abiertas siguientes: 'butt' recto, 'round' redondeado, 'square' cuadrado. */
declare function lineCap(extremos: LineCap): void;
/** Esquinas de los trazos siguientes: 'miter' en pico, 'round' redondeadas, 'bevel' cortadas. */
declare function lineJoin(esquinas: LineJoin): void;
/** Posición de la línea en las figuras cerradas siguientes: 'center' sobre el borde, 'inside' por dentro, 'outside' por fuera. */
declare function strokeAlign(posicion: StrokeAlign): void;
/**
 * Geometría de construcción para las figuras siguientes (true) o no (false): no se pintan ni salen en el PNG, pero se ven en discontinua, se eligen y se restringen. Como propiedad del estilo: { construction: true }.
 * @example construction(true);
 * rect([0, 0], 100, 60);   // guía para colocar lo demás
 * construction(false);
 */
declare function construction(activa: boolean): void;

// ## Estado y transformación
/** Guarda el estado (estilo y transformación). */
declare function push(): void;
/** Recupera el último estado guardado con push(). */
declare function pop(): void;
/** Desplaza el sistema de coordenadas. */
declare function translate(x: number, y: number): void;
/** Gira el sistema de coordenadas (grados, sentido horario). */
declare function rotate(grados: number): void;
/** Escala el sistema de coordenadas. */
declare function scale(sx: number, sy?: number): void;

// ## Trazos
// La única figura: todo lo que se dibuja es un trazo.
/** Empieza un trazo en p. Termínalo con end() (abierto) o close() (cerrado). */
declare function begin(p: PointLike): void;
/** Tramo recto hasta p. */
declare function lineTo(p: PointLike): void;
/** Tramo curvo (Bézier cúbica) hasta p con puntos de control c1 y c2. */
declare function curveTo(c1: PointLike, c2: PointLike, p: PointLike): void;
/** Termina el trazo abierto: una línea (no se rellena). Devuelve la figura (sus puntos y sus lados). */
declare function end(estilo?: Style): Figure;
/** Cierra el trazo volviendo al inicio: una forma (triángulo, polígono, círculo…). Devuelve la figura (sus puntos y sus lados). */
declare function close(estilo?: Style): Figure;

// ## Operaciones booleanas
// Combinan figuras cerradas. Las entradas pasan a construcción (no se pintan,
// pero se ven con H, se eligen y se restringen) y el resultado se recalcula al
// moverlas. El resultado son sus piezas: una figura por pieza separada; un
// agujero es parte de su pieza. El estilo es el de la primera figura (menos
// construction); lo que lleve como último argumento manda. Los textos no se combinan.
/**
 * Unión: lo que cubre alguna de las figuras.
 * @example
 * const u = union(rect([0, 0], 100, 60), circle([100, 30], 30));
 */
declare function union(...figuras: (Shape | Style)[]): Pieces;
/**
 * Resta: la primera figura menos todas las demás.
 * @example
 * const placa = subtract(rect([0, 0], 120, 80), circle([60, 40], 15));
 */
declare function subtract(...figuras: (Shape | Style)[]): Pieces;
/**
 * Intersección: lo que cubren todas las figuras a la vez.
 * @example
 * const lente = intersection(circle([0, 0], 50), circle([60, 0], 50));
 */
declare function intersection(...figuras: (Shape | Style)[]): Pieces;
/**
 * Exclusión: lo que cubre un número impar de figuras (lo solapado se quita).
 * @example
 * exclude(rect([0, 0], 100, 100), rect([50, 50], 100, 100));
 */
declare function exclude(...figuras: (Shape | Style)[]): Pieces;

// ## Puntos
/** Crea un punto con nombre. Si x e y son números escritos tal cual, se puede arrastrar en el visor. Es un punto libre: el motor de restricciones lo mueve para cumplir las keep…() (sus números son la posición de partida). Con { fixed: true } queda fijo: no se arrastra ni lo mueven las restricciones. */
declare function point(x: number, y: number, opciones?: { fixed?: boolean }): Point;

/** Un lado para las restricciones: [p, q], line(p, q), lineThrough(p, q) o el lado recto de una figura (r.sides[i]). */
type Side = [Point, Point] | LineLike | FigureSide;
// ## Restricciones
// El dibujo entero es un boceto. No dibujan nada: antes de dibujar, el motor
// mueve los puntos libres (point(x, y) con números escritos) para que se cumplan todas.
// Da igual en qué línea estén. Los números de point() son la posición de partida.
/** Los dos puntos coinciden. */
declare function keepCoincident(a: Point, b: Point): void;
/** Misma altura: dos puntos, o los extremos de un lado. */
declare function keepHorizontal(a: Point | Side, b?: Point): void;
/** Misma vertical: dos puntos, o los extremos de un lado. */
declare function keepVertical(a: Point | Side, b?: Point): void;
/** Opciones de una cota. print: true la imprime (se pinta en el dibujo y sale en el PNG). */
interface DimOptions { print?: boolean }
/** Distancia entre dos puntos (una circunferencia cuenta por su centro), de un punto a un lado, o entre dos lados (quedan paralelos a esa distancia). */
declare function keepDistance(a: Point | Circle | Side, b: Point | Circle | Side, distancia: number, opciones?: DimOptions): void;
/** Ángulo del primer lado al segundo, en grados (sentido horario, como rotate). El orden de los puntos de cada lado ([p, q]: de p hacia q) decide en cuál de los cuatro sectores del cruce va la cota. */
declare function keepAngle(lado1: Side, lado2: Side, grados: number, opciones?: DimOptions): void;
/** Los dos lados son paralelos. */
declare function keepParallel(lado1: Side, lado2: Side): void;
/** Los dos lados son perpendiculares. */
declare function keepPerpendicular(lado1: Side, lado2: Side): void;
/** El punto está sobre la recta del lado. */
declare function keepOnLine(p: Point, lado: Side): void;
/** El punto está sobre la circunferencia. */
declare function keepOnCircle(p: Point, circulo: Circle): void;
/** Los dos lados miden lo mismo. */
declare function keepEqual(lado1: Side, lado2: Side): void;
/** Tangentes: un lado y una circunferencia (la recta la toca) o dos circunferencias (se tocan, por fuera o por dentro según estén ahora). */
declare function keepTangent(a: Side | Circle, b: Circle): void;
/** Las dos circunferencias comparten centro. */
declare function keepConcentric(circulo1: Circle, circulo2: Circle): void;
/** El punto queda en el centro del lado. */
declare function keepMidpoint(p: Point, lado: Side): void;
/** p y q, simétricos respecto a la recta del lado (el eje). */
declare function keepSymmetric(p: Point, q: Point, eje: Side): void;
/** Cota de referencia: muestra la distancia (como keepDistance) sin imponerla. */
declare function measureDistance(a: Point | Circle | Side, b: Point | Circle | Side, opciones?: DimOptions): void;
/** Cota de referencia: muestra el ángulo entre dos lados (como keepAngle) sin imponerlo. */
declare function measureAngle(lado1: Side, lado2: Side, opciones?: DimOptions): void;

// ## Texto
/** Tipografía para los textos siguientes (se guarda con push() y se recupera con pop()). */
declare function font(opciones: FontOptions): void;
/**
 * Texto dentro de una caja: salta de línea por palabras y, por defecto, respeta el tamaño
 * (si no cabe se sale de la caja y avisa). Con fit: 'shrink' lo reduce hasta que quepa.
 * Devuelve sus medidas: tamaño final, líneas, lo que ocupa, si cabe…
 */
declare function textBox(caja: TextBoxLike, texto: string, opciones?: TextOptions): TextLayout;
/** Calcula lo mismo que textBox, sin dibujar nada: para decidir antes de pintar. */
declare function measureText(caja: TextBoxLike, texto: string, opciones?: TextOptions): TextLayout;

`;

// ---- biblioteca estándar: a partir del JSDoc ---------------------------------

function parseDocs(source) {
  const comments = [];
  const ast = acorn.parse(source, { ecmaVersion: 'latest', onComment: comments });
  const out = [];
  for (const node of ast.body) {
    if (node.type !== 'FunctionDeclaration' || node.id.name.startsWith('_')) continue;
    const doc = comments.filter((c) => c.type === 'Block' && c.value.startsWith('*') && c.end <= node.start && /^\s*$/.test(source.slice(c.end, node.start))).pop();
    const text = doc ? doc.value.replace(/^\*/, '').split('\n').map((l) => l.replace(/^\s*\* ?/, '')).join('\n').trim() : '';
    // una etiqueta por línea; el tipo va entre las llaves exteriores
    const params = [...text.matchAll(/^@param[ \t]+\{(.*)\}[ \t]+(\[?)(\w+)\]?[ \t]*(.*)$/gm)].map((m) => ({ type: m[1], optional: !!m[2], name: m[3], text: m[4] }));
    const ret = text.match(/^@returns?[ \t]+\{(.*)\}[ \t]*$/m);
    const summary = text.split('\n@')[0].split('\n')[0].trim();
    const description = text.split('\n@')[0].replace(/\s*\n\s*/g, ' ').trim();
    const handles = describeHandles(node.id.name);
    // en la ayuda, los @handle se resumen en una línea legible
    const shown = text.replace(/^@handle.*$\n?/gm, '').trim() + (handles ? `\n\nTiradores en el visor: ${handles}` : '');
    out.push({ name: node.id.name, params, returns: ret ? ret[1] : 'void', summary, description, doc: shown, handles });
  }
  return out;
}

export const STD_DOCS = STD_MODULES.map((m) => ({ ...m, functions: parseDocs(m.source) }));

const STD_DTS = STD_DOCS.flatMap((m) =>
  m.functions.map((f) => {
    const sig = f.params.map((p) => `${p.name}${p.optional ? '?' : ''}: ${p.type}`).join(', ');
    return `/**\n * ${f.doc.split('\n').join('\n * ')}\n * (biblioteca estándar)\n */\ndeclare function ${f.name}(${sig}): ${f.returns};`;
  }),
).join('\n');

export const API_DTS = CORE_DTS + '\n' + STD_DTS + '\n';

// ---- referencia (F2) -------------------------------------------------------

/** Parte una lista de parámetros por las comas de primer nivel. */
function splitParams(text) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if ('{[(<'.includes(ch)) depth++;
    if ('}])>'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((p) => {
    const name = p.split(':')[0].trim();
    return { name: name.replace(/\?$/, ''), optional: name.endsWith('?') };
  });
}

/**
 * Grupos del núcleo a partir de las declaraciones: «// ## Título» abre un grupo,
 * las líneas «// …» que lo siguen son su nota, y cada declare function con su
 * comentario /** … *\/ es una entrada (los @example aparte).
 */
export function coreGroups(dts) {
  const groups = [];
  const re = /^\/\/ ## (.+)$|^\/\/ (.+)$|\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*declare function (\w+)\(([^)]*)\)/gm;
  for (const m of dts.matchAll(re)) {
    if (m[1]) groups.push({ title: m[1].trim(), note: '', entries: [] });
    const g = groups[groups.length - 1];
    if (!g) continue;
    if (m[2] && !g.entries.length) g.note = (g.note + ' ' + m[2].trim()).trim();
    if (m[4]) {
      const lines = m[3].split('\n').map((l) => l.replace(/^\s*\* ?/, '').trim()).filter(Boolean);
      g.entries.push({
        name: m[4],
        params: splitParams(m[5]),
        description: lines.filter((l) => !l.startsWith('@')).join(' '),
        examples: lines.filter((l) => l.startsWith('@example')).map((l) => l.replace(/^@example\s*/, '')),
        handles: '',
      });
    }
  }
  return groups;
}

const JS_GROUP = {
  title: 'JavaScript',
  note: 'Todo JavaScript está disponible; esto cambia en Trazo.',
  entries: [
    { name: 'Math.random', params: [], description: 'Con semilla: da los mismos números en cada ejecución, así la imagen no cambia sola.', examples: [], handles: '' },
    { name: 'console.log', params: [{ name: '...valores', optional: false }], description: 'Escribe en la consola de Trazo (panel Consola), con la línea de la que viene.', examples: [], handles: '' },
  ],
};

/** Referencia de la API: el núcleo (de las declaraciones) y la biblioteca (de su JSDoc). */
export const REFERENCE = [
  {
    title: 'Núcleo',
    note: 'Lo mínimo para dibujar. Todo lo demás está hecho con esto.',
    groups: [...coreGroups(CORE_DTS), JS_GROUP],
  },
  {
    title: 'Biblioteca estándar',
    note: 'Funciones escritas con el núcleo. El estilo, último parámetro, es opcional: sin él se usa el global. Puedes redefinir cualquiera con una función tuya del mismo nombre.',
    groups: STD_DOCS.map((m) => ({
      title: m.title,
      note: '',
      entries: m.functions.map((f) => ({
        name: f.name,
        params: f.params.map(({ name, optional }) => ({ name, optional })),
        description: f.description,
        examples: [],
        handles: f.handles || '',
      })),
    })),
  },
];

/** Firma legible: circle(c, r, [estilo]). */
export const signature = (e) => `${e.name}(${e.params.map((p) => (p.optional ? `[${p.name}]` : p.name)).join(', ')})`;

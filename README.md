# Trazo

Editor de imágenes por código: escribes JavaScript a la izquierda (Monaco), ves
el resultado a la derecha, y lo que haces en el visor **reescribe el código**.

**Pruébalo:** https://edoelas.github.io/trazo/ (se actualiza solo con cada cambio en `main`).

![captura](docs/captura.png)

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # tests del núcleo (vitest)
npm run corpus:galeria   # página con lo que dibuja cada programa de test/corpus/
npm run cobertura   # cuánto del núcleo (src/core) recorren los tests; informe en coverage/
npm run build && npx vite preview --port 4173 & npm run e2e   # prueba en Chromium
npm run e2e:mobile   # la misma, en un teléfono emulado (táctil)
```

## La API: un núcleo mínimo

El núcleo tiene solo 28 órdenes (más las restricciones). Todo lo de uso frecuente (círculos,
rectángulos, colores, interpolación…) está en la **biblioteca estándar**,
escrita encima de ellas (ver más abajo).

| Grupo | Órdenes |
|---|---|
| Documento | `size(ancho, alto)`, `background(color)`, `options({ margin, dimScale, pngScale })` |
| Estilo (`null`: ninguno) | `fill(color)`, `stroke(color)`, `strokeWidth(n)`, `dash(patrón)`, `lineCap(extremo)`, `lineJoin(esquina)`, `strokeAlign(posición)` (ver [Líneas](#líneas)), `construction(activa)` (ver [Geometría de construcción](#geometría-de-construcción)) |
| Estado y transformación | `push()`, `pop()`, `translate(x, y)`, `rotate(grados)`, `scale(sx, sy)` |
| Puntos | `point(x, y)`: punto con nombre que se puede arrastrar |
| Trazos | `begin(p)`, `lineTo(p)`, `curveTo(c1, c2, p)`, `end(estilo)`, `close(estilo)` |
| Operaciones booleanas | `union(…)`, `subtract(…)`, `intersection(…)`, `exclude(…)` (ver [Operaciones booleanas](#operaciones-booleanas)) |
| Texto | `textBox(caja, texto, opciones)`, `measureText(caja, texto, opciones)`, `font(opciones)` (ver [Texto](#texto)) |

Del propio JavaScript: `Math.random()` tiene semilla (cada ejecución da el
mismo dibujo) y `console.log(...)` escribe en la consola.

La única figura es el **trazo**: se empieza con `begin(p)`, se sigue con
`lineTo` o `curveTo`, y se termina con `end()` (abierto: una línea, no se
rellena) o `close()` (cerrado: una forma). Un punto es `[x, y]`, `{x, y}` o
`point(x, y)`.

```js
begin([0, 0]); lineTo([100, 0]); end();                     // una línea
begin([0, 0]); lineTo([50, 20]); lineTo([100, 0]); end();   // una línea de dos tramos
begin([0, 0]); lineTo([100, 0]); lineTo([50, -80]); close(); // un triángulo
begin([0, 0]); curveTo([30, -60], [70, -60], [100, 0]); end({ stroke: "teal" });
```

`end()` y `close()` aceptan un estilo propio `{ fill, stroke, strokeWidth, dash, lineCap, lineJoin, strokeAlign, construction }`.

También **devuelven la figura**: `{ kind: 'figure', closed, points, sides }`.
- `points`: el inicio y el final de cada tramo, en orden. Si un trazo cerrado
  acaba donde empezó, el último no se repite.
- `sides`: del punto `i` al `i + 1` (y en uno cerrado, del último al primero),
  cada uno `{ kind: 'segment' | 'curve', a, b }`.
- Un punto que se pasó como `point()` sigue siendo ese punto; los demás se
  calculan.

Sirven para restricciones, cotas y construcciones: `keepHorizontal(t.sides[0])`,
`intersectionPoint(r.sides[1], k)`.

### Líneas

Además del color y el grosor, la línea tiene cuatro propiedades. Cada una
existe como orden global (afecta a lo que se dibuje después, se guarda con
`push()`/`pop()`) y como clave del estilo propio:

| Propiedad | Valores | Por defecto |
|---|---|---|
| `dash(patrón)` | lista de longitudes **en veces el grosor**, alternando dibujado y vacío, que se repite. `null` o `[]`: continua | continua |
| `lineCap(extremo)` | `'butt'` recto · `'round'` redondeado · `'square'` cuadrado (sobresale medio grosor) | `'round'` |
| `lineJoin(esquina)` | `'miter'` en pico · `'round'` redondeada · `'bevel'` cortada | `'round'` |
| `strokeAlign(posición)` | `'center'` sobre el borde · `'inside'` por dentro · `'outside'` por fuera | `'center'` |

```js
strokeWidth(4);
dash([3, 2]);          // 3 dibujado (12 px), 2 vacío (8 px)…
dash([0, 2]);          // puntos: un 0 con extremo redondo o cuadrado
dash([6, 2, 0, 2]);    // raya y punto
rect([0, 0], 100, 60, { strokeAlign: "inside", lineJoin: "miter" });
```

- Al medir en veces el grosor, el patrón conserva su aspecto si cambias el
  grosor.
- Una lista impar se repite entera para completar el ciclo, como en Canvas y
  SVG: `[3, 2, 3]` es 3 dibujado, 2 vacío, 3 dibujado, 3 vacío, 2 dibujado,
  3 vacío.
- Por dentro o por fuera solo cambian las figuras cerradas (y los textos); una
  línea abierta va siempre centrada. La línea por fuera cuenta para el tamaño
  automático del documento; la de dentro no.
- Los extremos afectan a las líneas abiertas y a cada trazo de una discontinua.
- Un 0 en el patrón es un punto, y solo se ve gracias al extremo redondo o
  cuadrado. Con extremo recto (`'butt'`), Canvas y SVG no dibujarían nada;
  Trazo lo dibuja como un cuadradito de un grosor, que resta del hueco
  siguiente (`[0, 2]` se ve como `[1, 1]`), para que la línea nunca
  desaparezca.

## Biblioteca estándar

Funciones de uso frecuente escritas en el propio Trazo, solo con el núcleo
(`src/std/`):

| Módulo | Funciones |
|---|---|
| Formas | `line`, `polyline`, `polygon`, `rect`, `roundRect`, `ellipse`, `circle`, `regularPolygon`, `star` |
| Puntos y números | `lerp`, `polar`, `distance` |
| Geometría | `lineThrough`, `ray`, `guideX`, `guideY`, `circleThrough`, `midpoint`, `parallel`, `perpendicular`, `bisector`, `offset`, `angledLine`, `project`, `mirror`, `intersectionPoints`, `intersectionPoint`, `tangents` |
| Color | `rgb`, `hsl` |
| Azar | `random`, `pick` |

```js
fill("#f2cc8f");                    // estilo global: lo usan todas
rect([40, 40], 140, 90);
circle([290, 85], 50);
circle([400, 85], 50, { fill: "teal" });  // estilo propio opcional, último parámetro
```

Cómo funciona:

- **Son funciones normales**, no órdenes nuevas: la traza solo contiene
  órdenes del núcleo, así que la escena, el pintado y los exportadores no
  cambian al añadir funciones.
- **Se cargan antes que tu código, en un ámbito exterior.** Puedes redefinir
  cualquiera con una función tuya del mismo nombre sin romper las demás.
- **Nunca se editan desde el visor.** Para ti, el círculo lo crea tu llamada
  `circle(...)`: es lo que muestran el inspector y los errores (un error dentro
  de la biblioteca se marca en tu línea). Supr borra esa llamada; arrastrar un
  vértice que llega por parámetro (la esquina de `rect`, los extremos de
  `line`) reescribe tu argumento; lo que calcula la biblioteca (los puntos de
  un círculo) se explica y no se puede arrastrar.
- **Convenciones** de cada función que dibuja: el estilo es el último
  parámetro, opcional, y se pasa tal cual a `close(estilo)` / `end(estilo)`;
  los vértices se pasan tal cual a `begin`/`lineTo` para que se puedan
  arrastrar; devuelve lo que devuelve `close()` / `end()` (su figura: `rect`,
  `polygon`, `star`…; `circle` devuelve su circunferencia); se documenta con JSDoc, del que se generan el autocompletado y la
  referencia F2.
- **Tiradores declarados.** Cada función dice en su JSDoc qué argumentos se
  manipulan en el visor (`src/core/handles.js` interpreta las etiquetas):

  ```js
  /**
   * @handle c              el argumento c es un punto (círculo: centro)
   * @handle r radius c     un número: distancia a c (círculo: radio)
   * @handle ancho,alto size p   dos números: la esquina p + (ancho, alto)
   * @handle puntos         una lista: cada [x, y] es un tirador
   */
  ```

  También hay `dx`/`dy` (radios de la elipse) y un ángulo opcional para
  `radius` (puede ser una expresión con otros argumentos, como
  `-90+180/puntas` en `star`). Los números se ven como **rombos** y los puntos
  como círculos. Al arrastrarlos se reescribe el argumento que escribiste, también
  a través de tus funciones; si es un valor calculado, el tirador sale gris y
  explica por qué. Si solo una coordenada se calcula (`[40 + i * 60, 60]`),
  el punto se mueve por la otra y la barra de estado lo avisa. Mientras se ejecuta, se registran las llamadas del usuario a
  estas funciones (argumentos y tramo de la traza que produjeron), aparte de la
  traza.
- `STD_VERSION` en `src/std/index.js` numera la biblioteca: un cambio de
  comportamiento debe ir en una versión nueva.

## Geometría de construcción

**Cualquier figura puede ser de construcción**: geometría que no se pinta y
sirve de apoyo para colocar lo demás. Es una propiedad del estilo, así que vale
para todas las funciones de la biblioteca y para las tuyas que reciben el estilo:

```js
const marco = rect([0, 0], 300, 200, { construction: true });
const c = point(150, 100);
keepOnLine(c, marco.sides[0]);   // se restringe como cualquier figura

construction(true);              // también como orden global, con push()/pop()
polygon([[0, 0], [80, 0], [40, 60]]);
construction(false);
```

No se pinta ni sale en el PNG, no cuenta para el tamaño automático y se ve en
discontinua (se oculta con «Ver construcción»). Su estilo se conserva: al volver
a trazo recupera su aspecto. Una figura cerrada de construcción se elige solo
por su contorno. Los textos siempre se pintan. Un segmento o una
circunferencia de apoyo son `line(a, b, { construction: true })` y
`circle(c, r, { construction: true })`.

Segmentos, rectas, semirrectas y circunferencias son **datos**: objetos
`{ kind, a, b }` o `{ kind: 'circle', c, r }`. `line()`, `circle()` y
`circleThrough()` pintan y devuelven su entidad; las construcciones
(paralela, perpendicular, mediatriz, proyección, simétrico, cortes, tangentes)
las calculan a partir de tus puntos, así que al arrastrar esos puntos todo se
recalcula y las relaciones se mantienen:

```js
const a = point(70, 340), b = point(300, 300), p = point(100, 130);
const base = line(a, b, { construction: true });
const q = intersectionPoint(parallel(base, p), perpendicular(base, b));
polygon([a, b, q, p]);          // trapecio rectángulo, siempre
```

- **Cortes.** `intersectionPoints(e1, e2)` da la lista (0, 1 o 2) e
  `intersectionPoint(e1, e2)`, el primero o `null`. Con una circunferencia
  hay dos cortes posibles: `intersectionPoint(lado, k, 1)` elige uno y es
  siempre el mismo (se cuenta sobre la recta y la circunferencia enteras); si
  sale del segmento da `null`, nunca el otro. Así una restricción sobre un
  corte no salta a otro sin avisar.

- **Las rectas no se pintan.** Las rectas infinitas (`lineThrough`, `ray`,
  `parallel`, `perpendicular`, `bisector`, `offset`, `angledLine`,
  `guideX`/`guideY`) son siempre geometría de construcción: quedan en la
  escena como guía (`kind: 'guide'`). Como las figuras de construcción, en el
  visor se ven en discontinua y se ocultan con «Ver construcción» (Vista). Se
  pueden seleccionar, salen en el árbol con la etiqueta «construcción» y
  muestran los tiradores de su llamada (la paralela, su punto `p`). No cuentan
  para el tamaño del documento ni salen en el PNG.
- **Se restringe como lo demás.** Una línea o una circunferencia de
  construcción sirven de apoyo para las restricciones:
  `keepOnCircle(p, circle(c, 60, { construction: true }))`, una paralela a una
  línea de construcción…
- **Crearla desde el visor.** Con **Construcción** (C) activado, lo que se
  dibuja o se inserta lleva `{ construction: true }`: Línea, Varias líneas,
  Polígono y Rectángulo crean puntos con nombre unidos por
  `line(…, { construction: true })`. En Detalles, la casilla **Construcción**
  del bloque Estilo escribe `construction: true` en el estilo propio de
  cualquier figura (en la llamada a tu función si lo recibe por parámetro);
  al desmarcarla la quita (o escribe `construction: false` si viene de
  `construction(true)`).
- Los puntos calculados (`midpoint`, `intersectionPoint`, …) son `point()` de la
  biblioteca: se ven grises y no se arrastran; se mueven arrastrando los puntos
  de los que dependen.
- `line()` y `circle()` devuelven su entidad, así lo que dibujas también sirve
  para construir.
- Los segmentos y semirrectas solo se cortan dentro de su tramo; las rectas,
  siempre. Con circunferencias puede haber dos cortes: `intersectionPoints()`
  devuelve la lista.

- `pointOn(e, t)` da un punto sobre una entidad (t = distancia con signo desde
  su origen, o ángulo en una circunferencia). En el visor el punto **se
  desliza**: arrastrarlo solo cambia `t`.
- Arrastrar un punto parcialmente literal (`point(400, c.y)`, `[x * 2, 0]`)
  mueve solo la coordenada literal.

### Restricciones: el dibujo entero es un boceto

Como en el boceto de un programa CAD, las relaciones se declaran y un **motor
de restricciones** coloca los puntos para que se cumplan todas a la vez. Cada
restricción es una línea de código, y da igual en qué parte del programa esté:

```js
const a = point(80, 220, { fixed: true });
const b = point(280, 220);
const c = point(190, 90);
keepHorizontal(a, b);
keepDistance(a, b, 200);
keepDistance(b, c, 150);
keepAngle([a, b], [a, c], -50);
polygon([a, b, c]);
```

| Función | Qué mantiene |
| --- | --- |
| `keepHorizontal(a, b)` / `keepVertical(a, b)` | dos puntos a la misma altura / en la misma vertical; con un lado, `keepHorizontal(lado)` |
| `keepCoincident(a, b)` | los dos puntos en el mismo sitio |
| `keepDistance(a, b, d)` | distancia entre dos puntos (una circunferencia cuenta por su centro), de un punto a un lado, o entre dos lados (quedan paralelos a esa distancia) |
| `keepAngle(lado1, lado2, grados)` | ángulo del primer lado al segundo (sentido horario, como `rotate`); el orden de los puntos de cada lado elige el sector del cruce donde va la cota |
| `keepParallel(l1, l2)` / `keepPerpendicular(l1, l2)` | lados paralelos / perpendiculares |
| `keepOnLine(p, lado)` / `keepOnCircle(p, c)` | el punto sobre la recta del lado / sobre la circunferencia |
| `keepEqual(l1, l2)` | los dos lados miden lo mismo |
| `keepTangent(lado, c)` / `keepTangent(c1, c2)` | la recta toca la circunferencia / las dos circunferencias se tocan (por fuera o por dentro, según estén al escribirla) |
| `keepConcentric(c1, c2)` | las dos circunferencias comparten centro |
| `keepMidpoint(p, lado)` | el punto en el centro del lado |
| `keepSymmetric(p, q, eje)` | p y q simétricos respecto a la recta del lado `eje` |
| `measureDistance(a, b)` / `measureAngle(l1, l2)` | **cotas de referencia**: muestran la medida (entre paréntesis) sin imponerla; no mueven nada |

Las cotas (`keepDistance`, `keepAngle`, `measureDistance` y `measureAngle`)
aceptan al final unas opciones: con `{ print: true }` la cota es
**imprimible**, por ejemplo `keepDistance(a, b, 200, { print: true })`.

Un **lado** es `[p, q]`, `line(p, q)`, `lineThrough(p, q)` o el lado
recto de una figura (`r.sides[1]`). Un punto también puede ser un punto de una
figura (`r.points[2]`).

**Cómo se ejecuta.** El programa corre dos veces:
1. La primera recoge los puntos libres y las restricciones.
2. El motor resuelve.
3. La segunda dibuja con los puntos ya colocados.

Por eso un bucle que mide `distance(a, b)` ve la distancia final aunque
`keepDistance` esté más abajo. Si las restricciones cambian según dónde quedan
los puntos (una restricción dentro de un `if` que mira una posición), se repite
hasta cuatro veces y, si no se estabiliza, se avisa.

**Puntos libres.**
- **Libres:** los `point(x, y)` con los dos números escritos. Sus números son
  la posición de partida.
- **Fijos:** con `{ fixed: true }` no se mueven nunca.
- **Constantes:** un `point()` que sale solo de números, constantes y
  cuentas entre ellos (`point(0, alto + 10)`) entra en el motor como fijo:
  la restricción mueve lo demás.
- **Calculados por la biblioteca:** `midpoint(a, b)`,
  `intersectionPoint(r.sides[1], k)`, `project`, `mirror`… se restringen
  como cualquier punto: el motor mueve los puntos libres y los números de las
  figuras de los que salen.
- **Calculados a mano:** un `point(a.x, 40)` escrito con cuentas sobre otros
  puntos, en una variable intermedia o en una función tuya, también: el motor
  sigue las cuentas y mueve los puntos de los que sale (aquí, `a`). Si no sale
  de nada que el motor pueda mover (solo de puntos fijos), cuenta como fijo.
- **Literales sueltos:** un `[x, y]` escrito en una llamada tampoco. La
  herramienta del visor le da nombre (`const p1 = point(x, y)`).

**Medidas de las figuras.** Las restricciones también pueden cambiar los
números escritos que llegan tal cual a una medida de una figura: el ancho y el
alto de `rect(p, 30, 20)`, el radio de `circle(c, 40)` (sea o no de construcción),
o el `20` de `tarjeta(p, 20)` si llega intacto al `rect` de dentro. También
una constante escrita con un número (`const lado = 32`) si todos sus usos son
medidas de figuras pasadas tal cual (`rect(p, lado, 60)`): el motor la cambia
en su declaración y cambian todas las figuras que la usan. Si se usa para otra
cosa (un bucle, un punto, una cuenta), o es un `let`, no cambia. Así se
acota, por ejemplo, el alto de un rectángulo, o una circunferencia pasa a tocar
una recta (`keepTangent`) cambiando su radio si su centro no se puede mover.
- El número resuelto se escribe en su sitio, como las posiciones de los puntos.
- El editor tacha en rojo los números que mandan las restricciones y muestra
  detrás, resaltado, el valor calculado (también hay una marca roja en la
  regla de la derecha): `rect(p1, 300 → 200, 151)`. Se tachan si el código no dice
  lo que valen. Si coinciden pero una restricción los fija del todo (por
  ejemplo, tras arrastrar una esquina de un rectángulo acotado), el número
  queda en un recuadro azul, sin tachar: cambiarlo ahí no tendría efecto. Al pasar el ratón dice qué restricción manda. Si no
  coinciden, Ctrl+. escribe el valor; «Escribir los valores resueltos», en el
  menú del editor, los escribe todos. Pasa lo mismo con las coordenadas de los
  puntos.
- Un número calculado (`rect(p, w * 2, h)`) no cambia: la restricción sale en
  rojo y Detalles explica qué medida se calcula y en qué línea. Si la llamada
  está en el nivel principal, el botón **Escribir el número** cambia la
  cuenta por su valor (`rect(p, 32, h)`) y el motor ya la puede cambiar.
- Si una restricción no se cumple porque usa un punto con cuentas que no sale
  de nada que el motor pueda mover (`point(a.x, 40)` con `a` fijo), Detalles
  lo dice y, si es un `point()` del nivel principal, **Escribir los números**
  lo deja con sus números escritos, un punto libre.
- Un punto que ya no existe (un `intersectionPoint` de dos lados que ya no
  se cortan da `null`) tampoco para el dibujo: su restricción sale en rojo,
  «el punto ya no existe», y vuelve a usarse cuando el corte reaparece. Nunca
  se engancha a otro corte.
- Un número escrito una vez es uno solo: en un bucle o en una constante,
  cambia en todas las figuras que lo usan. Al pasar el ratón por su marca, el aviso dice cuántas
  figuras lo usan; para cambiar solo una, hay que darle su propio número.
- El motor prefiere mover puntos: una medida solo cambia si con los puntos no
  basta.
- Las medidas cuentan en los grados de libertad del dibujo.

**El motor** está en `src/core/solver.js`, es propio y solo depende de las ecuaciones de cada restricción (`src/core/kinds.js`) y de la geometría básica (`src/core/geom.js`). Por dentro resuelve números con nombre: cada punto libre son dos, su x y su y.
1. Busca la posición más cercana a la de partida que cumple todo, por
   proyecciones sucesivas con mínimos cuadrados.
2. Así un giro grande no estira los lados, y el punto que se arrastra pesa más
   que los demás, de modo que son los otros los que se adaptan.
3. Si no se puede cumplir todo, queda lo más cerca posible (Levenberg-Marquardt)
   y marca en rojo las restricciones que no se cumplen.

**Grados de libertad.** Se calculan con el núcleo de la jacobiana en la
solución:
- Un punto definido del todo se pinta en verde.
- Al pasar por encima de un punto, el aviso dice cuántos grados de libertad le
  quedan.
- El grupo Restricciones del árbol dice cuántos le quedan al dibujo.

**El código muestra lo que se ve.** Al soltar un arrastre, aplicar una
restricción o cambiar un valor desde el visor o Detalles, las posiciones
resueltas se escriben en los `point(x, y)`. Un solo Ctrl+Z deshace la
edición y esa escritura. Mientras escribes en el editor no se toca nada.

### Restricciones desde el visor

- **Barra.** La sección **Restricciones** tiene un botón por herramienta. Pulsas,
  por ejemplo, Perpendicular, eliges los dos lados y la línea `keep…()` se
  escribe al momento donde está el cursor. Si el cursor está antes de algo que
  usa (un punto definido más abajo), va detrás de su última definición y la
  barra de estado lo dice.
  - Cada herramienta decide la relación según lo que elijas: **Horizontal** con
    un lado lo deja horizontal y con dos puntos, a la misma altura;
    **Coincidente** pone un punto sobre otro punto, sobre una recta o sobre una
    circunferencia, y con dos circunferencias las hace concéntricas;
    **Distancia** vale para un lado solo (su longitud: tras elegirlo, Enter o
    otro clic en él), dos puntos, un punto y un lado, o dos lados (que quedan
    paralelos a esa distancia); **Tangente**, para un lado y una
    circunferencia o dos circunferencias.
  - **Punto medio** (un punto y un lado) y **Simétrico** (dos puntos y el lado
    que hace de eje) completan el juego habitual de un CAD en 2D.
  - Si eliges algo que no vale (un punto para Paralela), lo dice y no lo coge.
  - Sigue activa para aplicar otra; un segundo clic en el botón la apaga.
- **Valor medido.** Distancia y ángulo se escriben con el valor que miden en ese
  momento, así que añadir una cota no mueve nada. Luego se cambia el número.
- **Cotas de referencia.** Si el dibujo ya fija lo que mides (por ejemplo, la
  distancia entre dos puntos fijos, o un lado ya acotado por otras
  restricciones), la cota no se impone: se escribe `measureDistance(…)` o
  `measureAngle(…)`, se ve entre paréntesis y más tenue, y solo mide. Se
  detecta contando los grados de libertad con y sin ella. En Detalles, «de
  referencia» la pasa de una forma a otra.
- **Qué se mueve.** Como en un CAD, lo que manda se queda quieto y se adapta lo
  demás: el segundo elemento elegido, o el punto que se pone sobre una recta o una
  circunferencia.
- **Toda la figura se puede elegir**, no solo sus tiradores: las cuatro
  esquinas y los cuatro lados de un `rect`, los vértices y lados de un polígono
  regular o de una estrella, los extremos de los ejes de una elipse…
  - Si el punto llega por parámetro (la esquina `p` de `rect`, los vértices de
    `polygon`), se escribe ese punto.
  - Si lo calcula la figura, se escribe `r1.points[i]` o `r1.sides[i]`, y la
    figura recibe nombre si no lo tiene: `const r1 = rect(…)`.
  - Los puntos que calcula una figura se mueven con ella: acotar la altura de
    un `rect` escribe `keepDistance(r1.points[1], r1.points[2], 90)`, y al
    cambiar la cota se reescribe el alto del `rect`. Si la figura sale de un
    punto libre (`rect(p, …)`), sus esquinas siguen a `p`.
- **Fijo** añade `{ fixed: true }`; otra vez, lo quita.
- **Liberar** quita todas las restricciones de un punto.
- Al quitar restricciones (Supr, «Quitar restricción» en Detalles o
  Liberar), antes se escriben en el código las posiciones resueltas: lo que
  movían se queda donde está, no vuelve a los números de antes.

| Selección | Herramientas | Código |
| --- | --- | --- |
| un lado | Horizontal, Vertical, Distancia (su longitud) | `keepHorizontal([a, b])`, `keepDistance(a, b, 120)` |
| dos lados | Paralela, Perpendicular, Ángulo, Misma longitud, Distancia | `keepParallel([a, b], [c, d])`, `keepAngle([a, b], [c, d], 30)`, `keepEqual([a, b], [c, d])`, `keepDistance([a, b], [c, d], 40)` |
| punto + lado | Coincidente, Distancia, Punto medio | `keepOnLine(p, [a, b])`, `keepDistance(p, [a, b], 40)`, `keepMidpoint(p, [a, b])` |
| punto + circunferencia | Coincidente | `keepOnCircle(p, k)` (si la circunferencia no tiene nombre, recibe uno: `const k1 = circle(…)`) |
| lado + circunferencia | Tangente | `keepTangent([a, b], k)` |
| dos circunferencias | Coincidente, Tangente | `keepConcentric(k1, k2)`, `keepTangent(k1, k2)` |
| dos puntos + lado | Simétrico | `keepSymmetric(p, q, [a, b])` |
| dos puntos (o centros) | Coincidente, Horizontal, Vertical, Distancia | `keepCoincident(a, b)`, `keepHorizontal(a, b)`, `keepDistance(a, b, 120)` |
| un punto | Fijo, Liberar | `point(x, y, { fixed: true })` / quita sus `keep…()` |

**Árbol de la escena.** Arriba del árbol, el grupo **Restricciones** lista todas
las restricciones, con su valor, lo que relacionan, su línea y si se cumplen.
- Al elegir una, se resaltan en el visor los lados, puntos y circunferencias
  que relaciona (y su cota), y en el código su línea `keep…()` y los
  `point()` de sus puntos.
- **Detalles** muestra su ficha: el valor (editable), lo que relaciona, si se
  cumple y un botón para quitarla.
- Supr la quita.

**Cotas.** Distancias y ángulos se dibujan en el visor como en un plano: una
línea con flechas y el valor, o un arco con los grados en el cruce de los dos
lados.
- Con Seleccionar, un clic en la cota (su número, su línea, sus flechas o su
  arco) la elige, como en el árbol. Las líneas de referencia y los puntos
  medidos no la eligen: un clic ahí elige o mueve la figura acotada. Un clic en el número de la ya elegida, o un
  doble clic, abre un campo: Intro escribe el número en el código, Esc cancela
  y Ctrl+Z deshace.
- Se colocan como en un plano: las distancias, por fuera de la figura (si dos
  cotas se pisan, una se aleja); las cortas, con las flechas por fuera. La
  distancia de un punto a una recta va sobre la perpendicular, con la recta
  prolongada a trazos si hace falta. El ángulo, en el cruce de los dos lados
  (prolongados a trazos si no llegan) y con el arco más abierto si el ángulo
  es estrecho, para que quepan las flechas.
- **En qué sector va la cota de ángulo.** Dos rectas que se cruzan hacen
  cuatro sectores (dos con un valor y dos con el otro). Lo decide el orden de
  los puntos de cada lado: el arco va del rayo `[p, q]` del primer lado (de
  p hacia q) al del segundo. El botón Ángulo orienta cada lado desde el cruce
  hacia el propio segmento, así la cota cae en el hueco entre los dos trazos
  (`keepAngle([b, a], [b, c], 120)` si se tocan en `b`), y escribe siempre
  un número positivo. Para cambiarla de sector, **arrastra su número** al
  sector que quieras: se reescribe el orden de los puntos (y, en un
  `keepAngle`, el número, para que no se mueva nada). Solo se puede con
  lados escritos como `[a, b]`.
- La cota se ve en rojo si la restricción no se cumple, en gris si su valor se
  calcula (`k * 10`) y entre paréntesis si es de referencia.
- Vista → Restricciones en el dibujo (D) las oculta, junto con las marcas.
- **Cotas imprimibles.** En Detalles, «imprimir la cota» escribe
  `{ print: true }` en la llamada (y la quita al desmarcarla). Una cota
  imprimible es parte del dibujo: en el PNG y en la previsualización se pinta
  con un estilo técnico (línea fina negra, flechas y el número). Su tamaño
  crece con el dibujo, así ocupa siempre la misma parte de la imagen: con un
  dibujo de 400 unidades el número mide 11, con uno de 4000, 110. En Ajustes
  → Documento, «Cotas» las agranda o achica sobre eso (100 % = automático).
  Al editar se ve como las demás. Sin
  `size()`, el lienzo automático crece para que quepa. El número se lee desde
  abajo o desde la derecha, como en un plano.

**Marcas.** Las restricciones sin número (horizontal, paralela, coincidente…)
se ven en el visor como una pequeña etiqueta con su icono junto a lo que
relacionan (las de dos lados, una en cada lado). Se apartan para no tapar el
número de ninguna cota. Al pasar el ratón se resalta a qué se aplica; un clic
la elige, como en el árbol. En rojo si no se cumple. Se ven siempre; Vista →
Restricciones en el dibujo (D) las oculta.

**Construcciones.** Siguen disponibles `pointOn(…)` y las construcciones de la
biblioteca (`parallel`, `perpendicular`, `offset`,
`angledLine`…). Son geometría por código, calculada en orden, útil para dibujos
generados. Sus números también aparecen como cotas y en Detalles.

**Límites.**
- La herramienta del visor solo escribe restricciones en el nivel superior del
  programa. Las de bucles y funciones se resuelven, pero no se editan desde el
  visor.
- Tampoco relaciona elementos con transformaciones distintas (`translate`,
  `rotate`).
- Las restricciones se miden en las coordenadas en que se escriben los puntos:
  dentro de un `scale(2)`, una distancia de 50 se ve como 100.
- Todavía no hay radios variables: la tangencia mueve los centros y los lados,
  no el radio.

## Operaciones booleanas

`union`, `subtract`, `intersection` y `exclude` combinan figuras cerradas:

```js
const placa = rect([0, 0], 120, 80);
const taladro = circle([60, 40], 15);
const u = subtract(placa, taladro, { fill: "#f2cc8f" });
```

- **Las entradas pasan a construcción.** `placa` y `taladro` ya no se pintan,
  pero siguen ahí: se ven en discontinua con «Ver construcción» (H), se eligen,
  se arrastran y se restringen, y el resultado se recalcula. Las restricciones
  se escriben sobre las entradas, que tienen un nombre fijo en el código.
- **El resultado son sus piezas**: `{ kind: 'pieces', pieces: [figura, …] }`.
  Cada pieza separada es una figura y un objeto en el visor (en el árbol,
  dentro del nodo «Resta», tras los enlaces a sus entradas: «pieza 1 de 2»); un agujero es parte de su pieza. Las piezas que
  solo se tocan en un punto son piezas separadas. Cuántas hay puede cambiar al
  mover las entradas, así que se recorren: `for (const p of u.pieces)`.
  Se ordenan por el origen de sus vértices: cada contorno empieza por la
  primera esquina de la primera figura que quede (en `subtract(r1, k1)`, la
  esquina 0 de `r1` si no la tapa `k1`) y, si no queda ninguna, por el
  primer cruce; la primera pieza es la que tiene ese vértice. Así
  `u.pieces[0].points[0]` sigue siendo el mismo aunque se muevan las entradas
  y aparezcan otros vértices. Un vértice de una pieza se puede restringir: el
  motor mueve las entradas (si al moverlas aparece o desaparece un vértice
  antes que él, el índice pasa a ser otro; restringir las entradas o sus
  cruces con `intersectionPoint` no tiene ese problema).
- **Arrastrar el resultado lo mueve entero**: en el visor se mueven lo mismo
  todas sus figuras de entrada (también las de las booleanas que tenga
  dentro), con un solo Ctrl+Z. Si una entrada solo puede ir en horizontal o en
  vertical (tiene una coordenada calculada), todas van así; si alguna no se
  puede mover, se dice cuál.
- **Se encadenan**: el resultado entero es entrada de otra booleana,
  `subtract(union(a, b), c)`.
- `subtract(a, b, c)` es `a` menos todas las demás; `exclude` deja lo que
  cubre un número impar de figuras.
- **Estilo**: el de la primera figura (en una resta, la que queda), con
  todo: relleno, línea, grosor, discontinuo. Lo que lleve la propia llamada
  como último argumento manda (`union(a, b, { fill: "teal" })`). El estilo
  activo en la línea de la booleana no cuenta, y «construcción» no se hereda.
  Todas las piezas lo comparten; «Solo este objeto» lo escribe en la llamada
  a la booleana. Las entradas conservan el suyo.
- Las figuras pueden tener transformaciones distintas: se combinan en las
  coordenadas de la llamada a la booleana.
- Se combinan las figuras cerradas que devuelven las funciones de dibujo
  (`rect`, `circle`, `polygon`, `close()`…, también las tuyas). Los
  textos y las líneas abiertas dan error.
- Las curvas se conservan exactas (no se aproximan con polígonos). Lo calcula
  [path-bool](https://github.com/r-flash/PathBool.js).
- **Los cruces entre las entradas se restringen**: con la herramienta
  Restringir se eligen como un punto más (con «Ver construcción») y se
  escriben `intersectionPoint(r1.sides[0], k1, 0)`; el motor mueve las
  entradas. Al dibujar encima de uno, se usa ese cruce. Si deja de existir, la
  restricción sale en rojo y no se engancha a otro.
- **Desde el visor**: selecciona dos o más figuras (Mayús+clic añade a la
  selección) y pulsa un botón del grupo **Combinar** de la barra: **Unir**,
  **Restar**, **Intersecar** o **Excluir**. Escribe `const u1 = subtract(a, b);`
  donde está el cursor (o detrás de la última entrada, si desde ahí no se ve) y
  deja seleccionado el resultado. Las entradas van en el orden en que las
  elegiste: en Restar, a la primera se le quitan las demás. Las que no tienen
  nombre lo reciben (`const r1 = rect(…)`); una pieza de otra booleana se
  escribe `u.pieces[i]` si hay varias. Ctrl+Z lo deshace de una vez.
- **Construir formas** (último botón de **Combinar**): con dos a seis figuras
  seleccionadas, el visor marca las regiones en que se cortan. Haz clic en las
  que quieres quedarte (arrastra para elegir varias; Alt+clic quita una; en
  el móvil, otro toque la quita): lo que no eliges se vela y la barra de
  abajo dice qué se escribiría. **Intro** escribe la booleana más corta que da
  justo esas regiones, por ejemplo `const u1 = subtract(union(r1, k1), r2);`.
  **Esc** vacía lo elegido y, otra vez, sale sin escribir nada. Lo escrito es
  una booleana normal: se lee, se cambia y se arrastra como las demás.

## Texto

`textBox(caja, texto, opciones)` reparte un texto en una caja y **devuelve sus
medidas**, para colocar lo siguiente a partir de ellas. `measureText(...)`
calcula lo mismo sin dibujar. `text(pos, texto, opciones)` (biblioteca
estándar) es texto sin caja: pasa un punto como caja.

- **Caja**: `[x, y, ancho, alto]` o `{x, y, w, h}`. Ancho o alto `null`:
  automático. Un punto `[x, y]`: texto sin caja (sin saltos automáticos, la
  `y` es la línea base).
- **Por defecto respeta el tamaño.** Si no cabe, se dibuja entero aunque se
  salga, el visor pone una marca roja en la esquina de la caja y la consola
  explica por qué. El tamaño solo cambia con `fit`.

| Opción | Valores (por defecto en negrita) |
|---|---|
| `family` | **`'sans'`** (Inter), `'serif'` (Source Serif 4), `'condensed'` (Roboto Condensed), `'mono'` (JetBrains Mono) |
| `size`, `weight`, `style` | **16**; **400** o 700 (`'bold'`); **`'normal'`** o `'italic'` |
| `lineHeight`, `letterSpacing`, `paragraphSpacing` | **1.2** (× tamaño); **0** y **0** (en em: se escalan con `fit`) |
| `padding` | **0**, `[vertical, horizontal]` o `[arriba, derecha, abajo, izquierda]` |
| `wrap` | **`'word'`** (no parte palabras; `'none'` si no hay ancho), `'anywhere'`, `'none'` (solo `\n`) |
| `maxLines` | **`null`**; pasarse cuenta como «no cabe» |
| `align` | **`'left'`**, `'center'`, `'right'`, `'justify'` (salvo la última línea de cada párrafo) |
| `valign` | **`'top'`**, `'middle'`, `'bottom'`, `'baseline'` (por defecto con un punto como caja) |
| `fit` | **`'none'`**; `'shrink'`: el mayor tamaño ≤ `size` que cabe (≥ `minSize`, por defecto `size / 2`); `'fit'`: el mayor entre `minSize` y `maxSize` (por defecto, el alto de la caja). Pasos de 0,5 px |
| `overflow` | **`'visible'`** (se sale), `'clip'` (solo las líneas completas que caben, recortadas en la caja), `'ellipsis'` (termina en «…») |
| `markup` | **`false`**; `true`: marcado dentro del texto (ver debajo) |
| `icons` | **`{}`**; iconos para `{:nombre:}`: `{ nombre: (caja, info) => …, otro: { draw, width } }` (ver debajo) |
| `warn` | **`true`**: avisar en la consola cuando no cabe |
| `fill`, `stroke`, `strokeWidth` | relleno: el de `fill()` (negro si nunca se llamó); **sin contorno**: el texto no hereda `stroke()` |

`\n` empieza un párrafo; varios espacios cuentan como uno; se corta en los
espacios y después de `-`, `–` y `—`. `\u00a0` es un espacio que no se rompe
y `\u00ad` un guion que solo se ve si se corta ahí. `font({...})` fija la
tipografía para los textos siguientes y se guarda con `push()` / `pop()`.

**Marcado** (`markup: true`): estilos dentro de un mismo texto, sin partirlo
en varias cajas. Las marcas abren y cierran; `\` delante escribe una marca
tal cual (en una cadena de JS, `"\\*"`). Sin `markup`, todo es literal.

| Marcado | Resultado |
|---|---|
| `**texto**` | negrita (cambia a la cara negrita, con sus medidas) |
| `*texto*` | cursiva |
| `~~texto~~` | tachado |
| `__texto__` | subrayado |
| `{color\|texto}` | color, p. ej. `{#c0392b\|3 monedas}`; se puede anidar |
| `{:nombre:}` | icono definido en `icons` |

Las rayas siguen a cada tramo (un espacio solo se subraya si está dentro de
la marca). Una marca sin cerrar llega hasta el final y se avisa. `rest`
conserva el marcado, así lo que no cabe sigue igual en otra caja.

**Iconos**: `{:moneda:}` en el texto se dibuja con la función de
`icons.moneda`. Cuenta como una letra de 1 em de ancho (o `width` em),
así que se mide, salta de línea con la palabra a la que va pegado y
respeta la alineación. Después de maquetar, `textBox` llama a la función
con su caja `{ x, y, w, h, cx, cy }` (1 em de alto, centrada a la altura
de las mayúsculas) y `info` (`name`, `size`, `color` del texto en ese
punto, `line`, `index`). Cada llamada va entre `push()` y `pop()` y lo que
dibuja son objetos normales: se seleccionan y editan en el visor.
`measureText` los mide pero no los dibuja. Un nombre sin definir se
escribe tal cual y se avisa.

```js
const iconos = {
  moneda: (c, info) => { fill("#e0b000"); circle([c.cx, c.cy], c.h * 0.42); },
  espada: { width: 1.4, draw: (c, info) => { fill(info.color); rect(c, c.w, c.h * 0.2); } },
};
textBox([20, 20, 300, 80], "Gana 2 {:moneda:} y roba una carta", { markup: true, icons: iconos });
```

El resultado tiene `size` (final), `shrunk`, `fits`, `overflow`,
`truncated`, `rest` (lo que no se ha dibujado, para seguir en otra caja),
`lineCount`, `lines` (`{ text, x, y, width }`, `y` en la línea base),
`bounds` (lo que ocupa), `box` (la caja útil) y `end` (final de la última
línea).

```js
const titulo = textBox([20, 20, 280, null], nombre, { size: 24, weight: "bold", maxLines: 2, fit: "shrink" });
textBox([20, titulo.bounds.y + titulo.bounds.h + 8, 280, 120], reglas, { fit: "shrink", minSize: 10 });
```

**Cómo se mide.** Las fuentes van incluidas (licencia SIL OFL, paquetes
`@fontsource`). `scripts/build-fonts.mjs` extrae de ellas avances,
interletraje y contornos a `src/fonts/`. El maquetador mide con esas tablas,
no con el navegador, así el resultado es el mismo en el visor, en lo
exportado y en los tests, y cada letra se dibuja como un trazo de Bézier. De momento cubren
latín básico y Latín-1 (todo el español) y la tipografía habitual («»
“” — … €); un carácter que falte se dibuja como «?» y se avisa. Sin
ligaduras.

## Ejemplos

El **+** de las pestañas de los dibujos (Mayús+O) ofrece empezar un dibujo vacío o
copiar un ejemplo. Van de menos a más y cada parte importante tiene el suyo:
Primeros pasos (formas básicas y cómo se edita desde el visor; es el dibujo
con el que arranca Trazo), Trazos y curvas, Color y estilo, Líneas,
Funciones, Bucles y transformaciones, Azar, Booleanas, Texto, Geometría,
Restricciones, Plano acotado (cotas en la imagen y `options()`) y, al final,
Montañas al atardecer, que lo junta todo. Cada uno se abre en una pestaña
nueva, sin pisar tus dibujos. Están en `src/examples.js`; las pruebas
comprueban que todos se ejecutan sin avisos, que sus restricciones se
cumplen y que entre todos usan cada función importante.

## Funciones del usuario

Las funciones nunca se modifican ni se borran por gestos del visor:

- **Supr** sobre algo dibujado por una función borra la **llamada** (la más
  externa, si hay funciones dentro de funciones), nunca la función.
- Si un color o un vértice llega por un **parámetro**, el inspector lo sigue
  hasta el argumento de la llamada: `montana([-40, 400], [120, 230], [300, 400], "#b5838d")`.
  Cambiar el color «en el origen» o arrastrar la cima reescribe ese argumento y
  solo afecta a lo que dibuja esa llamada.
- Si la función recibe el **estilo como parámetro** y lo pasa a `close(estilo)`,
  «Solo este objeto» escribe el estilo en la llamada (`circulo(sol, 62, { fill: … })`).
  Si no lo recibe, lo escribe dentro de la función y afecta a todas sus
  llamadas; el inspector avisa.
- Un literal escrito dentro del cuerpo (como el `fill("#fffaf2")` de la nieve)
  es el origen de todo lo que dibuja la función: el inspector avisa de a
  cuántos objetos afecta.

## Qué se puede hacer

- **Seleccionar** un objeto con un clic: el inspector muestra de qué línea
  viene, por qué funciones se llegó a él y en qué vuelta de bucle se creó.
  Cambia su relleno, línea, grosor, discontinua, extremos, esquinas o posición de la línea **en el objeto** (añade
  `{ fill: ... }` a la llamada) o **en el origen** (cambia el `fill(...)` que lo
  define), viendo a cuántos objetos afecta.
- **Arrastrar puntos**: `point(80, 320)`, `[x, y]` o `{x, y}` escritos con
  números se convierten en tiradores; al arrastrar se reescriben los números.
  Todo el arrastre se deshace con un solo Ctrl+Z.
- **Imán a la geometría.** Al dibujar o arrastrar un punto, el cursor se pega
  a vértices, centros, puntos medios e intersecciones (segmento–segmento,
  segmento–círculo, círculo–círculo) de lo ya dibujado, con una marca naranja
  que dice a qué se ha pegado. Al dibujar, lo nuevo queda unido a lo anterior:
  - en un punto que ya existe se usa ese punto: su nombre (`line(a, b)`,
    `midpoint(a, b)`) o el de la figura (`r1.points[1]`, dándole nombre si
    hace falta), en vez de números;
  - sobre un lado o una circunferencia (marca en rombo) se crea un punto con
    nombre y la restricción que lo deja ahí: `keepOnLine(p1, r.sides[2])` o
    `keepOnCircle(p1, k)`. La barra de abajo lo dice y Ctrl+Z lo deshace
    todo de una vez;
  - en el cruce de dos lados o de un lado y una circunferencia se usa el
    cruce: `intersectionPoint(a, r1.sides[1])`, o con `, 1` el segundo
    corte con una circunferencia. Si los lados se mueven, lo dibujado sigue
    al cruce. Un `line(…)` sin nombre lo recibe (`const s1 = line(…)`) y
    un trazo hecho a mano se escribe con `lineThrough(p1, p2)`.

  Alt lo suspende mientras se pulsa (dibuja con números, sin restricciones);
  Mayús+S lo apaga. Tiene prioridad sobre la rejilla.
- **Mover la forma entera.** Arrastrar el cuerpo de una forma (no un tirador)
  la desplaza: se reescriben todos sus puntos en el código, como un único paso
  de deshacer. Si algún punto es calculado, se avisa de por qué no se puede.
  En el móvil hay que seleccionarla antes, para no confundirlo con mover la
  vista.
- **Selección múltiple.** Mayús, Ctrl o Cmd + clic (en el visor o en el árbol)
  añade o quita objetos; Mayús + arrastrar en el fondo selecciona con un
  recuadro; Ctrl+A, todo. Mover y Supr actúan sobre todos a la vez, con un solo
  Ctrl+Z.
- **Pestañas de dibujos.** Cada dibujo es una pestaña, como en un editor de
  código, en la cabecera común de código y dibujo (siempre a la vista, se vea
  lo que se vea); se guardan solos en el navegador mientras se escribe. El **+** crea
  uno nuevo (vacío o desde un ejemplo) o abre un `.js` del disco (también
  soltándolo en la ventana). Doble clic (o F2) renombra; clic derecho ofrece
  Renombrar, Duplicar, Descargar `.js`, Copiar enlace y Cerrar. Cerrar una pestaña (×, botón
  central o Supr con el foco en ella) borra el dibujo, con «Recuperar» en la
  barra de estado y en el +. Con el foco en las pestañas, ← y → cambian de una
  a otra.
- **Compartir.** «Copiar enlace» (clic derecho en la pestaña) copia una
  dirección con todo el código dentro (tras el #, comprimido; no pasa por
  ningún servidor). Quien la abre ve el dibujo en una pestaña nueva, sin perder
  los suyos.
- **Deshacer.** Ctrl+Z y Ctrl+Mayús+Z (o Ctrl+Y) funcionan también desde el
  visor, no solo en el editor.
- **Barra de herramientas**, de izquierda a derecha: ejecución;
  edición (Seleccionar, Eliminar); **Dibujo**, con lo básico y la biblioteca
  estándar juntos; **Estilo** (Relleno y Trazo); **Combinar** (las cuatro
  booleanas con lo seleccionado y Construir formas); **Restricciones**, un botón por relación;
  vista y exportar. La ayuda, la referencia y los ajustes están
  en la barra de actividad (en el móvil, que no la tiene, al final de esta
  barra).
- **Relleno y Trazo.** Abren una ventanita con el color (una casilla para
  ponerlo o quitarlo) y, en Trazo, el grosor, la discontinua (patrones
  habituales o escrita a mano, como `3, 2`), los extremos, las esquinas, la
  posición de la línea y una vista previa, con las mismas filas y botones que
  Estilo en Detalles. No cambian ningún objeto, aunque haya uno seleccionado: «Escribir en
  el código» añade una línea `stroke(…)`, `dash(…)`, `lineJoin(…)`… donde está
  el cursor, el estilo por defecto de lo que se dibuje a partir de ahí sin
  estilo propio. El estilo de un objeto se cambia en Detalles, en el objeto o
  en el origen.
- **Formas de dibujar (desplegable).** Los botones de dibujo con una flecha al
  lado tienen otras formas de dibujar lo mismo; el botón recuerda la última
  elegida. Los iconos son de dos colores: la forma en el color del texto y, en
  azul, los puntos que se marcan con los clics (luego, sus tiradores).

  | Botón | Formas | Clics |
  | --- | --- | --- |
  | Líneas | Línea (L), Varias líneas (M), Polígono (G) | dos; uno por punto |
  | Rectángulos | Rectángulo (B) · desde el centro · redondeado | dos esquinas · centro y esquina |
  | Círculos | Desde el centro (O) · por tres puntos · por el diámetro · elipse | centro y borde · tres del borde · dos extremos · centro y esquina |
  | Polígonos regulares | Polígono regular · estrella | centro y vértice (o punta) |
  | Textos | Texto (T) · caja de texto | uno · dos esquinas |

  Mientras se dibuja se ve la forma a trazos. El código es el de la biblioteca:
  `rect`, `rectCenter` (centrado; su tirador de tamaño no mueve el centro),
  `roundRect`, `circle`, `ellipse`, `regularPolygon`, `star`, `text`,
  `textBox`. El círculo por tres puntos escribe los tres `point()` y
  `circleThrough()`, de modo que se arrastran los puntos y el círculo los
  sigue; el del diámetro usa `midpoint` y `distance`. Con **Construcción** (C),
  todo lleva `{ construction: true }`, y rectángulos y polígonos se escriben
  como puntos con nombre unidos por `line()`.
- **Punto, Línea, Varias líneas y Polígono**: hacer clic en el
  visor inserta el código (`point`, o un trazo `begin … end()` /
  `begin … close()`) donde está el cursor, y lo
  creado queda seleccionado. Varias líneas y Polígono añaden un `lineTo` por
  clic; **Intro** (o doble clic) termina y pone `end()` o `close()` (no hace
  falta volver al primer punto), Retroceso quita el último punto y Esc cancela.
- **Rejilla** de tamaño configurable y **Ajustar** a la rejilla al crear o
  arrastrar puntos (Alt lo invierte mientras se pulsa).
- **Reglas** arriba y a la izquierda (Mayús+R), en unidades del documento: se
  adaptan al zoom, sombrean el tramo del documento y marcan el puntero.
- **Líneas guía**: `guideX(x)` (vertical) y `guideY(y)` (horizontal), en
  coordenadas del documento. Son **geometría de construcción** como cualquier
  otra: devuelven una recta infinita, se ven en discontinua (se ocultan con
  «Ver construcción»), se eligen, se arrastran enteras (cambia su número), Supr
  las borra y sirven para las restricciones (`keepOnLine(p, guideX(100))`; con
  la herramienta, la guía recibe nombre: `const g1 = guideX(100)`). Arrastrar
  desde una regla escribe la llamada donde está el cursor. Con el imán, los
  puntos (al crearlos o arrastrarlos) se pegan a ellas y a sus cruces. Como con
  los puntos, solo se tocan literales: `guideX(w / 2)` se ve pero se cambia en
  el código. No se pintan ni salen en el PNG.
- **Previsualizar** (Vista, Mayús+P): el dibujo exactamente como se exporta,
  sin rejilla, reglas, cotas del visor, construcción, tiradores ni selección
  (las cotas imprimibles, con su estilo de plano). Arriba, una franja con lo
  útil: el nombre, el tamaño del lienzo, los píxeles del PNG con la escala
  elegida, si el tamaño es fijo (`size()`) o automático (con su margen),
  cuántos objetos se salen del lienzo y qué opciones salen de Ajustes en vez
  del código (margen, cotas, escala del PNG; solo las que cambian ese dibujo):
  «Escribir en el código» las fija en `options({ … })`. Mientras dura no se edita en el visor:
  arrastrar mueve la vista. Otra vez Mayús+P (o cambiar una opción de la
  vista, o elegir una herramienta de dibujo) vuelve a la vista de antes, con
  las mismas opciones.
- **Puntos visibles solo con su forma seleccionada.** La opción **Ocultos**
  muestra la geometría oculta: puntos que no forman parte de ninguna forma.
- **Árbol de la escena** encima de los detalles: los objetos agrupados según
  el código que los dibujó. Cada llamada a una función tuya es un grupo
  (`carta()`), cada bucle otro con una entrada por vuelta (`for` → `#0`,
  `#1`…), y las llamadas de una función pasada a `forEach`, `map`… se reúnen
  igual (`forEach(…)` → `#0`…). Un grupo con un solo objeto no ocupa un nivel:
  el objeto lleva su nombre como etiqueta («Rectángulo `marco()`»). Lo de
  dentro de la biblioteca (`circle`, `text`…) es un único objeto. Cada fila
  muestra el tipo, el nombre de la variable si lo hay (`const sol = …`), un
  extracto de los textos y la línea. Los puntos declarados con `point()`
  salen donde se declaran, con lo que les deja el motor (fijo, definido,
  2 GDL…); los que calcula la biblioteca (`midpoint`…), con «calculado».
  Cada objeto se despliega en sus partes: un enlace (↪) a cada punto
  declarado que usa («a → Punto a»), que al elegirlo selecciona ese punto, y
  sus demás valores como atributos («tamaño ancho 100 · alto 60», con
  «calculado» si no se pueden cambiar escribiendo), que se editan en
  Detalles. Una booleana enlaza a sus entradas (que llevan «en Resta», «en
  Unión»…) y, si tiene varias piezas, las lleva dentro. En el grupo
  **Restricciones**, cada restricción se despliega en enlaces a lo que
  relaciona («a–b → Punto a»), y cada objeto enlaza a las restricciones en las
  que interviene («restricción → Distancia 100»; elegirlo elige la
  restricción). Clic en un objeto: se selecciona (y al
  seleccionar en el visor, el árbol se despliega hasta él). Clic en un grupo:
  se resaltan todos sus objetos. Doble clic o Intro: va a la línea. Flechas
  para moverse; → y ← despliegan y pliegan. Se puede plegar y cambiar de alto.
  Arriba, un **buscador** filtra las filas por lo que dicen, sin distinguir
  mayúsculas ni tildes: el nombre («barra»), el tipo («puntos»,
  «restricciones») o sus marcas («construcción», «no se cumple», «fijo»).
  Quedan las que coinciden, con los grupos que las contienen desplegados; Esc
  borra la búsqueda. **Clic derecho** en una fila (o la tecla de menú, o
  Mayús+F10) abre su menú: ir al código, ir a lo que enlaza, seleccionar los
  objetos de un grupo, **ponerle nombre** a una figura que no lo tiene
  (`rect(…)` pasa a `const r1 = rect(…)`, para usarla después) y eliminar.
  Con el cursor en el código, las filas de lo que dibuja esa línea llevan una
  raya a la izquierda (si están plegadas, la lleva su grupo).
- **Panel de detalles** plegable, que se abre al seleccionar. El nombre del
  objeto va en la cabecera («Detalles · circle()»); arriba solo salen los
  avisos que importan (una edición que falló, un texto que no cabe) y debajo
  hay tres bloques que recuerdan si los pliegas:
  - **Geometría**: un control a medida para cada tipo de forma y sus
    medidas. *Línea* (extremos, y longitud y ángulo, que mueven el extremo
    `b`), *sucesión de líneas* y *polígono* (vértices, perímetro, área),
    *circunferencia* (centro, radio, diámetro), *rectángulo*, *punto*… Cada
    punto lleva su x y su y en una fila. Los números se cambian como en
    Blender: **arrastrando el campo** a izquierda o derecha (Mayús: más fino;
    Ctrl: a saltos), o con un clic para escribirlo (admite cuentas como
    `2*16`; Intro confirma, Esc deshace; flechas arriba y abajo: un paso).
    Los parámetros que son números escritos en el código se editan aquí y el
    cambio va al código, como al arrastrar. En la cabecera, la línea que crea
    la forma.
  - **Estilo**: **Relleno** en una línea (casilla para ponerlo o quitarlo,
    color) y **Trazo** igual; con trazo, debajo, el grosor y los patrones de
    discontinua (el lápiz abre uno escrito a mano) y, con iconos, los extremos,
    las esquinas y la posición. Al final de Relleno y de Trazo, un botoncito
    dice dónde se escribe el cambio y a cuántos objetos llega: **objeto** (en
    las opciones de la llamada que lo crea) u **origen** (en el `fill()`, el
    `stroke()` o el parámetro donde se define). Si hay dos sitios lleva ⇄ y
    un clic cambia de uno a otro; por defecto, el que cambia menos objetos. Al
    pasar el ratón dice la línea de cada sitio.
  - **Más información** (plegado): de qué línea y qué llamadas viene el
    objeto, avisos de función y de bucle, lo calculado (caja, transformaciones)
    y su identidad.

  Lo que no se puede cambiar (un valor calculado como `r * 2`, una coordenada
  de `point(c.x, 40)`, las medidas derivadas, la caja que ocupa, las
  transformaciones) sale **en gris con un candado**: al pulsarlo se abre debajo
  una fila «por qué» con el motivo, y el valor sigue a la vista. La carpeta *Calculado* recoge la caja y
  los `translate`/`rotate`/`scale` que afectan al objeto (clic para ir a su
  línea).
- **Ayuda rápida** con los gestos por temas y la lista de atajos, que sale de
  la misma tabla que los atajos (botón o tecla `?`), y
  **referencia de la API** con buscador (F2): todas las funciones del núcleo
  (también las restricciones) y de la biblioteca, generadas de sus
  declaraciones y su JSDoc. Las dos son paneles del lateral, como los
  **Ajustes** (Ctrl+,); Esc con el foco dentro los cierra. Su botón «Abrir en
  una ventana nueva» saca una copia a otra ventana (con el mismo tema; la
  referencia, entera y sin buscador) para tenerla al lado mientras se dibuja.
- **Guía para asistentes de IA**: la web publica [`llms.txt`](https://edoelas.github.io/trazo/llms.txt)
  (resumen, reglas e índice de la API, según la propuesta [llmstxt.org](https://llmstxt.org))
  y [`llms-full.txt`](https://edoelas.github.io/trazo/llms-full.txt) (todo en un
  texto: reglas, la guía del lenguaje de este README, la referencia completa y
  ejemplos). Basta con pasarle uno de los dos enlaces a una IA para que sepa
  escribir dibujos. Se generan al compilar (`src/llms.js`) a partir de la
  referencia, el README y los ejemplos, así que no se desfasan.
- **Cursor → visor**: al poner el cursor en una llamada se resaltan los objetos
  que genera (también si es una llamada a una función tuya, como `montana(...)`).
- **Selector de color** en cualquier cadena de color del código.
- **Exportar a PNG, SVG o PDF.** El botón exporta en el último formato
  elegido (la flecha abre los tres; Mayús+E repite). El PNG va a la escala de
  Ajustes (1×, 2×, 4×) o a la de `options({ pngScale })`. El SVG y el PDF son
  vectoriales: en el SVG 1 px del dibujo es 1 px, y en el PDF 0,75 pt (96 ppp,
  como en CSS; un dibujo de 600 × 400 sale de 15,9 × 10,6 cm). Las letras van
  como contornos, así se ven igual en cualquier programa sin incrustar fuentes
  (a cambio, no se pueden seleccionar ni editar como texto).
- **El mismo código, la misma imagen.** Lo que cambia la imagen y no es del
  dibujo (margen, tamaño de las cotas imprimibles, escala del PNG) se puede
  fijar en el código con `options({ margin: 10, dimScale: 1.5, pngScale: 2 })`;
  lo que no se fija sale de Ajustes.
- **Sin `size()`** el lienzo ocupa todo el visor y el PNG se ajusta a lo
  dibujado más un margen configurable en Ajustes (la zona se ve con un borde
  discontinuo). **Fondo blanco** por defecto.
- **Eliminar** la forma seleccionada con Supr: borra su sentencia del código
  (todas las de un trazo, de `begin` a `end`/`close`; la llamada si la dibujó
  una función). Ctrl+Z la recupera.
- **Barra de iconos** (Phosphor, un solo color) agrupada con separadores; al
  pasar el ratón se ve el nombre y el atajo de teclado.
- **Apariencia**: estilo retro (papel claro y tinta, letra monoespaciada,
  la barra como bloques de botones planos pegados: los puestos, algo más
  oscuros; una paleta pequeña, de 11 neutros y 8 acentos, que comparten la
  interfaz, el visor y el editor);
  tema según el sistema (por defecto),
  oscuro o claro, alto contraste y modo de texto e iconos grandes.
- **Móvil**: en pantallas estrechas hay pestañas abajo (Código, Dibujo,
  Detalles). En **Código** el dibujo queda en la mitad de arriba y el código en
  la de abajo. Tocar el código mueve el cursor sin sacar el teclado; el botón
  de teclado, abajo a la derecha, lo abre y lo cierra. Con el teclado abierto la app se
  ciñe a la parte visible: el código gana sitio y la línea del cursor sigue a
  la vista; un punto en la pestaña avisa de una selección
  o de un error. En el visor: pellizco para zoom, dos dedos para mover, un dedo
  arrastrando mueve la vista también con una herramienta activa, y los puntos
  se ponen al levantar el dedo. Varias líneas y Polígono se terminan con el
  botón **Terminar** (o doble toque), sin teclado. Radios de toque más grandes
  y la barra de herramientas en una fila desplazable.
- **Insertar** (N; su botón está oculto por defecto): un menú con todos los
  componentes de la biblioteca estándar. Cada uno se escribe donde está el cursor con valores de
  ejemplo, centrado en lo que se ve del dibujo, y queda seleccionado.
- **Barra de herramientas configurable** (Ajustes → Barra de herramientas):
  muestra u oculta secciones enteras o botones sueltos; se recuerda. Los atajos
  funcionan aunque el botón esté oculto, y Ajustes siempre queda a la vista.
- **Ventanas (escritorio)**: en el centro, el espacio de trabajo: una cabecera
  común con las pestañas de los dibujos, el tamaño del lienzo y un selector de
  tres posiciones, y debajo **Código** y **Dibujo**. A la derecha, el **lateral**
  con los paneles abiertos apilados (**Escena**, **Detalles**, **Ayuda rápida**,
  **Referencia**, **Ajustes** y **Consola**) y, en el borde, la **barra de
  actividad**: un botón por panel (Escena E, Detalles I, Consola Ctrl+J,
  Ayuda rápida ?, Referencia F2, Ajustes Ctrl+,). Los abiertos se reparten el
  alto; los separadores entre ellos lo cambian.
  - El selector elige qué se ve: **solo el código**, **código y dibujo**
    (uno junto al otro; el separador se arrastra y con doble clic los deja a
    la mitad) o **solo el dibujo** (Mayús+F; otra vez, vuelve a los dos). Así
    se trabaja, por ejemplo, solo con la Escena y el dibujo, y nunca quedan
    ocultos los dos a la vez. Con el foco en el selector, ← y → cambian de modo.
  - La **consola** va al pie del lateral, con su cabecera (cuenta errores,
    avisos y mensajes) y botón de cerrar; en el móvil aparece en Detalles
    cuando tiene algo que mostrar.
  - Todos los paneles se cierran con su ✕ y se vuelven a abrir desde la barra.
    Todo es redimensionable y se recuerda (la ayuda y los ajustes empiezan
    cerrados). En el móvil, la ayuda y los ajustes se ven en Detalles.

Los atajos salen de una sola tabla (`src/ui/keys.js`), la misma que da los
tooltips y la ayuda rápida. Las letras solas funcionan fuera del código y de
los campos de texto; con Ctrl (⌘ en el Mac), en todas partes salvo los que ya
usa el editor (Ctrl+Z, Ctrl+A…, que con el cursor en el código son del editor).

| En todas partes | | Fuera del código | |
|---|---|---|---|
| Ctrl+Intro | Ejecutar | V / P / L / M / G | Seleccionar / Punto / Línea / Varias líneas / Polígono |
| Ctrl+J | Consola | B / O / T | Rectángulo / Círculo / Texto |
| Ctrl+, | Ajustes | C | Construcción |
| Ctrl+Mayús+D | Ir del código al dibujo y vuelta (para usar las letras) | N | Insertar un componente |
| | | Supr / Retroceso | Eliminar la selección (dibujando, quita el último punto) |
| **Fuera del código** | | Intro | Terminar varias líneas o polígono; aplicar la restricción propuesta |
| Ctrl+A | Seleccionar todas las figuras | Esc | Cerrar el panel flotante, cancelar el dibujo, volver a Seleccionar o deseleccionar |
| Ctrl+Z / Ctrl+Mayús+Z | Deshacer / rehacer (también lo hecho en el dibujo) | F | Encuadrar |
| Mayús+A | Ejecutar al escribir | R / Mayús+R | Rejilla / reglas |
| Mayús+E | Exportar (en el último formato) | S / Mayús+S | Ajustar a la rejilla (Alt invierte) / imán a la geometría |
| Mayús+O | Nuevo dibujo | D | Restricciones en el dibujo |
| Mayús+F | Solo el dibujo / código y dibujo | H | Geometría oculta |
| ? | Ayuda rápida | Mayús+P | Previsualizar (como se exporta) |
| F2 | Referencia de la API | E / I | Escena / Detalles |

## Arquitectura

```
código ──instrument──▶ código instrumentado ──Worker/runtime──▶ TRAZA ──buildScene──▶ ESCENA
  ▲                         (+ tabla de nodos)                (repr. intermedia)          │
  │                                                                                       ├─▶ visor (Canvas 2D)
  └──────────── edits.js: cambios mínimos de texto ◀── viewer / inspector ◀───────────────┤
                                                                                          └─▶ exportadores (PNG, SVG, PDF)
```

| Módulo | Papel |
|---|---|
| `src/core/instrument.js` | Analiza con Acorn y reescribe `f(...)` como `__w(id, f)(...)`, marca los bucles y la entrada y salida de las funciones del usuario, y envuelve sus números escritos (`__n(k, 30)`) para que el motor de restricciones pueda probar otro valor. Solo inserta texto, sin saltos de línea: las líneas no cambian. |
| `src/core/program.js`, `src/std/` | Biblioteca estándar: se instrumenta una vez (nodos marcados `__lib`) y se une al código del usuario; sitúa sus errores en la línea del usuario. |
| `src/core/constraints.js` | Restricciones desde el visor: qué relaciones caben y cómo se escriben (o quitan) las líneas `keep…()`. |
| `src/core/solver.js` | Motor de restricciones: resuelve el boceto, detecta conflictos y cuenta grados de libertad. |
| `src/core/kinds.js` | Una ficha por tipo de restricción del motor: sus ecuaciones, lo que se fija al empezar (de qué lado estaba…), su etiqueta, su icono, la función que la escribe y, en las cotas, cómo se mide. El motor y la lista de restricciones solo recorren las fichas. |
| `src/core/geom.js` | Geometría básica común (distancia con signo a una recta…), sin dependencias: la usan el motor, el runtime y la interfaz, para que todos midan igual. |
| `src/core/sketch.js` | Lista de restricciones, cotas, marcas para el visor y escritura de las posiciones resueltas en los `point(x, y)`. |
| `src/core/guidelines.js` | Crear una línea guía desde una regla: escribe `guideX` / `guideY` en el cursor (lo demás lo hacen como cualquier construcción). |
| `src/core/handles.js` | Tiradores declarados (`@handle` en el JSDoc de la biblioteca): dónde se dibujan y qué argumento reescribe cada arrastre. |
| `src/core/runtime.js` | La API mínima (`fill`, `begin`, `point`, …). No dibuja: **añade acciones a la traza** con `loc` (nodo del código), `stack` (llamadas del usuario), `iter` (vueltas de bucle) y `sc` (ámbito: función, bucle o vuelta, anidados en orden real; solo se guardan los que dibujan algo). `Math.random()` tiene semilla, así cada ejecución es idéntica. |
| `src/core/scene.js` | Reproduce la traza → objetos con geometría local, matriz, estilo resuelto y `from`: de qué acción viene cada valor. Identidad estable `origen>…|bucle:vuelta`. |
| `src/core/edits.js` | Traduce gestos en cambios `{start, end, text}`: mover literales, estilo local/origen, insertar sentencias. Si no se puede (valor calculado), lo explica. |
| `src/core/text.js` | Maquetación de texto (saltos, `fit`, `overflow`, alineación) con las métricas precalculadas. Sin imports: se incrusta en el Worker. |
| `src/core/glyphs.js`, `src/fonts.js`, `src/fonts/` | Contornos de las letras (cargados bajo demanda por cara) y métricas que se envían al Worker. Se generan con `scripts/build-fonts.mjs`. |
| `src/core/tree.js`, `src/tree-view.js` | Árbol de la escena a partir de los ámbitos (agrupa, pliega los grupos de un hijo, claves estables), las partes de cada objeto (enlaces a sus puntos y atributos) y su panel. |
| `src/render/display.js` | Lista de dibujo: la escena como órdenes de rellenar o trazar un trazado (con su matriz y su recorte), la misma para todos los formatos. El texto y el número de las cotas imprimibles van como contornos de las letras. |
| `src/render/canvas.js` | Pinta la lista de dibujo con Canvas 2D: el visor y el PNG. |
| `src/core/preview.js` | Datos de la previsualización: tamaño del lienzo y del PNG, de dónde sale el tamaño y qué se sale. |
| `src/core/printdims.js` | Geometría de las cotas imprimibles (`{ print: true }`) y su sitio en el tamaño automático. |
| `src/export/` | Registro de exportadores: `export(scene, opciones) → Blob`. PNG (`png.js`, con el lienzo), SVG (`svg.js`) y PDF (`pdf.js`, escrito a mano, sin bibliotecas); los tres a partir de la lista de dibujo. |
| `src/worker.js`, `src/worker-source.js`, `src/runner.js` | Ejecución aislada (Worker de módulo, o montado desde blob con la lista de módulos de `worker-source.js`), límite de tiempo, solo la última petición. |
| `src/core/params.js` | Parámetros geométricos de un objeto para el panel: valor, tipo de forma, medidas y, para cada uno, si se puede editar (y cómo) o por qué no. |
| `src/core/snap.js` | Imán a la geometría: vértices, centros, puntos medios e intersecciones de lo dibujado, lados y circunferencias, y el más cercano al cursor. |
| `src/docs.js` | Los dibujos de las pestañas: varios documentos en `localStorage` (sin DOM, se prueba con un almacén en memoria). |
| `src/share.js` | Enlaces para compartir: el código comprimido tras el # de la dirección, y su lectura al abrir la página. |
| `src/style-pop.js`, `src/stroke-options.js` | Ventanitas Relleno y Trazo de la barra; nombres, iconos y patrones de la línea que comparten con Detalles. |
| `src/llms.js` | `llms.txt` y `llms-full.txt` para asistentes de IA, generados de la referencia, el README y los ejemplos (los publica el plugin de `vite.config.js`). |
| `src/html.js` | `escapeHtml` para todo el HTML que se construye como texto. |
| `src/viewer.js`, `src/inspector.js`, `src/editor.js`, `src/main.js` | Interfaz. `main.js` conecta las piezas; las partes de la interfaz van en `src/ui/`. |
| `src/ui/draw-code.js` | Formas dibujadas con clics: la vista previa mientras se dibujan y el código que escriben (funciones puras). |
| `src/ui/keys.js` | Atajos de teclado: leer las teclas, la zona del foco (código, campo de texto, dibujo…), el manejador único y la ayuda que se genera de la tabla. |
| `src/ui/doc-tabs.js` | Pestañas de dibujos: abrir, crear, cerrar y recuperar, renombrar, duplicar, abrir y descargar `.js`, soltar un archivo y los enlaces para compartir. |
| `src/ui/constraint-tool.js` | Herramienta Restricción: elegir en el dibujo lo que admite cada relación, su barra y escribir la línea `keep…()`. |
| `src/ui/solved.js` | Números que manda el motor: tachados en el editor con el valor calculado y la acción rápida que lo escribe. |
| `src/ui/status.js` | Barra de estado (avisos breves, resultado de la ejecución) y consola. |
| `src/ui/settings.js` | Ajustes que se recuerdan entre visitas: los de partida, leer los guardados (también los de versiones anteriores) y guardarlos. |
| `src/ui/toolbar.js` | Barra de herramientas y barra de actividad: pintar los botones según los ajustes, los desplegables de formas, los tooltips con el atajo y la sección de Ajustes que elige qué botones se ven. Qué hace cada botón lo dice `main.js`. |
| `src/ui/tools.js` | Catálogo de las herramientas de dibujo (con sus variantes y atajos) y de los componentes del menú Insertar: solo datos. |
| `src/ui/insert-menu.js` | Menú Insertar: el componente, centrado en lo que se ve del dibujo (de construcción en modo Construcción). |
| `src/ui/prefs.js`, `src/ui/help-window.js` | Panel de Ajustes; copia de un panel de ayuda en una ventana aparte. |
| `src/ui/layout.js` | Disposición de escritorio: paneles del lateral (los flotantes de ayuda y ajustes), qué se ve en el centro y los separadores. |
| `src/ui/mobile.js` | Móvil: un panel a la vez, el teclado que se abre con un botón y la barra del trazo en curso. |
| `src/ui/reference.js` | Referencia de la API (F2) generada del JSDoc, con su buscador. |
| `src/viewer-input.js`, `src/viewer-dims.js`, `src/viewer-rulers.js`, `src/viewer-util.js` | Partes del visor, como métodos que `viewer.js` añade a su clase: los gestos (ratón, dedo, guías desde las reglas, clics de las herramientas), las cotas y marcas de las restricciones, y las reglas, la rejilla y las líneas guía. |
| `src/palette.js` | La paleta: lee los colores de las variables CSS del tema para el visor y el editor (que no entienden variables CSS). |
| `src/fields.js` | Campos del panel de detalles: filas, números que se arrastran, casillas, secciones plegables. |

### Módulos y cómo se relacionan

El ciclo completo: el código se ejecuta y da una escena; el visor y los paneles
la enseñan; cada gesto se convierte en un cambio mínimo de texto, y el código
cambiado vuelve a ejecutarse. Nada guarda estado aparte del código. Cada caja
agrupa módulos que trabajan juntos; las flechas son datos que pasan de unos a
otros.

```mermaid
flowchart TB
  editor["<b>Editor</b><br/>editor.js · monaco.js<br/>el código: lo único que manda"]

  subgraph RUN["Ejecución"]
    direction LR
    runner["<b>runner.js</b><br/>una ejecución a la vez,<br/>límite de tiempo"]
    program["<b>Instrumentar</b><br/>core/program.js · core/instrument.js<br/>std/ (biblioteca, JSDoc @handle)"]
    worker["<b>Worker aislado</b><br/>worker.js · core/runtime.js<br/>core/solver.js · core/kinds.js · core/text.js"]
    runner -->|"código"| program
    program -->|"código instrumentado"| worker
    worker -->|"traza + boceto resuelto"| runner
  end

  subgraph MODEL["Escena y ediciones · puro, sin DOM"]
    direction LR
    scene["<b>Escena</b><br/>core/scene.js · core/handles.js<br/>core/printdims.js"]
    sketch["<b>Lectura</b><br/>core/sketch.js · core/params.js<br/>core/snap.js · core/tree.js · core/preview.js"]
    edits["<b>Ediciones</b><br/>core/edits.js · core/constraints.js<br/>core/guidelines.js"]
  end

  main["<b>main.js</b><br/>conecta las piezas: ejecución, selección, qué hace cada botón<br/>partes de la interfaz en src/ui/ (barra, pestañas, atajos…)"]

  subgraph UI["Interfaz"]
    direction LR
    viewer["<b>Visor</b><br/>viewer.js · viewer-input.js<br/>viewer-dims.js · viewer-rulers.js"]
    panels["<b>Paneles</b><br/>inspector.js · tree-view.js<br/>style-pop.js · ayuda"]
  end

  subgraph OUT["Pintado y exportación"]
    direction LR
    display["render/display.js<br/>lista de dibujo"]
    canvas["render/canvas.js"]
    png["export/png.js"]
    vec["export/svg.js · pdf.js"]
    canvas --> display
    png --> canvas
    vec --> display
  end

  editor -->|"1 · código cambiado"| runner
  runner -->|"2 · traza → escena"| scene
  scene -->|"3 · ejecución"| main
  main -->|"pregunta"| sketch
  main -->|"4 · escena, cotas, marcas"| viewer
  main --> panels
  viewer -->|"5 · gestos"| main
  panels -->|"valores escritos"| main
  main -->|"6 · planea el cambio"| edits
  edits -->|"7 · cambio de texto, lo aplica main.js"| editor
  viewer --> canvas
  main -->|"exportar"| png
  main -->|"exportar"| vec
```

Los números siguen una vuelta: escribir o arrastrar (5) acaba en un cambio de
texto (7) que vuelve a ejecutarse (1). `main.js` aplica los cambios al editor
como una edición normal, así Ctrl+Z los deshace.

### Pensado para Lottie

La escena guarda las transformaciones como valores (no aplicadas a las
coordenadas) y todas las figuras como trazos de Bézier cúbicas: la misma
estructura que las capas de forma de Lottie. Un
exportador nuevo es un módulo `src/export/lottie.js` registrado en
`src/export/index.js`.

## Límites actuales

- Si un valor es calculado (`begin([x * 2, 0])`, `entre(cima, der, 0.28)`),
  no se puede editar en su origen ni arrastrar; se puede cambiar con "Solo
  este objeto". Los parámetros se siguen hasta la llamada solo si no se
  reasignan dentro de la función.
- Cambiar un único objeto de los generados por un bucle no está soportado
  (el inspector avisa de cuántos objetos afecta).
- No hay gradientes todavía. El texto aún no tiene herramientas en el
  visor: se escribe en el código.

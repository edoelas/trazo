# Trazo: diseño y decisiones

Este documento dice **cómo debe funcionar Trazo y por qué**. Es la referencia
para cualquier cambio: si una idea nueva choca con algo de aquí, se discute y
se actualiza este documento **antes** de implementarla. El `README.md` explica
qué hace la herramienta hoy; este archivo explica las reglas que no deben
romperse y el rumbo que seguimos.

Cada decisión lleva su estado:
- **[Vigente]**: así funciona hoy y debe seguir así.
- **[Decidido]**: acordado, pero todavía no implementado (o solo en parte).
- **[Abierto]**: hay una propuesta, pero falta decidir.

---

## 1. Qué es Trazo

Un editor de imágenes estáticas **por código**. A la izquierda, JavaScript en
un editor (Monaco) que usa una API de dibujo; a la derecha, el resultado. Lo
que se hace en el visor (arrastrar, dibujar, restringir, cambiar un color)
**reescribe el código**. El usuario puede trabajar solo con código, solo con
el visor o con los dos a la vez, y pasar de uno a otro en cualquier momento.

Trazo mezcla dos mundos:
- **Programación**: variables, funciones, bucles, condiciones, azar con semilla.
- **Boceto de CAD**: puntos, lados y circunferencias relacionados por
  restricciones que resuelve un motor.

El usuario usa lo que prefiera, cuando prefiera y mezclado. Cualquier decisión
de diseño tiene que funcionar con los dos mundos a la vez, sin bloquear
ninguno de los dos en el futuro.

---

## 2. Principios (no se rompen)

1. **El código manda.** [Vigente] El código es la única fuente de verdad. El
   visor, el inspector y el motor de restricciones solo producen **ediciones
   mínimas de texto** sobre ese código. No hay estado oculto: si se borra una
   línea, desaparece todo lo que dependía de ella. Lo que se ve es siempre lo
   que el código produce al ejecutarse.

   **El mismo código da la misma imagen.** [Vigente] Lo que cambia la imagen
   exportada se puede escribir en el código: `options({ margin, dimScale,
   pngScale })`. Lo que el código no dice sale de Ajustes, y entonces otro
   navegador puede sacar otra imagen; la previsualización avisa de esas
   opciones (solo las que cambian ese dibujo: el margen sin `size()`, las
   cotas si hay imprimibles, la escala del PNG) y «Escribir en el código» las
   fija. Todo ajuste nuevo que cambie la imagen debe poder escribirse ahí.
   Descartado: valores fijos cuando el código no dice nada (Ajustes dejaría
   de servir para estas opciones), una función por ajuste (`margin()`,
   `pngScale()`…, más nombres para lo mismo) y opciones de `size()` (el
   margen solo tiene sentido sin `size()`).

   **Las líneas nuevas van donde está el cursor.** [Vigente] Las acciones del
   visor (formas, componentes, Relleno y Trazo, restricciones, guías) sirven
   para escribir código más deprisa, así que escriben donde está el cursor:
   con el cursor a mitad de una sentencia, detrás de ella; al principio de una
   línea, en esa línea. Después el cursor queda tras lo escrito, para que lo
   siguiente vaya detrás. Al abrir un dibujo o sustituir el código entero, el
   cursor va al final. Única excepción: una restricción con el cursor antes de
   algo que usa (fallaría al ejecutarse) va detrás de su última definición, y
   se avisa. Dar nombre a un punto escrito (`const p1 = …`) cambia código que
   ya existe, así que se hace en su sitio. Descartado: escribir detrás de la
   última definición que se usa o junto a `size()`, porque el usuario no
   decidía dónde.

2. **Ediciones mínimas y honestas.** [Vigente] Un gesto cambia solo los
   caracteres necesarios (un número, un argumento, una sentencia) y conserva el
   formato del usuario. Un gesto se deshace con un solo Ctrl+Z. Si un gesto no
   se puede traducir en una edición (el valor es calculado, está en un bucle,
   en la biblioteca…), **no se adivina**: se explica por qué y se dice dónde
   cambiarlo. Un punto con una coordenada calculada y la otra escrita
   (`circle([40 + i * 60, 60], 20)`) se arrastra, y la figura se mueve, solo
   por la escrita, y la barra de estado lo dice («La x se calcula (línea 2):
   solo se mueve en vertical»); si en una figura unos puntos solo van en
   horizontal y otros en vertical, no se mueve entera (se deformaría).
   Descartado: moverlo sin avisar (parece un fallo) y no dejar moverlo (un
   eje sigue siendo útil).

3. **Núcleo mínimo, todo lo demás en Trazo.** [Vigente] El núcleo tiene pocas
   órdenes (documento, estilo, transformaciones, `point`, trazos, texto). Todo
   lo de uso frecuente (rectángulos, círculos, construcciones, colores…) es la
   **biblioteca estándar**, escrita en el propio Trazo encima del núcleo. Una
   función nueva de la biblioteca no debe obligar a cambiar la escena, el
   pintado ni los exportadores.

4. **Pocas piezas, con forma fija.** [Decidido] Todo lo nuevo encaja en una de
   estas piezas:
   - **Número del código**: un literal numérico escrito en el código, con su
     posición. Es lo único que el motor puede cambiar.
   - **Geometría**: puntos y aristas (segmentos, arcos, circunferencias,
     curvas). Es lo que se elige y se restringe.
   - **Trazo**: un recorrido abierto o cerrado sobre aristas, con estilo. Es lo
     que se pinta.
   - **Restricción**: una función de error sobre elementos de geometría.

   Una figura, restricción u operación nueva se añade sin tocar el resto de la
   app. Si algo no encaja en estas piezas, hay que pararse a revisar el diseño
   en lugar de añadir un caso especial.

5. **Las restricciones también son código.** [Vigente] `keepDistance(a, b, 80)`
   es una llamada normal. Dentro de un bucle se aplica en cada vuelta; dentro
   de un `if`, solo si se cumple; dentro de una función, en cada llamada. No hay
   reglas especiales para mezclar programación y restricciones.

6. **Determinismo.** [Vigente] La misma entrada da siempre el mismo dibujo:
   `Math.random()` con semilla y métricas de las fuentes propias (no las del
   navegador). El visor, lo exportado y los tests ven exactamente lo mismo.

7. **Código asequible.** [Vigente] La app debe poder mantenerla una persona.
   Se prefiere un mecanismo general y sencillo a muchos casos particulares. Las
   dependencias se añaden solo si ahorran mucho (por ejemplo: Acorn, Monaco).
   El motor de restricciones es propio y sin dependencias. Tweakpane se quitó:
   costaba más adaptar su aspecto (unas 250 líneas de CSS sobre sus clases
   internas) que hacer los pocos controles que usábamos (`src/fields.js`).

---

## 3. Cómo se ejecuta

[Vigente]

```
código ─instrument─▶ código instrumentado ─Worker/runtime─▶ TRAZA ─buildScene─▶ ESCENA ─▶ visor / exportadores
  ▲                                                                                │
  └──────────────────── edits.js: cambios mínimos de texto ◀── visor / inspector ◀─┘
```

- **Instrumentar** (`src/core/instrument.js`): Acorn analiza el código y cada
  llamada `f(...)` pasa a `__w(id, f)(...)`. También se marcan los bucles y la
  entrada y salida de las funciones del usuario, y cada número escrito por el
  usuario pasa a `__n(k, 30)`, para que el motor pueda probar otro valor
  (§4.3). Solo se inserta texto, sin saltos de línea, así que las líneas no
  cambian.
- **Ejecutar** (`src/worker.js`, `src/core/runtime.js`): en un Worker aislado,
  con límite de tiempo. La API **no dibuja**: añade acciones a la **traza**,
  cada una con su origen en el código (`loc`), la pila de llamadas, la vuelta
  de bucle y el ámbito.
- **Escena** (`src/core/scene.js`): reproduce la traza y obtiene objetos con su
  geometría, su matriz, su estilo y **de qué acción sale cada valor**. Cada
  objeto tiene una identidad estable (`origen>…|bucle:vuelta`).
- **Editar** (`src/core/edits.js` y compañía): traduce gestos a cambios
  `{start, end, text}` sobre el código.
- **Restricciones**: el programa se ejecuta dos veces. La primera recoge los
  puntos libres y las restricciones, el motor resuelve, y la segunda dibuja con
  las posiciones resueltas. Si las restricciones dependen de las posiciones (un
  `if` que mira una coordenada), se repite hasta 4 veces y se avisa si no se
  estabiliza.

La parte que depende de JavaScript está concentrada en `instrument.js`,
`program.js` y la escritura de ediciones. La traza, la escena, el motor, el
visor y los exportadores no saben en qué lenguaje está escrito el dibujo. Hay
que **mantenerlo así** (ver §11).

---

## 4. Modelo geométrico

Cómo está hecho por dentro (compilación, clases de punto, resolver, cruces,
coste medido y problemas conocidos): [MOTOR.md](MOTOR.md).

### 4.1 Geometría y aspecto son capas distintas

[Decidido] En un CAD no hay «formas con color»: todo son puntos, líneas y
curvas. Trazo, en cambio, hace imágenes, así que necesita rellenos, colores y
orden de pintado. Para tener las dos cosas, se separan dos capas:

- **Geometría**: puntos y aristas (segmentos, arcos, circunferencias, curvas de
  Bézier), como en un CAD. Es lo que se elige, se acota y se restringe. **No
  tiene color.**
- **Aspecto**: **trazos** (recorridos abiertos o cerrados sobre esa geometría)
  con su estilo (relleno, línea, discontinua…) y su orden de pintado. Es lo que
  se ve y se exporta.

El núcleo ya va en esta dirección: la única figura del núcleo es el trazo
(`begin … lineTo/curveTo … end/close`), y un «rectángulo» es solo una función
de la biblioteca que crea geometría y un trazo cerrado. **El núcleo no conoce
«formas»** (rectángulo, polígono, estrella); solo la biblioteca las conoce.

Las restricciones solo ven la geometría; el pintado solo ve los trazos.

### 4.2 Parámetros, geometría y dibujo (opción C)

[Decidido] Cada función que dibuja tiene tres niveles:

1. **Parámetros**: lo que recibe. `rect(p, ancho, alto)` recibe `p`, `ancho`
   y `alto`. No tienen por qué corresponder a elementos geométricos.
2. **Geometría**: los puntos y las aristas que salen de los parámetros. En
   `rect`: 4 esquinas y 4 lados. En `circle`: un centro y una circunferencia.
3. **Trazo**: lo que se pinta.

Reglas:
- [Vigente] **La geometría se registra sola** a partir de las primitivas de dibujo
  (`begin`, `lineTo`, `curveTo`, arcos…). Una función de la biblioteca o del
  usuario construida con ellas expone su geometría sin declarar nada.
- [Vigente] **Todos los puntos y aristas de una figura se pueden elegir** para
  restringir o acotar, no solo sus tiradores.
- **Los parámetros traen sus propias relaciones.** Un `rect` siempre tiene
  los lados horizontales y verticales (4 grados de libertad: x, y, ancho,
  alto). Si se le pide un lado inclinado, la restricción no se puede cumplir y
  se marca en rojo. No se añaden restricciones ocultas.
- [Vigente] **Las figuras devuelven su geometría**: `end()` y `close()`
  devuelven `{ kind: 'figure', closed, points, sides }` y las funciones de la
  biblioteca devuelven eso. Nombres genéricos, iguales en todas las figuras:
  `r1.points[i]` y `r1.sides[i]`. La regla de qué puntos y lados tiene un trazo
  está en un solo sitio (`src/core/figure.js`), y la usan la ejecución y el
  visor, para que los índices coincidan siempre.
- [Vigente] Un punto que se pasó como `point()` sigue siendo ese punto dentro
  de la figura (`polygon([a, b, c]).points[0]` es `a`). Los demás son puntos
  calculados.
- [Vigente] **Una figura puede tener varios contornos**: un solo objeto cuyo
  borde son varias líneas cerradas (piezas separadas o agujeros), como un
  `<path>` de SVG con varios subtrazos. Es lo que necesita el resultado de una
  booleana (un anillo, dos piezas): un solo valor en el código, un solo objeto
  en la escena. En la escena es un trazo cerrado con un `M … Z` por contorno;
  sus puntos y lados se numeran seguidos, contorno a contorno, y cada contorno
  se cierra sobre sí mismo (`figure.js`). El relleno sigue la regla
  `nonzero`: un agujero va en sentido contrario a su contorno exterior. Hoy
  solo los crea la orden interna `__shape` (para las booleanas); sus puntos se
  calculan y no se arrastran. No hay forma de escribirlos a mano: se decidirá
  si hace falta.

Descartado: **descomponer las figuras en puntos y restricciones** (opción B,
ver §10).

### 4.3 Qué puede mover el motor

- [Vigente] Hoy: los `point(x, y)` con los dos números escritos, y los
  **números escritos que llegan tal cual a una medida de una figura** de la
  biblioteca: los argumentos con tirador de un número (el ancho y el alto de
  `rect`, el radio de `regularPolygon` o de `circle`…), siguiendo los
  parámetros de las funciones del usuario como hacen los tiradores.
  `rect(p, 30, 20)` y `tarjeta(p, 20)` sí; `rect(p, w * 2, h)` no.
- [Vigente] **Una constante escrita con un número** (`const lado = 32`) es
  como su número escrito en cada uso, si se cumple todo: es `const` (no
  `let`), del nivel principal, su valor es un número escrito, su nombre no
  se declara en ningún otro sitio (otra variable, un parámetro) y **todos
  sus usos son medidas de figuras pasadas tal cual** (`rect(p, lado, 60)`,
  también en un bucle). El motor la cambia en su declaración y se mueven a la
  vez todas las figuras que la usan, como las que comparten un punto; la marca
  del editor dice cuántas. Lo decide `program.js` antes de ejecutar (tabla
  numArgs), así que la ejecución no cambia. Si algún uso es otra cosa (un
  bucle que la cuenta, un punto, una cuenta, un parámetro de una función del
  usuario), no cambia, y Detalles dice que es una constante que también se
  usa para otra cosa, con «Escribir el número» en esa llamada.
- [Vigente] **Un punto constante entra como fijo**: un `point(x, y)` cuyos
  argumentos son solo números, constantes (que el motor no cambia) y cuentas
  (`+ - * / % **`) entre ellos (`point(0, alto + 10)`) entra en el motor como
  las esquinas de las figuras: fijo, y la restricción mueve lo demás. Se
  comprueba en el código antes de ejecutar (`k` en numArgs). Una constante
  que también es la coordenada de un punto no es incógnita, así que nunca hay
  un punto fijo que dependa de algo que el motor cambia.
- [Vigente] **El radio de una circunferencia** (`circle`, sea o no de construcción) entra
  en las restricciones que lo usan (`keepOnCircle`, `keepTangent`) como un
  punto auxiliar cuya x es el radio (`radiusKey`, `kindRadius`): así se mueve
  con sus números por el mismo camino que los puntos de las figuras, sin un
  caso aparte en el motor. Un radio calculado sigue siendo un número fijo.
- [Vigente] **Un número compartido lo avisa**: si llega a varias figuras (un
  bucle, varias llamadas), su marca en el editor dice cuántas cambian.
- [Vigente] Cuánto mueve cada número a cada punto de la figura sale exacto
  de una ejecución con números duales: las cuentas del usuario y de la
  biblioteca llevan sus derivadas (docs/MOTOR.md §10.1); también los
  vértices de las piezas de una booleana, por su origen: una esquina se
  mueve con su punto de control y un cruce, con las dos curvas que se
  cortan. Un vértice sin derivadas (sin origen, o el cruce de dos curvas
  casi tangentes) se queda quieto él solo en esa pasada; el resto del dibujo
  sigue con las suyas. Si la ejecución dual no puede (falla o sigue otro
  camino), solo se mueven los puntos libres: los calculados se quedan
  quietos, y una restricción que por eso no se cumple dice cuál y por qué.
  El motor resuelve con ese modelo lineal y se repite
  mientras los números se sigan moviendo (hasta 8 pasadas), porque los puntos
  no siempre se mueven en línea recta con ellos.
- [Vigente] **De qué depende cada punto lo dicen las derivadas**, no reglas:
  en la ejecución dual llevan derivada todos los puntos libres y todos los
  números que el motor puede cambiar (los de arriba), y cada punto que usa una
  restricción depende de los que aparecen en las suyas. Así se mueven también
  los puntos calculados a mano (`point(a.x + 10, 0)`, una variable
  intermedia, un punto que devuelve una función del usuario) y no se pierden
  dependencias (`midpoint([a.x + 10, 0], b)` depende de `a` y de `b`).
  Descartado: volver a las reglas (los argumentos de cada llamada, una regla
  por caso, con huecos) cuando no hay derivadas; se quitaron en diciembre de
  2026, cuando ya no se usaban en ningún dibujo del corpus. Un punto
  calculado que no depende de nada que el motor pueda mover es fijo; si su
  restricción no se cumple, Detalles lo dice, con «Escribir los números» si es
  un `point()` del nivel principal. Sin límite de entradas (antes, 40: con más,
  algunas esquinas se quedaban fuera sin avisar). Qué números puede cambiar el
  motor no cambia. Descartado por ahora: que pueda cambiar cualquier número
  escrito del que dependa un punto (el `10` de `a.x + 10`, el `2` de `w * 2`):
  reescribiría números que no son medidas.
- Sustituye a [Decidido] «un punto calculado bloquea solo su restricción»
  (B1): ya solo se bloquea la de un punto que no existe (`null`).
- [Vigente] **El motor prefiere mover puntos**: las medidas de las figuras solo
  cambian si con los puntos no basta, y entonces se parte de lo que ya
  consiguieron los puntos, para que solo cambie lo que hace falta.
- [Vigente] **Un número escrito que mandan las restricciones se marca en el
  editor**: tachado en rojo sobre fondo rojizo, con el valor calculado detrás
  como una etiqueta del color de acento, una marca en la regla de la derecha (`300 → 200`) y, al pasar el
  ratón, qué restricción manda. Se marca si lo cambian y también **si lo fijan
  del todo** (no le queda ningún grado de libertad) aunque coincida, porque
  cambiarlo ahí no tendría efecto; entonces no se tacha, solo va en un
  recuadro azul (tras arrastrar, el motor ya reescribió el valor y tacharlo en
  rojo parecía un error). Un número libre no se marca. Vale para las medidas de las figuras y para
  las coordenadas de los puntos. Se escribe con la acción rápida (Ctrl+.) o con
  «Escribir los valores resueltos» del menú del editor; no se reescribe solo
  mientras se teclea, para no corregir al usuario. Así el código no tiene un
  valor distinto del que se ve sin que se note.
  Descartado: escribir siempre el valor resuelto al ejecutar (parece que el
  editor corrige lo que se teclea) y dejar un hueco en lugar del número (el
  motor necesita un valor de partida). [Futuro, sin decidir] que la cota de una
  medida propia de la figura (ancho, alto, radio) sea el propio número, marcado
  como fijo en el código, para que haya una sola fuente de verdad.
- [Vigente] Los números resueltos se escriben en su sitio, como las posiciones
  de los puntos. Si una medida se calcula, la restricción sale en rojo y dice
  qué medida es y en qué línea, con un arreglo de un clic, «Escribir el
  número»: cambia la cuenta de esa llamada por su valor (la variable no se
  toca). Solo en el nivel principal: en un bucle o una función cambiaría
  todas las vueltas o llamadas.
- [Vigente] **Un punto que calcula la biblioteca se restringe** (`midpoint(a,
  b)`, `intersectionPoint(r.sides[1], k)`, `project`, `mirror`…): entra
  en el motor como las esquinas de las figuras, que se mueven con lo que las
  mueve. De qué depende y cuánto lo dicen las derivadas (§4.3), también si un
  argumento es una cuenta escrita a mano (`midpoint([a.x + 10, 0], b)`).
  Antes salía de los argumentos de la llamada del usuario (`calcDeps`) y
  esa parte no se veía.
- [Vigente] **Un punto que ya no existe no para el dibujo**: `null` donde
  una restricción espera un punto (un `intersectionPoint` de lados que ya no
  se cortan) deja esa restricción rota, en rojo («el punto ya no existe»),
  también si es una cota de referencia; las demás siguen y vuelve a usarse
  cuando el punto reaparece. Antes era un error que dejaba el dibujo en
  blanco. Solo `null` en un punto: una circunferencia o un lado que falta
  sigue siendo un error del código.
- [Vigente] **Un punto escrito a mano con cuentas sobre otros se restringe**
  (`point(a.x + 10, 0)`): las derivadas dicen de qué sale y el motor mueve
  `a` (§4.3). Si no sale de nada que el motor pueda mover, entra como fijo; si
  su restricción no se cumple, Detalles lo dice y, si es un `point()` del
  nivel principal, «Escribir los números» lo deja libre. Antes (hasta
  diciembre de 2026) la restricción quedaba bloqueada, porque no se sabía de
  qué salía; meterlo como fijo sin saberlo habría hecho que el motor moviera
  `a` creyéndolo quieto.
- [Vigente] **Quitar una restricción escribe antes lo resuelto**: en la misma
  edición que borra el `keep…()` (Supr, Detalles o Liberar) van los números
  que el motor había cambiado. Si no, lo que la restricción corregía volvería
  a lo escrito y el dibujo saltaría justo al quitarla. Es una edición del
  visor, no algo que se reescriba al teclear: el código sigue mandando.
- [Vigente] Los puntos que calcula una figura **se mueven con los puntos libres
  de los que sale** (la esquina de `rect(p, …)` sigue a `p`), con el mismo
  método: se cambia un poco la x y la y de cada punto libre y se mide.
- [Vigente] Desde el visor, una cota sobre puntos de una figura que se mueve
  manda; solo se escribe de referencia si ya sobra (el dibujo ya la define) o
  si la figura no se puede mover (sus medidas se calculan y no sale de puntos
  libres).
- [Vigente] **Por dentro, el motor resuelve números con nombre**, no puntos:
  un punto libre son dos números (su x y su y), y la base admite números
  sueltos y puntos que dependen de ellos de forma lineal desde su posición de
  partida (`solveSketch` en `src/core/solver.js`, con `scalars` y `depends`).
  El runtime le pasa los números de las figuras como `scalars` y sus puntos
  con `depends`.
- [Decidido] Objetivo: **cualquier número escrito en el código** que llega a
  una figura (el `ancho` de `rect`, el radio de `circle`…). El motor lo trata
  como incógnita y, al resolver, lo reescribe en su sitio.
- Un número calculado (`rect(p, w * 2, h)`) no es libre. Se avisa igual que con
  los puntos calculados, diciendo de qué depende.
- Las incógnitas son **números del código, no copias de una figura**. En
  `for (…) circle([i * 20, 0], 5)` el `5` es un único número: si se acota el
  radio de una de las circunferencias, cambian todas. Es lo correcto, porque
  en el código solo hay un 5, y se explica en el aviso.
- Para saber qué número mueve qué punto, se usa el mismo método numérico del
  motor (perturbar y volver a evaluar), así vale para cualquier figura, con
  senos, cosenos o lo que sea. Por rendimiento, solo se analizan los números de
  las figuras que participan en alguna restricción. El método puede cambiar más
  adelante sin afectar al resto, porque queda dentro del motor.

### 4.4 Geometría de construcción

Es geometría sin aspecto: existe, se ve en el visor (fina y discontinua, solo
como ayuda), se puede elegir y restringir, y el motor puede moverla, pero no se
pinta, no se exporta y no cuenta para el tamaño del documento.

- [Vigente] **Las rectas infinitas son siempre construcción**: `lineThrough`,
  `ray` y las construcciones con regla y compás (`parallel`,
  `perpendicular`, `bisector`, `offset`, `angledLine`), que se registran
  en la traza como guías (`kind: 'guide'`): no hay forma de pintar algo
  infinito. Lo finito se pinta y pasa a construcción con la propiedad del
  estilo: el segmento y la circunferencia de apoyo son
  `line(a, b, { construction: true })` y `circle(c, r, { construction: true })`,
  y `circleThrough(a, b, c, [estilo])` pinta como `circle`.
  Descartado: `segment` y `circleAround`, funciones que solo existían para
  no pintar `line` y `circle`; se quitaron sin mantener la compatibilidad
  (el proyecto está empezando y así no hay dos formas de escribir lo mismo).
- [Vigente] **Las líneas guía son construcción**: `guideX(x)` / `guideY(y)` son
  funciones de la biblioteca que devuelven una recta infinita (sus dos puntos
  entran en el motor como fijos), con un tirador de coordenada (`@handle x
  coordx`): se mueven arrastrándolas enteras, se borran, se ocultan y se
  restringen como el resto de la construcción. Lo único propio es crearlas
  arrastrando desde una regla, y que el imán pega los puntos a ellas (no a
  otras rectas de construcción, que pueden depender del punto que se arrastra).
  Descartado: el trato aparte que tenían (sin valor de vuelta, sin elegirse, con
  opciones propias en Ajustes para ocultarlas, bloquearlas o quitarlas todas,
  y quitarlas soltándolas en la regla), porque duplicaba lo que ya hace la
  construcción.
- [Vigente] Ser de construcción es **una propiedad del estilo de cualquier
  figura**, no un tipo de función: `rect(p, 100, 50, { construction: true })`,
  o la orden global `construction(true)` / `construction(false)`, que se guarda
  con `push()` / `pop()` como las demás propiedades del estilo. Como todas las
  funciones de la biblioteca pasan el estilo a `end`/`close`, vale en todas sin
  tocarlas, y en las funciones del usuario que reciben el estilo. El resto del
  estilo se conserva (no se pinta), así al volver a trazo recupera su aspecto.
  Una figura de construcción cerrada se elige solo por su contorno, para no
  tapar lo que hay debajo. Los textos siempre se pintan: `{ construction: true }`
  en un texto es un error y la orden global no los toca.
  Descartado: `construction(figura)`, que tendría que quitarle el pintado a una
  figura ya pintada y obligaría al visor a envolver llamadas, y una función de
  construcción por cada figura (duplicaría la biblioteca).
- [Vigente] **Desde el visor se escribe la propiedad.** Con la herramienta
  **Construcción (C)**, lo que se dibuja o se inserta lleva
  `{ construction: true }` (rectángulos y polígonos, como puntos con nombre
  unidos por `line`, para poder restringirlos). La casilla
  **Construcción** de Estilo en Detalles vale para cualquier figura; está en
  Estilo porque es una propiedad del estilo, y es una casilla porque es un sí
  o no, como Relleno y Trazo (descartado: un botón «Pasar a construcción»
  suelto en Geometría, y una botonera Trazo / Construcción). Escribe `construction: true`
  en su estilo propio, donde lo escribe «Solo este objeto», o lo quita al
  volver (y el `{ }` si se queda vacío); si la construcción viene de la orden
  global, escribe `construction: false`.

### 4.5 Operaciones booleanas

- [Vigente] **Las entradas se marcan después de pintadas.** En
  `const a = rect(…); union(a, b)`, `a` ya se pintó al crearse. La figura
  recuerda la acción que la creó y su trazo completo (`__geo`, oculto) y la
  booleana añade a la traza una orden interna `consumed` con sus entradas, que
  la escena aplica al montarse (`construction` y `consumedBy`). Mientras la
  booleana la use, una entrada no puede dejar de ser de construcción. Descartado: obligar a escribir las
  entradas con `{ construction: true }` (largo, y si se olvida se pinta dos
  veces) y que las booleanas reciban descripciones de figuras sin pintar
  (cambiaría la biblioteca entera).
- [Vigente] Una booleana (`union`, `subtract`, `intersection`, `exclude`) es
  **una orden del núcleo** (necesita el trazo completo y la transformación de
  cada figura, que solo conoce la ejecución): recibe figuras cerradas o
  resultados de otras booleanas y, al final, el estilo. Las figuras se pasan a
  las coordenadas de la llamada. Los textos y las líneas abiertas son un error.
- [Vigente] **Devuelve sus piezas**: `{ kind: 'pieces', pieces: [figura, …] }`,
  siempre, haya una o varias. El número de piezas puede cambiar al arrastrar
  (un corte que a veces parte la figura en dos), y así el código no se rompe:
  `u.pieces[i]`, `for (const p of u.pieces)`, y `u` entero se vuelve a
  combinar. Deja sitio para lo que es del resultado entero (los cruces).
  Descartado: una lista de figuras (obliga a `[0]` en el caso habitual y no
  hay dónde poner los datos del resultado) y una figura o una lista según
  cuántas piezas haya (el código se rompería al arrastrar).
- [Vigente] Cada pieza es una acción `shape` de la traza (una figura de varios
  contornos, §4.2) y un objeto en la escena. «Solo este objeto» escribe el
  estilo en la llamada a la booleana (su último argumento). Las piezas todavía
  no son candidatas para restringir.
- [Vigente] **Orden de las piezas y de sus vértices: por su origen.** Cada
  vértice sabe de dónde sale: una esquina de una entrada o el cruce de dos de
  sus curvas (docs/MOTOR.md §5). Las esquinas van antes que los cruces y se
  ordenan por figura (en el orden de la llamada), contorno e índice; los
  cruces, por sus dos curvas. Cada contorno empieza por su vértice menor (la
  primera esquina de la primera figura que quede) y las piezas se ordenan por
  los suyos; los exteriores en un sentido y los agujeros en el otro. Así
  `u.pieces[0].points[0]` no cambia aunque otro vértice aparezca o se mueva, y
  dos piezas no se cambian de sitio al pasar una por delante de la otra.
  Descartado: de izquierda a derecha y desde el vértice de más a la izquierda
  (lo hubo un día: cambiaba en cuanto otro vértice pasaba a ser el de más a
  la izquierda, y las piezas, al cruzarse) y el orden de path-bool (empieza
  por uno distinto aunque las figuras apenas se muevan). Lo que ningún orden
  evita: si aparece un vértice antes que `points[i]`, ese índice pasa a ser
  otro; para eso están las entradas y `intersectionPoint`, que nombran el
  vértice por su origen.
- [Vigente] **El resultado hereda el estilo de la primera entrada** (en una
  resta, la figura que queda), con su origen: cambiar el color donde se
  escribió cambia la entrada y el resultado. Lo que lleve la llamada manda.
  Es la única orden que no usa el estilo activo en su línea: con él, unir dos
  figuras de color salía blanco con borde negro, o del último `fill()`
  escrito, y parecía que no tenía estilo. «Construcción» no se hereda (una
  entrada `{ construction: true }` dejaría el resultado sin pintar), así
  que sí sale de la línea. Es lo que hacen Illustrator y Figma. Descartado:
  heredar solo lo que no se haya cambiado con órdenes de estilo después de la
  primera entrada (difícil de explicar) y que el botón Combinar copie el
  estilo en la llamada (largo, y no sigue los cambios de la entrada).
- [Vigente] **Las figuras de entrada no desaparecen: pasan a ser de construcción.** Su
  geometría sigue ahí, se puede elegir y restringir, y el motor puede moverla.
  El resultado se recalcula en cada ejecución.
- [Vigente] **Arrastrar el resultado mueve sus entradas.** Sus puntos son
  cortes calculados y no están en el código, así que mover el resultado entero
  es mover lo mismo todas sus figuras de entrada, también las de booleanas
  anidadas (`booleanMoveParts` en `src/core/handles.js`). Todas siguen la
  misma restricción de eje: si una tiene una coordenada calculada, todas se
  mueven solo por la otra, porque si no la figura se deformaría. Arrastrar un
  vértice suelto del resultado sigue sin poderse (se avisa).
- [Vigente] **Las restricciones apuntan a las entradas**, que tienen un nombre fijo en el
  código. Así se evita el problema clásico de los CAD de que las referencias
  cambien cuando cambia el resultado.
- [Vigente] Los vértices del resultado que nacen del cruce de dos aristas se identifican
  por ese par («cruce del lado 2 de `a` con el lado 0 de `b`»). Ese nombre es
  estable y su posición depende de números del código, así que se pueden usar
  también en restricciones. Si el cruce desaparece, la restricción se marca
  como rota; **nunca se reengancha sola** a otro vértice. Se escribe con la
  función que ya había, ampliada: `intersectionPoint(r1.sides[2], k1, i)`,
  con i (0 o 1) contado sobre la recta y la circunferencia enteras, así que es
  siempre el mismo corte y si sale del segmento da `null` (restricción rota,
  §4.3). El motor lo mueve como cualquier punto que calcula la biblioteca
  (§4.3). La herramienta Restringir ofrece los cruces entre las entradas de
  cada booleana (no los de todo el dibujo: serían demasiados puntos que
  elegir) y el imán, al dibujar, los reutiliza. Descartado: una función nueva
  `crossing()` (hacía lo mismo que `intersectionPoint`) y `u.crossings[i]`
  (el índice cambia cuando aparecen o desaparecen cruces: se reengancharía).
- [Vigente] **Una figura por pieza.** Si el resultado tiene piezas separadas
  (una resta que corta en dos, una unión de figuras que no se tocan, una isla
  dentro de un agujero), cada pieza es una figura: un contorno exterior y sus
  agujeros (figura de varios contornos, §4.2). Las piezas que **solo se tocan en
  un punto** (esquinas, círculos tangentes) también son piezas separadas. Las
  **astillas** (bucles más finos que una millonésima del tamaño de las figuras,
  como la tira que dejan dos bordes casi coincidentes al arrastrar) se
  descartan: no deben aparecer como objetos. Un agujero que toca su borde en un
  punto sigue siendo un agujero de la misma pieza. Las piezas se ordenan por
  el origen de sus vértices (más arriba). Estas reglas son de Trazo, no de la
  librería: cada librería decide distinto en estos casos.
- [Vigente] **Botones en la barra (grupo Combinar)**: uno por operación, con
  las figuras seleccionadas. Escriben `const uN = op(a, b, …);` como las demás
  herramientas: en el cursor o, si ahí no se ven las entradas, detrás de la
  última. Las entradas van en el orden de selección (en `subtract` importa) y
  las que no tienen nombre lo reciben, numeradas en el orden del código; una
  pieza se escribe `u.pieces[i]` si hay varias. Sin al menos dos figuras
  cerradas, o con una que se dibuja en una función o un bucle, avisan y no
  escriben nada. Descartado: un solo botón con flecha que recuerde la última
  operación (como los de Dibujo): las cuatro son igual de habituales.
- [Vigente] **Construir formas** (como el Shape Builder de Illustrator): con
  2–6 figuras seleccionadas se eligen con clics las regiones en que se cortan,
  y se escribe **la booleana más corta** que da exactamente esas regiones. El
  código sigue mandando: lo escrito es una booleana corriente, sin estado
  oculto ni una orden nueva.
  - Una región es su **firma**: dentro de qué figuras está (regla nonzero de
    cada figura). Dos trozos separados con la misma firma van siempre juntos:
    una booleana de esas figuras no los puede distinguir.
  - Se busca así (`src/core/regions.js`): minimización de Quine–McCluskey
    con cobertura exacta acotada, sacar factor común, detectar `exclude`, el
    caso «unión de unas menos el resto» y, para hasta cinco figuras, una
    búsqueda de abajo arriba que solo acepta algo estrictamente más corto. El
    resultado es siempre exacto; **el más corto está garantizado hasta tres
    figuras** (comprobado contra fuerza bruta); con cuatro o cinco la búsqueda
    está acotada para no tardar, y con seis solo se minimiza.
  - Coste: cada llamada cuenta 1 y `exclude` 2, porque
    `union(exclude(…), exclude(…))` es difícil de leer; cada figura cuenta 1.
  - Las firmas que no existen en el dibujo **no** se usan como «da igual»:
    darían expresiones más cortas que cambian de significado en cuanto se
    arrastra una figura y aparece esa región.
  - Mientras se eligen, lo no elegido se vela con el fondo, para que lo
    elegido se vea con su color, y se quita la selección (asas y Detalles
    estorban). Si las figuras cambian en el código, hay que volver a
    elegirlas.
  - Descartado por ahora: una orden `regions(figs, firmas)` que guarde lo
    elegido en el código (se lee peor que la booleana y obliga a otra orden)
    y que la herramienta combine o parta figuras en su sitio, como
    Illustrator (sería estado oculto).
- [Vigente] **Librería: path-bool**
  ([PathBool.js](https://github.com/r-flash/PathBool.js), MIT, la booleana del
  editor Graphite pasada a TypeScript por su autor). Trabaja con las Bézier sin
  aproximarlas: cada tramo del resultado es un trozo exacto de un tramo de
  entrada, así que se puede saber de qué arista sale (lo que necesitan los
  vértices de cruce). `src/core/boolean.js` es la única puerta a la librería y
  aplica las reglas de las piezas; cambiarla solo toca ese archivo.
  Se eligió con un banco de pruebas: casos fijos (agujeros, tangencias, bordes
  compartidos, A − A…), coherencia |A∪B| + |A∩B| = |A| + |B| en cientos de
  pares al azar y sobre una rejilla, casi coincidencias de 1e-12 a 1e-3, arcos
  compartidos, velocidad y Web Worker. path-bool fue la más exacta (error
  1e-14) y la única con el origen de todos los tramos recuperable; tarda unos
  3–4 ms en una booleana compleja.
  Descartadas: paper.js (robusta y algo más rápida, pero el triple de pesada,
  con un modelo de escena propio que no se usaría y une los lados alineados);
  Skia PathOps en WASM (precisión float32 y no dice de dónde sale cada tramo);
  Clipper2, polyclip-ts y martinez (solo polígonos: las curvas se aproximan y
  habría que rehacerlas; martinez, además, no admite figuras que se cortan a sí
  mismas).

### 4.6 Dibujar sobre la geometría (restricciones automáticas)

- [Vigente] **Lo que se dibuja encima de lo que ya hay queda unido de verdad**,
  sin pedirlo, con lo que da el imán al dibujar (no al arrastrar):
  - **Un clic en un punto que ya existe usa ese punto**, no una copia con una
    restricción de coincidencia: `p` si tiene nombre; `r1.points[1]` si es
    de una figura (dándole nombre si no lo tiene); un `[x, y]` escrito en otra
    llamada pasa a ser `const p1 = point(x, y)` y lo usan las dos. Así no hay
    dos puntos que mantener iguales.
  - **Un clic sobre un lado o una circunferencia** crea un punto con nombre y
    la restricción que lo deja ahí: `keepOnLine(p1, r.sides[2])` o
    `keepOnCircle(p1, k)`. Son los lados y circunferencias que se pueden
    restringir con la herramienta Restringir; un vértice del trazo que no es
    un punto (los de una circunferencia) cuenta como «sobre» ella. Las guías
    pegan como siempre, sin restricción.
  - **Un clic en el cruce de dos de esos lados o circunferencias** usa el
    cruce: `intersectionPoint(e1, e2, i)`, con `i` solo si hay
    circunferencia (el corte elegido, siempre el mismo: §4.5). Así lo
    dibujado sigue al cruce si se mueven los lados, igual que en un vértice.
    Es lo mismo que un punto libre con dos `keepOnLine`, pero sin incógnitas
    ni nada que el resolver tenga que cumplir. Cada lado se escribe con su
    nombre; un `line(…)` sin nombre lo recibe (`const s1 = line(…)`) y un
    trazo a mano va como `lineThrough(a, b)` (intersectionPoint necesita una
    recta, no `[a, b]`; corta en el mismo sitio y con el mismo índice). Un
    cruce que se puede escribir gana a un punto medio o a un vértice sin
    nombre en el mismo sitio; un punto o una esquina, a él. La herramienta
    Restringir sigue ofreciendo solo los cruces de las entradas de una
    booleana.
  - **Alt** mientras se dibuja lo evita (suspende el imán), y Ctrl+Z quita lo
    dibujado y lo creado de una vez. La barra de estado dice qué restricción
    se ha creado.
  - Va en una sola edición: las declaraciones de los puntos nuevos, lo
    dibujado y las restricciones, en el cursor o detrás de lo último que
    usan. Si algo no se puede escribir así (una figura en un bucle o una
    función, un punto calculado), el clic se queda en sus números, como sin
    imán.
  - Lo hace `drawBinder` (`src/core/constraints.js`) con el mismo
    escritor que la herramienta Restringir.
  - Descartado por ahora: horizontal y vertical automáticas al dibujar una
    línea casi recta (molesta cuando no se quiere) y un paso de confirmación
    con Intro (uno más en el caso habitual; con Alt y Ctrl+Z basta).

---

## 5. Restricciones

[Vigente]
- **Motor propio** (`src/core/solver.js`): busca la posición más cercana a la
  de partida que cumple todo (proyecciones sucesivas con mínimos cuadrados y
  Levenberg-Marquardt si no hay solución). El punto que se arrastra pesa
  mucho más (moverlo cuesta un millón de veces más), así que se adaptan los
  demás y él se queda justo donde se suelta, sin decimales que nadie escribió.
  Si así no se puede cumplir todo porque se lleva adonde no llega (el extremo
  de dos barras, más lejos que su largo), se resuelve otra vez sin darle más
  peso: se queda en el sitio posible más cercano, en vez de estirar las barras.
  Si de verdad no se puede cumplir todo, queda lo más cerca posible y las que
  fallan se marcan en rojo.
- **Grados de libertad**: a partir del núcleo de la jacobiana. Un punto
  definido del todo se pinta en verde.
- **Cada tipo de restricción es una ficha** en `src/core/kinds.js`: su función
  de error y lo que se fija al empezar, su etiqueta, su icono, la función
  `keep…()` que la escribe y, si tiene un número, en qué argumento va, cómo se
  mide y su cota de referencia (`measure…()`). El motor, la lista de
  restricciones y la interfaz leen las fichas; los nombres de los tipos son
  los mismos en todas partes.
- **Las formas de la interfaz** (`CONSTRAINTS` en `constraints.js`) dicen qué
  hay que elegir y qué tipo escriben; las herramientas de la barra
  (`CONSTRAINT_TOOLS`) agrupan formas y llevan su ayuda.
- **Cotas de referencia**: si una cota ya está fijada por lo demás, se escribe
  `measureDistance` / `measureAngle`: mide, pero no impone. Se detecta
  comparando el error con y sin la cota.
- **Qué se mueve al aplicar una restricción**: lo que manda se queda quieto y
  se adapta el segundo elemento elegido, como en un CAD.
- **Al añadir una cota no se mueve nada**: se escribe con el valor que mide en
  ese momento.
- **Previsualizar es un modo del visor, no un cambio de opciones**: pinta solo
  lo que se exporta y no toca los ajustes, así al salir todo queda como estaba.
  Su franja solo lleva datos útiles para exportar (no el peso del archivo, que
  depende del formato). El PNG siempre lleva fondo, así que no hay casillas de
  transparencia.
- **Exportar: una lista de dibujo para todos los formatos.** La escena se
  convierte en órdenes sencillas (rellenar o trazar un trazado, con su matriz
  y su recorte; `src/render/display.js`) y el lienzo (visor y PNG), el SVG y
  el PDF las escriben cada uno a su manera, así no se separan. El SVG y el PDF
  se escriben a mano, sin bibliotecas (unas 100 líneas cada uno). Unidades: en
  el SVG 1 px = 1 px; en el PDF 1 px = 0,75 pt (96 ppp, como en CSS). Las
  letras van como contornos: se ven igual en todas partes y no hay que
  incrustar fuentes, a cambio de que el texto no se pueda seleccionar. Los
  id de los recortes del SVG llevan un prefijo sacado del contenido
  (`t1k9x3a-1`): varios SVG en la misma página no se pisan los recortes, y
  el mismo dibujo da siempre el mismo archivo. Descartado un contador global
  o un id al azar (cambiarían en cada exportación).
  Descartado incrustar las fuentes (el PDF y el SVG pesan más y dependen de
  cómo cada programa las trate). El botón recuerda el último formato, como
  los de dibujo; descartado un diálogo de exportación (un paso más para lo
  habitual).
- **Cotas imprimibles: una opción de la propia cota**
  (`keepDistance(a, b, 200, { print: true })`), no una orden global: cada
  dibujo elige qué medidas enseña, y el código dice cuáles. Son parte del
  dibujo (van en la lista de dibujo, así el visor y lo exportado coinciden) con un
  estilo técnico, y cuentan para el tamaño automático. El número se mide con
  las métricas de Inter y se dibuja con sus contornos, como el texto: sale
  igual en el visor, en el PNG y en cualquier otro formato (con la fuente del
  sistema cambiaba de un equipo a otro). Su tamaño crece con el
  dibujo (el lado mayor del `size()` o de lo dibujado, sin las cotas, entre
  400), para que ocupen siempre la misma parte de la imagen; con un tamaño
  fijo salían diminutas en un dibujo grande y enormes en uno pequeño. En
  Ajustes, un porcentaje sobre ese tamaño automático. Al editar se ven como
  las demás cotas del visor (no cambia cómo se trabaja), pero con la etiqueta
  rellena del azul de las cotas, para saber cuáles saldrán en la imagen; el
  estilo de plano solo sale en el PNG y en la previsualización. Descartado
  marcarlas solo con otro color (la tinta del tema: en el oscuro no se veía
  sobre la hoja blanca). Descartado: `printDimensions()`
  para todas (no deja elegir), un tamaño fijo en unidades del documento y,
  como ajuste manual, un tamaño absoluto (dejaría de adaptarse al dibujo).
- **El sector de una cota de ángulo lo dice el código**: el arco va del rayo
  `[p, q]` del primer lado (de p hacia q) al del segundo, así que el orden de
  los puntos elige cuál de los cuatro sectores del cruce se acota. El botón
  Ángulo orienta los lados desde el cruce hacia sus segmentos (la cota cae en
  el hueco entre los trazos) y escribe un número positivo; arrastrar el número
  a otro sector reescribe ese orden (y el número de un `keepAngle`, para que
  no se mueva nada). Un lado que no llega al cruce se prolonga a trazos. Un
  ángulo estrecho lleva el arco más abierto para que quepan las flechas.
  Descartado que el visor elija solo el sector «visible» (el código y el plano
  dirían cosas distintas, y elegir el más interesante no siempre se acierta)
  y una opción `{ arc }` en la cota (repite lo que ya dice el orden).
- **Las marcas y cotas siempre se ven** (solo se ocultan con el botón D) y se
  colocan sin taparse entre sí. En el visor son azules (`--dim`), un azul
  más vivo que el de la selección; antes eran coral, el color del logo.
- El visor solo escribe restricciones en el nivel superior del programa. Las
  que están en bucles y funciones se resuelven, pero se editan en el código.
- [Aplazado] **Restricciones implícitas** al dibujar (horizontal al dibujar
  casi horizontal, coincidente al pegar a un punto…): para más adelante.

---

## 6. Visor e inspector

[Vigente]
- **La biblioteca y las funciones del usuario nunca se editan desde el visor.**
  Se edita la llamada: sus argumentos, o la llamada entera (Supr la borra).
  Un valor que llega por parámetro se sigue hasta el argumento de la llamada.
- **Tiradores declarados** con `@handle` en el JSDoc de la biblioteca
  (`src/core/handles.js`). Al arrastrarlos se reescribe el argumento. Si es
  calculado, se ve en gris con un candado y la explicación.
- **Estilo en el objeto o en el origen**: se ofrece dónde escribir el cambio y
  a cuántos objetos afecta; por defecto, donde cambia menos.
- **Relleno y Trazo de la barra no tocan los objetos**, haya o no selección:
  escriben una línea `fill(…)`, `stroke(…)`, `dash(…)`… donde está el cursor,
  el estilo por defecto de lo que se dibuje después. El estilo de un objeto se
  cambia en Detalles. Descartado: que con selección escribieran en el estilo
  propio del objeto, porque repetía Detalles y la misma ventanita hacía dos
  cosas distintas según hubiera selección. La ventanita se ve igual que
  Estilo en Detalles: las mismas filas (`.prop-row`) y las mismas botoneras,
  que genera `src/stroke-options.js` para los dos sitios.
- **Lo que no se puede editar se explica** (gris, candado y «por qué»), nunca
  se esconde sin más.
- **Imán**: a vértices, centros, puntos medios y cortes y, al dibujar, a los
  lados y las circunferencias. Lo nuevo queda unido a lo anterior: usa el
  punto que ya existe o crea `keepOnLine` / `keepOnCircle` (§4.6).
- **El árbol de la escena dice de qué está hecha cada cosa, no solo dónde se
  dibujó.** Los objetos se agrupan por el código que los dibujó (funciones,
  bucles), y cada objeto se despliega en sus partes: un **enlace** a cada
  `point()` que usa y sus demás valores como **atributos** de solo lectura,
  los mismos que Detalles (allí se editan; no hay dos sitios con campos). Un
  enlace no copia el nodo ni se despliega (así no hay árboles infinitos):
  elegirlo selecciona su destino y salta a él. Los puntos declarados salen
  donde se declaran, con lo que les deja el motor (fijo, definido, grados de
  libertad); los que calcula la biblioteca, con «calculado». Una booleana
  enlaza a sus entradas (marcadas «en Resta»…) y lleva sus piezas dentro, en
  vez de como hermanas sueltas; una restricción enlaza a lo que relaciona, y
  cada objeto, a sus restricciones. Las partes se
  calculan al desplegar, para que un árbol grande siga siendo rápido.
  El buscador filtra por el texto de las filas, marcas incluidas, así que
  sirve también para filtrar por tipo («puntos», «no se cumple») sin un
  segundo control; las partes de un objeto no se buscan (el objeto ya dice qué
  es). El menú de una fila solo ofrece ediciones de texto mínimas: «Ponerle
  nombre» antepone `const r1 = ` a la llamada, y solo si es una sentencia
  propia del nivel principal (dentro de una función o un bucle no tendría un
  único objeto al que nombrar). El cursor del editor marca sus filas igual que
  resalta en el visor.
  Descartado: sacar cada punto dentro de la primera figura que lo usa (no
  coincide con el código y obliga a repetirlo en las demás).

---

## 7. Interfaz

[Vigente]
- **Espacio de trabajo**: una cabecera común con las pestañas de los dibujos
  (estilo editor de código) y un selector **Código | Ambos | Dibujo**. Nunca se
  ocultan a la vez código y dibujo. Las pestañas, el + y el selector son
  bloques como los de la barra, del mismo alto y con el mismo margen arriba
  (el + y los botones del selector son cuadrados y miden lo mismo). Las
  pestañas, además, bajan hasta la línea de la cabecera; todas tienen las dos
  esquinas de arriba redondeadas, con un hueco pequeño entre ellas, y la línea
  sigue por debajo de las cerradas. La abierta tiene el borde del mismo
  color que la línea y el color del panel: se une con lo que hay debajo.
  Descartado: pestañas sueltas sin borde (otro lenguaje que el de los
  botones), un bloque de pestañas flotando como el selector (no se veía a qué
  panel correspondían) y pestañas pegadas compartiendo borde (junto a la
  abierta, redondeada, las demás quedaban con la esquina en ángulo). Los separadores que cambian el tamaño
  de los paneles son la propia línea entre zonas, sin margen a los lados; la zona
  para agarrarlos es algo más ancha que la línea.
- **Lateral derecho** con paneles apilados (Escena, Detalles, Ayuda rápida,
  Referencia de la API, Ajustes, Consola) y una barra de actividad para
  abrirlos y cerrarlos, con dos bloques de botones como los de la barra de
  arriba, en vertical: los paneles del lateral y la ayuda. Cada uno se abre y se cierra a voluntad: los abiertos
  se reparten el alto y los separadores entre ellos lo cambian. La ayuda y los
  ajustes son paneles, no diálogos: no bloquean el editor (se descartaron los
  paneles flotantes, que tapaban el dibujo).
- **Barra de herramientas** agrupada: ejecución, edición, dibujo, estilo,
  restricciones, vista y exportar. Es configurable. La ayuda, la referencia y
  los ajustes no se repiten en ella: están en la barra de actividad (solo en
  el móvil, que no tiene barra de actividad, aparecen al final de la barra).
- **Iconos** de Phosphor, de un solo color, con un estilo común para los
  botones pulsados.
- **Números en Detalles, como en Blender**: se arrastra el propio campo a
  izquierda o derecha (un paso por píxel; Mayús, una décima; Ctrl, a saltos
  de diez pasos) y un clic sin arrastrar lo abre para escribir, con cuentas
  sencillas. Mientras se arrastra el código cambia en vivo, y al soltar queda
  un solo paso para deshacer. Un punto es su x y su y en una fila. Estilo es
  una lista de filas iguales, una por propiedad: la etiqueta con dos puntos
  (Construcción:, Relleno:, Grosor:, Extremos:…) en una columna del mismo
  ancho y el control detrás, todos empezando a la misma altura. Descartado:
  el cuadro 2D para elegir un punto (no se usaba; para eso está el visor) y un
  tirador aparte junto al campo (ocupa sitio).
- **Estilo visual retro, pero funcional.** Papel claro y neutro con tinta
  oscura (y su versión de noche en el tema oscuro), una sola familia
  monoespaciada (JetBrains Mono) en la interfaz y en el código, esquinas
  pequeñas y fijas. Una línea fina y suave (`--zone`, 1 px; de tinta solo
  en alto contraste) separa las zonas: paneles, cabeceras, barras y
  pestañas, y es también el marco de lo que flota (menús, ventanitas,
  diálogos, barras del visor): un solo borde en toda la interfaz. Descartado: la
  línea de tinta de 2 px entre zonas y alrededor de lo que flota (llamaba más
  la atención que el contenido); las cabeceras de panel llevan el nombre en
  versalitas y un cuadradito del color del panel. Los botones son neutros
  (sin colores), también los principales («Terminar», «Escribir en el
  código»). Los que llevan texto (`.btn`) son planos, con el borde, el
  color y los estados de las botoneras; `.btn-sm` cabe en una línea de
  texto y `.btn-danger` pone el texto en rojo. Los de solo icono sin borde
  (cerrar un panel, una pestaña o la ventanita de estilo, el candado de
  Detalles) son `.icon-btn` (`.small` en cabeceras y pestañas): encima, un
  gris suave. Los enlaces (a una línea del código en Detalles y la consola,
  o a otra página en la ayuda) son `.link`: azul, subrayado al pasar el
  ratón. Los títulos de sección (Detalles, la ayuda, la referencia, las
  etiquetas de los menús, Ajustes) son `.sec-title`: versalitas pequeñas en
  gris; lo que se pliega lleva la misma flecha (`.chev`), hacia la derecha
  plegado y hacia abajo abierto. Los separadores de menús y Detalles son
  `hr.sep`, una línea fina a todo el ancho. Ajustes usa las mismas filas que
  Detalles (`.prop-row`, con etiquetas más cortas) y cada grupo es un bloque
  con el título subrayado, sin caja; el tema se elige en una botonera de
  texto (`.tb-group.text`). Un `<button>` sin clase no
  tiene aspecto: se lo da su componente, para que no se cuele en enlaces,
  candados o flechas. Lo seleccionado en listas, menús y opciones (Escena, variantes,
  Tema) se marca igual que un botón pulsado: algo más oscuro. Las pestañas
  son un solo componente (`.tab`), arriba para los dibujos y abajo para los
  paneles del móvil: la elegida, del color del panel, con el borde de la
  línea entre zonas y unida a lo que muestra. El botón del teclado del móvil lleva el marco de
  lo que flota. Los acentos quedan para la o del logo (coral), lo que se está
  creando en el código (amarillo) y enlaces, foco y el visor (azul). Los
  campos (texto, número, búsqueda, lista, color) llevan un borde fino y el
  fondo algo más claro que el panel, y todos el mismo alto (`--ctl-h`): es
  la regla base de `input` y `select`, y cada sitio solo pone su ancho. Al
  enfocarlos, el borde se vuelve azul; un valor que no vale, rojo. Los
  menús (Nuevo dibujo, opciones de la pestaña, Insertar, formas de dibujar)
  son un solo componente (`.menu` y `.menu-item`): icono si lo hay, el
  título, una descripción debajo y la tecla a la derecha; encima, un gris
  suave, y el elegido, como un botón pulsado. Las piezas pequeñas también
  son una sola cada una: `.chip` para contadores y etiquetas (`.chip-btn`
  si se puede pulsar, como «objeto 1»), `.callout` para un aviso en caja
  con raya a la izquierda y `.note` para el texto de apoyo en gris. La letra
  tiene tres tamaños (`--fs-sm`, `--fs-md`, `--fs-lg`) y los iconos tres
  (`--ico-size`, `--ico-sm`, `--ico-xs`), todos calculados a partir del
  tamaño base, así que «Texto e iconos grandes» lo agranda todo. No se usan
  tamaños sueltos en píxeles. Las teclas de los atajos (`kbd`) son un recuadro plano de borde
  fino, el mismo en la ayuda emergente, la ayuda rápida y los menús. No hay
  sombras en ningún sitio: lo que flota (menús, ventanitas,
  diálogos, barras del visor) lleva la misma línea suave que los paneles. Los colores
  y medidas son variables CSS al principio de `src/style.css`; el alto
  contraste no cambia. Descartado: una ventana por panel, como en los
  escritorios antiguos (desperdicia espacio y confunde); el amarillo para lo
  seleccionado y un botón principal coral (colores que compiten con el
  dibujo), la sombra dura en lo que flota y las teclas con canto (el canto
  se quitó de los botones; repetirlo en las teclas desentonaba).
- **Los botones de la barra van en bloques de botones planos pegados.** Cada
  grupo es un bloque con un borde fino; sus botones van juntos, sin líneas
  entre ellos, y todos son iguales y del mismo color claro (también Ejecutar y
  Exportar). Pulsado, o puesto (la herramienta elegida, rejilla, imán, el
  panel abierto en la barra de actividad), un botón se oscurece un poco; no
  se mueve. Un botón con desplegable es uno solo, sin línea entre la forma y
  la flecha. Los botones son siempre cuadrados: si no caben, la barra se
  desplaza en horizontal (también con la rueda del ratón), en vez de
  estrecharlos o partirla en dos filas. Es un solo componente (`.tb-group` en
  `src/style.css`, con el tamaño en `--key-size`) para la barra de arriba, la
  de actividad, el + y el selector de la cabecera y las opciones de Detalles
  (discontinua, extremos, esquinas, posición). Descartado: teclas con canto que bajan al pulsarlas (se probó:
  mucho detalle para poco), una caja en relieve con botones dentro (un botón
  dentro de otro no tiene sentido físico), cada botón suelto (demasiado
  ruido) y botones de colores (amarillo, coral, verde) que distraen.
- **Una sola paleta, pequeña.** [Vigente] Los colores son variables CSS de
  `src/style.css` (un bloque por tema: claro, oscuro y los dos de alto
  contraste), y nada más los define: el visor (canvas) y el editor (Monaco)
  los leen de ahí con `src/palette.js`, sin colores propios escritos a mano.
  Son 11 neutros (`--bg`, `--panel`, `--panel-2`, `--field`, `--hover`,
  `--sel`, `--line`, `--zone`, `--edge`, `--muted`, `--text`, y `--ink` para
  el marco de lo que flota, que en claro es el del texto) y 8 acentos, cada
  uno con un papel: `--accent` (foco, enlaces, selección y tiradores del
  visor, rejilla, nombres de la API), `--accent-dark` (contorno de los
  tiradores, puntos definidos del todo), `--dim` (cotas y marcas de
  restricción), `--mark` (lo que se está creando en el código), `--warn`
  (avisos y resaltado del visor), `--error`, `--logo` (solo la o del logo) y
  `--guide` (líneas guía). El coloreado del código reutiliza los acentos y
  solo tiene dos propios (`--syn-kw`, `--syn-str`). Un color nuevo tiene
  que ser uno de estos o justificar un papel que ninguno cubre; las pruebas
  (`test/palette.test.js`) fallan si un tema no los define todos, si se usa
  una variable que no existe o si aparece un color escrito a mano fuera de
  los temas. Descartado: la paleta anterior, de unos 38 colores, con grises
  casi iguales (fondo de botón y de campo, tres bordes), alias duplicados
  y el editor y el visor con sus propias copias.
- **Inventario de componentes** en [COMPONENTES.md](COMPONENTES.md): todos
  los tipos de elemento de la interfaz, en qué se desvían del lenguaje de
  arriba y la biblioteca de componentes a la que deben ir. Un elemento nuevo
  reutiliza uno de esos componentes; solo si ninguno sirve se crea otro, y se
  apunta allí.
- **Compartir con un enlace.** [Vigente] «Copiar enlace» (clic derecho en la
  pestaña) copia una dirección que lleva dentro el código y el nombre del
  dibujo: `…/#code=<código>&name=<nombre>`, con el código comprimido (deflate)
  en base64 de URL (`src/share.js`). Quien la abre ve el dibujo en una
  pestaña nueva, sin pisar los suyos; si ya tenía ese mismo código abierto, se
  va a esa pestaña. El # se quita de la dirección al abrirlo, para que
  recargar no lo repita. Va tras el # porque esa parte no se envía al
  servidor: no hace falta servidor ni cuenta, y la página sigue siendo
  estática. Como el mismo código da la misma imagen (principio 2), el enlace
  lleva el dibujo exacto, ajustes de `options()` incluidos (lo que no esté en
  `options()` sale de los Ajustes de quien lo abre). El código compartido se
  ejecuta como cualquier otro, en el Worker aislado. Descartado: un servicio
  que guarde los dibujos (habría que mantenerlo) y el código sin comprimir
  (enlaces tres o cuatro veces más largos).
- **Tema** según el sistema por defecto; también oscuro, claro, alto contraste
  y tamaño grande.
- **Móvil**: pestañas abajo (Código, Dibujo, Detalles), gestos táctiles, sin
  teclado salvo que se pida.
- **Atajos de teclado**: todo gesto tiene atajo. Una sola tabla
  (`src/ui/keys.js`) decide qué hace cada tecla según dónde está el foco, y de
  ella salen los tooltips y la lista de la ayuda rápida (`?`), que así no se
  desfasan. Un test (e2e) comprueba que no hay dos atajos con la misma tecla.
  Las reglas:
  1. **Letras solas** (V, P, R…): solo fuera del código y de los campos de
     texto, para poder escribir.
  2. **Con Ctrl/⌘**: en todas partes, salvo los que ya usa el editor (Ctrl+Z,
     Ctrl+A, Ctrl+F…), que con el foco en el código son suyos.
  3. **Esc** cierra de dentro hacia fuera: el menú, el panel flotante, los
     puntos que se están eligiendo, la herramienta (vuelve a Seleccionar) y,
     por último, la selección.
  4. Las pestañas y los menús usan sus propias teclas (flechas, Intro, Supr
     cierra la pestaña, F2 la renombra); el árbol solo las flechas, Intro y
     la tecla de menú (o Mayús+F10), y ahí siguen los demás atajos.
  5. **Ctrl+Mayús+D** lleva del código al dibujo (y vuelta) sin ratón, para
     usar las letras.
- **Documentación para asistentes de IA**: `llms.txt` y `llms-full.txt` en la
  raíz de la web (propuesta llmstxt.org, lo más parecido a un estándar). Se
  generan al compilar con `src/llms.js` a partir de la referencia, de las
  secciones del README sobre el lenguaje y de algunos ejemplos; solo las
  reglas de la cabecera se escriben a mano. Así una IA aprende a escribir
  dibujos sin abrir la aplicación. Descartado: escribirla a mano (se
  desfasaría) y meterla en el bundle de la aplicación (no le hace falta).

---

## 8. Idioma y convenciones

[Vigente]
- **Interfaz, mensajes, documentación, comentarios del código y mensajes de
  commit, en español.**
- **Nombres de la API en inglés**, como en Processing o p5.js (`rect`,
  `keepDistance`, `circleThrough`), y **parámetros documentados en español**
  (`ancho`, `alto`, `estilo`).
- En la biblioteca, cada función que dibuja recibe el **estilo como último
  parámetro opcional** y lo pasa tal cual a `end`/`close`. Los vértices se
  pasan tal cual a `begin`/`lineTo`, para que se puedan arrastrar. Se documenta
  con JSDoc, del que salen el autocompletado y la referencia (F2).
- El núcleo se documenta en sus declaraciones (`src/api.d.js`): de ahí salen
  su autocompletado y su parte de la referencia (`// ## Título` abre un
  grupo). La referencia no se escribe a mano, así no se olvida ninguna función.
- `STD_VERSION` (`src/std/index.js`) numera la biblioteca: un cambio de
  comportamiento va en una versión nueva.
- El HTML construido como texto pasa siempre por `escapeHtml`.

---

## 9. Cómo se añaden cosas

- **Una figura**: una función en `src/std/` construida con las primitivas,
  con JSDoc (`@param`, `@handle`) y estilo opcional al final. Sin tocar la
  escena, el visor ni los exportadores.
- **Una restricción**: su ficha en `src/core/kinds.js`, su forma en
  `CONSTRAINTS` (y en una herramienta de `CONSTRAINT_TOOLS`) con el `case` que
  la escribe en `planConstraint`, su función `keep…()` en `runtime.js`, su
  declaración en `api.d.js` y su icono en `icons.js`. `test/kinds.test.js`
  falla si falta alguna de estas piezas. Y sus tests de comportamiento.
- **Una herramienta del visor**: una entrada en la barra (la tabla `TOOLBAR`
  de `main.js`; si es de dibujo, en el catálogo de `src/ui/tools.js`), su
  atajo en esa misma entrada (sale solo en el tooltip y en la ayuda), su
  traducción a código en `src/ui/draw-code.js` o `edits.js`/`constraints.js`,
  y tests e2e.
- **Una parte de la interfaz**: un módulo en `src/ui/` con una función
  `init…(app)`. `app` es el objeto que crea `main.js` con lo que comparten
  las partes (el estado vivo con getters y las acciones comunes: `hint`,
  `applyEdits`, `setTool`…). Las partes no importan nada de `main.js`, y
  lo que no depende de la página (el código que se escribe, los textos, la
  carga de ajustes) va en funciones puras con tests. `main.js` solo conecta
  las piezas: la ejecución, la selección y qué hace cada botón.
- **Un exportador**: un módulo en `src/export/` registrado en su índice.
- **Un ejemplo** (`src/examples.js`): los ejemplos van de menos a más
  (Primeros pasos, el dibujo con el que arranca Trazo, primero; Montañas,
  que lo junta todo, al final) y cada parte importante tiene el suyo. Una
  función nueva importante sale en alguno: `test/examples.test.js` lleva la
  lista y falla si falta, si un ejemplo deja avisos en la consola o si sus
  restricciones no se cumplen.
- **Siempre**: tests (vitest para el núcleo, `scripts/e2e.mjs` y
  `scripts/e2e-mobile.mjs` para la interfaz), `npm run build` sin errores, y
  el `README.md` (y este documento, si cambia una decisión) al día. Las
  secciones del README sobre el lenguaje (`README_SECTIONS` en `src/llms.js`)
  van tal cual a `llms-full.txt`: si se renombra una, se cambia también allí
  (los tests lo detectan); y si cambia una regla básica, la cabecera de
  `src/llms.js`.

---

## 10. Decisiones descartadas y por qué

- **Descomponer las figuras en puntos y restricciones (opción B).**
  `rect()` sería cuatro puntos con `keepHorizontal`/`keepVertical`.
  Descartado porque:
  - los puntos internos no están en el código del usuario, así que el
    resultado del motor no tiene dónde escribirse (haría falta una inversa por
    figura o expandir el código);
  - duplica el tamaño del problema y llena el motor de restricciones que el
    usuario no ve, y que pueden salir en rojo sin que pueda tocarlas;
  - no sirve para figuras que no son puntos (radio, elipse, polígono regular);
  - rompe con las booleanas, cuyos vértices son cortes calculados.

  Lo que tenía de bueno (las funciones del usuario tienen geometría sin hacer
  nada) se consigue con la geometría automática de §4.2. Dibujar con `point()`
  y `keep…()` sigue siendo posible, y las restricciones funcionan igual sobre
  los dos estilos.
- **Botones de maximizar y minimizar paneles y franjas laterales**:
  sustituidos por el selector Código | Ambos | Dibujo, que es más simple.

---

## 11. Rumbo

[Decidido] Fases del modelo geométrico (§4):

1. **Geometría automática** (hecha): las funciones de dibujo devuelven su
   geometría, y se pueden elegir todos los puntos y lados de cualquier figura.
2. **Números del código como incógnitas** (hecha), reescritos en su sitio. Por
   ejemplo, acotar la altura de un `rect` o el radio de un `circle`. Solo los
   que llegan tal cual a una medida de una figura (§4.3), con un aviso cuando
   el número lo comparten varias figuras.
3. **Construcción como propiedad de cualquier figura** (hecha, §4.4).
4. **Booleanas** que conservan sus entradas como construcción (§4.5).

[Hecho] **Una constante escrita con un número** (`const d = 32`) como
incógnita, y **un punto que sale solo de números y constantes**
(`point(0, h)`) como fijo (§4.3). Descartado por ahora: que la constante de
un punto constante también sea incógnita (el punto se movería al cambiar una
constante que no parece suya).

[Futuro, sin decidir] **Cualquier número del que dependa una figura**, aunque
haya cuentas por medio: el `10` de `const h = 10; rect(p, 30, h * 2)`, o un
margen que usan varias figuras. Es más potente, pero puede cambiar números que
no se esperaban (un margen que mueve medio dibujo, el paso de un bucle) y
habría que excluir los que cambian la estructura (las vueltas de un bucle). El
mecanismo de la fase 2 sirve tal cual: solo cambia qué números son candidatos.

[Futuro, sin decidir] **Otros lenguajes** (por ejemplo, Python): la traza, la
escena, el motor, el visor y los exportadores ya no dependen del lenguaje. Para
no cerrar esa puerta, el código que depende de JavaScript (analizar, instrumentar,
localizar literales, escribir ediciones) debe seguir concentrado en pocos
módulos.

---

## 12. Cómo se trabaja

Estas normas valen para cualquiera que toque el proyecto, persona o IA. Las
dirigidas sobre todo a asistentes de IA están en §12.6, pero todas se aplican.

### 12.1 Flujo de una tarea

1. **Entender.** Leer lo que pide la tarea, este documento y el código
   afectado. No suponer cómo funciona algo: comprobarlo en el código o en los
   tests.
2. **Proponer si toca el diseño.** Si el cambio afecta a una decisión de este
   documento, añade un concepto nuevo, cambia la API pública o es grande,
   primero se presenta una propuesta: opciones, pros y contras, y una
   recomendación. No se implementa hasta que se acuerde.
3. **Implementar en pasos pequeños**, cada uno con sus tests.
4. **Comprobar** (§12.3) y mirar el resultado en el navegador cuando el cambio
   se ve.
5. **Documentar en el mismo cambio**: `README.md` si cambia lo que hace la
   herramienta, este documento si cambia una decisión, el JSDoc y
   `src/api.d.js` si cambia la API, la ayuda rápida y los textos de ayuda si
   cambian atajos o herramientas.
6. **Hacer commit** (§12.4), solo cuando se haya pedido.

### 12.2 Tests

Hay tres niveles. Todo cambio de comportamiento lleva tests nuevos o
actualizados en el nivel que corresponda.

- **Unitarios** (vitest, `test/*.test.js`, `npm test`): el núcleo, sin DOM:
  ejecución, escena, ediciones, restricciones, motor, texto, árbol,
  documentos… Un archivo por área (`constraints.test.js`, `sketch.test.js`,
  `geometry.test.js`, `text.test.js`…). Prueban comportamiento observable (el
  código que se escribe, la escena que sale, el valor que se resuelve), no
  detalles internos. Es el nivel preferido: si algo se puede probar aquí, se
  prueba aquí. Además de los casos escritos a mano, dos baterías de
  propiedades buscan los casos raros solas:
  - `boolean-props.test.js`: booleanas sobre cientos de figuras al azar (con
    semilla), comprobando identidades de áreas, qué puntos quedan dentro y la
    forma de las piezas;
  - `edit-roundtrip.test.js`: cada edición del visor y de Detalles sobre un
    conjunto de dibujos variados (el código nuevo funciona y hace lo pedido;
    lo que se deshace queda igual) y arrastres en bocetos con restricciones
    (todas se siguen cumpliendo). Un dibujo nuevo que dé guerra se añade a su
    conjunto; un fallo conocido sin decidir va como `it.fails`, con el motivo.
  Y dos bibliotecas de programas reales:
  - `corpus.test.js`, la **biblioteca de tests de ejecución**: cada programa
    de `test/corpus/<área>/` (escritos a mano, uno por cosa que probar) y cada
    ejemplo de la aplicación se ejecuta como en la aplicación. Se comprueba
    que va sin errores ni avisos, que sus restricciones se cumplen, que es
    determinista, que cabe en su documento y que el SVG y el PDF salen de la
    misma lista de dibujo; y su SVG se compara con el guardado en
    `test/corpus/__snapshots__/`. Si un cambio altera un dibujo, el test
    falla con la diferencia; si el cambio es el que se quería, se acepta con
    `npx vitest run test/corpus.test.js -u` y se revisa en el diff y en la
    galería (`npm run corpus:galeria`, una página que no se sube). Un
    comentario `// espera: error /…/`, `// espera: aviso /…/` o
    `// espera: incumplida` en la cabecera cambia lo que se espera. Lo que
    se arregla o se añade a la API lleva aquí su programa.
  - `interacciones.test.js`, con el simulador `test/session.js`: lo que
    haría alguien en la aplicación sobre dibujos con restricciones (arrastrar
    un punto paso a paso, mover una figura, cambiar una cota, añadir o quitar
    una restricción), aplicado como main.js (con el punto arrastrado fijado
    para el motor y las posiciones escritas al soltar). Cada paso comprueba
    que no hay errores, que el boceto es estable y se cumple, que al soltar
    el código reproduce el dibujo al abrirlo otra vez, y mide cuánto salta
    cada punto: con pasos cortos, un salto grande es que el motor ha cambiado
    de solución. Además, un barrido arrastra cada punto libre y mueve cada
    figura de los programas de la biblioteca y de los ejemplos que tienen
    restricciones. Es donde el motor suele fallar: cada fallo suyo lleva aquí
    su escena.
  - **Cobertura** (`npm run cobertura`): cuánto de `src/core` recorren los
    tests (en diciembre de 2026, el 98 % de las líneas y el 86 % de las
    ramas). No es una meta en sí: sirve para encontrar lo que nadie prueba.
    Una función sin recorrer o se prueba o, si nadie la usa, se quita.
- **De extremo a extremo, escritorio** (`scripts/e2e.mjs`, Playwright y
  Chromium a 1400×850): gestos reales en la interfaz (clics, arrastres,
  atajos) y su efecto en el código. Cada herramienta o gesto nuevo del visor
  añade su comprobación en la sección que le toca.
- **De extremo a extremo, móvil** (`scripts/e2e-mobile.mjs`, teléfono emulado
  y táctil): lo que cambie en la disposición o los gestos del móvil.

Reglas:
- **Cada error corregido lleva un test** que falla sin la corrección.
- Un test que falla **no se borra, no se salta y no se debilita** para que
  pase. Si de verdad estaba mal, se explica en el commit por qué cambia.
- Los tests son deterministas: nada de tiempos reales ni azar sin semilla.
- Los e2e no pueden dejar errores en la consola del navegador (ya lo
  comprueban).

### 12.3 Comprobaciones antes de dar algo por terminado

```bash
npm test                                         # unitarios: todos en verde
npm run build                                    # sin errores (el aviso del tamaño del bloque de Monaco es conocido)
npx vite preview --port 4173 --strictPort &      # sirve la versión compilada
npm run e2e                                      # escritorio: 0 fallos
npm run e2e:mobile                               # móvil: 0 fallos
```

- Los unitarios y el build, siempre. Los e2e, siempre que el cambio toque la
  interfaz, y antes de cualquier push.
- Si algo falla y no se arregla, se dice claramente, con la salida. Nunca se
  da por bueno algo sin haberlo comprobado.

### 12.4 Commits

- **Un commit por cambio lógico**: una función, una corrección, una mejora.
  No se mezclan cambios no relacionados (por ejemplo, una función nueva con un
  arreglo de estilo de otra parte). Si una tarea incluye varias cosas, va en
  varios commits.
- **Cada commit funciona solo**: compila y pasa los tests. Así se puede volver
  a cualquier punto o revertir un cambio sin arrastrar otros.
- El commit incluye sus tests y su documentación.
- **Formato del mensaje**, en español:

  ```
  Resumen corto en infinitivo o como nombre de la función

  Qué cambia y por qué, para quien lo lea dentro de un año: el problema, la
  solución y lo que no es evidente. Líneas de unos 72 caracteres.
  - Si hay varias partes, en viñetas.

  Co-Authored-By: … (si lo ha hecho o ayudado una IA)
  ```

  - La primera línea: como mucho unos 70 caracteres, con mayúscula inicial y
    sin punto final. Dice qué cambia, no cómo («Elegir restricciones con un
    clic en el dibujo», «Corregir la cota de dos lados paralelos»).
  - El cuerpo explica el porqué y lo que afecta al usuario. No repite el
    diff.
- **Commit sobre la marcha**: cada cambio lógico se guarda en su commit en
  cuanto está terminado y ha pasado §12.3, sin acumular varios para el final
  (repartirlos después es laborioso y propenso a errores).
- **Push solo cuando se pide.** Cada push a `main` publica la web (GitHub
  Pages), así que solo se sube lo que ha pasado §12.3.
- No se reescribe historia ya subida (nada de `push --force` a `main`).
- No se suben secretos, datos personales ni archivos generados (`dist/`,
  `node_modules/`).

### 12.5 Código

- Seguir el estilo del archivo que se toca: nombres, comentarios en español,
  estructura. Sin herramientas de formato nuevas.
- Cambios mínimos y centrados en la tarea. Nada de refactorizaciones de paso,
  ni de renombrar o mover cosas que no hacen falta. Si se ve algo mejorable
  fuera de la tarea, se anota o se propone aparte.
- Preferir un mecanismo general a un caso especial (§2.4). Si para una
  función nueva hay que tocar muchos módulos, es señal de que falta una
  abstracción: se propone antes de seguir.
- Una dependencia nueva solo con acuerdo previo, y diciendo qué ahorra.
- Los mensajes de error y avisos para el usuario dicen qué pasa y qué puede
  hacer, en español sencillo.

### 12.6 Trabajo con asistentes de IA

- **Leer este documento al empezar** y seguirlo. Si una petición lo
  contradice, decirlo antes de implementar y proponer cómo actualizarlo.
- **No inventar**: ni funciones, ni archivos, ni resultados de tests.
  Verificar en el código antes de afirmar cómo funciona algo, y ejecutar las
  comprobaciones antes de decir que algo funciona.
- **Informar con exactitud**: qué se ha hecho, qué se ha comprobado y cómo,
  qué ha fallado y qué queda pendiente. Si algo no se ha probado, decirlo.
- **Preguntar cuando la decisión es del usuario** (diseño, aspecto,
  comportamiento ambiguo). No preguntar lo que se puede averiguar leyendo el
  código.
- **Tareas grandes por partes**: dividir en pasos que se puedan comprobar y
  hacer commit por separado, en lugar de un cambio enorme al final.
- **Acciones con efectos fuera del repositorio** (push, publicar, borrar
  ramas, cerrar procesos que no se han abierto): solo cuando se piden.
- **Mantener la documentación como memoria del proyecto**: lo que se decide
  en una conversación y afecta al diseño se escribe aquí, para que no se
  pierda entre sesiones.
- **Comprobar lo visual mirándolo**: en cambios de interfaz, hacer capturas
  (escritorio y móvil) y revisarlas, no solo pasar los tests.

# El motor geométrico de Trazo por dentro

Cómo se calcula cada punto del dibujo: desde el código, con restricciones y con
booleanas. Qué está bien, qué problemas tiene y qué se va a hacer. Las
decisiones están en [DISENO.md](DISENO.md) (§3, §4 y §5); aquí se explica cómo
están hechas y por qué fallan cuando fallan.

Estado: análisis del 22 de diciembre de 2026, tras la fase 4b (cruces de las
booleanas).

---

## 1. La idea de fondo: la ejecución es el modelo

No hay un modelo geométrico aparte del código. Cada vez que algo cambia, se
**vuelve a ejecutar el código del usuario**, y lo que sale es el dibujo. El
motor de restricciones no sabe geometría de figuras: solo sabe cambiar
números de entrada (posiciones de puntos libres y números escritos) y mirar
qué sale al volver a ejecutar. Es lo que permite bucles, funciones y cuentas
sin perder la edición desde el visor, y es la decisión que no se cambia
(DISENO §2: el código manda).

## 2. Compilación (`instrument.js`, `program.js`)

- Cada llamada se reescribe `__w(id, f)(…)`: así la ejecución sabe qué línea
  del código hizo cada cosa.
- Cada número escrito se reescribe `__n(k, 30)`: el motor puede darle otro
  valor al volver a ejecutar (tabla `nums`).
- Los bucles y las funciones del usuario se marcan para saber en qué vuelta y
  en qué llamada pasa cada cosa.
- `program.js` analiza el código antes de ejecutarlo:
  - `pointVars`: los `point(x, y)` con los dos números escritos, que son
    **puntos libres**;
  - `numArgs`: de dónde sale cada argumento de cada llamada (un número
    escrito, un parámetro de la función que la contiene…) y cuáles son
    medidas de una figura (el ancho de `rect`, el radio de `circle`);
  - las `const` con un número escrito que solo se usan como medidas cuentan
    como ese número (DISENO §4.3, «A2»);
  - los `point()` que salen solo de números y constantes se marcan como
    **constantes** (`k` en `numArgs`, «B2»).

## 3. Ejecución (`runtime.js`)

La ejecución deja una **traza**: la lista de acciones (point, begin, lineTo,
close, consumed…). Cada acción lleva su llamada (`loc`), la pila y la vuelta
de cada bucle. De la traza salen la escena y los tiradores.

### 3.1 Las clases de punto

| Clase | Ejemplo | Clave | Qué sabe el motor |
|---|---|---|---|
| Libre | `point(40, 40)` | `id:n` (llamada y vuelta) | Es una incógnita: x e y |
| Fijo | `point(40, 40, { fixed: true })` | `id:n` | Una constante |
| De figura | esquina de `rect(p, 100, 60)` | `g<acción>.<i>` | Depende de `p` y de `100`, `60` (`__fig.deps`, `__fig.nums`) |
| Calculado por la biblioteca | `midpoint(a, b)`, `intersectionPoint(…)` | `calc:<acción>` | Lo que digan sus derivadas (§10.1); `calcDeps` solo si no se puede derivar |
| Constante | `point(0, alto + 10)` | `calc:<acción>` | Fijo (se comprobó en el código; no se deriva) |
| Calculado a mano | `point(a.x + 10, 0)` | `calc:<acción>` | Lo que digan sus derivadas; fijo si no depende de nada |
| Que no existe | `null` de un `intersectionPoint` | `none:…` | Nada: la restricción queda rota |

Las figuras se construyen con `begin` / `lineTo` / `curveTo` / `close`; la
biblioteca estándar (`rect`, `circle`, `midpoint`…) es JavaScript normal que
llama a eso. Al cerrar un trazo, `figure()` crea un `GeomPoint` por vértice
que no era ya un punto, con sus dependencias:

- `deps`: los puntos libres que llegan a la llamada de la biblioteca (por sus
  argumentos, hasta cierta profundidad);
- `nums`: los números escritos que llegan a sus medidas (por `numArgs`,
  subiendo por los parámetros de las funciones del usuario).

Un punto que calcula la biblioteca (`midpoint`) guarda los argumentos de la
llamada del usuario más interna en la que se creó (`__from`); al usarlo en una
restricción, `calcDeps` recorre esos argumentos y reúne puntos libres, puntos
de figuras (con sus `deps` y `nums`), radios y otros puntos calculados.

### 3.2 Las restricciones

Cada `keep…()` registra `{ kind, refs, value }`, con las claves de sus puntos.
`cPoint` decide la clase de cada punto (tabla de arriba). Las ecuaciones de
cada tipo están en `kinds.js` (`kindResiduals`: una o dos ecuaciones `r = 0`
por restricción).

## 4. Resolver (`runSketch`, `figureUnknowns`, `solveSketch`)

1. Se ejecuta una vez y se recogen las restricciones.
2. **Dependencias y derivadas** (`dualUnknowns`, §10.1): una ejecución con
   números duales en la que llevan derivada todos los puntos libres y todos
   los números que el motor puede cambiar; cada punto usado depende de los
   que aparecen en sus derivadas, sin límite de entradas. Un punto sin
   derivadas (un vértice de booleana, §5) se queda quieto él solo en esa
   pasada (`sketch.dualFixed`). Si no puede (la ejecución dual falla o
   sigue otro camino), `figureUnknowns` lo hace como antes (con él, los
   vértices de las piezas son fijos): las reglas (`figureDeps`, `calcDeps`, `numArgs`) eligen como
   mucho 40 entradas (`FIGURE_INPUT_LIMIT`) y se ejecuta el dibujo entero con
   cada una un poco cambiada. Resultado: un modelo
   **lineal** de cada punto de figura o calculado (`depends`).
3. **`solveSketch`** (`solver.js`):
   - incógnitas: las coordenadas de los puntos libres y, en un segundo
     intento, los números escritos (`solvePreferringPoints`: primero se
     intenta solo con puntos);
   - primero una **proyección de mínima norma**: el punto más cercano a lo
     escrito que cumple las ecuaciones linealizadas, con búsqueda en línea. Es
     lo que hace que el dibujo se mueva lo menos posible;
   - si las restricciones chocan, **Levenberg–Marquardt**, para quedar lo más
     cerca posible;
   - el punto que se arrastra pesa mil veces más (`PIN_SCALE`): se adaptan los
     demás;
   - la jacobiana de las ecuaciones se calcula numéricamente (diferencias
     finitas sobre `kinds.js`; ver §10.1 por qué no con duales);
   - los **grados de libertad** salen del núcleo de la jacobiana: una base del
     espacio de filas con autovalores (Jacobi) de la matriz más pequeña, JᵀJ
     (n×n) o JJᵀ (m×m, mismos valores no nulos), y lo que queda fuera es el
     núcleo. Se cuentan si las incógnitas o las ecuaciones no pasan de 240, y
     solo en la llamada que los usa (`solveSketch(…, { dof: false })`).
4. Se vuelve a ejecutar con lo resuelto (`overrides` para los puntos,
   `numbers` para los números). Como el modelo de los puntos de figura era
   lineal y la geometría no lo es, se repite mientras algo se mueva: hasta 4
   pasadas, u 8 si hubo aproximación lineal (`unstable` si no se para).
5. **Lo resuelto no se escribe solo**: el editor marca los números que mandan
   las restricciones y se escriben al soltar, al aplicar una restricción o con
   la acción rápida (DISENO §4.3).

## 5. Booleanas (`boolean.js`)

- path-bool calcula las piezas con las curvas exactas, sobre los contornos de
  las entradas ya transformados.
- Cada pieza es un objeto de la escena (una figura de varios contornos), y
  se expone como `u.pieces[i]`.
- **Orden por origen** (DISENO §4.5): cada contorno empieza por su vértice de
  origen menor (`compareOrigin`: las esquinas antes que los cruces, por
  figura, contorno e índice) y las piezas se ordenan por los suyos
  (`startIndex` y `pieces` en `boolean.js`). path-bool empieza por uno
  distinto al mover las entradas una millonésima, así que sin esto los
  vértices no se podían comparar por su índice. Sin orígenes (no debería
  pasar), el de más a la izquierda y las piezas de izquierda a derecha.
- **De dónde sale cada tramo y cada vértice.** path-bool no lo dice, así que
  `boolean.js` lo reconstruye: cada tramo del resultado se busca en las
  entradas (path-bool se aleja de ellas ~10⁻¹⁴; la tolerancia es 10⁻⁷ del
  tamaño) y lleva `src` (su curva original y de qué t a qué t); cada vértice,
  `origin`: una esquina de una entrada o el cruce de dos curvas, afinado con
  Newton. La geometría se recalcula como trozo exacto de su curva. Las piezas
  los guardan y otra booleana que las combine los hereda, así que el origen
  apunta siempre a las figuras de verdad (el runtime da a cada curva la clave
  de la acción que creó su figura, `<acción>:<contorno>:<tramo>`). Dos
  trozos seguidos de un mismo tramo de entrada se unen (path-bool parte un
  lado donde lo toca la esquina de otra figura, aunque siga recto: el
  número de vértices cambiaría según toque o no). Los tramos diminutos se
  quitan después de buscar los demás; donde se quitó uno, el vértice puede
  quedar hasta a 10⁻⁵ del tamaño de una de sus curvas. Comprobado en el
  corpus, en 300 casos al azar sobre una rejilla (lados comunes, esquinas
  sobre lados, tangencias) y en 200 sin casos degenerados, donde mover cada
  figura 10⁻⁷ no cambia ningún origen.
- **Derivadas de los vértices, por su origen** (`originGrad` en
  `runtime.js`): el runtime apunta cada curva de entrada con sus puntos de
  control (con sus derivadas) y su transformación. Una esquina se mueve con
  su punto de control; un cruce A(ta) = B(tb), con las dos curvas: derivando,
  A′·dta − B′·dtb = dB − dA (un sistema de 2×2), y el vértice se mueve
  dA + A′·dta. Si las curvas son casi tangentes (menos de 10⁻⁶ rad), el cruce
  no se mueve de forma continua y el vértice va sin derivadas (`__nograd`):
  se queda quieto él solo en esa pasada, y los demás puntos siguen con las
  suyas. Cerca de la tangencia la derivada es
  grande, y es la de verdad: una recta que entra 0,001 en una circunferencia
  mueve los cruces unas 95 veces más que sus entradas. Donde coinciden una
  esquina y otra curva (una esquina sobre un lado), el origen es la esquina
  y la derivada, la de un lado (como la de `abs` en 0). Comprobado frente a
  diferencias centradas volviendo a ejecutar el dibujo
  (`test/boolean-derivadas.test.js`), con transformaciones, booleanas de
  piezas y 40 casos al azar.
- Las entradas pasan a construcción (acción `consumed`) y el resultado hereda
  el estilo de la primera.
- Las restricciones apuntan a las entradas, que tienen nombre fijo. Los
  cruces entre entradas se escriben `intersectionPoint(lado, otro, i)`.
- «Construir formas» (`regions.js`) identifica cada región por su **firma**
  (dentro de qué entradas está) y busca la expresión booleana más corta.

## 6. Cruces: un solo cálculo (y el de path-bool)

`curveCrossings(A, B)` de `core/geom.js` es el único cálculo de cruces
entre rectas (segmento, semirrecta, recta) y circunferencias. Devuelve cada
cruce en un sitio fijo (`[p]` entre dos rectas, `[p0, p1]` si hay una
circunferencia; `null` si ese cruce no existe o cae fuera del tramo), así que
el índice `i` es siempre el mismo corte. `crossingPoints` da la lista sin
huecos ni repetidos. Lo usan:

1. La biblioteca: `intersectionPoint` e `intersectionPoints` llaman a
   `_cortes`, que valida las entidades y pide el cálculo al runtime con el
   gancho `__cross` (la biblioteca se evalúa como texto y no puede importar).
2. `snap.js`: los cruces del imán, sobre los tramos de **todos** los trazos
   (también los internos de la biblioteca).
3. `constraints.js`: `crossings()`, los cruces que se pueden elegir con la
   herramienta Restringir (entre las entradas de cada booleana), y
   `drawCrossings()`, los de todos los lados y circunferencias que se pueden
   restringir, para dibujar encima (DISENO §4.6). Los dos con `pairCrossings`
   y su índice.

Queda aparte **path-bool**, que calcula sus propios cortes para partir las
piezas; es una biblioteca externa y no se puede cambiar por dentro.
Restringir reconoce sus vértices por la posición (a 1e-6).

Antes (hasta diciembre de 2026) eran cuatro cálculos copiados: el imán tenía
otras tolerancias (1e-9 para paralelas, ninguna para circunferencias que se
tocan) y daba los dos cortes de dos circunferencias en el otro orden.

## 7. Elegir, pegar y escribir

- `candidates()` (constraints.js): puntos, lados y circunferencias que se
  pueden elegir, cada uno con cómo se escribe en el código (`src`: nombre,
  `[x, y]` escrito, `r.points[i]`, cruce…).
- `KeepWriter`: escribe esas referencias (dando nombre a lo que haga falta) y
  coloca la sentencia nueva donde se vean sus entradas. Lo usan la
  herramienta Restringir, las booleanas y el dibujo pegado a la geometría
  (`drawBinder`).
- `snap.js`: el imán (puntos de `candidates` y vértices, puntos medios y
  cortes de los trazos; lados y circunferencias al dibujar).

---

## 8. Coste medido

`runSketch` devuelve en `sketch.runs` cuántas veces ejecutó el dibujo entero
(la primera, las pasadas y, si hizo falta, las re-ejecuciones para medir
derivadas), en `sketch.dualRuns` cuántas con números duales y en
`sketch.passes` cuántas pasadas hizo. `test/coste.test.js` guarda los dos
números de cada programa del corpus y de cada ejemplo con restricciones en
`test/corpus/__snapshots__/coste.json`, y falla si cambian: un cambio que los
sube (o los baja) se ve en el commit. `npm run coste` escribe además la tabla
con los tiempos (mediana de 7 resoluciones).

Con el corpus de diciembre de 2026 (24 programas, 54 pasadas):

- Antes de las duales: 90 ejecuciones, 24 ms en total. Los que mueven medidas
  de figuras o puntos calculados costaban de 5 a 11 ejecuciones
  (`punto-calculado`: 11; `tangentes-concentricas`: 9), casi todas para medir
  derivadas re-ejecutando (P2).
- Con las duales: 72 (54 normales y 18 duales). Esos programas cuestan 3
  normales y 2 duales; los casos no lineales, la mitad de tiempo (§10.1).
- La mayoría cuesta 2 ejecuciones y 2 pasadas, de 0,1 a 0,5 ms.
- El más lento es `cotas/angulo-en-el-hueco` (5 ms con 2 ejecuciones): lo caro
  ahí es la ejecución, no el resolver.

Sondas sueltas, fuera del corpus: una restricción sobre el cruce de un lado y
una circunferencia necesita 6 pasadas; 30 rectángulos encadenados con 29
distancias, 32 ms y 2 pasadas, todas cumplidas.

## 9. Qué está bien y qué problemas tiene

### Lo que está bien

- El código manda y la ejecución es el modelo: bucles, funciones y cuentas
  siguen siendo editables desde el visor.
- Mínima norma, el punto arrastrado con más peso y los grados de libertad: el
  dibujo se mueve poco y de forma predecible.
- Nunca reenganchar, y romper la restricción en vez de parar el dibujo.
- Con dibujos del tamaño de los de ahora, el coste es bajo.

### Problemas, por gravedad

**P1. Las dependencias se averiguan con reglas sueltas, una por caso**
(resuelto con las duales, §10.1; las reglas quedan para cuando no se puede
derivar: una pieza de booleana que cambia de forma al mover un poco sus
entradas). Es el
problema de fondo. `figureDeps` (argumentos de la llamada), `numArgs` con sus
cadenas de parámetros, las constantes A2, los puntos B2, `calcDeps` y el
bloqueo de `point(a.x + 10, 0)` son reglas distintas, y cada una tiene huecos
que no se ven: `midpoint([a.x + 10, 0], b)`, una variable intermedia
(`const h = a.y + 5; … point(0, h)`), un cierre, un `if`. Si falta una
dependencia, el motor resuelve creyendo quieto algo que se mueve, y solo la
comprobación posterior lo marca como «no se cumple», sin decir por qué. Cada
función nueva ha añadido otra regla.

**P2. Las derivadas por re-ejecución son aproximadas y caras** (resuelto en
parte con las duales, §10.1: exactas y una ejecución por pasada; las
discontinuidades siguen igual y las pasadas no bajan). Una ejecución
entera por número y dos por punto libre, en cada pasada, y al arrastrar en
cada movimiento del ratón. El modelo es lineal: lo no lineal (cruces con
circunferencias, giros) necesita varias pasadas. Las discontinuidades (un
cruce que aparece o desaparece, un `if`, un número de piezas que cambia)
dejan la derivada sin sentido. Y el límite de 40 entradas deja de medir sin
avisar (no se ha visto fallar, pero es un riesgo).

**P3. Cuatro cálculos de cruces** (resuelto: §6). Cada uno tenía sus
tolerancias (1e-9 frente a 1e-12), su orden de los índices y su idea de
«dentro del segmento»; que `crossings()` y `_cortes` dieran el mismo índice
dependía de haber copiado la fórmula. Ahora los tres usan `curveCrossings`;
path-bool sigue con el suyo.

**P4. `u.pieces[i]` se reengancha** (resuelto en parte: se ordenan por el
origen de sus vértices, §5). Se numeraban por su posición; si al arrastrar
cambiaban de orden, `u.pieces[1]` pasaba a ser otra pieza. Ahora solo
cambia si aparece o desaparece una pieza antes que ella. Es justo lo que se
evitó con los cruces (DISENO §4.5).

**P5. Las claves dependen del orden de ejecución.** `g<acción>.<i>` y
`calc:<acción>` son la posición en la traza: un bucle cuyo número de vueltas
depende de una medida cambia todas las claves de después, y eso obliga a
pasadas extra (`sketchSignature`).

## 10. La oportunidad: derivadas exactas en una sola ejecución

Como el código ya se reescribe al instrumentarlo, se pueden convertir también
las cuentas en llamadas (`a + b` → `__add(a, b)`, `Math.sin(t)` →
`__sin(t)`), en el código del usuario y en la biblioteca. Cada número llevaría
sus derivadas respecto a todas las entradas (diferenciación automática hacia
delante, «números duales»).

- Las dependencias salen solas, también las de las cuentas a mano, las
  variables intermedias y los `if`: una regla en vez de seis (P1).
- Derivadas exactas: Newton converge en una o dos pasadas, sin re-ejecutar por
  cada entrada ni límite de entradas (P2).
- No cambia el modelo: el código sigue mandando y la ejecución sigue siendo el
  modelo.
- Coste: cada ejecución sería varias veces más lenta (se estima de 3 a 10),
  pero se haría una en vez de decenas. Las comparaciones y `Math.round` /
  `abs` usan el valor sin derivada. Es un cambio grande en `instrument.js` y
  en la biblioteca.

### 10.1 Las duales (prototipo en la rama `prototipo/derivadas`; en uso desde diciembre de 2026)

En uso, con las entradas que eligen las reglas de ahora. La app compila el
programa dual (`compileDual`, solo si hay `keep…` o `measure…`) y lo manda
al Worker: en el de blob va envuelto como una segunda función, sin eval.

Cómo está hecho:

- `compileDual(código)` (`program.js`) instrumenta el usuario y la biblioteca
  también con las cuentas: `a + b` → `__add(a, b)`, `-x`, `x += y`, `===`,
  `typeof`. Los identificadores de llamadas y números no cambian, así que la
  traza y las claves son las de siempre.
- `createRuntime({ dual: { nums, points } })`: `__n` y los `point()` libres
  de esas entradas dan un `Dual` (valor y derivadas por clave del motor).
  `Math` y `Number` aceptan duales; `valueOf` hace que comparaciones,
  índices y conversiones usen el valor. `num()` desenvuelve; `pt()`,
  `figure()`, `cPoint` y los radios guardan las derivadas (`grad`).
- **La ejecución dual tiene que seguir el mismo camino que la normal.** Lo
  que compara por identidad tomaría otro, porque un `Dual` es un objeto:
  `switch` y sus `case`, `.includes` / `.indexOf` / `.lastIndexOf` de una
  lista o un texto y `Object.is` se reescriben para comparar el valor, y
  `Map` y `Set` comparan sus claves por valor. `typeof x` de un nombre sin
  declarar da `'undefined'` (no se evalúa). Y si aun así se va por otro
  lado (un punto usado no está donde en la normal), `dualUnknowns` no usa
  sus derivadas, que serían las de otro dibujo.
- Los cruces de `geom.js` no están instrumentados: `dualApply` les mide la
  derivada con diferencias centradas sobre la función (barata), sin volver a
  ejecutar el dibujo, en la dirección de cada entrada del motor (dos centros
  y dos radios en vez de unos 50 números). Las booleanas (path-bool tampoco
  está instrumentada) se derivan por el origen de cada vértice (§5): exactas
  y con una sola llamada a path-bool. Antes también usaban `dualApply`,
  comparando los vértices por su índice (una llamada más por cada entrada, y
  sin derivadas si al mover un poco cambiaba la forma): `booleana-anidada`
  pasa de 8 pasadas y 52 ms a 3 pasadas y 5 ms.
- `dualUnknowns` hace lo mismo que `figureUnknowns`, con **las mismas
  entradas** (las que eligen las reglas de ahora), pero con una ejecución
  dual en vez de una por entrada. `runSketch` la usa si recibe
  `runOpts.dual`; si falla, vuelve a `figureUnknowns`.
- `npm run derivadas` (`test/derivadas.test.js`) compara las dos formas.

Lo medido:

| | Ahora (re-ejecutando) | Duales |
|---|---|---|
| Derivadas en el corpus | — | iguales (diferencia < 1e-11) |
| Derivadas en casos no lineales | error de 2e-4 a 2e-3 | exactas |
| Ejecuciones por resolución, corpus | 5 a 11 | 5 (3 normales + 2 duales) |
| Ejecuciones, casos no lineales | 17 a 41 | 9 a 11 |
| Tiempo, casos no lineales | 1,5 a 4,4 ms | 1,0 a 2,1 ms (la mitad) |
| Pasadas | 3 (corpus), 5–6 (no lineales) | **las mismas** |
| Coste de una ejecución dual | — | de 1 a 2 veces una normal, con todo sembrado |

- **Las pasadas no bajan.** Lo que se esperaba en §10 («Newton converge en
  una o dos pasadas») era falso: el error de la re-ejecución (2e-4) ya era
  pequeño. Las pasadas las impone que el resolver trabaja con el modelo
  linealizado y hay que volver a ejecutar para ver dónde quedan de verdad
  los puntos; con duales cada pasada cuesta 2 ejecuciones en vez de 1 + N.
- **Lo que no ven las reglas (P1), las duales sí**: `point(a.x + 10, 0)`, una
  variable intermedia (`const h = a.y + 5`) y un punto medio calculado en una
  función del usuario quedan hoy bloqueados, y sus derivadas salen exactas.
  `midpoint([a.x + 10, 0], b)` es peor: las reglas creen que solo depende de
  `b` (el motor resuelve con un modelo equivocado) y depende también de `a`.
- Todos los ejemplos se ejecutan con derivadas en todos sus números y puntos
  y dibujan lo mismo. Hubo que aceptar duales en tres comprobaciones
  (`dash`, `maxLines`, `padding`); puede haber más en código que no
  recorren los ejemplos.

Después, **las duales eligen las entradas** (DISENO §4.3): se siembran todos
los puntos libres y los números que el motor puede cambiar, y cada punto
depende de los que aparecen en sus derivadas. Ya no hay bloqueos por punto
calculado ni límite de 40 entradas. Con 30 rectángulos encadenados por sus
esquinas, las reglas con el límite no cumplían ninguna restricción (8
pasadas, inestable); con las duales, todas en 3 pasadas. Con 60, el tiempo
pasaba a estar en el resolver (casi 1 s con 179 incógnitas y 59 ecuaciones).
Medido por partes: la jacobiana, unos 40 ms; las iteraciones, unos 45 ms; los
grados de libertad, unos 890 ms (Jacobi sobre JᵀJ, 179×179, y en las dos
llamadas de `solvePreferringPoints`, aunque la primera se descartaba). Ahora
se calculan con JJᵀ (59×59) y solo en la llamada que los usa: el dibujo
entero tarda unos 80 ms, con los mismos grados de libertad en todas las
llamadas del corpus y los ejemplos.

La segunda llamada de `solvePreferringPoints` (con medidas) tampoco partía de
lo que consiguieron los puntos: movía los puntos libres, pero los que dependen
de ellos (`depends`) volvían a su posición de antes de resolver. Con 130
rectángulos empezaba con un error de 5·10⁵ y necesitaba 55 iteraciones
(1,5 s), y los grados de libertad se contaban donde acababa, no en lo que se
dibuja. Ahora parte de lo resuelto (`varsAfter`): 130 rectángulos, 0,5 s.

**La jacobiana de las restricciones no usa duales** (decidido en diciembre de
2026). Las duales sirven para derivar el código del usuario, que es
arbitrario. Las ecuaciones de `kinds.js` son pocas fórmulas cerradas que
escribimos nosotros, y las diferencias finitas bastan:
- cuestan poco (40 ms de 980 en el caso grande);
- dan los mismos grados de libertad con el dibujo junto al origen y desplazado
  50 000 px;
- funcionan solas con cualquier restricción nueva, mientras que una dual que
  pasa por un operador sin reescribir pierde la derivada sin avisar;
- no piden una versión dual de `kinds.js` en los dos Workers.

Si un día fallara la precisión (tangencias casi degeneradas…): diferencias
centradas o el gradiente escrito a mano de esa restricción.

Lo que falta:

1. Quitar `figureUnknowns` y las reglas cuando las duales las cubran.

## 11. Plan

1. **Medir** (hecho): ejecuciones y pasadas por programa del corpus, con un
   test que avisa si cambian, y `npm run coste` con los tiempos.
2. **Un solo cálculo de cruces** (hecho) en `geom.js`, usado por la biblioteca, el
   imán y la herramienta Restringir, con el mismo índice y las mismas
   tolerancias. Después, el imán puede reutilizar los cruces de todo el
   dibujo (`intersectionPoint` con lados con nombre).
3. **Derivadas exactas con números duales** (hecho y en uso, §10.1), con
   las entradas de ahora. Derivadas exactas y la mitad de tiempo en los casos
   no lineales; las pasadas no bajan. Las duales eligen ya las entradas
   (sin reglas ni límite de 40). Siguiente: §10.1, «Lo que falta».
4. **Piezas de booleana con identidad estable** (hecho): cada tramo y cada
   vértice saben de dónde salen, y los vértices y las piezas se ordenan por
   ese origen (§5), y sus derivadas salen de él.
5. Las claves por orden de traza (P5), junto con el punto 3.

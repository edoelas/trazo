# Revisión de arquitectura (diciembre de 2026)

Revisión del código frente a las guías de diseño de [DISENO.md](DISENO.md). Cada
punto tiene su estado: **pendiente**, **hecho** (con el commit) o **descartado**
(con el motivo). Al cerrar un punto, se actualiza aquí.

## Guías revisadas

| # | Guía | Importancia |
|---|---|---|
| 1 | Flujo en un solo sentido y una única fuente de verdad (código → traza → escena → visor; gesto → edición → ejecutar) | Crítica |
| 2 | Dependencias entre capas en un solo sentido (el núcleo no conoce la interfaz) | Crítica |
| 3 | Lógica pura en el centro, efectos en los bordes | Muy alta |
| 4 | Cada regla en un solo sitio | Muy alta |
| 5 | Puntos de extensión con forma fija (registros, no `switch` repartidos) | Muy alta |
| 6 | Módulos cohesivos, con una responsabilidad | Alta |
| 7 | Contratos de datos escritos entre etapas | Alta |
| 8 | Lo específico de JavaScript, aislado | Media |
| 9 | Estado de la interfaz explícito y centralizado | Media-alta |
| 10 | Montaje del Worker robusto | Media-alta |
| 11 | Cachés sin efectos ocultos | Media |
| 12 | Errores que se explican y nunca se silencian | Media |
| 13 | Pruebas por capas | Media |
| 14 | Aislamiento del código del usuario | Alta (cubierta) |

## Lo que está bien

- El núcleo (`src/core`) no toca el DOM ni importa la interfaz, y no hay ciclos
  de importación.
- Todo gesto acaba en una edición de texto calculada en el núcleo; el visor no
  escribe código.
- El pintado es común al visor y al PNG, y los exportadores tienen forma fija.

## A. Errores reales

- **A1.** Cambiar el margen en Ajustes reconstruye la escena sin `lib` ni
  tiradores (`main.js`, `rebuildScene`). — hecho
- **A2.** Un fallo del Worker de blob pasa a modo eval sin avisar, y nada
  comprueba que el Worker se monta bien (`runner.js`). En páginas que prohíben
  eval dejaría de funcionar. — hecho
- **A3.** Si la lista de dibujos guardada es ilegible, se sobrescribe; si el
  almacenamiento se llena, no se avisa (`docs.js`, `main.js`). — hecho
- **A4.** Tras un tiempo agotado, la escena anterior se combina con el código
  nuevo y se puede editar sobre posiciones que ya no corresponden (`main.js`,
  `onResult`). — hecho
- **A5.** Errores que solo van a la consola del navegador o se muestran como
  «motivo» aunque sean fallos del programa (`runner.js`, `main.js`). — hecho

## B. Base para la fase 2 y las booleanas

- **B1.** Una ficha por tipo de restricción (función de error, inicialización,
  medida, escritura, qué admite) en un registro sin dependencias que también
  usa el Worker, y otra para la interfaz (etiqueta, icono, ayuda, marca). Hoy
  añadir un tipo toca unos 10 sitios y la interfaz y el motor usan nombres
  distintos. — hecho (fichas en `src/core/kinds.js`, formas con su tipo en
  `constraints.js`, `test/kinds.test.js` comprueba que cada tipo está completo)
- **B2.** Reglas repetidas: la lista de puntos de una restricción (4 veces), la
  distancia de un punto a una recta (5), «un punto calculado depende de algo
  que se mueve» (2), el formato de las claves de los puntos. — hecho (`refKeys`,
  `movingKeys` y las claves en `solver.js`; la distancia, en `geom.js`)
- **B3.** El motor solo admite puntos como incógnitas; la fase 2 necesita
  números sueltos (ancho, radio). Cambiar la base sin cambiar el resultado. —
  hecho (el motor resuelve números con nombre; da lo mismo que antes en todos
  los dibujos con restricciones de los ejemplos y los tests)
- **B4.** La construcción es un tipo de objeto, no una propiedad; los lados de
  las figuras no tienen nombre estable ni sus puntos de control. — pendiente
- **B5.** El núcleo conoce nombres de figuras (`circle`, `rect`, `line`…):
  debería decidir por la geometría o por etiquetas en el JSDoc. — pendiente
- **B6.** Una sola geometría básica (distancias, proyecciones) para el núcleo y
  el visor; hoy el visor elige la construcción con otro criterio. — empezado
  (`src/core/geom.js`, de momento con la distancia con signo a una recta)

## C. Orden y mantenibilidad

- **C1.** Contratos escritos entre etapas (`types.js`: traza, objeto de escena,
  resultado del boceto, edición, selección). — pendiente
- **C2.** Adaptador del código: lo que sabe de JavaScript y Acorn, fuera de
  `constraints.js`, `sketch.js` y `params.js`; un solo «es un punto literal»
  (hoy hay 4 con reglas distintas). — pendiente
- **C3.** Partir `constraints.js` (elegir, planear, escribir), `runtime.js`
  (dibujo, texto, boceto), `main.js` (estado, herramientas, barra, pestañas,
  móvil, restricciones) y `viewer.js` (vista, reglas, guías, cotas, tiradores,
  gestos). — pendiente
- **C4.** Estado explícito: en la interfaz (selección, herramienta, restricción
  elegida, con una sola función que lo pinta) y en el visor (los gestos como
  un estado, no banderas). — pendiente
- **C5.** Lógica pura fuera de la interfaz, con tests: colocación de cotas y
  marcas (hoy se calcula al pintar y los clics usan la del fotograma anterior),
  dónde escribir el estilo (hoy lo decide el inspector), el código de las
  herramientas de dibujo (hoy en `main.js`, con una conversión por expresión
  regular). — pendiente
- **C6.** Detalles: `edits.js` importa `runtime.js` por una tabla de 3 entradas;
  cachés colgadas del resultado (`run.__cands`…); `main.js` toca propiedades
  internas del visor y del inspector; radios de toque repartidos. — pendiente

## Orden previsto

1. Bloque A, un commit por error, con su test.
2. Lo de bajo riesgo que prepara el resto: C1, B2, B6, C2, C6.
3. Antes de la fase 2: B1 y B3.
4. El resto, poco a poco, intercalado con funciones nuevas.

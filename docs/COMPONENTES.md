# Inventario de elementos de interfaz de Trazo

Inventario de los elementos de la interfaz y propuesta de biblioteca de componentes, para unificarla, reducir
CSS y reutilizar más. Es una foto: las referencias `archivo:línea` se tomaron en el commit `6a9b828` y pueden
haberse movido; búscalas por el selector. Desde entonces `main.js` y `viewer.js` se partieron: la barra
está en `src/ui/toolbar.js`, las pestañas en `src/ui/doc-tabs.js`, la herramienta Restricción en
`src/ui/constraint-tool.js`, la barra de estado en `src/ui/status.js` y las cotas del visor en `src/viewer-dims.js`. Lo acordado sobre el aspecto está en `docs/DISENO.md` (§7); este
documento lo aplica elemento a elemento.

Fuentes leídas: `src/style.css` (2.731 líneas, árbol de trabajo actual), `index.html`, `src/main.js`,
`src/inspector.js`, `src/fields.js`, `src/style-pop.js`, `src/tree-view.js`, `src/viewer.js`,
`src/icons.js`, `src/stroke-options.js`. Las referencias son `archivo:línea`. Si no se indica archivo, es `src/style.css`.

Referencia de comparación (lenguaje acordado, `docs/DISENO.md:519-547`): botonera `.tb-group`; campos con
borde fino `--edge`, fondo `--field` y foco con borde `--accent`; sin sombras ni degradados (salvo, por decidir,
`--shadow` en lo que flota); botones neutros, sin acentos de color. DISENO.md todavía reserva el **amarillo para
lo seleccionado en listas y opciones** (`docs/DISENO.md:526`). Eso choca con las botoneras, que marcan lo
elegido con `--sel`. Hay que decidirlo (ver §16).

Paleta: 11 neutros y 8 acentos, en las variables de los temas de `src/style.css` (ver DISENO §7, «Una sola paleta,
pequeña»). Las referencias de línea de este inventario son anteriores a la paleta nueva; los nombres de variable sí
están al día.

Líneas entre zonas (paneles, cabeceras, barras, pestañas y separadores): `--zone-w` (1 px) en `--zone`, un gris
suave; en alto contraste, la tinta a 2 px. Lo que flota (menús, ventanitas, diálogos, barras del visor) lleva la misma
línea: un solo borde en toda la interfaz.

Nota previa: el comentario de cabecera de `style.css:5-8` sigue diciendo «teclas planas con un canto inferior» y
«amarillo = selección y lo encendido». Ya no describe el lenguaje acordado.

---

## 1. Botoneras (`.tb-group`)

| Dónde | Selector / generación | Tamaño (`--key-size`) |
|---|---|---|
| Barra de arriba | `#toolbar` ← `renderToolbar()` `main.js:1628-1654` (`.tb-group` > `button.icon-btn`, `.tb-split`) | `--btn` (32 px; 44 px en grande; 40 px táctil `style.css:1670`) |
| Barra de actividad | `#activity` ← `main.js:1609-1610` (dos `.tb-group`, en vertical `style.css:471-473`) | `--btn` |
| Cabecera del espacio de trabajo | `#doc-new-group`, `#work-mode` (`index.html:31,33-37`) | `calc(var(--wh-h) - 2px)` = 24 px (`style.css:2671-2673`); iconos a 16 px fijos (`2674-2677`) |
| Opciones de Detalles | `.tb-group.insp-seg` ← `inspector.js:541-543` (discontinua), `555-557` (extremos, esquinas, posición) | `26px` (`style.css:2172-2174`); svg 18×18 y 20×10 (`2178-2185`) |

CSS: `style.css:391-473` (bloque con borde `1px var(--edge)`, `--r-key`, fondo `--field`). Botones cuadrados en
`406-420`. Hover `--hover` (`426-431`). Pulsado, puesto o elegido `--sel` (`432-439`). Desactivado con
opacidad 0.4 en los hijos y `cursor: not-allowed` (`443-449`). Foco con contorno hacia dentro (`450-453`).
Tecla partida `.tb-split`/`.tb-more` en `421-425` y `454-469`.

**Cumple** el lenguaje. Desviaciones y restos:
- El borde es `1px` literal (`398`), no `var(--border-w)`. En alto contraste (`--border-w: 2px`) la botonera se queda en 1 px y el resto de bordes no.
- `.tb-sep` todavía se genera (`main.js:1640`) y se oculta (`style.css:402-404`). La regla móvil `1491-1493` es código muerto.
- `.tb-split` y `.tb-more` están definidos dos veces: en `421-469` y otra vez en `2239-2265` (base con `border-radius: 4px`, `margin-left: -1px` y `width: 14px` repetido en `468` y `2248`).
- Hay tres tamaños de botonera con números sueltos: `--btn`, `24px` (por `--wh-h: 26px`, `2554`) y `26px` (Detalles). Los iconos de dentro tampoco siguen una escala: `--ico-size`, 16 px y 18 px.
- Los botones de la barra llevan también `class="icon-btn"` (`main.js:1607,1643`). Hace falta `:is()` para ganar a `.icon-btn[aria-pressed]` (`style.css:405`).

## 2. Botones sueltos

Base global `button, select` (`style.css:262-270`): fondo `--panel`, borde `--edge` con **canto**
`border-bottom-width: calc(var(--border-w) + 1.5px)`, `--r`, `padding: 3px 10px`. Hover global `button:hover → --hover`
(`291-295`).

| Tipo | Selector (CSS) | Generado en | Propiedades | Encaje |
|---|---|---|---|---|
| Icono suelto | `.icon-btn` `353-381` | `index.html:41` (#kbd-toggle), `296` (cerrar diálogo) | `--btn`, transparente, `--r`; pulsado **amarillo + sombra interior** `370-381` | La regla de pulsado solo afecta a `#kbd-toggle`, que la sobrescribe (`1557`). **Código muerto.** |
| Icono pequeño de cabecera | `.icon-btn.small` `812-819` **y** `.pane-actions .icon-btn.small` `644-647` | `index.html:65,75,85,86,186,187,210,271` | 24 px (`--btn - 8px`) e icono `--ico-size - 4px` | Definido dos veces con tamaños distintos: 26 y 24 px. La primera regla no se aplica nunca (todos están en `.pane-actions`). |
| Botón de texto con canto | base `button` | `#draw-undo`, `#draw-cancel`, `#draw-finish` (`index.html:49-51`); botones de `#cons-bar` (`main.js:2806`); `.text-btn` (`index.html:229`); «Quitar restricción» (`inspector.js:279`); `select` (`index.html:243,256`) | canto grueso, `--r` 6 px, `3px 10px`; táctil `8px 12px` (`1672-1675`) | **Se desvía**: tiene el canto descartado. |
| Principal (coral) | `#draw-bar button.primary, #style-pop .sp-insert` `1448-1454` | `index.html:51`, `style-pop.js:116` | `--logo`, `--primary-edge`, **color literal `#2b1d16`**, 600 | **Se desvía**: color de acento y literal. Hay que decidir si se conserva un «principal». |
| Desactivado (texto) | `#draw-bar button:disabled` `1455-1458` (0.45), `.text-btn:disabled` `1684-1687` (0.5) | | opacidades distintas, `cursor: default` | La botonera usa 0.4 y `not-allowed`. |
| Acción en la barra de estado | `.hint-act` `2718-2730` | `main.js:1066-1073` | `0 6px`, borde `currentColor`, radio **4px literal** | Se desvía (radio, borde `currentColor`). Candidato a botón secundario pequeño. |
| Enlace | `.insp-link` `1918-1929`; `.insp-sec-link` `1989-2005`; `.insp-jump` `1812-1818`; `.log a` `777-781` | `inspector.js:39,219,294`; `main.js:1101` | color `--accent`, subrayado al pasar el ratón; `.log a` en `--muted` y siempre subrayado | `.insp-link` e `.insp-sec-link` repiten 8 propiedades. |
| Cerrar pequeño | `.dt-close` `2642-2669` (20 px, icono 13 px); `#style-pop .sp-close` `2352-2363` (padding 2 px); `.insp-lock` `1861-1875` (icono 14 px) | `main.js:1933`; `style-pop.js:117`; `inspector.js:692` | transparentes, radio 4 px y opacidades propias | Tres botones fantasma de icono distintos. |
| Etiqueta pulsable | `.insp-scope` `2132-2169` (+ `2524-2528`) | `inspector.js:581-591` | 22 px, `0 7px`, `--r-chip`, 0.86em, hover con borde `--accent` | Ver chips (§8). |
| Plegar | `.insp-sec-t` `1953-1987`, `.insp-fold-t` `1833-1858` | `inspector.js:162`, `fields.js:177` | ver §5 | |
| Opción de la ventanita | `#style-pop .sp-opt` `2433-2462` | `style-pop.js:106,128` | `3px 6px`, borde, radio 4 px, **11 px**, elegido **amarillo con borde de tinta** | **Se desvía.** Debería ser `.tb-group` (§7). |
| Flotante (FAB) | `#kbd-toggle` `1543-1561` (móvil) | `index.html:41` | 44×44 redondo, **sombra suave `0 2px 8px rgb(0 0 0/.25)`**, pulsado amarillo | **Se desvía**: sombra suave y amarillo. |
| Pestaña móvil | `#mobile-tabs button` `1602-1629` | `index.html:281-283` | ver §3 | |
| Elementos de menú | `.pop-menu button`, `#insert-menu button`, `.vm-item` | ver §10 | | |

**Fuga de hover**: `button:hover` (especificidad 0,1,1) gana a `background: none` de las clases simples (0,1,0).
Por eso `.insp-link`, `.insp-sec-link`, `.insp-sec-t`, `.insp-fold-t`, `.insp-scope`, `.insp-lock`, `.sp-close`, `.tb-more`
y `.hint-act` reciben fondo `--hover` al pasar el ratón, aunque no lo declaren. En unos casos se quiere y en otros no
(un enlace con fondo). Un componente base tiene que fijar el hover explícitamente.

## 3. Pestañas

| Tipo | CSS | Generado | Propiedades | Encaje |
|---|---|---|---|---|
| Dibujos | `#doc-tabs` `2557-2577`, `.doc-tab` `2578-2669`, `.dt-input` `2632-2641` | `renderTabs()` `main.js:1920-1937` | borde `1px var(--edge)` (literal), radio `--r-key` arriba, fondo `--panel-2`, 0.95em; abierta con borde `--zone-w var(--zone)`, fondo `--panel`, 600; hueco de 2 px; la línea de abajo se pinta con **`linear-gradient`** (`2570`) | Cumple lo acordado. El degradado es un truco técnico (no se ve como degradado). Usa `--wh-h: 26px` literal. |
| Móvil | `#mobile-tabs` `1462-1464`, `1595-1629` | `index.html:280-284` | sin borde; elegida **amarillo + sombra interior de 3 px de tinta** `1615-1619`; 0.85em; punto de aviso de 8 px `1620-1629` | **Se desvía**: amarillo y sombra interior. No se parece a las pestañas de dibujos. |
| Leyenda de Ajustes | `.seg` (es un segmentado, §7) | | | |

## 4. Cabeceras de panel

- `.pane-head` `593-604`: alto `--head-h` (`--btn + 2px`, `534`), padding `0 4px 0 10px`, línea `--zone-w var(--zone)`,
  fondo `--panel-2`. Se usa en `index.html:29,61,71,81,182,207,267`. `#work-head` la redefine en tres bloques
  separados (`2532-2536`, `2552-2556`, `2671-2673`).
- `.pane-title` `606-621`: 0.8em, 600, `letter-spacing: .16em`, mayúsculas. El marcador `::before` es un cuadrado de
  9×9 px con borde `--mid-w`, radio 2 px y color `--mark` (`#tree-pane → --mark`, `#details → --accent`, `622-627`).
  Quick-help, referencia, ajustes y consola no tienen `--mark` y salen en `--panel`.
- `.pane-info` `628-638` (en `#work-head` a **12px** literal, `2537-2545`), `.pane-actions` `639-647`.
- `.pane-tools` `981-998` (franja del buscador), `.pane-body` `999-1029`, `.pane-note` `1006-1009`.
- `.help-head` `1330-1339` (cabecera del diálogo de exportar: h2 a 1.3em). El nombre engaña: ya no es de la ayuda.
- `#style-pop .sp-head` `2343-2351`: cabecera propia de la ventanita (icono, `b`, cerrar).
- Ventana aparte de la ayuda: `body.help-window .help-window-title` `970-975` (`--font + 4px`).

Encaje: `.pane-head` es la referencia. La ventanita y el diálogo tienen cabeceras propias que podrían compartir un
componente `.head` (título + acciones).

## 5. Secciones y plegables

| Tipo | CSS | Generado | Título | Flecha |
|---|---|---|---|---|
| Bloque de Detalles | `.insp-sec*` `1943-2008` | `inspector.js:156-171` | 0.82em, 600, `.06em`, mayúsculas, `--muted`, alto **28px**, línea `--line` | icono `caret` de 12 px girado -90° |
| Subsección (Vértices) | `.insp-fold*` `1826-1858` | `fields.js:173-186` | negrita, alto **26px** | chevron CSS (bordes de 6 px, 1.5 px) |
| Carpeta del árbol | `.tr-chev` `878-902` | `tree-view.js:89` | — | **el mismo chevron CSS repetido** (`884-899` ≈ `1845-1855`) |
| Sección de la ayuda o la referencia | `.help-sec h3, .ref-group h3` `1032-1040` | `index.html:90-178`; `main.js:2398` | **los mismos valores que `.insp-sec-t`** (0.82em/600/.06em) | sin plegar |
| Parte de la referencia | `.ref-part > h2` `1055-1060` | `main.js:2399` | 1.1em con línea inferior | — |
| Grupo de Ajustes | `.settings fieldset/legend` `1348-1358` | `index.html:215-262` | leyenda en **`--accent`**, 600, sin mayúsculas; caja con borde `--edge`, **radio 8px** | — |
| Grupo de la barra (en Ajustes) | `.tb-config*` `1144-1186` | `main.js:2259-2274` | negrita con casilla | — |
| Rótulo de menú | `.pop-menu .menu-label` `2688-2695` | `main.js:2140` | **11px**, 600, `.04em`, mayúsculas | — |
| Bloque de la ventanita | `#style-pop .sp-block`, `.sp-body` (fieldset) `2369-2380` | `style-pop.js:103,117` | — | — |

Hay tres maneras de dibujar la flecha de plegar (dos iguales en CSS y una con icono) y cinco tipografías de
título de sección. La leyenda de Ajustes en azul y la caja con borde no siguen el estilo de Detalles.

## 6. Filas etiqueta–valor

| Fila | CSS | Generado | Disposición |
|---|---|---|---|
| `.insp-row` (+ `.insp-full`, `.insp-ro`, `.insp-locked`, `.insp-help`, `.insp-id`, `.insp-bad`, `.insp-danger`, `.insp-pair`) | `1720-1810` | `fields.js:55-71,162-170`; `inspector.js` | rejilla 40 % / resto, alto mínimo `--row-h` 24 px (32 px en grande, `1708-1719`), letra `--font - 1px` |
| `.insp-srow` | `style.css` (`.insp-srow`, `.insp-sl`) | `inspector.js` (`_style`, `_typeRow`, `_colorRow`) | flex; etiqueta `.insp-sl` de **13ch** con dos puntos, alto mínimo **26px**. Construcción, Relleno, Trazo, Grosor, Discontinua, Patrón, Extremos, Esquinas y Posición, una por fila |
| `#style-pop .sp-row` | `2381-2394` | `style-pop.js:102-128` | flex, etiqueta **76px** fija, a **12px** literal |
| `.settings .row` | `1359-1364` | `index.html:222,223,233,241,254` | flex, gap 8 px |
| `.tb-config-item` | `1162-1183` | `main.js:2268` | casilla + icono de 16 px + texto |
| `.help-list dt/dd` | `1043-1052` | `index.html` | definición |
| `.insp-origin` | `1930-1940` | `inspector.js:454` | texto en línea con flechas |

Hay cuatro anchos de etiqueta distintos (40 %, 56 px, 76 px, natural) y tres altos de fila (24, 26, natural). Las
filas de Estilo (`.insp-srow`) y las de Geometría (`.insp-row`) están en el mismo panel y no se alinean.

## 7. Segmentados, radios y opciones

| Control | CSS | Generado | Elegido | Encaje |
|---|---|---|---|---|
| `.insp-seg` (Detalles) | `.tb-group` + `2175-2185` | `inspector.js:541-557` | `--sel` | ✔ |
| `#work-mode` | `.tb-group` | `index.html:33-37` | `--sel` (aria-checked) | ✔ |
| `#style-pop .sp-seg` / `.sp-presets` / `.sp-opt` | `2426-2472` | `style-pop.js:105-107,126-130` | **amarillo + borde de tinta**; botones con icono y texto de 11 px | ✘ Repite las mismas opciones de Detalles (mismos datos de `stroke-options.js`) con otro marcado y otro CSS. |
| `.seg` (Tema, en Ajustes) | `1378-1397` | `index.html:217-221` | **amarillo + borde de tinta**; etiquetas con radio nativo, radio 6 px | ✘ Debería ser `.tb-group` con botones de texto (necesita una variante de ancho automático). |
| Menú de variantes (radio) | `.vm-item[aria-checked]` `2296-2298` | `main.js:1685-1690` | amarillo | Elemento de menú (§10). |

## 8. Chips, etiquetas y teclas

| Elemento | CSS | Propiedades |
|---|---|---|
| `.tr-tag` | `926-933` | `0 5px`, borde `1px --edge` (literal), `--r-chip`, `--muted`, `--font - 2px` |
| `.tr-count` | `934-944` | **idéntico a `.tr-tag`**, más números tabulares |
| `.tr-line` | `945-952` | texto apagado con «L» delante |
| `.insp-scope` | `2132-2169`, `2524-2528` | botón chip de 22 px y 0.86em; variantes `.two`, `[data-mode=origin]` (azul), `[aria-expanded]` (aviso) |
| `kbd` del tooltip | `494-503` | radio 4 px, borde `currentColor`, opacidad 0.75 |
| `kbd` de la ayuda | `.pane-body kbd` `1018-1029` | **tecla con canto** (`border-bottom-width: 2px`), fondo `--panel-2` |
| `.vm-key` | `2309-2317` | **tecla con canto** (2 px), 0.85em |
| Marca del título | `.pane-title::before` | cuadrado de 9 px |
| Punto de aviso | `#mobile-tabs [data-dot]::after` | círculo de 8 px |

Hay tres estilos de `kbd` y dos chips repetidos (`.tr-tag`/`.tr-count`). El canto de `kbd` puede tener sentido
(representa una tecla), pero hay que decidirlo y unificarlo.

## 9. Avisos y textos secundarios

| Elemento | CSS | Generado | Propiedades |
|---|---|---|---|
| `.insp-note` (`data-kind=info/warn`, `data-msg`) | `1889-1917` | `inspector.js:196-209` | borde izquierdo de 3 px, radio `0 4px 4px 0`, fondo `--panel-2`, `7px 9px`, icono de 16 px |
| `.insp-why-p` | `2211-2219` | `inspector.js:709-712` | **casi igual a `.insp-note`** (`6px 8px`, `--muted`) |
| `.pane-note`, `.ref-note`, `.note`, `.help-tip`, `.ref-handles` | `1006`, `1061`, `1340-1343,1398-1401`, `1093` | index/main | todos en `--muted`, con márgenes y tamaños distintos (0.92em en dos de ellos) |
| `#status` (`.error`, `.running`) | `1250-1261` | `main.js:1087-1095` | barra de estado |
| `#hint` (`.hint-text`, `.hint-act`) | `1262-1278` | `main.js:1052-1076` | en `--warn` |
| `.log` (`.error/.warn/.muted`) | `767-790` | `main.js:1101-1121` | rejilla de 40 px + texto, línea `1px` literal |
| `#console-info.has-error/.has-warn` | `1469-1474` | `main.js:1119` | está dentro del apartado «móvil» pero fuera del `@media`: mal situado |
| `#preview-bar .pv-*` | `678-705` | `main.js:1381-1392` (`pv-${k}`) | franja flotante, `--font - 1px` |
| `.tr-empty`, `.tr-more` | `953-958` | `tree-view.js` | |

## 10. Menús emergentes

| Menú | Contenedor | Elemento | Padding / radio | Elegido |
|---|---|---|---|---|
| `#new-menu`, `#tab-menu` (`.pop-menu`) | `1104-1117` (padding 6 px, mín. 18em; `#tab-menu` 12em `2700-2715`) | `.pop-menu button` `1118-1140` (columna: `b` + `span` 0.9em) | `7px 10px`, **6px** | — |
| `#insert-menu` | `1190-1203` (rejilla de 2 columnas, 25em) | `#insert-menu button` `1204-1237` | `7px 10px`, **6px**, icono de **20px**, `b` 500, `span` 0.85em | — |
| `#variant-menu` | `2266-2277` (padding **4px**, mín. **240px**) | `.vm-item` `2278-2317` | `6px 10px`, **4px**, icono de **24px**, `small` 0.85em | **amarillo** |
| Separador y rótulo | `.menu-sep` `2696-2699`, `.menu-label` `2688-2695` | solo dentro de `.pop-menu` | | |

Son tres implementaciones del mismo elemento de menú (columna o fila, icono, título y descripción, hover
`--hover`, foco sin contorno con fondo). Cambian el padding, el radio, el tamaño de icono y el de la descripción
(0.9, 0.85 y 0.85em). Los z-index también varían: 20 y 60. Coincide el marco de lo que flota (`507-518`).

## 11. Lo que flota: ventanitas, diálogos, barras del visor, tooltip

- Marco común `507-518`: borde `--strong-w var(--ink)` (hoy, la línea de las zonas: `--zone-w var(--zone)`), **radio 8px literal** (no hay variable; `--r` vale 6 px),
  `box-shadow: var(--shadow)` (sombra dura de 4 px). Lo usan `.pop-menu`, `#insert-menu`, `#variant-menu`, `#style-pop`,
  `dialog`, `#preview-bar`, `#draw-bar` y `#cons-bar`.
- `#style-pop` `2329-2522`: 340 px, `8px 10px 10px`. Usa tamaños en **px fijos (11/12)** en `.sp-where`, `.sp-l`,
  `.sp-check`, `.sp-opt`, `.sp-help`, `code` y `.sp-code`, que no crecen con «Texto grande». Campos propios
  (`.sp-num`, `.sp-text`, `.sp-color`). Vista previa `.sp-preview` (radio 4 px, fondo `--bg`). Hay una regla vacía
  `#style-pop .sp-text {}` (`2421-2422`) y otra redundante, `.sp-row.sp-top` (`2387-2389`).
- `dialog` `1321-1329` + `#export-dialog` (`index.html:293-300`, con un **estilo en línea** de cuadros `#ddd/#fff`).
  Fondo de detrás con un **literal** `rgb(59 48 42 / .45)`.
- `#draw-bar`, `#cons-bar` `1407-1458` (+ móvil `1660-1664`, táctil `1672-1675`): barra centrada abajo, gap 6 px,
  botones de texto con canto (§2).
- `#preview-bar` `678-705`: franja arriba.
- `#tip` `476-503`: fondo `--ink`, texto `--panel`, radio `--r-chip`, **con `--shadow`** (sin el marco común),
  z-index 1000.
- `.guide-input` / `.dim-input` `1688-1702` (`viewer.js:1217-1222`): campo flotante en el visor de 90 px con borde
  **2px** del color de la guía o de la cota. `.guide-input` sin `.dim-input` no se usa en ningún sitio.

## 12. Campos

La base `275-290` es la acordada: borde `--edge`, fondo `--field`, radio `--r-chip`, foco con borde `--accent`.
Re-declaran lo mismo:

| Campo | CSS | Alto | Radio | Padding | Diferencia |
|---|---|---|---|---|---|
| `.insp-numf` (arrastrable) | `1749-1782` | `--row-h` (24) | base | `0 6px` | hover con `color-mix` y fondo `--panel`; desactivado sin borde | ✔ especial (arrastre) |
| `.insp-num`, `.insp-dash` | `2110-2130` | **24px** | 4px | `0 6px` | repite borde y fondo; `.insp-dash:invalid` en `--warn` |
| `#style-pop .sp-num/.sp-text` | `2409-2425` | **26px** | 4px | `0 6px` | repite; `:invalid` en **`--error`** (Detalles usa `--warn`) |
| `.settings input[type=number]` | `1365-1371` | — | 4px | `3px 6px` | repite la base |
| `.pane-tools input[type=search]` | `985-998` | — | **6px** | `6px 10px` | repite; el **foco es contorno 2 px** (`offset -1px`), no borde |
| `.dt-input` (renombrar) | `2632-2641` | — | 4px | `2px 4px` | borde siempre `--accent` |
| `.guide-input` | `1691-1702` | — | 4px | `3px 6px` | borde 2 px de color |
| Color | `.insp-color input` `2077-2109` (26×22) / `#style-pop .sp-color` `2395-2402` (44×26) | | 4px / 4px | | dos estilos |
| Casillas | base `287-290`; `.settings input[checkbox/radio]` `1372-1377` (1.1em); `.insp-on` `2062-2069` (16 px); `.insp-crow input` `1808-1810`; `.sp-check` `2403-2408` | | | | `accent-color` repetido tres veces |
| `select` | base `262-270` | | `--r` | `3px 10px` | **con canto de botón** (se trata como botón, no como campo) |

Hay cuatro altos de campo (24, 26, natural y `--row-h`) y dos colores de no válido.

## 13. Árbol de la escena

`.tr-row` `855-876` (alto `calc(var(--font) * 1.85)`, sangría `6px + d*14px`). Seleccionada: **amarillo + sombra
interior de 3 px de tinta** (`869-873`). Foco: sombra interior de 1.5 px `--accent` (`874-876`). Grupo, mal y
restricción en `911-913` y `2222-2228`. `.tr-ico` (icono `--ico-size - 5px`), `.tr-label`, `.tr-detail`, chips (§8).
Generado en `tree-view.js:84-99`.

## 14. Separadores y líneas

| Elemento | CSS | Grosor |
|---|---|---|
| `.splitter` (`.v`, `.h`) | `722-745`; `#sidebar > .splitter.h` `842-844`; generado en `main.js:1237-1239` | `--zone-w` con fondo `--zone`, hover `--accent` |
| Entre zonas | `header` `324`, `#activity` `714`, `footer` `1245`, móvil `1541`, `1598` | `--strong-w` |
| Bajo las cabeceras | `.pane-head` `600`, `.doc-tab.cur` `2615`, marcador `618` | `--mid-w` |
| Dentro de los paneles | `.insp-sep` (hr) `1819-1824`, `.menu-sep` `2696`, `.insp-sec-h` `1951`, `.ref-fn` `1067`, `.ref-part > h2` `1058`, `.pane-tools` `983`, `.log` `771` (**1px literal**), `#console-pane` móvil `1588` | `--border-w` |
| `.tb-sep` | `402`, `1491` | oculto (muerto) |

Grosores sueltos: 1px (×5 literales), 1.5px (chevrons y foco del árbol), 2px (`.guide-input`, canto de `kbd`) y 3px
(nota, selección del árbol, pestaña móvil).

## 15. Iconos y tipografía

- `.ico` `308-314` (`--ico-size` 18 px; 28 px en grande). Bicolor: `.ico .k/.a/.af` (`2233-2237`, `2320-2326`). Se
  generan con `icon()` (`icons.js:129-133`).
- **Tamaños de icono fijos** que no escalan con «Texto grande»: 10 (`.tb-more`), 12 (`.insp-sec-t`, `.insp-scope`),
  13 (`.dt-close`), 14 (`.insp-lock`, `.dt-ico`), 16 (`.tb-config-item`, `.insp-note`, `#tab-menu`,
  `#work-head .tb-group`), 18 (`.insp-opt`, `.sp-opt`), 20 (`#insert-menu`), 24 (`.vm-item`). Además
  `--ico-size - 4px` y `- 5px`. En total, **10 tamaños**.
- Tipografía: una sola familia (`--mono`). Pesos 400, 500 (solo `#insert-menu b`, `1227`) y 600 (17 veces).
  `letter-spacing`: .18em (marca), .16em (`.pane-title`), .06em (secciones), .04em (`.menu-label`). Interlineados:
  1.45 (×4), 1.5, 1.35, 1.2, 1, 0.

---

## 16. Valores dispersos (recuento)

| Propiedad | Valores distintos | Detalle (líneas) |
|---|---|---|
| **font-size** | **19** (sin contar `16px !important` de Monaco) | 0.8em `607`; 0.82em `1036,1965,2205`; 0.85em `1231,1613,1633,2307,2316`; 0.86em `2144`; 0.88em `2000`; 0.9em `1134,2095` (+`495`); 0.92em `1095,1400,2020,2057`; 0.95em `1013,2591`; 1em `1076`; 1.1em `1059,2526`; 1.3em `1338`; **11px** `2443,2479,2484,2511,2691`; **12px** `2367,2393,2407,2541`; `--font` `487`; `--font - 1px` `690,764,921,1714`; `--font - 2px` `932,937`; `--font + 4px` `971` |
| **border-radius** | **11** | `--r` (6) `267,361`; `--r-key` (6) `399`; `--r-chip` (4) `279,484,930,943,2140`; **4px literal ×18** (`497,1024,1369,1698,2016,2083,2115,2252,2284,2314,2357,2400,2416,2439,2491,2637,2650,2722`); **6px literal ×5** (`991,1089,1125,1212,1390`); **8px** `516,1350`; 2px `619,1296,2092`; 3px `1304,1310`; 50% `1552,1627`; `0 4px 4px 0` `1895,2215`; pestaña `2588`. `--r` y `--r-key` valen lo mismo. |
| Alto de control | 24 / 26 / 28 / 22 / 20 px y `--row-h`, `--btn`, `--btn-6`, `--btn-8`, `--head-h` | 22: `2080,2137`; 24: `2112`, `--row-h`; 26: `1837,2047,2397,2413`, `--wh-h`, `--key-size` de Detalles; 28: `1950` |
| padding | **47 combinaciones** | p. ej. `0 6px` ×5, `0 4px` ×4, `0 5px` ×4, `4px 10px` ×3, `6px 10px` ×3, `7px 10px` ×2, `3px 6px` ×3, `3px 8px`, `7px 9px`, `6px 8px`, `8px 12px 10px`… |
| gap | 12 | dominan 6 px (×20), 8 px (×9), 4 px (×7) y 2 px (×7) |
| Colores literales fuera de los temas | 4 en CSS + 1 en HTML | `#2b1d16` `1452`; `rgb(0 0 0/.18)` `373`; `rgb(59 48 42/.45)` `1328`; `rgb(0 0 0/.25)` `1554`; `#ddd/#fff` `index.html:299` |
| Sombras | 6 usos | `--shadow` `489,517` (acordado por decidir); interior amarilla `373` (muerta); `inset 3px 0 0 --ink` `872`; `inset 0 0 0 1.5px --accent` `875`; FAB `1554`; `inset 0 3px 0 --ink` `1618` |
| Canto grueso | 3 | base `button,select` `266`; `kbd` `1023`; `.vm-key` `2313` |
| Amarillo `--mark` como «elegido» | 7 | `.icon-btn[aria-pressed]` `371`, `.tr-row.sel` `870`, `.seg` `1394`, `#kbd-toggle` `1558`, `#mobile-tabs` `1617`, `.vm-item` `2297`, `.sp-opt` `2460` (además del marcador `623` y Monaco `1283,1286`, que tienen otro sentido) |
| Opacidad de desactivado o apagado | 9 | 0.35, 0.4, 0.45 (×2), 0.5 (×4), 0.55, 0.6, 0.7, 0.75 |
| z-index | 6 | 1, 5, 6, 20, 60, 1000, todos literales |
| Tamaños de icono | 10 | §15 |

### Reglas duplicadas o casi duplicadas

Hechos ya (limpieza de código muerto): 8, 9, 11, 12, 13 y 14, además del pulsado amarillo de `.icon-btn`. Los demás
se resuelven al llevar cada elemento a su componente.

Botones con texto: hecho. La regla base de `button` ya no da aspecto (ni el canto ni el gris al pasar el ratón, que
se colaba en `.insp-lock`, `.insp-fold-t` y `.insp-link`). `.btn`, `.btn-sm` y `.btn-danger` sirven para la barra
del trazo, la de restricciones, «Quitar restricción», «Restablecer la barra», «Escribir en el código» y la acción de
la barra de estado (`.hint-act`). `select` tiene el aspecto de un campo.

Campos: hecho. En vez de una clase `.field`, el componente es la regla base de `input` y `select` (un input siempre
es un campo), envuelta en `:where()` para que no pese y cualquier componente la cambie, y sin tocar los del editor.
Pone borde, fondo, radio, relleno y el alto común `--ctl-h` (24 px; 32 px en tamaño grande, que es también el alto de
las filas de Detalles). El foco es siempre el borde azul (la búsqueda usaba un contorno), un valor no válido siempre
`--error` (el patrón de Detalles usaba `--warn`) y `input[type=color]` es una sola muestra de 32 × 24 (había dos
tamaños). `.insp-num`, `.insp-dash`, `.sp-num`, `.sp-text`, `.sp-color`, la búsqueda, el número de Ajustes, el campo
de la guía y el de renombrar ya solo ponen su ancho o su color.

Menús: hecho. `.pop-menu button`, `#insert-menu button` y `.vm-item` pasan a `.menu` (`.menu-grid` para Insertar) y
`.menu-item`, con un solo marcado: `[icono] <b>título</b> [<span>descripción</span>] [<kbd>tecla</kbd>]`. Un solo
relleno, radio, tamaño de icono (20 px) y peso del título; `.menu-label` y `.menu-sep` ya no dependen de
`.pop-menu`, y la etiqueta deja los 11 px fijos por `0.8em`.

Ventanita de estilo: hecho. Las filas de Estilo pasan a nombres que no son de Detalles (`.prop-list`, `.prop-row`,
`.prop-l`, `.prop-num`, `.prop-text`, `.prop-on`, `.prop-color`, `.prop-hex`, `.prop-idle`) y la ventanita las usa
igual. Las botoneras de opciones (`.tb-group.opts`) las generan `dashOptions` y `choiceOptions` de
`src/stroke-options.js` para los dos sitios. Fuera `.sp-row`, `.sp-l`, `.sp-check`, `.sp-seg`, `.sp-presets`,
`.sp-opt`, `.sp-sample`, `.sp-color`… y los tamaños de letra fijos de 11 y 12 px. La casilla «Sin relleno» pasa a ser
la de poner o quitar el color, como en Detalles.

Chips y avisos: hecho. `.chip` (`.tr-tag`, `.tr-count`) y `.chip-btn` (`.insp-scope`); `.callout` con `data-kind`
(`.insp-note`, `.insp-why-p`), en vez de `.note[data-kind]`, porque `.note` ya era la nota gris; y `.note` para
`.pane-note`, `.ref-note`, `.ref-handles`, `.help-tip` y las notas de Ajustes. Cada sitio conserva su clase solo
para el margen o la colocación.

Escala de letra e iconos: hecho. De 19 tamaños de letra quedan tres (`--fs-sm` = 0,85 × `--font`, `--fs-md`,
`--fs-lg` = 1,25 ×), más el de 16 px que necesita el campo oculto del editor en iOS. Detalles, la consola y el árbol,
que iban 1 px por debajo, pasan al normal. De 10 tamaños de icono quedan tres (`--ico-size`, `--ico-sm` = −4 px,
`--ico-xs` = −8 px). Todo sale de `--font` e `--ico-size`, que cambian con «Texto e iconos grandes»; antes los
12 px de la cabecera y los iconos fijos no crecían.

Botones de solo icono: hecho. En vez de `.btn-ghost.btn-icon`, el componente es `.icon-btn` (ya lo usaban las
cabeceras): sin borde visible, transparente, `--r-chip`, y encima el gris `--hover`; `.small` para cabeceras,
pestañas y ventanitas, con icono `--ico-sm`. El cierre de la pestaña (`.dt-close`), el de la ventanita de estilo
(`.sp-close`) y el candado de Detalles (`.insp-lock`) pasan a usarlo y solo ponen su tamaño o su color; fuera sus
reglas de fondo y de hover propias. Un solo tamaño de `.icon-btn.small` (se quita la regla de `.pane-actions`).

Enlaces: hecho. `.link` (azul, subrayado al pasar el ratón, gris si no lleva a ningún sitio) para `.insp-sec-link`,
`.insp-jump`, los saltos de «Más información» (antes `.insp-link`) y los números de línea de la consola, que iban en
gris y siempre subrayados. Los `<a>` de la ayuda toman el mismo estilo en vez del del navegador.

Títulos de sección y flechas: hecho. `.sec-title` para `.insp-sec-t`, los `h3` de la ayuda y la referencia,
`.menu-label` (tenía otro espaciado de letra) y las leyendas de Ajustes (eran azules). `.chev` es la flecha de Escena,
ahora también en los bloques de Detalles (que usaban el icono `caret`) y en Vértices; gira según el `aria-expanded`
de su botón o fila, así que ya no hace falta la clase `.open`. Cada sitio conserva su clase para el margen.

Separadores: hecho. `hr.sep` (una línea `--line` a todo el ancho, 4 px arriba y abajo) en vez de `.insp-sep` y
`.menu-sep`, que era un `div` con otro margen.

Ajustes: hecho. Las filas son `.prop-row` con `.prop-l` (Tema, Margen, Celda, Escala; el nombre largo va en el
`title`), con `--label-w: 8ch` en vez de los 13 de Detalles, y las casillas una `.prop-row` con la casilla delante.
Cada `fieldset` pierde la caja redondeada y es como un bloque de Detalles: el título subrayado y las filas debajo.
Tema deja `.seg` (etiquetas con radio, cada una con su borde) por `.tb-group.opts.text`: tres botones de texto con
`role="radio"` y `aria-checked`, como las opciones de Detalles. Fuera `.settings .row`, `.seg` y el tamaño de
casilla de 1,1 em (ahora 16 px, como en Detalles).

Pestañas del móvil y botón del teclado: hecho. `.tab` reúne lo común de `.doc-tab` (borde tenue, fondo, color, la
elegida con el borde de tinta y el color del panel, el foco) y las pestañas del móvil la usan del revés: cuelgan de
la línea de arriba y la elegida la tapa, en vez de un fondo gris de botón pulsado. `#kbd-toggle` deja el círculo por
el marco de lo que flota (la línea de las zonas, radio de 8 px), como los menús y las barras del visor.

1. `.tr-tag` ≈ `.tr-count` (`926-944`).
2. `.insp-note` ≈ `.insp-why-p` (`1889-1898` / `2211-2219`).
3. `.help-sec h3, .ref-group h3` = tipografía de `.insp-sec-t` (`1032-1040` / `1963-1968`).
4. `.pop-menu button` ≈ `#insert-menu button` ≈ `.vm-item` (`1118-1140` / `1204-1237` / `2278-2303`).
5. Campos: `.insp-num/.insp-dash`, `.sp-num/.sp-text`, `.settings input[number]`, `.pane-tools input[search]`, `.dt-input`, `.guide-input`, `.insp-color input`, `.sp-color` repiten borde, fondo y radio de la base (`275-290`).
6. `.insp-link` ≈ `.insp-sec-link` (`1918-1929` / `1989-2005`).
7. Chevron CSS `.tr-chev::before` = `.insp-fold-t i` (`884-899` / `1845-1855`).
8. `.icon-btn.small` con dos tamaños (`644-647` / `812-815`).
9. `.tb-split` y `.tb-more` dos veces (`421-469` / `2239-2265`).
10. Opciones de trazo: `inspector.js:541-559` y `style-pop.js:105-130` generan las mismas opciones con distinto marcado y CSS.
11. `accent-color: var(--text)` tres veces (`289`, `1376`, `2067`).
12. `#work-head` en tres bloques (`2532`, `2552`, `2671`). `.insp-scope` partido (`2132` y `2524`).
13. Código muerto o vacío: `.icon-btn[aria-pressed]` (`370-381`), `.tb-sep` (`402-404`, `1491-1493`), `.icon-btn.small` de `812-815`, `#style-pop .sp-text {}` (`2421`), `.sp-row.sp-top` (`2387`), `.guide-input` sin `.dim-input`.
14. Apartados mal rotulados: «consola» aparece dos veces (`760`, `846`; el segundo contiene el árbol); `.text-btn` está bajo «reglas y líneas guía» (`1680`); `#console-info` bajo «móvil» (`1469`).

---

## 17. Propuesta de biblioteca

Principios: un componente = una clase base con sus estados y modificadores. Las medidas salen de variables
(escala corta). El estado «elegido» es siempre el mismo dentro de un mismo tipo de control.

### 17.1 Variables (escala) que habría que añadir o consolidar

- **Letra**: `--fs-sm: calc(var(--font) - 2px)` (chips, descripciones, rótulos), `--fs-md: calc(var(--font) - 1px)`
  (paneles), `--font` y `--fs-lg: calc(var(--font) + 2px)` (títulos de diálogo). Sustituyen a los 19 valores; nada de
  px fijos.
- **Radio**: `--r` (6, bloques, menús y lo que flota interior), `--r-chip` (4, campos, chips y elementos de menú) y
  `--r-float` (8, marco de lo que flota). Desaparece `--r-key` (igual a `--r`) y los 23 literales.
- **Alto de control**: `--ctl-h` (campos y botones pequeños del panel: 24 px; 32 px en grande) y `--btn` (barra).
  `--row-h` y `--key-size` de Detalles pasan a valer `--ctl-h`.
- **Icono**: `--ico-size` (18) y `--ico-sm: calc(var(--ico-size) - 4px)` (14). Si hace falta, `--ico-xs` (12) para chips
  y flechas.
- **Línea**: `--border-w` en todos los `1px` literales (también en `.tb-group` y `.doc-tab`).
- **Desactivado**: `--dim: 0.45` y un único `cursor: not-allowed`.
- **z-index**: `--z-float: 20`, `--z-pop: 60`, `--z-tip: 1000`.

### 17.2 Componentes base

| Componente | Clase propuesta | Modificadores | Estados | Variables |
|---|---|---|---|---|
| Botonera | `.tb-group` (ya existe) | `--key-size`; `.tb-group.text` (botones de ancho automático con texto, para Tema y para `#draw-bar`/`#cons-bar`); vertical | hover `--hover`; pulsado/puesto/elegido `--sel`; desactivado `--dim`; foco hacia dentro | `--field*`, `--border-w`, `--r` |
| Botón | `.btn` (sustituye a la base global `button` con canto) | `.btn-ghost` (sin borde: `.icon-btn`, `.dt-close`, `.sp-close`, `.insp-lock`), `.btn-sm` (alto `--ctl-h`: `.hint-act`, «Quitar restricción», `.text-btn`), `.btn-icon` (cuadrado), `.btn-danger` (texto `--error`) y, si se decide, `.btn-primary` | hover `--hover` explícito; activo `--sel`; desactivado `--dim`; foco común | `--edge`, `--panel`, `--r-chip` / `--r` |
| Enlace | `.link` | `.link-muted` (consola) | hover subrayado; nunca con fondo | `--accent` |
| Campo | `.field` (o la base `input` actual, sin re-declaraciones) | `.field-num` (arrastrable, `.insp-numf`), `.field-sm` (alto `--ctl-h`), `.field-color`, `.field-search` | foco con borde `--accent` (también en el buscador); `:invalid` siempre `--warn`; desactivado | `--field`, `--edge`, `--r-chip` |
| Fila | `.row` (rejilla etiqueta–valor, la de `.insp-row`) | `.row-full`, `.row-ro`, `.row-locked`, `.row-check`; ancho de etiqueta con `--label-w` (Estilo, ventanita y Ajustes usan la misma) | — | `--ctl-h`, `--label-w` |
| Sección | `.sec` + `.sec-title` (tipografía de `.insp-sec-t`) | `.sec-fold` (plegable, con `.chev`), `.sec-sub` (Vértices) | abierta/cerrada | `--fs-sm`, `--muted`, `--line` |
| Flecha de plegar | `.chev` (una sola implementación) | `.open` | — | — |
| Cabecera | `.pane-head` (ya existe) + `.pane-title` | `.head-float` (ventanita y diálogo, sin marcador) | — | `--head-h` |
| Pestañas | `.tab` (la actual `.doc-tab`) | `.tabs-bottom` (móvil: el mismo lenguaje, abierta con borde de tinta y unida a lo de arriba, sin amarillo) | abierta, hover, foco | `--edge`, `--ink`, `--r` |
| Chip | `.chip` | `.chip-btn` (pulsable: `.insp-scope`), `.chip-accent`, `.chip-warn` | hover y expandido | `--edge`, `--r-chip`, `--fs-sm` |
| Tecla | `kbd.key` (un solo estilo para el tooltip, la ayuda y los menús) | `.key-inverse` (tooltip) | — | — |
| Aviso | `.note` | `[data-kind=info|warn|error]`, `.note-plain` (texto apagado sin caja: `.pane-note`, `.ref-note`, `.help-tip`) | — | `--panel-2`, `--muted`, `--warn` |
| Menú | `.menu` + `.menu-item` | `.menu-grid` (Insertar), `.menu-item` con icono o descripción opcionales, `.menu-label`, `.menu-sep` | hover/foco `--hover`; elegido (`aria-checked`) con el mismo criterio que la lista | `--r-chip`, `--ico-size` |
| Flotante | `.float` (el marco de `507-518`) | `.float-bar` (barras del visor), `.float-pop` (ventanita), `dialog` | — | `--zone-w`, `--zone`, `--r-float` |
| Lista | `.list-row` (la de `.tr-row`) | `.sel`, `.group`, `.bad` | hover, seleccionada, foco | `--hover`, selección (por decidir) |
| Separador | `.splitter` (ya existe), `hr.sep` (`.insp-sep` + `.menu-sep`) | — | — | `--line`, `--border-w` |

Decisiones que condicionan la biblioteca:
1. **Selección en listas y menús**: decidido, `--sel`, como un botón pulsado (árbol, menú de variantes, Tema,
   ventanita de estilo, pestañas del móvil, botón del teclado). El amarillo (`--mark`) queda solo para lo que se
   está creando en el código y la marca del panel Escena.
2. **Botón principal**: decidido, neutro. `--logo` queda solo para la o del logo.
3. **Sombra dura de lo que flota**: decidido, fuera (también la del tooltip y la del botón del teclado en el móvil).
   Lo que flota se distingue por el marco de tinta.
4. **`kbd`**: decidido, plana. Una sola regla `kbd` para la ayuda emergente, la ayuda rápida y los menús, con el
   borde fino igual por los cuatro lados; en la ayuda emergente toma el color del texto.

### 17.3 Correspondencia elemento → componente

(a) ya encaja · (b) pasa a un componente existente o propuesto · (c) justifica algo nuevo

| Elemento actual | Veredicto | Componente |
|---|---|---|
| `#toolbar`, `#activity`, `#doc-new-group`, `#work-mode`, `.insp-seg` | (a) | `.tb-group`. Quitar `.tb-sep` y la duplicación de `.tb-split`; borde con `--border-w`. |
| `#style-pop .sp-seg`, `.sp-presets`, `.sp-opt` | (b) | `.tb-group` (como `.insp-seg`); reutilizar el generador de opciones de trazo de `inspector.js` desde `stroke-options.js` |
| `.seg` (Tema) | (b) | `.tb-group.text` (variante de texto, c-ligera) |
| `#draw-bar` / `#cons-bar` botones | (b) | `.btn-sm` o `.tb-group.text`, sin canto |
| `.text-btn`, «Quitar restricción», `.hint-act` | (b) | `.btn-sm` (+ `.btn-danger` para quitar) |
| `select` | (b) | `.field` (aspecto de campo, sin canto) |
| `.icon-btn`, `.icon-btn.small`, `.dt-close`, `.sp-close`, `.insp-lock` | (b) | `.btn-ghost.btn-icon` en dos tamaños |
| `#kbd-toggle` | (b) | `.btn-icon` sobre `.float` (marco de tinta, sin sombra suave ni amarillo) |
| `.primary`, `.sp-insert` | (c) o (b) | `.btn-primary` si se conserva; si no, `.btn` |
| `.insp-link`, `.insp-sec-link`, `.insp-jump`, `.log a` | (b) | `.link` |
| `.doc-tab` | (a) | `.tab` (cambiar `1px` y `26px` por variables) |
| `#mobile-tabs` | (b) | `.tab` + `.tabs-bottom` |
| `.pane-head`, `.pane-title`, `.pane-info`, `.pane-actions` | (a) | se conservan |
| `#style-pop .sp-head`, `.help-head` | (b) | `.pane-head.head-float` |
| `.insp-sec*`, `.help-sec h3`, `.ref-group h3`, `.menu-label`, `.settings legend` | (b) | `.sec` / `.sec-title` (la leyenda deja de ser azul; el fieldset pierde la caja o pasa a `--r`) |
| `.insp-fold*`, `.tr-chev` | (b) | `.sec-fold` + `.chev` |
| `.ref-part > h2` | (a) | título de parte; usar `--fs-lg` |
| `.insp-row` y variantes | (a) | `.row` (es la base) |
| `.insp-srow`, `#style-pop .sp-row`, `.settings .row` | (b) | `.row` con `--label-w` |
| `.tb-config*` | (a)/(b) | lista de casillas; icono a `--ico-sm` |
| `.insp-numf` | (a) | `.field-num` |
| `.insp-num`, `.insp-dash`, `.sp-num`, `.sp-text`, `.settings input[number]`, `.dt-input` | (b) | `.field.field-sm` (alto `--ctl-h`) |
| `.pane-tools input[search]` | (b) | `.field-search` (foco con borde, como el resto) |
| `.insp-color input`, `.sp-color` | (b) | `.field-color` (un tamaño) |
| `.guide-input.dim-input` | (b) | `.field` + modificador de color de borde |
| `.tr-tag`, `.tr-count` | (b) | `.chip` |
| `.insp-scope` | (b) | `.chip-btn` |
| `#tip kbd`, `.pane-body kbd`, `.vm-key` | (b) | `kbd.key` |
| `.insp-note`, `.insp-why-p` | (b) | `.note[data-kind]` |
| `.pane-note`, `.ref-note`, `.note`, `.help-tip`, `.ref-handles` | (b) | `.note-plain` |
| `.pop-menu button`, `#insert-menu button`, `.vm-item` | (b) | `.menu-item` (`#insert-menu` → `.menu.menu-grid`) |
| `.pop-menu`, `#insert-menu`, `#variant-menu`, `#style-pop`, `dialog`, `#preview-bar`, `#draw-bar`, `#cons-bar` | (a) | `.float` (radio a `--r-float`; z-index con variables) |
| `#tip` | (a) | se conserva (decidir la sombra) |
| `.tr-row` | (a)/(b) | `.list-row` (decidir el amarillo y la sombra interior de la selección) |
| `.log` | (a) | se conserva (borde con `--border-w`) |
| `.splitter` | (a) | se conserva |
| `.insp-sep`, `.menu-sep` | (b) | `hr.sep` |
| `#status`, `#hint`, `footer` | (a) | barra de estado |
| `.ico` y los 10 tamaños fijos | (b) | `--ico-size` / `--ico-sm` / `--ico-xs` |

### 17.4 Estimación de CSS que se puede quitar

| Cambio | Líneas aprox. |
|---|---|
| Código muerto, vacío o duplicado (§16, puntos 8, 9, 11-13) | 35-45 |
| Tres elementos de menú → `.menu-item` | 40-50 |
| Campos re-declarados → `.field` + modificadores | 45-55 |
| `.sp-seg`, `.sp-opt` y `.seg` → `.tb-group` | 45-55 |
| Botones secundarios y fantasma (`.hint-act`, `.dt-close`, `.sp-close`, `.insp-lock`, `.text-btn`) → `.btn-*` | 30-40 |
| Enlaces, chips, avisos, títulos de sección y flecha unificados | 45-55 |
| Filas de la ventanita y de Ajustes → `.row` | 15-20 |
| **Total** | **≈ 250-320 líneas (9-12 % de `style.css`)** |

Se añadirían unas 60-80 líneas de componentes nuevos (`.btn-*`, `.chip`, `.note`, `.menu-item`, `.field-*`, `.chev`),
así que el ahorro neto sería de unas **180-250 líneas**. A eso se suma el ahorro en JS si `style-pop.js` reutiliza el
generador de opciones de trazo de `inspector.js` (unas 20-30 líneas).

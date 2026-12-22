// Ejemplos que se abren desde el + de las pestañas, de menos a más: lo
// básico, el estilo, funciones y bucles, y después cada parte grande (texto,
// booleanas, geometría, restricciones, planos). El primero es el dibujo con
// el que arranca Trazo. Cada función importante sale en alguno.

const montanas = `// Todo junto: funciones propias y de la biblioteca, bucles, curvas y
// transformaciones en un paisaje.
//  · Las montañas y los pájaros son funciones: al arrastrar una cima o
//    cambiar un color se edita la llamada, no la función.
//  · Supr sobre una montaña borra su llamada; la función se conserva.
//  · El sol es un point() (H lo enseña): arrástralo y los rayos lo siguen.

// Sin size() el lienzo ocupa todo el visor y el PNG se ajusta al dibujo.
background("#ffe3b3");

// El sol, al fondo. circle(), line() y polar() son de la biblioteca
// estándar (F2): funciones hechas con trazos, como las tuyas.
const sol = point(450, 240);
stroke(null);
circle(sol, 90, { fill: "#ffd58a" });
circle(sol, 62, { fill: "#ff9f43" });

// Rayos: uno por vuelta del bucle
stroke("#ff9f43");
strokeWidth(4);
for (let i = 0; i < 12; i++) {
  line(polar(sol, 105, i * 30), polar(sol, 135, i * 30));
}

// Una montaña: trazo cerrado (begin … close) con nieve en la cima.
// Los vértices y el color llegan como parámetros: al arrastrar la cima o
// cambiar el color se edita la llamada, no la función.
function montana(izq, cima, der, color) {
  push();
  stroke(null);
  fill(color);
  begin(izq);
  lineTo(cima);
  lineTo(der);
  close();

  fill("#fffaf2");
  begin(cima);
  lineTo(lerp(cima, der, 0.28));
  lineTo(lerp(cima, lerp(izq, der, 0.55), 0.2));
  lineTo(lerp(cima, lerp(izq, der, 0.4), 0.26));
  lineTo(lerp(cima, izq, 0.28));
  close();
  pop();
}

// Cordillera del fondo, más clara…
montana([-40, 400], [120, 230], [300, 400], "#b5838d");
montana([180, 400], [330, 200], [480, 400], "#9d7085");
montana([380, 400], [560, 170], [780, 400], "#8a6079");
// …y la de delante, más oscura
montana([20, 400], [230, 270], [440, 400], "#5f4b6e");
montana([360, 400], [530, 290], [700, 400], "#4c3d5e");

// Suelo
stroke(null);
rect([-40, 400], 820, 40, { fill: "#2f2840" });

// Pájaros: dos curvas en un trazo abierto
function pajaro(x, y, s) {
  push();
  translate(x, y);
  scale(s);
  fill(null);
  stroke("#3d3450");
  strokeWidth(2);
  begin([-12, 0]);
  curveTo([-9, -8], [-3, -8], [0, 0]);
  curveTo([3, -8], [9, -8], [12, 0]);
  end();
  pop();
}

pajaro(170, 110, 1);
pajaro(210, 88, 0.8);
pajaro(255, 124, 1.2);
`;

const trazos = `// Trazos y curvas: todas las figuras están hechas con trazos, y tú también
// puedes hacerlos.
//   begin(p) … lineTo(p) / curveTo(c1, c2, p) … end()    → línea abierta
//   begin(p) … lineTo(p) / curveTo(c1, c2, p) … close()  → forma cerrada
// Un punto se escribe [x, y], {x, y} o point(x, y).
size(600, 400);
background("#f4f1ea");

// Una línea
stroke("#264653");
strokeWidth(4);
begin([40, 60]);
lineTo([220, 60]);
end();

// Una línea de varios tramos, con estilo propio
begin([40, 140]);
lineTo([100, 100]);
lineTo([160, 150]);
lineTo([220, 110]);
end({ stroke: "#e76f51" });

// Un triángulo: close() vuelve al inicio y se rellena
fill("#e9c46a");
begin([300, 160]);
lineTo([420, 40]);
lineTo([540, 160]);
close();

// Puntos con nombre: selecciona la curva y arrástralos
const a = point(60, 360);
const b = point(140, 200);
const c = point(300, 200);
const d = point(380, 360);

// Una curva: dos puntos de control (b, c) y el destino (d)
fill(null);
stroke("#2a9d8f");
strokeWidth(6);
begin(a);
curveTo(b, c, d);
end();

// Un cuadrado relleno y sin línea (null: ninguno)
begin([440, 240]);
lineTo([560, 240]);
lineTo([560, 360]);
lineTo([440, 360]);
close({ fill: "#264653", stroke: null });
`;

const casitas = `// Funciones: una casa son tres trazos (paredes, tejado y puerta).
//  · Supr sobre una casa borra su llamada; la función nunca se borra.
//  · El color de las paredes llega como parámetro: «En el origen» lo
//    cambia en la llamada.
//  · El tejado recibe su estilo como parámetro: «Solo este objeto» lo
//    escribe en la llamada, no dentro de la función.
background("#dff3e4");

function casa(x, y, ancho, color, tejado) {
  stroke("#1d3557");
  strokeWidth(2);
  // paredes
  fill(color);
  begin([x, y]);
  lineTo([x + ancho, y]);
  lineTo([x + ancho, y - ancho]);
  lineTo([x, y - ancho]);
  close();
  // tejado
  begin([x - 8, y - ancho]);
  lineTo([x + ancho / 2, y - ancho * 1.6]);
  lineTo([x + ancho + 8, y - ancho]);
  close(tejado);
  // puerta
  const p = ancho / 4;
  begin([x + ancho / 2 - p / 2, y]);
  lineTo([x + ancho / 2 - p / 2, y - p * 1.8]);
  lineTo([x + ancho / 2 + p / 2, y - p * 1.8]);
  lineTo([x + ancho / 2 + p / 2, y]);
  close({ fill: "#1d3557" });
}

casa(60, 300, 100, "#f1faee", { fill: "#e63946" });
casa(220, 300, 80, "#a8dadc", { fill: "#457b9d" });
casa(360, 300, 120, "#ffe8a3", { fill: "#e76f51" });

// Una calle de casas iguales: el bucle llama a la función
for (let i = 0; i < 6; i++) {
  casa(40 + i * 80, 420, 50, "#ffffff", { fill: "#6d6875" });
}
`;

const roseton = `// Bucles y transformaciones: rotate() gira todo lo que viene después;
// push() y pop() guardan y recuperan el estado.
size(500, 500);
background("#1b1b2f");
translate(250, 250);
stroke(null);

// Un pétalo: dos curvas que salen del centro y vuelven a él
function petalo(largo, ancho, color) {
  fill(color);
  begin([0, 0]);
  curveTo([ancho, -largo * 0.3], [ancho, -largo * 0.8], [0, -largo]);
  curveTo([-ancho, -largo * 0.8], [-ancho, -largo * 0.3], [0, 0]);
  close();
}

for (let i = 0; i < 12; i++) {
  push();
  rotate(i * 30);
  petalo(210, 55, \`hsl(\${i * 30} 75% 62%)\`);
  pop();
}

for (let i = 0; i < 12; i++) {
  push();
  rotate(i * 30 + 15);
  petalo(120, 28, "#f9f7f3");
  pop();
}
`;

const noche = `// Azar con semilla: Math.random(), random(min, max) y pick(lista) dan los
// mismos números en cada ejecución, así cada estrella conserva su identidad
// y se puede elegir. El mismo código da siempre la misma imagen.
size(640, 400);
background("#0b1d3a");
stroke(null);

// Estrella de cuatro puntas
function estrella(x, y, r) {
  const q = r * 0.3;
  begin([x, y - r]);
  lineTo([x + q, y - q]);
  lineTo([x + r, y]);
  lineTo([x + q, y + q]);
  lineTo([x, y + r]);
  lineTo([x - q, y + q]);
  lineTo([x - r, y]);
  lineTo([x - q, y - q]);
  close();
}

for (let i = 0; i < 90; i++) {
  fill(pick(["#fff6d5", "#ffe1a8", "#d6e6ff"])); // pick(): uno de la lista, al azar
  estrella(Math.random() * 640, Math.random() * 300, 1.5 + Math.random() * 4);
}

// Luna creciente: dos curvas entre las mismas puntas
const arriba = point(520, 50);
const abajo = point(520, 190);
begin(arriba);
curveTo([420, 50], [420, 190], abajo);
curveTo([470, 165], [470, 75], arriba);
close({ fill: "#ffe9a8" });

// Colinas
begin([0, 400]);
lineTo([0, 320]);
curveTo([160, 250], [330, 370], [640, 300]);
lineTo([640, 400]);
close({ fill: "#1f3d6b" });
`;

const geometria = `// Geometría: construcciones con regla y compás.
// Las rectas y circunferencias de construcción no se pintan: en el visor
// se ven en discontinua. Arrastra los puntos azules
// y todo lo demás se recalcula: el trapecio sigue siendo rectángulo.
size(640, 420);
background("#f6f1e7");
stroke("#3d405b");
strokeWidth(3);

// Trapecio rectángulo: el lado de arriba es paralelo a la base
// y el de la derecha, perpendicular
const a = point(70, 340);
const b = point(300, 300);
const p = point(100, 130);
const base = line(a, b, { construction: true });
const arriba = parallel(base, p);
const q = intersectionPoint(arriba, perpendicular(base, b));
fill("#f2cc8f");
polygon([a, b, q, p]);

// Punto medio de la base
fill("#3d405b");
circle(midpoint(base), 6);

// Circunferencia que pasa por tres puntos…
const c1 = point(430, 90);
const c2 = point(570, 150);
const c3 = point(470, 250);
fill("#81b29a");
const k = circleThrough(c1, c2, c3);

// …y las dos tangentes desde un punto exterior
const ojo = point(390, 380);
stroke("#e07a5f");
strokeWidth(2);
for (const t of tangents(k, ojo)) {
  line(t.a, t.b);
}
`;

const texto = `// Texto: textBox(caja, texto, opciones) reparte un texto en una caja.
//  · La caja es [x, y, ancho, alto]. El texto salta de línea por palabras.
//  · Por defecto respeta el tamaño: si no cabe, se sale de la caja, el visor
//    pone una marca roja y la consola explica por qué.
//  · fit: 'shrink' reduce el tamaño hasta que quepa; overflow decide qué
//    hacer con lo que aun así no cabe.
//  · textBox devuelve sus medidas (tamaño final, líneas, bounds, rest…):
//    sirven para colocar lo siguiente.
//  · text(pos, texto, opciones) es texto sin caja: pos es la línea base.
//  · Con markup: true: **negrita**, *cursiva*, ~~tachado~~, __subrayado__
//    {color|texto} y {:icono:} dentro del mismo texto. Los iconos se dibujan
//    con funciones (opción icons) en la caja que les toca dentro de la línea.
size(1000, 800);
background("#f3eee4");

// Marco de una caja, para ver dónde está (no forma parte del texto)
function marco(c) {
  rect([c[0], c[1]], c[2], c[3], { fill: null, stroke: "#c8bca8", strokeWidth: 1 });
}
function rotulo(x, y, t) {
  text([x, y], t, { family: "condensed", weight: "bold", size: 13, letterSpacing: 0.06, fill: "#8a7a63" });
}
const LARGO = "Los hechizos se descartan al final del turno, salvo los que tienen la palabra «persistente».";

// Iconos para {:nombre:}: reciben su caja (x, y, w, h, cx, cy) e info (color, size…)
const ICONOS = {
  moneda: (c) => {
    circle([c.cx, c.cy], c.h * 0.42, { fill: "#e0b000", stroke: "#8a5a00", strokeWidth: c.h * 0.08 });
    circle([c.cx, c.cy], c.h * 0.2, { fill: null, stroke: "#8a5a00", strokeWidth: c.h * 0.06 });
  },
  carta: {
    width: 0.8,
    draw: (c, info) => rect([c.x + c.w * 0.12, c.y + c.h * 0.08], c.w * 0.76, c.h * 0.84, { fill: "#fffaf0", stroke: info.color, strokeWidth: c.h * 0.08 }),
  },
};

// ---- 1. Una carta ------------------------------------------------------------
rect([40, 40], 300, 440, { fill: "#fffaf0", stroke: "#3b2f2f", strokeWidth: 3 });

// Título en una sola línea: si el nombre es largo, se reduce (hasta minSize)
textBox([58, 56, 214, 44], "Dragón de las cumbres nevadas", {
  family: "serif", weight: "bold", size: 30, minSize: 12, maxLines: 1, fit: "shrink", valign: "middle", fill: "#3b2f2f",
});

// Coste: centrado en el círculo
circle([300, 78], 22, { fill: "#d8a13a", stroke: "#3b2f2f", strokeWidth: 2 });
textBox([278, 56, 44, 44], "7", { weight: "bold", size: 26, align: "center", valign: "middle", fill: "#ffffff" });

// Ilustración
rect([60, 110], 260, 150, { fill: "#cdd8c4", stroke: "#3b2f2f", strokeWidth: 2 });
polygon([[60, 260], [140, 170], [200, 230], [250, 190], [320, 260]], { fill: "#8fa382", stroke: null });

// Reglas con marcado e iconos: justificadas, con espacio entre párrafos; se reducen si no caben.
// \\u00a0 es un espacio que no se rompe: «2 cartas» no se separa.
const reglas = textBox(
  [60, 275, 260, 120],
  "**Al entrar en juego:** roba 2\\u00a0{:carta:}.\\nCada vez que un rival juegue un *hechizo*, gana {#b7791f|**1**}\\u00a0{:moneda:} de oro.",
  { size: 16, align: "justify", paragraphSpacing: 0.4, fit: "shrink", markup: true, icons: ICONOS, fill: "#2b2b2b" },
);

// Cita: justo debajo de las reglas, ocupen lo que ocupen (medidas de textBox)
textBox([60, reglas.bounds.y + reglas.bounds.h + 10, 260, 40], "«El fuego de la montaña nunca se apaga.»", {
  family: "serif", style: "italic", size: 14, fill: "#6b5b4b", overflow: "ellipsis",
});

text([190, 466], \`reglas a \${reglas.size} px · \${reglas.lineCount} líneas\`, { size: 11, align: "center", fill: "#8a7a63" });

// ---- 2. Si no cabe: el mismo texto con cada opción ----------------------------
const modos = [
  ["por defecto: se sale", {}],
  ["fit: 'shrink'", { fit: "shrink" }],
  ["overflow: 'ellipsis'", { overflow: "ellipsis", warn: false }],
  ["overflow: 'clip'", { overflow: "clip", warn: false }],
];
let resto = "";
modos.forEach(([titulo, opciones], i) => {
  const caja = [380 + i * 150, 70, 130, 80];
  rotulo(caja[0], 60, titulo);
  marco(caja);
  const r = textBox(caja, LARGO, { size: 15, ...opciones });
  if (i === 3) resto = r.rest;
});
// lo que 'clip' no ha dibujado sigue en otra caja (rest)
rotulo(830, 172, "… y rest sigue aquí");
marco([830, 180, 130, 40]);
textBox([830, 180, 130, 40], resto, { size: 15, fill: "#8a7a63" });

// ---- 3. Alineación horizontal ---------------------------------------------------
["left", "center", "right", "justify"].forEach((align, i) => {
  const caja = [380 + i * 150, 270, 130, 100];
  rotulo(caja[0], 260, \`align: '\${align}'\`);
  marco(caja);
  textBox(caja, "Texto alineado dentro de una caja de ancho fijo.", { size: 15, align });
});

// ---- 4. Alineación vertical, margen interior y fit: 'fit' ----------------------------
["top", "middle", "bottom"].forEach((valign, i) => {
  const caja = [380 + i * 150, 420, 130, 100];
  rotulo(caja[0], 410, \`valign: '\${valign}'\`);
  marco(caja);
  textBox(caja, "Dos líneas de texto", { size: 15, valign, align: "center", padding: 8 });
});
rotulo(830, 410, "fit: 'fit' (llena la caja)");
marco([830, 420, 130, 100]);
textBox([830, 420, 130, 100], "¡YA!", { family: "condensed", weight: "bold", fit: "fit", maxLines: 1, align: "center", valign: "middle", fill: "#c0392b" });

// ---- 5. Marcado: estilos dentro de un mismo texto (markup: true) --------------------
rotulo(40, 560, "markup: true · estilos dentro del mismo texto");
textBox([40, 568, 920, 30],
  "**negrita**, *cursiva*, ***las dos***, ~~tachado~~, __subrayado__, {#c0392b|color {#2e86de|anidado}}, iconos {:moneda:} {:carta:} y \\\\*literal\\\\*",
  { size: 18, markup: true, icons: ICONOS, fill: "#3b2f2f" });

// ---- 6. Fuentes y texto sin caja ---------------------------------------------------------
rotulo(40, 640, "text(pos, texto, opciones): sin caja, pos es la línea base");
const familias = ["sans", "serif", "condensed", "mono"];
familias.forEach((family, i) => {
  const x = 40 + i * 240;
  text([x, 680], family, { family, size: 26 });
  text([x, 710], "Negrita", { family, size: 18, weight: "bold" });
  text([x, 735], "Cursiva", { family, size: 18, style: "italic" });
});
// letterSpacing y lineHeight se dan en proporción al tamaño
text([40, 778], "ESPACIADO ENTRE LETRAS", { family: "condensed", size: 16, letterSpacing: 0.3, fill: "#8a7a63" });
const t = text([520, 778], "lo que mide este texto:", { size: 14, fill: "#8a7a63" });
text(t.end, \` \${Math.round(t.bounds.w)} px de ancho\`, { size: 14, weight: "bold", fill: "#3b2f2f" });
`;

const restricciones = `// Restricciones: el dibujo entero es un boceto, como en un programa CAD.
// Las líneas keep…() dicen qué se cumple y un motor coloca los puntos.
// Los números de point(x, y) son solo la posición de partida.
//  · Arrastra un punto: los demás se mueven para seguir cumpliéndolo todo.
//  · Clic en una cota (o en Restricciones, en el árbol) para cambiar su valor.
//  · Un punto relleno de azul oscuro ya no se puede mover: está definido del todo.
//  · Los botones de la sección Restricciones escriben estas líneas por ti.
//  · Con Construcción (C), lo que dibujas lleva { construction: true }:
//    es geometría de apoyo. Se restringe igual, pero no se pinta.
size(640, 440);
background("#f4efe6");
stroke("#3d405b");
strokeWidth(3);

// 1. Una casa definida del todo: todos sus puntos quedan rellenos.
// Cambia el ancho (200) o el ángulo del tejado (-35) y se redibuja.
const a = point(60, 380, { fixed: true });
const b = point(250, 385);
const c = point(255, 240);
const d = point(62, 235);
const t = point(150, 150);
keepHorizontal(a, b);
keepDistance(a, b, 200);
keepPerpendicular([a, b], [b, c]);
keepPerpendicular([a, b], [a, d]);
keepDistance(a, d, 130);
keepEqual([a, d], [b, c]);
keepEqual([d, t], [t, c]);
keepAngle([d, c], [d, t], -35);
fill("#f2cc8f");
polygon([a, b, c, d]);
fill("#e07a5f");
polygon([d, t, c]);

// 2. Una chimenea que se desliza por el tejado: le queda un grado de
// libertad. Arrastra su pie (h1) a lo largo del tejado.
const h1 = point(205, 210);
const h2 = point(205, 160);
keepOnLine(h1, [t, c]);
keepVertical(h1, h2);
keepDistance(h1, h2, 45);
stroke("#81574a");
strokeWidth(12);
line(h1, h2);

// 3. Un mecanismo de cuatro barras: dos apoyos fijos y tres barras de
// largo fijo. Solo queda libre el giro: arrastra la manivela (m).
const o1 = point(360, 380, { fixed: true });
const o2 = point(580, 380, { fixed: true });
const m = point(380, 300);
const n = point(540, 250);
keepDistance(o1, m, 80);
keepDistance(m, n, 190);
keepDistance(o2, n, 130);
stroke("#3d405b");
strokeWidth(6);
line(o1, m);
line(m, n);
line(n, o2);
strokeWidth(2);
fill("#81b29a");
circle(m, 7);
circle(n, 7);
fill("#3d405b");
circle(o1, 9);
circle(o2, 9);

// 4. Un punto atado a una circunferencia de construcción: no se pinta (en el
// visor se ve en discontinua) y sirve de apoyo. El punto gira a su alrededor.
const centro = point(480, 110, { fixed: true });
const rueda = circle(centro, 55, { construction: true });
const r = point(535, 90);
keepOnCircle(r, rueda);
strokeWidth(3);
line(centro, r);
fill("#e07a5f");
circle(r, 8);
`;

const lineas = `// Líneas: discontinuas, extremos, esquinas y posición del trazo.
// Prueba los botones Relleno y Trazo de la barra: con un objeto seleccionado
// escriben su estilo propio; sin selección, escriben dash(), lineJoin()…
// donde está el cursor.
size(620, 440);
background("#fbf7ef");
fill("#f2cc8f");
stroke("#264653");
strokeWidth(10);

// Posición: sobre el borde, por dentro o por fuera (en rojo, el borde)
const pos = ["center", "inside", "outside"];
for (let i = 0; i < 3; i++) {
  roundRect([50 + i * 190, 50], 140, 90, 14, { strokeAlign: pos[i] });
  roundRect([50 + i * 190, 50], 140, 90, 14, { fill: null, stroke: "#e76f51", strokeWidth: 1.5 });
}

// Esquinas: en pico, redondeadas y cortadas
const esquinas = ["miter", "round", "bevel"];
for (let i = 0; i < 3; i++) {
  polyline([[70 + i * 190, 260], [120 + i * 190, 180], [170 + i * 190, 260]], { lineJoin: esquinas[i], lineCap: "butt" });
}

// Discontinuas: longitudes en veces el grosor, que se repiten
strokeWidth(5);
lineCap("butt");
dash([3, 2]);                    // 3 dibujado, 2 vacío
line([50, 310], [570, 310]);
dash([8, 3]);                    // rayas largas
line([50, 340], [570, 340]);
lineCap("round");
dash([0, 2]);                    // puntos: un 0 con extremo redondo
line([50, 370], [570, 370]);
dash([6, 2, 0, 2]);              // raya y punto
line([50, 400], [570, 400]);
dash(null);                      // vuelve a continua
`;

const primeros = `// Primeros pasos. En Trazo el código dibuja y el visor edita el código:
//  · Haz clic en una figura: se marca su línea del código y en Detalles
//    ves su geometría y su estilo, que puedes cambiar ahí mismo.
//  · Arrastra los puntos de la figura elegida: cambian los números del código.
//  · Las herramientas de la barra (Dibujo) escriben código nuevo;
//    Supr borra lo elegido.
//  · F2 abre la referencia con todas las funciones.
// Las coordenadas van en píxeles y la y crece hacia abajo: [x, y].
size(600, 400); // tamaño del dibujo y del PNG que se exporta
background("#f4f1ea");

// El estilo se aplica a todo lo que se dibuja después
fill("#f2cc8f");
stroke("#3d405b");
strokeWidth(3);

rect([40, 40], 140, 90); // esquina, ancho y alto
circle([300, 85], 50); // centro y radio
ellipse([470, 85], 80, 45); // centro y los dos radios

// Un estilo como último argumento vale solo para esa figura
regularPolygon([110, 260], 6, 70, { fill: "#e07a5f" });
star([300, 260], 5, 75, 32, { fill: "#81b29a" });
polygon([[400, 320], [470, 190], [560, 300]]);

// Una línea: dos puntos (no tiene relleno)
line([40, 370], [560, 370], { strokeWidth: 6 });
`;

const color = `// Color y estilo.
//  · Un color se escribe "#rrggbb", "#rgb", con su nombre en inglés ("tomato"),
//    rgb(rojo, verde, azul, opacidad) o hsl(tono, saturación, luz).
//  · fill(), stroke() y strokeWidth() valen para todo lo que viene después;
//    null quiere decir «sin relleno» o «sin borde».
//  · push() guarda el estilo y pop() lo recupera: lo de en medio no se escapa.
//  · Los botones Relleno y Trazo de la barra escriben el estilo por ti.
size(620, 420);
background("#fbf8f3");
stroke("#3d405b");
strokeWidth(3);

// Cinco formas de escribir un color
const colores = ["#e07a5f", "#3d405b", "tomato", rgb(129, 178, 154), hsl(40, 85, 70)];
colores.forEach((c, i) => circle([70 + i * 120, 70], 40, { fill: c }));

// Opacidad: el cuarto número de rgb() (o de hsl())
for (let i = 0; i < 5; i++) {
  rect([40 + i * 55, 140], 120, 80, { fill: rgb(61, 102, 144, 0.25) });
}

// push() / pop(): el borde grueso y rojo solo vale entre los dos
push();
fill(null);
stroke("#e07a5f");
strokeWidth(10);
circle([500, 180], 50);
pop();
circle([500, 180], 18, { fill: "#3d405b" });

// Una gama: el tono de hsl() en un bucle, sin borde
stroke(null);
for (let i = 0; i < 12; i++) {
  rect([40 + i * 45, 260], 40, 40, { fill: hsl(i * 30, 70, 60) });
}

// Sin relleno y sin borde
rect([40, 330], 250, 60, { fill: null, stroke: "#3d405b" });
rect([330, 330], 250, 60, { fill: "#f2cc8f" });
`;

const booleanas = `// Operaciones booleanas: union, subtract, intersection y exclude combinan
// figuras cerradas.
//  · Las figuras de entrada pasan a ser de construcción: no se pintan, pero
//    siguen ahí (H las enseña en discontinua) y se pueden mover y restringir.
//  · Arrastra un resultado: se mueven a la vez todas sus figuras de entrada.
//  · Elige dos figuras (Mayús+clic) y usa un botón de Combinar: escribe la
//    operación por ti.
size(640, 440);
background("#f6f1e7");
stroke("#3d405b");
strokeWidth(3);
fill("#f2cc8f");
const rotulo = (x, t) => text([x, 165], t, { size: 14, align: "center", fill: "#6b5b4b" });

// Las cuatro operaciones con las mismas dos figuras
union(rect([30, 40], 80, 80), circle([110, 80], 40));
rotulo(85, "union");
subtract(rect([185, 40], 80, 80), circle([265, 80], 40));
rotulo(240, "subtract");
intersection(rect([340, 40], 80, 80), circle([420, 80], 40));
rotulo(395, "intersection");
exclude(rect([495, 40], 80, 80), circle([575, 80], 40));
rotulo(550, "exclude");

// Una pieza: a la placa se le quitan todas las demás (dos taladros y una ranura)
const placa = roundRect([40, 220], 300, 160, 24);
const taladro1 = circle([95, 300], 20);
const taladro2 = circle([285, 300], 20);
const ranura = roundRect([150, 285], 80, 30, 15);
subtract(placa, taladro1, taladro2, ranura, { fill: "#81b29a" });

// Se encadenan: una nube (la unión de cuatro figuras) con un agujero.
// El resultado son piezas: u.pieces, que se pueden contar y recorrer.
const nube = union(
  circle([430, 320], 40),
  circle([490, 295], 55),
  circle([555, 325], 40),
  rect([430, 320], 125, 45),
);
const u = subtract(nube, circle([490, 310], 20), { fill: "#a8dadc" });
text([492, 410], \`\${u.pieces.length} pieza\`, { size: 14, align: "center", fill: "#6b5b4b" });
`;

const plano = `// Plano acotado: un dibujo técnico con cotas que salen en la imagen.
//  · { print: true } en keepDistance, keepAngle o measure… pinta la cota en el
//    PNG; en el visor se reconoce por la etiqueta rellena.
//  · measureDistance y measureAngle miden sin imponer: cotas de referencia.
//  · options() fija en el código los ajustes que cambian la imagen, así el
//    mismo código da el mismo PNG en cualquier navegador. Lo que no fije
//    sale de Ajustes.
//  · Sin size(), el documento es lo dibujado (cotas incluidas) más el margen.
options({ margin: 30, dimScale: 1, pngScale: 2 });
background("#ffffff");
stroke("#1d1d1f");
strokeWidth(2);
fill("#e3e9f0");

// La placa: un rectángulo definido del todo por sus restricciones
const a = point(0, 0, { fixed: true });
const b = point(240, 0);
const c = point(240, 140);
const d = point(0, 140);
keepHorizontal(a, b);
keepVertical(a, d);
keepVertical(b, c);
keepHorizontal(d, c);
keepDistance(a, b, 240, { print: true });
keepDistance(a, d, 140, { print: true });
const placa = polygon([a, b, c, d]);

// Los taladros: el primero, a una distancia de dos bordes; el segundo,
// simétrico respecto al eje de la placa (que pasa por los puntos medios)
const m1 = point(120, 0);
const m2 = point(120, 140);
keepMidpoint(m1, [a, b]);
keepMidpoint(m2, [d, c]);
const t1 = point(50, 70);
const t2 = point(190, 70);
keepDistance(t1, [a, d], 50, { print: true });
keepDistance(t1, [a, b], 70, { print: true });
keepSymmetric(t1, t2, [m1, m2]);
measureDistance(t1, t2, { print: true });

subtract(placa, circle(t1, 18), circle(t2, 18));

// Eje de simetría, de construcción: no se pinta
line(m1, m2, { construction: true });
text([0, 215], "Placa de anclaje · acero, 3 mm", { size: 13, fill: "#1d1d1f" });
`;

export const EXAMPLES = [
  { id: 'primeros', title: 'Primeros pasos', text: 'Formas básicas, estilo y cómo se edita desde el visor', code: primeros },
  { id: 'trazos', title: 'Trazos y curvas', text: 'begin, lineTo, curveTo, close y puntos arrastrables', code: trazos },
  { id: 'color', title: 'Color y estilo', text: 'Colores, opacidad, fill, stroke, push y pop', code: color },
  { id: 'lineas', title: 'Líneas', text: 'dash(), lineCap(), lineJoin() y strokeAlign(): discontinuas, extremos, esquinas y posición', code: lineas },
  { id: 'casitas', title: 'Funciones', text: 'Casitas: una función llamada muchas veces, con el estilo como parámetro', code: casitas },
  { id: 'roseton', title: 'Bucles y transformaciones', text: 'Rosetón: translate(), rotate(), push() y pop() dentro de un bucle', code: roseton },
  { id: 'noche', title: 'Azar', text: 'Noche estrellada: Math.random() y pick() con semilla', code: noche },
  { id: 'booleanas', title: 'Booleanas', text: 'union, subtract, intersection y exclude; piezas y encadenadas', code: booleanas },
  { id: 'texto', title: 'Texto', text: 'textBox: tamaño, saltos de línea, alineación, fit, overflow, marcado, iconos y medidas', code: texto },
  { id: 'geometria', title: 'Geometría', text: 'Paralelas, perpendiculares, cortes y tangentes que se recalculan', code: geometria },
  { id: 'restricciones', title: 'Restricciones', text: 'Boceto con keepDistance, keepAngle…: arrastra y el motor mantiene las relaciones', code: restricciones },
  { id: 'plano', title: 'Plano acotado', text: 'Cotas que salen en la imagen, medidas de referencia y options()', code: plano },
  { id: 'montanas', title: 'Montañas al atardecer', text: 'Todo junto: funciones, bucles, curvas y transformaciones', code: montanas },
];

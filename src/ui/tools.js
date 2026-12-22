// Catálogo de las herramientas de dibujo y de los componentes del menú
// Insertar: solo datos (qué hay, cómo se llama, su icono, su atajo). Qué hacen
// al pulsarlas lo decide main.js.
import { nextName } from '../core/edits.js';

/** Lo que dice la barra de estado al elegir una herramienta (con ratón). */
export const TOOL_HINTS = {
  select: '',
  point: 'Clic en el visor: añade const pN = point(x, y) después de la línea del cursor',
  line: 'Dos clics: añade begin([x1, y1]); lineTo([x2, y2]); end();',
  polyline: 'Clics para los puntos; Intro o doble clic para terminar (pone end()) · Retroceso quita el último · Esc cancela',
  polygon: 'Clics para los vértices; Intro o doble clic para terminar (pone close(), no hace falta volver al primero) · Retroceso quita el último · Esc cancela',
  constrain: 'Elige uno o dos elementos (puntos o lados) y la relación · se escribe una línea keep…() y el motor la cumple · Esc vacía la selección',
  shapes: 'Construir formas: clic en las regiones con las que te quedas (arrastra para varias; Alt+clic quita) · Intro escribe · Esc sale',
};
/** Lo mismo en una pantalla táctil. */
export const TOUCH_HINTS = {
  point: 'Toca el dibujo para añadir un punto · arrastra para mover la vista',
  line: 'Dos toques: begin … lineTo … end()',
  polyline: 'Un toque por punto; «Terminar» o doble toque ponen end()',
  polygon: 'Un toque por vértice; «Terminar» o doble toque ponen close()',
  constrain: 'Toca uno o dos elementos y elige la relación: se escribe una línea keep…()',
  shapes: 'Construir formas: toca las regiones con las que te quedas (otro toque la quita) · Intro escribe',
};

/** Componentes de la biblioteca para el menú Insertar: el código, centrado en [x, y]. */
export const INSERTS = [
  { id: 'rect', icon: 'toolRect', label: 'Rectángulo', code: ([x, y]) => `rect([${x - 60}, ${y - 40}], 120, 80);` },
  { id: 'roundRect', icon: 'toolRoundRect', label: 'Rectángulo redondeado', code: ([x, y]) => `roundRect([${x - 60}, ${y - 40}], 120, 80, 16);` },
  { id: 'circle', icon: 'toolCircle', label: 'Círculo', code: ([x, y]) => `circle([${x}, ${y}], 50);` },
  { id: 'ellipse', icon: 'toolEllipse', label: 'Elipse', code: ([x, y]) => `ellipse([${x}, ${y}], 70, 40);` },
  { id: 'line', icon: 'toolLine', menuOnly: true, label: 'Línea', code: ([x, y]) => `line([${x - 60}, ${y}], [${x + 60}, ${y}]);` },
  { id: 'polygon', icon: 'toolPolygon', menuOnly: true, label: 'Polígono', code: ([x, y]) => `polygon([[${x - 50}, ${y + 40}], [${x}, ${y - 45}], [${x + 50}, ${y + 40}]]);` },
  { id: 'regularPolygon', icon: 'toolRegularPolygon', label: 'Polígono regular', code: ([x, y]) => `regularPolygon([${x}, ${y}], 6, 50);` },
  { id: 'star', icon: 'toolStar', label: 'Estrella', code: ([x, y]) => `star([${x}, ${y}], 5, 50, 22);` },
  { id: 'text', icon: 'toolText', label: 'Texto', code: ([x, y]) => `text([${x - 60}, ${y}], "Texto", { size: 24 });` },
  { id: 'textBox', icon: 'toolTextBox', label: 'Caja de texto', code: ([x, y]) => `textBox([${x - 80}, ${y - 30}, 160, 60], "Texto en una caja", { size: 18, align: "center", valign: "middle" });` },
  { id: 'point', icon: 'toolPoint', menuOnly: true, label: 'Punto', code: ([x, y], code) => `const ${nextName(code, 'p')} = point(${x}, ${y});` },
];

/**
 * Herramientas de dibujo con varias formas de hacer lo mismo (desplegable junto
 * al botón). clicks: cuántos clics la terminan (sin él, la herramienta decide:
 * polilínea y polígono terminan con doble clic o Intro).
 */
export const DRAW_SLOTS = [
  { id: 'line', title: 'Líneas', variants: [
    { id: 'tool-line', tool: 'line', icon: 'toolLine', label: 'Línea', help: 'Dos clics: los extremos', key: 'L' },
    { id: 'tool-polyline', tool: 'polyline', icon: 'toolPolyline', label: 'Varias líneas', help: 'Un clic por punto; doble clic o Intro para terminar', key: 'M' },
    { id: 'tool-polygon', tool: 'polygon', icon: 'toolPolygon', label: 'Polígono', help: 'Un clic por vértice; clic en el primero o Intro para cerrar', key: 'G' },
  ] },
  { id: 'rect', title: 'Rectángulos', variants: [
    { id: 'tool-rect', tool: 'rect', clicks: 2, icon: 'toolRect', label: 'Rectángulo', help: 'Dos esquinas opuestas · rect()', key: 'B' },
    { id: 'tool-rectCenter', tool: 'rectCenter', clicks: 2, icon: 'toolRectCenter', label: 'Rectángulo desde el centro', help: 'El centro y una esquina · rectCenter()' },
    { id: 'tool-roundRect', tool: 'roundRect', clicks: 2, icon: 'toolRoundRect', label: 'Rectángulo redondeado', help: 'Dos esquinas opuestas · roundRect()' },
  ] },
  { id: 'circle', title: 'Círculos', variants: [
    { id: 'tool-circle', tool: 'circle', clicks: 2, icon: 'toolCircle', label: 'Círculo desde el centro', help: 'El centro y un punto del borde · circle()', key: 'O' },
    { id: 'tool-circle3', tool: 'circle3', clicks: 3, icon: 'toolCircle3', label: 'Círculo por tres puntos', help: 'Tres puntos del borde · circleThrough()' },
    { id: 'tool-circleDiam', tool: 'circleDiam', clicks: 2, icon: 'toolCircleDiam', label: 'Círculo por el diámetro', help: 'Los dos extremos de un diámetro' },
    { id: 'tool-ellipse', tool: 'ellipse', clicks: 2, icon: 'toolEllipse', label: 'Elipse', help: 'El centro y una esquina de su caja · ellipse()' },
  ] },
  { id: 'regular', title: 'Polígonos regulares', variants: [
    { id: 'tool-regularPolygon', tool: 'regularPolygon', clicks: 2, icon: 'toolRegularPolygon', label: 'Polígono regular', help: 'El centro y un vértice · regularPolygon()' },
    { id: 'tool-star', tool: 'star', clicks: 2, icon: 'toolStar', label: 'Estrella', help: 'El centro y una punta · star()' },
  ] },
  { id: 'text', title: 'Textos', variants: [
    { id: 'tool-text', tool: 'text', clicks: 1, icon: 'toolText', label: 'Texto', help: 'Un clic donde empieza la línea · text()', key: 'T' },
    { id: 'tool-textBox', tool: 'textBox', clicks: 2, icon: 'toolTextBox', label: 'Caja de texto', help: 'Dos esquinas de la caja · textBox()' },
  ] },
];

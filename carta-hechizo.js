// Carta de hechizo al estilo de las cartas de conjuros: banda de título,
// cuadrícula de características, descripción, «A niveles superiores» y clase.
// Todo sale de cartaHechizo(x, y, datos): cambia los datos para otra carta.
size(700, 950);
background("#ffffff");

const ORO = "#d39d1e"; // fondo, etiquetas y líneas
const PALIDO = "#ffeeb3"; // textos sobre el oro (escuela, «A niveles superiores»)
const CREMA = "#fff8e6"; // nombre de la clase
const TINTA = "#1f1a14";

// Rectángulo con un radio por esquina: r = [arriba izq., arriba der., abajo der., abajo izq.]
function caja(x, y, w, h, r, estilo) {
  const [a, b, c, d] = typeof r === "number" ? [r, r, r, r] : r;
  const k = 0.5523; // control de un cuarto de círculo con Bézier
  begin([x + a, y]);
  lineTo([x + w - b, y]);
  if (b) curveTo([x + w - b + b * k, y], [x + w, y + b - b * k], [x + w, y + b]);
  lineTo([x + w, y + h - c]);
  if (c) curveTo([x + w, y + h - c + c * k], [x + w - c + c * k, y + h], [x + w - c, y + h]);
  lineTo([x + d, y + h]);
  if (d) curveTo([x + d - d * k, y + h], [x, y + h - d + d * k], [x, y + h - d]);
  lineTo([x, y + a]);
  if (a) curveTo([x, y + a - a * k], [x + a - a * k, y], [x + a, y]);
  close(estilo);
}

// Línea dorada fina (las divisiones de la cuadrícula)
function raya(x1, y1, x2, y2) {
  begin([x1, y1]);
  lineTo([x2, y2]);
  end({ stroke: ORO, strokeWidth: 2.5 });
}

// Estilo de las etiquetas (anchas, en oro)
const ETIQUETA = { weight: "bold", size: 24, letterSpacing: 0.07, align: "center", valign: "middle", maxLines: 1, fit: "shrink", minSize: 12 };

// Una celda: etiqueta y valor debajo (tam: tamaño común de las etiquetas)
function celda(x, y, w, h, etiqueta, valor, tam) {
  textBox([x + 8, y + 14, w - 16, 30], etiqueta.toUpperCase(), { ...ETIQUETA, size: tam, fill: ORO });
  textBox([x + 8, y + 50, w - 16, h - 56], valor, {
    size: 21, align: "center", valign: "top", fit: "shrink", fill: TINTA,
  });
}

function cartaHechizo(x, y, d) {
  const W = 630, H = 880;
  const m = 26; // borde dorado
  const R = 26; // esquinas de la carta
  const r = 16; // esquinas del panel blanco (solo arriba del título y abajo del todo)
  const ix = x + m, iw = W - 2 * m;

  // Fondo de la carta: oro liso, sin borde
  caja(x, y, W, H, R, { fill: ORO, stroke: null });

  // Título: caja blanca redondeada solo arriba
  let cy = y + m;
  caja(ix, cy, iw, 66, [r, r, 0, 0], { fill: "#ffffff", stroke: null });
  textBox([ix + 16, cy + 4, iw - 32, 62], d.nombre.toUpperCase(), {
    weight: "bold", size: 38, letterSpacing: 0.05,
    align: "center", valign: "middle", maxLines: 1, fit: "shrink", minSize: 18, fill: TINTA,
  });
  cy += 66;

  // Escuela: texto pálido sobre la banda dorada
  textBox([ix, cy, iw, 30], d.escuela, {
    size: 16, align: "center", valign: "middle", fill: PALIDO,
  });
  cy += 30;

  // Cuadrícula: un bloque blanco con una cruz de rayas doradas
  const gh = 196;
  rect([ix, cy], iw, gh, { fill: "#ffffff", stroke: null });
  raya(ix + iw / 2, cy, ix + iw / 2, cy + gh);
  raya(ix, cy + gh / 2, ix + iw, cy + gh / 2);
  const cw = iw / 2, ch = gh / 2;
  // las cuatro etiquetas al mismo tamaño: el que cabe para la más larga
  const etiquetas = ["Tiempo de lanzamiento", "Alcance", "Componentes", "Duración"];
  const tam = Math.min(...etiquetas.map((t) => measureText([0, 0, cw - 16, 30], t.toUpperCase(), ETIQUETA).size));
  celda(ix, cy, cw, ch, etiquetas[0], d.tiempo, tam);
  celda(ix + cw, cy, cw, ch, etiquetas[1], d.alcance, tam);
  celda(ix, cy + ch, cw, ch, etiquetas[2], d.componentes, tam);
  celda(ix + cw, cy + ch, cw, ch, etiquetas[3], d.duracion, tam);
  cy += gh + 16;

  // Abajo: banda «A niveles superiores» y su caja (redondeada abajo), y el pie
  const pie = 64;
  const altoNiveles = d.niveles ? 112 : 0;
  const banda = d.niveles ? 30 : 0;
  const fin = y + H - pie; // borde inferior del panel blanco

  // Descripción: ocupa lo que queda; se reduce si no cabe
  const altoDesc = fin - altoNiveles - banda - cy;
  caja(ix, cy, iw, altoDesc, d.niveles ? 0 : [0, 0, r, r], { fill: "#ffffff", stroke: null });
  const desc = textBox([ix, cy, iw, altoDesc], d.descripcion, {
    size: 16, lineHeight: 1.32, paragraphSpacing: 0.55, align: "justify",
    padding: [16, 20], fit: "shrink", minSize: 10, markup: true, fill: TINTA,
  });
  cy += altoDesc;

  if (d.niveles) {
    textBox([ix, cy, iw, banda], "A niveles superiores", {
      size: 15, align: "center", valign: "middle", fill: PALIDO,
    });
    cy += banda;
    caja(ix, cy, iw, altoNiveles, [0, 0, r, r], { fill: "#ffffff", stroke: null });
    textBox([ix, cy, iw, altoNiveles], d.niveles, {
      size: 16, lineHeight: 1.32, align: "justify", padding: [16, 20],
      fit: "shrink", minSize: 10, markup: true, fill: TINTA,
    });
  }

  // Pie: la clase en versalitas (la inicial más grande)
  const base = y + H - 22;
  const ini = d.clase[0].toUpperCase();
  const a = text([ix + 4, base], ini, { family: "serif", weight: "bold", size: 30, fill: CREMA });
  text([a.end[0] + 1, base], d.clase.slice(1).toUpperCase(), {
    family: "serif", weight: "bold", size: 23, letterSpacing: 0.06, fill: CREMA,
  });

  return desc;
}

cartaHechizo(35, 35, {
  nombre: "Arma espiritual",
  escuela: "Evocación de nivel 2",
  tiempo: "1 acción adicional",
  alcance: "18 metros",
  componentes: "V, S",
  duracion: "1 minuto",
  descripcion:
    "Creas un arma espectral que flota en un punto a tu alcance durante la duración del conjuro o hasta que lo vuelvas a lanzar. " +
    "Al aparecer, puedes hacer un ataque cuerpo a cuerpo con conjuro contra una criatura a 1,5 metros o menos del arma; " +
    "si impacta, sufre 1d8 + tu modificador de aptitud mágica de daño de fuerza.\n" +
    "Como acción adicional en tus turnos siguientes puedes mover el arma hasta 6 metros y repetir el ataque contra una criatura a 1,5 metros o menos de ella.\n" +
    "El arma puede tener la forma que quieras. Muchos clérigos le dan la del arma de su dios: una maza, un martillo o una lanza hechos de luz.",
  niveles: "Cuando lanzas este conjuro con un espacio de nivel 3 o superior, el daño aumenta en 1d8 por cada dos niveles por encima del 2.",
  clase: "Clérigo",
});

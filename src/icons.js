// Iconos Phosphor (https://phosphoricons.com, licencia MIT), variante regular.
// Se incrustan como SVG de un solo color (currentColor).

import play from '@phosphor-icons/core/regular/play.svg?raw';
import lightning from '@phosphor-icons/core/regular/lightning.svg?raw';
import cursor from '@phosphor-icons/core/regular/cursor.svg?raw';
import compassTool from '@phosphor-icons/core/regular/compass-tool.svg?raw';
import lock from '@phosphor-icons/core/regular/lock-simple.svg?raw';
import ruler from '@phosphor-icons/core/regular/ruler.svg?raw';
import keyboard from '@phosphor-icons/core/regular/keyboard.svg?raw';
import code from '@phosphor-icons/core/regular/code.svg?raw';
import image from '@phosphor-icons/core/regular/image.svg?raw';
import point from '@phosphor-icons/core/regular/crosshair-simple.svg?raw';
import line from '@phosphor-icons/core/regular/line-segment.svg?raw';
import polygon from '@phosphor-icons/core/regular/polygon.svg?raw';
import polyline from '@phosphor-icons/core/regular/line-segments.svg?raw';
import fit from '@phosphor-icons/core/regular/frame-corners.svg?raw';
import grid from '@phosphor-icons/core/regular/grid-four.svg?raw';
import snap from '@phosphor-icons/core/regular/magnet.svg?raw';
import eye from '@phosphor-icons/core/regular/eye.svg?raw';
import previewIcon from '@phosphor-icons/core/regular/file-image.svg?raw';
import popout from '@phosphor-icons/core/regular/arrow-square-out.svg?raw';
import download from '@phosphor-icons/core/regular/download-simple.svg?raw';
import console from '@phosphor-icons/core/regular/terminal-window.svg?raw';
import details from '@phosphor-icons/core/regular/sidebar-simple.svg?raw';
import help from '@phosphor-icons/core/regular/question.svg?raw';
import book from '@phosphor-icons/core/regular/book-open.svg?raw';
import gear from '@phosphor-icons/core/regular/gear-six.svg?raw';
import sun from '@phosphor-icons/core/regular/sun.svg?raw';
import moon from '@phosphor-icons/core/regular/moon.svg?raw';
import contrast from '@phosphor-icons/core/regular/circle-half.svg?raw';
import text from '@phosphor-icons/core/regular/text-aa.svg?raw';
import close from '@phosphor-icons/core/regular/x.svg?raw';
import trash from '@phosphor-icons/core/regular/trash.svg?raw';
import pencil from '@phosphor-icons/core/regular/pencil-simple.svg?raw';
import copyIcon from '@phosphor-icons/core/regular/copy.svg?raw';
import linkIcon from '@phosphor-icons/core/regular/link-simple.svg?raw';

import fnIcon from '@phosphor-icons/core/regular/function.svg?raw';
import repeat from '@phosphor-icons/core/regular/repeat.svg?raw';
import tree from '@phosphor-icons/core/regular/tree-structure.svg?raw';
import textT from '@phosphor-icons/core/regular/text-t.svg?raw';
import bezier from '@phosphor-icons/core/regular/bezier-curve.svg?raw';
import paint from '@phosphor-icons/core/regular/paint-bucket.svg?raw';
import circleIcon from '@phosphor-icons/core/regular/circle.svg?raw';
import square from '@phosphor-icons/core/regular/square.svg?raw';
import hash from '@phosphor-icons/core/regular/hash.svg?raw';

import splitView from '@phosphor-icons/core/regular/square-split-horizontal.svg?raw';
import plusSquare from '@phosphor-icons/core/regular/plus-square.svg?raw';
import plus from '@phosphor-icons/core/regular/plus.svg?raw';
import paintBucket from '@phosphor-icons/core/regular/paint-bucket.svg?raw';
import penNib from '@phosphor-icons/core/regular/pen-nib.svg?raw';
import star from '@phosphor-icons/core/regular/star.svg?raw';
import hexagon from '@phosphor-icons/core/regular/hexagon.svg?raw';
import textbox from '@phosphor-icons/core/regular/textbox.svg?raw';
const rectSharp = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><rect x="28" y="60" width="200" height="136" fill="none" stroke="currentColor" stroke-width="16" stroke-linejoin="miter"/></svg>';
const rectRound = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><rect x="28" y="60" width="200" height="136" rx="44" fill="none" stroke="currentColor" stroke-width="16"/></svg>';
const ellipse = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><ellipse cx="128" cy="128" rx="100" ry="64" fill="none" stroke="currentColor" stroke-width="16"/></svg>';
import warning from '@phosphor-icons/core/regular/warning.svg?raw';
import info from '@phosphor-icons/core/regular/info.svg?raw';
import arrowLine from '@phosphor-icons/core/regular/arrow-square-out.svg?raw';

// Restricciones: dibujos propios (trazo de 16 sobre 256, como Phosphor)
const sv = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round">${body}</svg>`;
const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="18" fill="currentColor" stroke="none"/>`;
// Restricciones (bicolor): la geometría de referencia en el color del texto y,
// en el de acento, lo que impone la restricción (el lado o el punto que se
// adapta, la marca de ángulo recto, la cota…).
const CONS_ICONS = {
  consHorizontal: sv(`<line x1="40" y1="184" x2="216" y2="184"/>${dot(40, 184)}${dot(216, 184)}<g class="a"><line x1="96" y1="44" x2="96" y2="124"/><line x1="160" y1="44" x2="160" y2="124"/><line x1="96" y1="84" x2="160" y2="84"/></g>`),
  consVertical: sv(`<line x1="64" y1="40" x2="64" y2="216"/>${dot(64, 40)}${dot(64, 216)}<g class="a"><polyline points="120,64 160,160 200,64" stroke-linejoin="round"/></g>`),
  consParallel: sv(`<line x1="40" y1="152" x2="152" y2="40"/><g class="a"><line x1="104" y1="216" x2="216" y2="104"/></g>`),
  consPerpendicular: sv(`<line x1="32" y1="208" x2="224" y2="208"/><g class="a"><line x1="104" y1="208" x2="104" y2="40"/><polyline points="104,164 148,164 148,208"/></g>`),
  consOnline: sv(`<line x1="32" y1="200" x2="224" y2="56"/><circle class="af" cx="128" cy="128" r="24"/>`),
  consOnCircle: sv(`<circle cx="128" cy="128" r="80"/><circle class="af" cx="185" cy="71" r="24"/>`),
  consCoincident: sv(`<circle cx="128" cy="128" r="60"/><circle class="af" cx="128" cy="128" r="24"/>`),
  consAlignH: sv(`<g class="a"><line x1="28" y1="128" x2="228" y2="128" stroke-dasharray="16 22"/></g>${dot(72, 128)}${dot(184, 128)}`),
  consAlignV: sv(`<g class="a"><line x1="128" y1="28" x2="128" y2="228" stroke-dasharray="16 22"/></g>${dot(128, 72)}${dot(128, 184)}`),
  consDistance: sv(`${dot(48, 184)}${dot(208, 184)}<g class="a"><line x1="48" y1="104" x2="208" y2="104"/><line x1="48" y1="72" x2="48" y2="136"/><line x1="208" y1="72" x2="208" y2="136"/></g>`),
  consDistanceLine: sv(`<line x1="32" y1="208" x2="224" y2="208"/>${dot(128, 56)}<g class="a"><line x1="128" y1="88" x2="128" y2="200" stroke-dasharray="16 16"/><line x1="100" y1="88" x2="156" y2="88"/></g>`),
  consAngle: sv(`<polyline points="216,200 40,200 168,56" stroke-linejoin="round"/><g class="a"><path d="M124 200 A84 84 0 0 0 96 137"/></g>`),
  consEqual: sv(`<line x1="40" y1="88" x2="216" y2="88"/><line x1="40" y1="184" x2="216" y2="184"/><g class="a"><line x1="108" y1="60" x2="124" y2="116"/><line x1="136" y1="60" x2="152" y2="116"/><line x1="108" y1="156" x2="124" y2="212"/><line x1="136" y1="156" x2="152" y2="212"/></g>`),
  consTangent: sv(`<circle cx="128" cy="148" r="68"/><g class="a"><line x1="24" y1="80" x2="232" y2="80"/></g><circle class="af" cx="128" cy="80" r="20"/>`),
  consConcentric: sv(`<circle cx="128" cy="128" r="96"/><g class="a"><circle cx="128" cy="128" r="52"/></g>${dot(128, 128)}`),
  consMidpoint: sv(`<line x1="28" y1="176" x2="228" y2="176"/>${dot(28, 176)}${dot(228, 176)}<g class="a"><line x1="128" y1="48" x2="128" y2="120"/><polyline points="104,96 128,120 152,96"/></g><circle class="af" cx="128" cy="176" r="22"/>`),
  consSymmetric: sv(`<g class="a"><line x1="128" y1="24" x2="128" y2="232" stroke-dasharray="18 18"/></g>${dot(56, 128)}${dot(200, 128)}<polyline points="80,96 56,128 80,160"/><polyline points="176,96 200,128 176,160"/>`),
  consFixed: sv(`${dot(128, 88)}<line x1="128" y1="108" x2="128" y2="168"/><g class="a"><line x1="56" y1="176" x2="200" y2="176"/><line x1="80" y1="176" x2="60" y2="216"/><line x1="128" y1="176" x2="108" y2="216"/><line x1="176" y1="176" x2="156" y2="216"/></g>`),
  consFree: sv(`${dot(128, 128)}<g class="a"><line x1="128" y1="88" x2="128" y2="36"/><polyline points="106,58 128,36 150,58"/><line x1="128" y1="168" x2="128" y2="220"/><polyline points="106,198 128,220 150,198"/><line x1="88" y1="128" x2="36" y2="128"/><polyline points="58,106 36,128 58,150"/><line x1="168" y1="128" x2="220" y2="128"/><polyline points="198,106 220,128 198,150"/></g>`),
  construction: sv(`<line x1="56" y1="200" x2="200" y2="56" stroke-dasharray="22 18"/><circle class="k" cx="56" cy="200" r="19"/><circle class="k" cx="200" cy="56" r="19"/>`),
  // Booleanas: dos cuadrados que se solapan; relleno de acento, lo que queda
  boolUnion: sv('<path class="af" opacity="0.55" d="M36 36H156V100H220V220H100V156H36Z"/><path d="M36 36H156V100H220V220H100V156H36Z"/>'),
  boolSubtract: sv('<path class="af" opacity="0.55" d="M36 36H156V100H100V156H36Z"/><path d="M36 36H156V100H100V156H36Z"/><rect x="100" y="100" width="120" height="120" stroke-width="10" stroke-dasharray="16 14"/>'),
  boolIntersection: sv('<path class="af" opacity="0.55" d="M100 100H156V156H100Z"/><rect x="36" y="36" width="120" height="120" stroke-width="10"/><rect x="100" y="100" width="120" height="120" stroke-width="10"/>'),
  boolExclude: sv('<path class="af" opacity="0.55" d="M36 36H156V156H36Z M100 100H220V220H100Z" fill-rule="evenodd"/><rect x="36" y="36" width="120" height="120" stroke-width="10"/><rect x="100" y="100" width="120" height="120" stroke-width="10"/>'),
  // Construir formas: dos círculos, una región elegida y el puntero
  boolBuild: sv('<path class="af" opacity="0.55" d="M128 64A70 70 0 0 1 128 192A70 70 0 0 1 128 64Z"/><circle cx="100" cy="128" r="70" stroke-width="10"/><circle cx="156" cy="128" r="70" stroke-width="10"/><path d="M176 168V232L192 216L206 244L220 238L206 210L228 210Z" fill="currentColor" stroke-width="6" stroke-linejoin="round"/>'),
  toolPoint: sv('<line x1="128" y1="36" x2="128" y2="92"/><line x1="128" y1="164" x2="128" y2="220"/><line x1="36" y1="128" x2="92" y2="128"/><line x1="164" y1="128" x2="220" y2="128"/><circle class="k" cx="128" cy="128" r="19"/>'),
  toolLine: sv('<line x1="56" y1="200" x2="200" y2="56"/><circle class="k" cx="56" cy="200" r="19"/><circle class="k" cx="200" cy="56" r="19"/>'),
  toolPolyline: sv('<polyline points="40,200 100,92 158,164 216,58"/><circle class="k" cx="40" cy="200" r="19"/><circle class="k" cx="100" cy="92" r="19"/><circle class="k" cx="158" cy="164" r="19"/><circle class="k" cx="216" cy="58" r="19"/>'),
  toolPolygon: sv('<polygon points="60,206 42,104 132,42 216,104 188,206"/><circle class="k" cx="60" cy="206" r="19"/><circle class="k" cx="42" cy="104" r="19"/><circle class="k" cx="132" cy="42" r="19"/><circle class="k" cx="216" cy="104" r="19"/><circle class="k" cx="188" cy="206" r="19"/>'),
  toolRect: sv('<rect x="40" y="64" width="176" height="128"/><circle class="k" cx="40" cy="64" r="19"/><circle class="k" cx="216" cy="192" r="19"/>'),
  toolRectCenter: sv('<rect x="40" y="64" width="176" height="128"/><circle class="k" cx="128" cy="128" r="19"/><circle class="k" cx="216" cy="192" r="19"/>'),
  toolRoundRect: sv('<rect x="40" y="64" width="176" height="128" rx="40"/><circle class="k" cx="40" cy="64" r="19"/><circle class="k" cx="216" cy="192" r="19"/>'),
  toolCircle: sv('<circle cx="128" cy="128" r="86"/><circle class="k" cx="128" cy="128" r="19"/><circle class="k" cx="189" cy="67" r="19"/>'),
  toolCircle3: sv('<circle cx="128" cy="128" r="86"/><circle class="k" cx="47" cy="157" r="19"/><circle class="k" cx="143" cy="43" r="19"/><circle class="k" cx="194" cy="183" r="19"/>'),
  toolCircleDiam: sv('<circle cx="128" cy="128" r="86"/><line x1="67" y1="189" x2="189" y2="67" stroke-dasharray="18 18" stroke-width="12"/><circle class="k" cx="67" cy="189" r="19"/><circle class="k" cx="189" cy="67" r="19"/>'),
  toolEllipse: sv('<ellipse cx="128" cy="128" rx="96" ry="60"/><rect x="32" y="68" width="192" height="120" stroke-dasharray="14 16" stroke-width="8" opacity="0.6"/><circle class="k" cx="128" cy="128" r="19"/><circle class="k" cx="224" cy="188" r="19"/>'),
  toolRegularPolygon: sv('<polygon points="128,36 208,82 208,174 128,220 48,174 48,82"/><circle class="k" cx="128" cy="128" r="19"/><circle class="k" cx="128" cy="36" r="19"/>'),
  toolStar: sv('<polygon points="128,38 152,102 219,104 166,146 184,212 128,174 72,212 90,146 37,104 104,102" stroke-linejoin="round"/><circle class="k" cx="128" cy="134" r="19"/><circle class="k" cx="128" cy="38" r="19"/>'),
  toolText: sv('<line x1="68" y1="56" x2="188" y2="56"/><line x1="128" y1="56" x2="128" y2="200"/><circle class="k" cx="60" cy="204" r="19"/>'),
  toolTextBox: sv('<rect x="36" y="56" width="184" height="144" stroke-dasharray="16 16" stroke-width="10"/><line x1="72" y1="100" x2="184" y2="100" stroke-width="12"/><line x1="72" y1="132" x2="172" y2="132" stroke-width="12"/><line x1="72" y1="164" x2="148" y2="164" stroke-width="12"/><circle class="k" cx="36" cy="56" r="19"/><circle class="k" cx="220" cy="200" r="19"/>'),
  caret: sv('<polyline points="56,96 128,168 200,96" stroke-width="28" stroke-linejoin="round"/>'),
  // imán a la geometría: dos lados y, en acento, el vértice que atrae
  snapGeom: sv('<polyline points="40,208 128,72 216,208" stroke-linejoin="round"/><rect class="a" x="100" y="44" width="56" height="56" stroke-width="16"/><circle class="k" cx="40" cy="208" r="17"/>'),
  // extremos: el trazo en acento y, en fino, dónde acaba la línea
  capButt: sv('<line class="a" x1="44" y1="128" x2="164" y2="128" stroke-width="64" stroke-linecap="butt"/><line x1="164" y1="56" x2="164" y2="200" stroke-width="10"/>'),
  capRound: sv('<line class="a" x1="44" y1="128" x2="164" y2="128" stroke-width="64" stroke-linecap="round"/><line x1="164" y1="56" x2="164" y2="200" stroke-width="10"/>'),
  capSquare: sv('<line class="a" x1="44" y1="128" x2="164" y2="128" stroke-width="64" stroke-linecap="square"/><line x1="164" y1="56" x2="164" y2="200" stroke-width="10"/>'),
  // esquinas: basta un color
  joinMiter: sv('<polyline points="64,212 64,64 212,64" stroke-width="56" stroke-linecap="butt" stroke-linejoin="miter"/>'),
  joinRound: sv('<polyline points="64,212 64,64 212,64" stroke-width="56" stroke-linecap="butt" stroke-linejoin="round"/>'),
  joinBevel: sv('<polyline points="64,212 64,64 212,64" stroke-width="56" stroke-linecap="butt" stroke-linejoin="bevel"/>'),
  // posición: la línea en acento y el borde de la figura en fino
  alignCenter: sv('<rect class="a" x="64" y="64" width="128" height="128" stroke-width="40" stroke-linejoin="miter"/><rect x="64" y="64" width="128" height="128" stroke-width="10" stroke-linejoin="miter"/>'),
  alignInside: sv('<rect class="a" x="84" y="84" width="88" height="88" stroke-width="40" stroke-linejoin="miter"/><rect x="64" y="64" width="128" height="128" stroke-width="10" stroke-linejoin="miter"/>'),
  alignOutside: sv('<rect class="a" x="44" y="44" width="168" height="168" stroke-width="40" stroke-linejoin="miter"/><rect x="64" y="64" width="128" height="128" stroke-width="10" stroke-linejoin="miter"/>'),
};

const ICONS = { ...CONS_ICONS, rectSharp, rectRound, textbox, ellipse, insert: plusSquare, plus, splitView, fillTool: paintBucket, strokeTool: penNib, star, hexagon, warning, info, goto: arrowLine, fn: fnIcon, repeat, tree, textT, bezier, paint, circle: circleIcon, square, hash, constrain: compassTool, lock, ruler, keyboard, code, image, play, lightning, cursor, point, line, polyline, polygon, fit, grid, snap, eye, preview: previewIcon, popout, download, console, details, help, book, gear, sun, moon, contrast, text, close, trash, pencil, copy: copyIcon, link: linkIcon };

export function icon(name) {
  const svg = ICONS[name];
  if (!svg) throw new Error(`icono desconocido: ${name}`);
  return svg.replace('<svg ', '<svg class="ico" aria-hidden="true" focusable="false" ');
}

/**
 * El icono como imagen (data: URL) para pintarlo en un lienzo: sin el CSS de
 * la página, los colores (texto, acento y fondo de los puntos) van dentro.
 */
export function iconDataUrl(name, { color, accent = color, bg = 'none' }) {
  const svg = ICONS[name];
  if (!svg) throw new Error(`icono desconocido: ${name}`);
  const style = `<style>.a{stroke:${accent}}.af{fill:${accent};stroke:none}.k{stroke:${accent};stroke-width:14;fill:${bg}}</style>`;
  const body = svg.replace(/currentColor/g, color).replace(/(<svg[^>]*>)/, `$1${style}`);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(body)}`;
}

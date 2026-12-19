import { describe, it, expect } from 'vitest';
import { compile, userError } from '../src/core/program.js';
import { createRuntime } from '../src/core/runtime.js';
import { buildScene } from '../src/core/scene.js';
import { attachHandles } from '../src/core/handles.js';
import { setStyleLocal, applyEdits } from '../src/core/edits.js';
import FONTS from '../src/fonts/metrics.json';

function exec(code) {
  const ins = compile(code);
  const res = createRuntime({ fonts: FONTS }).run(ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  const error = userError(res.error, ins.lib);
  const scene = error ? null : attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
  return { ...ins, code, trace: res.trace, logs: res.logs, error, scene };
}

/** Ejecuta y devuelve lo que el código deja en `r` (el resultado de textBox / measureText). */
function layout(call) {
  const run = exec(`const r = ${call};\nconsole.log(JSON.stringify(r));`);
  if (run.error) throw new Error(run.error.message);
  const log = run.logs.find((l) => l.level === 'log');
  return { r: JSON.parse(JSON.parse(log.text)), run, warns: run.logs.filter((l) => l.level === 'warn').map((l) => l.text) };
}

const LOREM = 'Al jugar esta carta roba dos cartas y gana tres monedas de oro.';

describe('textBox: tamaño y saltos de línea', () => {
  it('por defecto respeta el tamaño y reparte por palabras', () => {
    const { r, warns } = layout(`textBox([0, 0, 200, 200], "${LOREM}", { size: 20 })`);
    expect(r.size).toBe(20);
    expect(r.shrunk).toBe(false);
    expect(r.fits).toBe(true);
    expect(r.lineCount).toBeGreaterThan(1);
    for (const l of r.lines) expect(l.width).toBeLessThanOrEqual(200);
    expect(r.lines.map((l) => l.text).join(' ')).toBe(LOREM);
    expect(warns).toEqual([]);
  });

  it('si no cabe, se sale de la caja y avisa (sin cambiar el tamaño)', () => {
    const { r, warns } = layout(`textBox([0, 0, 200, 40], "${LOREM}", { size: 20 })`);
    expect(r.size).toBe(20);
    expect(r.fits).toBe(false);
    expect(r.overflow).toBe(true);
    expect(r.bounds.h).toBeGreaterThan(40);
    expect(warns[0]).toMatch(/no cabe en el alto de la caja \(40\).*se sale de la caja/);
  });

  it("fit 'shrink' reduce hasta que cabe y nunca agranda", () => {
    const { r } = layout(`textBox([0, 0, 200, 60], "${LOREM}", { size: 20, fit: 'shrink' })`);
    expect(r.fits).toBe(true);
    expect(r.shrunk).toBe(true);
    expect(r.size).toBeLessThan(20);
    expect(r.size).toBeGreaterThanOrEqual(10);
    expect((r.size * 2) % 1).toBe(0); // pasos de 0,5 px
    // medio punto más ya no cabría
    const { r: big } = layout(`measureText([0, 0, 200, 60], "${LOREM}", { size: ${r.size + 0.5} })`);
    expect(big.fits).toBe(false);
    const { r: small } = layout(`textBox([0, 0, 400, 400], "Hola", { size: 20, fit: 'shrink' })`);
    expect(small.size).toBe(20);
  });

  it('shrink no baja de minSize (por defecto, la mitad) y avisa', () => {
    const { r, warns } = layout(`textBox([0, 0, 100, 20], "${LOREM}", { size: 20, fit: 'shrink' })`);
    expect(r.size).toBe(10);
    expect(r.fits).toBe(false);
    expect(warns[0]).toMatch(/ni con el tamaño mínimo \(minSize: 10\)/);
  });

  it("fit 'fit' busca el mayor tamaño que cabe", () => {
    const { r } = layout(`textBox([0, 0, 300, 100], "DRAGÓN", { fit: 'fit', maxLines: 1 })`);
    expect(r.fits).toBe(true);
    expect(r.size).toBeGreaterThan(30);
    expect(r.lines[0].width).toBeLessThanOrEqual(300);
    const { r: more } = layout(`measureText([0, 0, 300, 100], "DRAGÓN", { size: ${r.size + 0.5}, maxLines: 1 })`);
    expect(more.fits).toBe(false);
  });

  it('maxLines cuenta como no caber', () => {
    const { r } = layout(`textBox([0, 0, 200, 500], "${LOREM}", { size: 20, maxLines: 2, fit: 'shrink' })`);
    expect(r.lineCount).toBeLessThanOrEqual(2);
    expect(r.fits).toBe(true);
  });

  it("wrap 'word' no parte palabras; 'anywhere' sí", () => {
    const w = layout(`textBox([0, 0, 60, 200], "Supercalifragilístico", { size: 20 })`);
    expect(w.r.lineCount).toBe(1);
    expect(w.r.fits).toBe(false);
    expect(w.warns[0]).toMatch(/una palabra más ancha que la caja/);
    const a = layout(`textBox([0, 0, 60, 200], "Supercalifragilístico", { size: 20, wrap: 'anywhere' })`);
    expect(a.r.lineCount).toBeGreaterThan(2);
    expect(a.r.fits).toBe(true);
    expect(a.r.lines.map((l) => l.text).join('')).toBe('Supercalifragilístico');
  });

  it("wrap 'none' y \\n: solo salta donde hay saltos", () => {
    const { r } = layout(`textBox([0, 0, 50, 200], "uno dos\\ntres", { wrap: 'none', warn: false })`);
    expect(r.lines.map((l) => l.text)).toEqual(['uno dos', 'tres']);
  });

  it('el espacio que no se rompe une palabras y el guion opcional solo se ve al cortar', () => {
    const nb = layout(`textBox([0, 0, 75, 200], "gana 2\\u00a0cartas", { size: 16 })`);
    expect(nb.r.lines.map((l) => l.text)).toEqual(['gana', '2\\u00a0cartas'.replace('\\u00a0', '\u00a0')]);
    const shy = layout(`textBox([0, 0, 70, 200], "extra\\u00adordinario", { size: 16 })`);
    expect(shy.r.lines.map((l) => l.text)).toEqual(['extra-', 'ordinario']);
    const whole = layout(`textBox([0, 0, 400, 200], "extra\\u00adordinario", { size: 16 })`);
    expect(whole.r.lines.map((l) => l.text)).toEqual(['extraordinario']);
  });

  it('varios espacios cuentan como uno', () => {
    const { r } = layout(`textBox([0, 0, 400, 100], "a    b\\tc")`);
    expect(r.lines[0].text).toBe('a b c');
  });
});

describe('textBox: lo que no cabe', () => {
  it("overflow 'ellipsis' corta con «…» y deja el resto en rest", () => {
    const { r, warns } = layout(`textBox([0, 0, 200, 50], "${LOREM}", { size: 20, overflow: 'ellipsis' })`);
    expect(r.fits).toBe(false);
    expect(r.overflow).toBe(false);
    expect(r.truncated).toBe(true);
    expect(r.lineCount).toBe(2);
    expect(r.lines[1].text.endsWith('…')).toBe(true);
    expect(r.lines[1].width).toBeLessThanOrEqual(200);
    expect(r.rest.length).toBeGreaterThan(0);
    expect(warns[0]).toMatch(/cortado con «…»/);
  });

  it("overflow 'clip' dibuja solo las líneas completas y rest sigue en otra caja", () => {
    const { r } = layout(`textBox([0, 0, 200, 50], "${LOREM}", { size: 20, overflow: 'clip', warn: false })`);
    expect(r.lineCount).toBe(2);
    expect(r.truncated).toBe(true);
    const shown = r.lines.map((l) => l.text).join(' ');
    expect(`${shown} ${r.rest}`).toBe(LOREM);
    const run = exec(`const a = textBox([0, 0, 200, 50], "${LOREM}", { size: 20, overflow: 'clip', warn: false });\ntextBox([0, 60, 200, 100], a.rest, { size: 20 });`);
    expect(run.scene.items.filter((i) => i.kind === 'text')).toHaveLength(2);
    expect(run.scene.items[0].clip).toEqual({ x: 0, y: 0, w: 200, h: 50 });
  });

  it('rest conserva los saltos de párrafo', () => {
    const { r } = layout(`textBox([0, 0, 300, 25], "Uno\\nDos\\nTres", { size: 20, overflow: 'clip', warn: false })`);
    expect(r.lines.map((l) => l.text)).toEqual(['Uno']);
    expect(r.rest).toBe('Dos\nTres');
  });
});

describe('textBox: alineación y medidas', () => {
  it('alineación horizontal y justificado', () => {
    const c = layout(`textBox([10, 0, 200, 100], "Hola", { size: 20, align: 'center' })`).r.lines[0];
    expect(c.x + c.width / 2).toBeCloseTo(110, 2);
    const rt = layout(`textBox([10, 0, 200, 100], "Hola", { size: 20, align: 'right' })`).r.lines[0];
    expect(rt.x + rt.width).toBeCloseTo(210, 2);
    const j = layout(`textBox([0, 0, 200, 300], "${LOREM}", { size: 20, align: 'justify' })`).r;
    for (const l of j.lines.slice(0, -1)) expect(l.width).toBeCloseTo(200, 2);
    expect(j.lines.at(-1).width).toBeLessThan(200);
  });

  it('alineación vertical: top, middle, bottom y padding', () => {
    const top = layout(`textBox([0, 0, 200, 100], "Hola", { size: 20 })`).r;
    expect(top.bounds.y).toBe(0);
    expect(top.bounds.h).toBe(24); // 1 línea × 20 × 1.2
    const mid = layout(`textBox([0, 0, 200, 100], "Hola", { size: 20, valign: 'middle' })`).r;
    expect(mid.bounds.y).toBeCloseTo(38, 3);
    const bot = layout(`textBox([0, 0, 200, 100], "Hola", { size: 20, valign: 'bottom', padding: 10 })`).r;
    expect(bot.bounds.y + bot.bounds.h).toBeCloseTo(90, 3);
    expect(bot.box).toEqual({ x: 10, y: 10, w: 180, h: 80 });
  });

  it('espacio entre párrafos e interlineado', () => {
    const a = layout(`textBox([0, 0, 300, 300], "Uno\\nDos", { size: 20, lineHeight: 1.5, paragraphSpacing: 0.5 })`).r;
    expect(a.bounds.h).toBe(20 * 1.5 * 2 + 10);
    expect(a.lines[1].y - a.lines[0].y).toBe(40);
  });

  it('un punto como caja: texto sin caja con la y en la línea base', () => {
    const { r } = layout(`textBox([50, 100], "Hola mundo", { size: 20 })`);
    expect(r.lines[0].y).toBe(100);
    expect(r.lines[0].x).toBe(50);
    const c = layout(`textBox([50, 100], "Hola", { size: 20, align: 'center' })`).r.lines[0];
    expect(c.x + c.width / 2).toBeCloseTo(50, 3);
  });

  it('end: final de la última línea; el espaciado entre letras ensancha', () => {
    const a = layout(`textBox([0, 0, 400, 100], "Hola", { size: 20 })`).r;
    expect(a.end[0]).toBeCloseTo(a.lines[0].width, 3);
    expect(a.end[1]).toBe(a.lines[0].y);
    const b = layout(`textBox([0, 0, 400, 100], "Hola", { size: 20, letterSpacing: 0.1 })`).r;
    expect(b.lines[0].width).toBeCloseTo(a.lines[0].width + 3 * 2, 3);
  });

  it('el interletraje acerca «AV»', () => {
    const av = layout(`measureText([0, 0], "AV", { size: 100 })`).r.lines[0].width;
    const a = layout(`measureText([0, 0], "A", { size: 100 })`).r.lines[0].width;
    const v = layout(`measureText([0, 0], "V", { size: 100 })`).r.lines[0].width;
    expect(av).toBeLessThan(a + v);
  });

  it('measureText no dibuja', () => {
    const run = exec('measureText([0, 0, 100, 100], "Hola");');
    expect(run.trace.filter((e) => e.op === 'textBox')).toHaveLength(0);
  });
});

describe('textBox: tipografía, estilo y errores', () => {
  it('font() es un estado que se guarda con push() y pop()', () => {
    const run = exec('font({ family: "serif", size: 30, weight: "bold" });\npush();\nfont({ style: "italic" });\ntextBox([0, 0], "a");\npop();\ntextBox([0, 50], "b");');
    const [a, b] = run.scene.items.filter((i) => i.kind === 'text');
    expect(a.face).toBe('serif-700-italic');
    expect(b.face).toBe('serif-700-normal');
    expect(b.size).toBe(30);
  });

  it('negro por defecto y sin el contorno global; hereda fill()', () => {
    const run = exec('stroke("red");\ntextBox([0, 0], "a");\nfill("blue");\ntextBox([0, 50], "b");\ntextBox([0, 90], "c", { stroke: "green", fill: null });');
    const [a, b, c] = run.scene.items.filter((i) => i.kind === 'text');
    expect(a.style.fill).toBe('#000000');
    expect(a.style.stroke).toBeNull();
    expect(b.style.fill).toBe('blue');
    expect(c.style.stroke).toBe('green');
    expect(c.style.fill).toBeNull();
  });

  it('text() de la biblioteca: tirador en pos y estilo propio en sus opciones', () => {
    const code = 'text([40, 60], "Hola", { size: 30 });';
    const run = exec(code);
    const item = run.scene.items.find((i) => i.kind === 'text');
    expect(item.lines[0].y).toBe(60);
    expect(item.handleCall?.fn ?? run.scene.hcalls?.[0]?.fn).toBe('text');
    const edits = setStyleLocal(item, 'fill', '#ff0000', run);
    expect(applyEdits(code, edits)).toBe('text([40, 60], "Hola", { size: 30, fill: "#ff0000" });');
  });

  it('errores claros', () => {
    expect(exec('textBox([0, 0, 10, 10], "a", { tamaño: 3 });').error.message).toMatch(/opción desconocida "tamaño"/);
    expect(exec('textBox([0, 0, 10, 10], "a", { family: "Comic" });').error.message).toMatch(/fuente desconocida.*'sans' \(Inter\)/);
    expect(exec('textBox([0, 0, 10, null], "a", { fit: "fit" });').error.message).toMatch(/necesita una caja con ancho y alto/);
    expect(exec('textBox([0, 0, 10, 10], 5);').error).toBeNull();
    expect(exec('textBox([0, 0, 10, 10], {});').error.message).toMatch(/el texto debe ser una cadena/);
    expect(exec('textBox([0, 0, 10], "a");').error.message).toMatch(/la caja debe ser/);
    expect(exec('textBox([0, 0, 10, 10], "a", { align: "middle" });').error.message).toMatch(/align debe ser 'left', 'center', 'right', 'justify'/);
  });

  it('avisa de los caracteres que la fuente no tiene', () => {
    const { warns } = layout('textBox([0, 0], "Hola ★")');
    expect(warns[0]).toMatch(/la fuente no tiene «★»/);
  });
});

describe('textBox: marcado (markup: true)', () => {
  const items = (run) => run.scene.items.filter((i) => i.kind === 'text');

  it('sin markup, las marcas son texto literal', () => {
    const { r } = layout('textBox([0, 0], "**hola** *a*")');
    expect(r.lines[0].text).toBe('**hola** *a*');
  });

  it('negrita y cursiva cambian de cara y de medidas; las marcas no se dibujan', () => {
    const { r } = layout('textBox([0, 0], "**Hola** y *adiós*", { markup: true, size: 20 })');
    expect(r.lines[0].text).toBe('Hola y adiós');
    const plain = layout('measureText([0, 0], "Hola y adiós", { size: 20 })').r;
    expect(r.lines[0].width).not.toBeCloseTo(plain.lines[0].width, 1);
    const run = exec('textBox([0, 0], "**a** *b* ***c***", { markup: true });');
    const it = items(run)[0];
    expect(it.styles.map((s) => s.face)).toEqual(['sans-400-normal', 'sans-700-normal', 'sans-400-italic', 'sans-700-italic']);
    expect(it.lines[0].runs).toEqual([[0, 1], [1, 0], [2, 2], [3, 0], [4, 3]]); // los espacios, sin estilo
  });

  it('colores (anidables), tachado y subrayado', () => {
    const run = exec('textBox([0, 0], "{red|rojo {#00f|azul} rojo} ~~no~~ __sí__", { markup: true, size: 20 });');
    const it = items(run)[0];
    expect(it.lines[0].t).toBe('rojo azul rojo no sí');
    const colors = it.lines[0].runs.map(([, s]) => it.styles[s].c);
    expect(colors).toEqual(['red', '#00f', 'red', null, null, null, null]);
    const deco = it.lines[0].deco;
    expect(deco).toHaveLength(2);
    const [u, st] = [deco.find((d) => d[2] > 0), deco.find((d) => d[2] < 0)];
    expect(u[1] - u[0]).toBeGreaterThan(10); // subraya «sí»
    expect(st[1] - st[0]).toBeGreaterThan(10); // tacha «no»
  });

  it('\\ escribe las marcas tal cual; llaves sin color son texto', () => {
    const { r } = layout('textBox([0, 0], "5 \\\\* 3 = {15} y \\\\{a|b}", { markup: true })');
    expect(r.lines[0].text).toBe('5 * 3 = {15} y {a|b}');
  });

  it('avisa de las marcas sin cerrar', () => {
    const { warns } = layout('textBox([0, 0], "**sin cerrar", { markup: true })');
    expect(warns[0]).toMatch(/marcado sin cerrar: «\*\*»/);
  });

  it('rest conserva el marcado para seguir en otra caja', () => {
    const { r } = layout('textBox([0, 0, 300, 25], "**Uno dos**\\nTres {red|cuatro}", { markup: true, size: 20, overflow: "clip", warn: false })');
    expect(r.lines.map((l) => l.text)).toEqual(['Uno dos']);
    expect(r.rest).toBe('Tres {red|cuatro}');
    const { r: r2 } = layout('textBox([0, 0, 60, 25], "**uno dos tres**", { markup: true, size: 20, overflow: "clip", warn: false })');
    expect(r2.rest).toBe('**dos tres**');
  });

  it('una palabra con dos estilos no se parte entre ellos', () => {
    const { r } = layout('textBox([0, 0, 45, 200], "ab**cd** ef", { markup: true, size: 20 })');
    expect(r.lines[0].text).toBe('abcd');
  });
});

describe('textBox: iconos en línea ({:nombre:})', () => {
  const ICON = 'icons: { m: (c, i) => { fill(i.color); rect(c, c.w, c.h); }, ancho: { draw: (c) => rect(c, c.w, c.h), width: 2 } }';

  it('el icono ocupa su ancho (1 em, o width) y se dibuja en su caja', () => {
    const { r, run } = layout(`textBox([10, 20], "a{:m:}b{:ancho:}", { markup: true, size: 20, valign: "top", ${ICON} })`);
    const a = layout('measureText([10, 20], "ab", { size: 20 })').r;
    expect(r.lines[0].width).toBeCloseTo(a.lines[0].width + 20 + 40, 1);
    const rects = run.scene.items.filter((i) => i.kind === 'path');
    expect(rects).toHaveLength(2);
    const t = run.scene.items.find((i) => i.kind === 'text');
    const [x0, , x1] = t.lines[0].gx;
    // la x del primer icono es la de su hueco en la línea
    expect(t.lines[0].icons.map((ic) => ic.name)).toEqual(['m', 'ancho']);
    expect(t.lines[0].icons[0].x).toBeCloseTo(x1 - 20, 1);
    expect(x0).toBe(0);
  });

  it('la caja del icono va a la altura de las mayúsculas y recibe color, tamaño y nombre', () => {
    const run = exec('fill("navy");\ntextBox([0, 0], "x{:m:} {red|{:m:}}", { markup: true, size: 20, icons: { m: (c, i) => console.log(JSON.stringify([c, i])) } });');
    const [[c1, i1], [, i2]] = run.logs.map((l) => JSON.parse(JSON.parse(l.text)));
    expect(c1.h).toBe(20);
    expect(c1.y + c1.h).toBeGreaterThan(0); // baja algo por debajo de la línea base (y = 0)
    expect(c1.y).toBeLessThan(-14);
    expect(c1.cx).toBeCloseTo(c1.x + c1.w / 2, 2);
    expect(i1).toEqual({ name: 'm', size: 20, color: 'navy', line: 0, index: 0 });
    expect(i2.color).toBe('red');
    expect(i2.index).toBe(1);
  });

  it('cada icono se dibuja entre push() y pop(): su fill no se escapa', () => {
    const run = exec(`textBox([0, 0], "{:m:}", { markup: true, icons: { m: (c) => { fill("red"); rect(c, c.w, c.h); } } });\nrect([0, 50], 10, 10);`);
    const rects = run.scene.items.filter((i) => i.kind !== 'text');
    expect(rects[0].style.fill).toBe('red');
    expect(rects[1].style.fill).toBe('#ffffff');
  });

  it('el icono va pegado a su palabra al saltar de línea', () => {
    const { r } = layout(`textBox([0, 0, 90, 200], "uno dos{:m:} tres", { markup: true, size: 20, ${ICON} })`);
    expect(r.lines.map((l) => l.text)).toEqual(['uno', 'dos\ufffc', 'tres']);
  });

  it('un icono desconocido se escribe tal cual y avisa', () => {
    const { r, warns } = layout(`textBox([0, 0], "gana {:oro:}", { markup: true, ${ICON} })`);
    expect(r.lines[0].text).toBe('gana {:oro:}');
    expect(warns.join()).toMatch(/icono desconocido «oro».*definidos: m, ancho/);
  });

  it('rest conserva los iconos como {:nombre:}', () => {
    const { r } = layout(`textBox([0, 0, 300, 25], "uno\\n{:m:} dos", { markup: true, size: 20, overflow: "clip", warn: false, ${ICON} })`);
    expect(r.rest).toBe('{:m:} dos');
  });

  it('measureText mide los iconos pero no los dibuja', () => {
    const { r, run } = layout(`measureText([0, 0], "a{:ancho:}", { markup: true, size: 10, ${ICON} })`);
    expect(r.lines[0].width).toBeGreaterThan(20);
    expect(run.scene.items).toHaveLength(0);
  });

  it('errores claros en icons', () => {
    expect(() => layout('textBox([0, 0], "a", { markup: true, icons: { m: 3 } })')).toThrow(/icons\.m debe ser una función/);
    expect(() => layout('textBox([0, 0], "a", { icons: { m: () => {} } })')).toThrow(/markup: true/);
    expect(() => layout('textBox([0, 0], "a", { markup: true, icons: { m: { draw: () => {}, width: 0 } } })')).toThrow(/width/);
  });
});

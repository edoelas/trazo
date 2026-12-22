// La paleta: una sola fuente (las variables CSS del tema). Se comprueba que
// cada tema la define entera, que no se usan variables que no existen y que no
// quedan colores escritos a mano fuera de los temas, ni en el visor ni en el editor.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { alpha, viewerTheme, editorTheme } from '../src/palette.js';

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const COLORS = ['bg', 'panel', 'panel-2', 'field', 'hover', 'sel', 'line', 'zone', 'edge', 'muted', 'text', 'ink', 'accent', 'accent-dark', 'dim', 'mark', 'warn', 'error', 'logo', 'guide'];
const SYNTAX = ['syn-kw', 'syn-str'];

/** El bloque { … } de un selector de tema. */
function block(selector) {
  const i = css.indexOf(`${selector} {`);
  expect(i, selector).toBeGreaterThanOrEqual(0);
  return css.slice(i, css.indexOf('\n}', i));
}
const defines = (b, name) => new RegExp(`\\n\\s*--${name}:`).test(b);
// los temas van al principio, hasta el tamaño grande
const themesEnd = css.indexOf(":root[data-size='large']");

describe('paleta', () => {
  it('cada tema define todos los colores (el coloreado del código, solo claro y oscuro)', () => {
    const themes = { claro: ':root', oscuro: ":root[data-theme='dark']", contraste: ":root[data-contrast='high']", 'contraste claro': ":root[data-contrast='high'][data-theme='light']" };
    for (const [name, sel] of Object.entries(themes)) {
      const b = block(sel);
      const missing = COLORS.filter((c) => !defines(b, c));
      expect(missing, name).toEqual([]);
      if (name === 'claro' || name === 'oscuro') expect(SYNTAX.filter((c) => !defines(b, c)), name).toEqual([]);
    }
  });

  it('no se usa ninguna variable que no esté definida', () => {
    const defined = new Set([...css.matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1]));
    const used = new Set([...css.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]));
    // las que se dan desde JavaScript o tienen valor por defecto en el var()
    const fromJs = new Set(['cols', 'left', 'w', 'd', 'app-h', 'key-size']);
    expect([...used].filter((u) => !defined.has(u) && !fromJs.has(u))).toEqual([]);
  });

  it('fuera de los temas no hay colores escritos a mano', () => {
    const rest = css.slice(themesEnd).replace(/\/\*[\s\S]*?\*\//g, '');
    const literals = [...rest.matchAll(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi)].map((m) => m[0]);
    expect(literals).toEqual([]);
  });

  it('alpha añade la transparencia en hexadecimal', () => {
    expect(alpha('#3d6690', 0.22)).toBe('#3d669038');
    expect(alpha('#fff', 1)).toBe('#ffffffff');
    expect(alpha('#000000', 0)).toBe('#00000000');
    expect(alpha('red', 0.5)).toBe('red'); // lo que no es hexadecimal, tal cual
  });

  it('el visor y el editor solo usan colores de la paleta (o con transparencia)', () => {
    const p = { dark: false, contrast: false, lineW: 1 };
    COLORS.concat(SYNTAX).forEach((c, i) => (p[c.replace(/-(\w)/g, (_, x) => x.toUpperCase())] = `#${(0x102030 + i * 0x050403).toString(16).padStart(6, '0')}`));
    const ok = new Set(Object.values(p).filter((v) => typeof v === 'string').map((v) => v.toLowerCase()));
    const isPalette = (v) => ok.has(v.toLowerCase()) || ok.has(v.toLowerCase().slice(0, 7)) || v === '#00000000';
    for (const dark of [false, true]) {
      const q = { ...p, dark };
      const vt = viewerTheme(q);
      for (const [k, v] of Object.entries(vt)) if (typeof v === 'string') expect(isPalette(v), `visor.${k} = ${v}`).toBe(true);
      const et = editorTheme(q);
      for (const [k, v] of Object.entries(et.colors)) expect(isPalette(v), `editor.${k} = ${v}`).toBe(true);
      for (const r of et.rules) expect(isPalette(`#${r.foreground}`), `editor.${r.token}`).toBe(true);
      expect(et.base).toBe(dark ? 'vs-dark' : 'vs');
    }
  });
});

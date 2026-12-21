import { describe, it, expect } from 'vitest';
import { shareHash, shareUrl, readShareHash } from '../src/share.js';
import { EXAMPLES } from '../src/examples.js';

describe('compartir con un enlace', () => {
  it('ida y vuelta: el código y el nombre llegan iguales', async () => {
    const code = 'circle([100, 100], 50, { fill: "#e07a5f" });\n// acentos, eñes y emojis: ¿sí? 🎨\n';
    const h = await shareHash(code, 'Mi dibujo ñ');
    expect(h).toMatch(/^code=[A-Za-z0-9_-]+&name=Mi%20dibujo%20%C3%B1$/);
    expect(await readShareHash('#' + h)).toEqual({ code, name: 'Mi dibujo ñ' });
    // sin nombre
    expect(await readShareHash(await shareHash('rect([0, 0], 10, 10);'))).toEqual({ code: 'rect([0, 0], 10, 10);', name: '' });
  });

  it('todos los ejemplos van y vuelven, comprimidos (el enlace es más corto que el código)', async () => {
    for (const ex of EXAMPLES) {
      const h = await shareHash(ex.code, ex.title);
      expect((await readShareHash(h)).code).toBe(ex.code);
      expect(h.length).toBeLessThan(ex.code.length);
    }
  });

  it('la dirección es la de la página, sin su # ni su ?', async () => {
    const url = await shareUrl({ origin: 'https://ejemplo.org', pathname: '/trazo/' }, 'x', 'A');
    expect(url).toMatch(/^https:\/\/ejemplo\.org\/trazo\/#code=[A-Za-z0-9_-]+&name=A$/);
  });

  it('un # que no es un enlace compartido: null; uno roto: un error que lo explica', async () => {
    expect(await readShareHash('')).toBeNull();
    expect(await readShareHash('#otra-cosa')).toBeNull();
    const h = await shareHash(EXAMPLES[0].code);
    await expect(readShareHash(h.slice(0, h.length / 2))).rejects.toThrow(/incompleto o dañado/);
    await expect(readShareHash('#code=%%%')).rejects.toThrow(/incompleto o dañado/);
  });
});

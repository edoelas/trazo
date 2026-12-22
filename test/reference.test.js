import { describe, it, expect } from 'vitest';
import { referenceHtml, matchesSearch } from '../src/ui/reference.js';
import { REFERENCE } from '../src/api.d.js';

describe('referencia de la API', () => {
  it('pinta todas las funciones, con las llamadas de las descripciones como código', () => {
    const { html, total } = referenceHtml(REFERENCE);
    expect(total).toBeGreaterThan(50);
    expect((html.match(/class="ref-fn"/g) || []).length).toBe(total);
    expect(html).toMatch(/<b>circle<\/b>/);
    expect(html).toMatch(/<code>point\(/);
  });

  it('busca cada palabra en cualquier orden', () => {
    expect(matchesSearch('circle centro radio', 'radio circle')).toBe(true);
    expect(matchesSearch('circle centro radio', 'circle elipse')).toBe(false);
    expect(matchesSearch('circle', '  ')).toBe(true);
  });
});

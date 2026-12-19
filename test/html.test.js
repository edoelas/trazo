import { describe, it, expect } from 'vitest';
import { escapeHtml } from '../src/html.js';

describe('escapeHtml', () => {
  it('escapa lo que rompería el HTML, también dentro de un atributo', () => {
    expect(escapeHtml(`a<b>&"c"'d'`)).toBe('a&lt;b&gt;&amp;&quot;c&quot;&#39;d&#39;');
  });
  it('acepta cualquier valor', () => {
    expect(escapeHtml(3)).toBe('3');
  });
});

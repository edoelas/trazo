import { describe, it, expect } from 'vitest';
import { llmsTxt, llmsFull, mdSection } from '../src/llms.js';
import { REFERENCE, signature } from '../src/api.d.js';

const all = REFERENCE.flatMap((p) => p.groups.flatMap((g) => g.entries));

describe('llms.txt: documentación para asistentes de IA', () => {
  it('llms.txt sigue el formato: título, resumen citado, enlaces y el índice de toda la API', () => {
    const t = llmsTxt();
    expect(t.startsWith('# Trazo\n\n> ')).toBe(true);
    expect(t).toContain('[llms-full.txt](llms-full.txt)');
    expect(t).toContain('## Reglas para escribir un dibujo');
    for (const e of all) expect(t).toContain(`\`${signature(e)}\``);
  });

  it('llms-full.txt: reglas, guía del README, referencia completa y ejemplos', () => {
    const t = llmsFull();
    for (const e of all) expect(t).toContain(`#### \`${signature(e)}\``);
    expect(t).toContain('### Restricciones: el dibujo entero es un boceto');
    expect(t).toContain('keepDistance(a, b, 200, { print: true })');
    expect(t).not.toContain('### Restricciones desde el visor'); // lo de la interfaz no
    expect(t).not.toContain('## Qué se puede hacer');
    expect(t).toMatch(/# Ejemplos\n\n## Primeros pasos[\s\S]*```js\n/);
    expect(t).not.toMatch(/undefined|\[object Object\]/);
  });

  it('mdSection corta en el siguiente título de su nivel, salta subsecciones y respeta los bloques de código', () => {
    const md = '# A\nuno\n## B\ndos\n```\n# no es título\n```\n### C\ntres\n### D\ncuatro\n## E\ncinco';
    expect(mdSection(md, 'B')).toBe('## B\ndos\n```\n# no es título\n```\n### C\ntres\n### D\ncuatro');
    expect(mdSection(md, 'B', ['C'])).toBe('## B\ndos\n```\n# no es título\n```\n### D\ncuatro');
    expect(() => mdSection(md, 'Z')).toThrow(/no tiene la sección «Z»/);
  });
});

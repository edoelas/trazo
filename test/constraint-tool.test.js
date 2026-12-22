import { describe, it, expect } from 'vitest';
import { formsText } from '../src/ui/constraint-tool.js';
import { CONSTRAINT_TOOLS } from '../src/core/constraints.js';

describe('herramienta Restricción: qué se puede elegir', () => {
  it('lo dice en palabras, con los repetidos juntos', () => {
    expect(formsText('horizontal')).toBe('un lado o dos puntos');
    expect(formsText('midpoint')).toBe('un punto y un lado');
    expect(formsText('distance')).toBe('un lado, dos puntos, un punto y un lado o dos lados');
  });
  it('todas las herramientas tienen texto', () => {
    for (const k of Object.keys(CONSTRAINT_TOOLS)) expect(formsText(k), k).toMatch(/^(un|una|dos) /);
  });
});

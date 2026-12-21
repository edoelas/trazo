// Campos numéricos del panel de detalles: lo que se escribe y lo que da un arrastre.
import { describe, it, expect } from 'vitest';
import { parseNumber, dragValue } from '../src/fields.js';

describe('parseNumber', () => {
  it('lee números con punto o coma decimal', () => {
    expect(parseNumber('12')).toBe(12);
    expect(parseNumber(' -3.5 ')).toBe(-3.5);
    expect(parseNumber('2,25')).toBe(2.25);
    expect(parseNumber('1e3')).toBe(1000);
  });
  it('admite cuentas sencillas', () => {
    expect(parseNumber('2*16')).toBe(32);
    expect(parseNumber('(10 + 5) / 3')).toBe(5);
    expect(parseNumber('100 - 2*3')).toBe(94);
  });
  it('rechaza lo que no es un número (sin ejecutar nada)', () => {
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('alert(1)')).toBeNull();
    expect(parseNumber('2*')).toBeNull();
    expect(parseNumber('1/0')).toBeNull();
    expect(parseNumber('e')).toBeNull();
  });
});

describe('dragValue', () => {
  it('un paso por píxel', () => {
    expect(dragValue(10, 5)).toBe(15);
    expect(dragValue(10, -12)).toBe(-2);
    expect(dragValue(1, 3, { step: 0.5 })).toBe(2.5);
  });
  it('Mayús: una décima de paso, sin errores de coma flotante', () => {
    expect(dragValue(10, 3, { fine: true })).toBe(10.3);
    expect(dragValue(0.1, 2, { step: 0.1, fine: true })).toBe(0.12);
  });
  it('Ctrl: a saltos de diez pasos', () => {
    expect(dragValue(10, 7, { snap: true })).toBe(20);
    expect(dragValue(10, 3, { snap: true })).toBe(10);
  });
  it('no baja del mínimo', () => {
    expect(dragValue(5, -20, { min: 0 })).toBe(0);
  });
});

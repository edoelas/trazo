import { describe, it, expect } from 'vitest';
import { loadSettings, saveSettingsTo, DEFAULT_SETTINGS, SETTINGS_KEY } from '../src/ui/settings.js';

const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { get: (k) => m.get(k) ?? null, set: (k, v) => (m.set(k, v), true), m };
};

describe('ajustes guardados', () => {
  it('sin nada guardado, los de partida', () => {
    expect(loadSettings(memory())).toEqual(DEFAULT_SETTINGS());
  });

  it('lo guardado manda, y se recupera tal cual', () => {
    const store = memory();
    saveSettingsTo(store, { ...DEFAULT_SETTINGS(), grid: false, theme: 'dark', themeChosen: true });
    const s = loadSettings(store);
    expect(s.grid).toBe(false);
    expect(s.theme).toBe('dark');
  });

  it('un tema que no se eligió a mano sigue al sistema', () => {
    expect(loadSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ theme: 'dark' }) })).theme).toBe('system');
  });

  it('los ajustes de versiones anteriores se traducen', () => {
    expect(loadSettings(memory({ 'trazo.view': JSON.stringify({ grid: false }) })).grid).toBe(false);
    const s = loadSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ max: 'view' }) }));
    expect(s.work).toBe('view');
    expect('max' in s).toBe(false);
    expect(loadSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ minView: true }) })).work).toBe('code');
    expect(loadSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ work: 'raro' }) })).work).toBe('both');
  });

  it('lo guardado roto no impide arrancar', () => {
    expect(loadSettings(memory({ [SETTINGS_KEY]: '{roto' })).grid).toBe(true);
  });
});

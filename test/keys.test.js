import { describe, it, expect } from 'vitest';
import { parseKey, matchKey, keyHtml, zoneOf, findBinding, conflicts, keysHelpHtml } from '../src/ui/keys.js';

// un KeyboardEvent mínimo
const ev = (key, mods = {}) => ({ key, code: /^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
// un elemento mínimo: closest(sel) encuentra el ancestro si su selector está en la lista
const el = (...inside) => ({ closest: (sel) => (sel.split(',').some((s) => inside.includes(s.trim())) ? {} : null) });
const noDialog = { querySelector: () => null };

describe('parseKey y matchKey', () => {
  it('lee modificadores y nombres en español', () => {
    expect(parseKey('Ctrl+Mayús+Z')).toEqual({ mod: true, shift: true, alt: false, key: 'Z' });
    expect(parseKey('Supr').key).toBe('Delete');
    expect(parseKey('Esc').key).toBe('Escape');
    expect(parseKey('Ctrl+,')).toEqual({ mod: true, shift: false, alt: false, key: ',' });
  });

  it('una letra sola no salta con Mayús, Ctrl ni Alt', () => {
    expect(matchKey('R', ev('r'))).toBe(true);
    expect(matchKey('R', ev('R', { shiftKey: true }))).toBe(false);
    expect(matchKey('Mayús+R', ev('R', { shiftKey: true }))).toBe(true);
    expect(matchKey('R', ev('r', { ctrlKey: true }))).toBe(false);
    expect(matchKey('R', ev('r', { altKey: true }))).toBe(false);
  });

  it('Ctrl es Ctrl o ⌘', () => {
    expect(matchKey('Ctrl+J', ev('j', { ctrlKey: true }))).toBe(true);
    expect(matchKey('Ctrl+J', ev('j', { metaKey: true }))).toBe(true);
    expect(matchKey('Ctrl+Z', ev('Z', { ctrlKey: true, shiftKey: true }))).toBe(false);
  });

  it('las letras van por la letra escrita, no por la posición de la tecla', () => {
    // en un teclado AZERTY, la tecla de la A está donde la Q del inglés
    expect(matchKey('A', { ...ev('a'), code: 'KeyQ' })).toBe(true);
    expect(matchKey('Q', { ...ev('a'), code: 'KeyQ' })).toBe(false);
  });

  it('un símbolo que necesita Mayús (?) no exige ni prohíbe Mayús', () => {
    expect(matchKey('?', ev('?', { shiftKey: true }))).toBe(true);
    expect(matchKey('?', ev('?'))).toBe(true);
  });

  it('las teclas con nombre comprueban Mayús', () => {
    expect(matchKey('Supr', ev('Delete'))).toBe(true);
    expect(matchKey('Retroceso', ev('Backspace'))).toBe(true);
    expect(matchKey('Intro', ev('Enter', { shiftKey: true }))).toBe(false);
  });

  it('se enseñan como teclas sueltas', () => {
    expect(keyHtml('Ctrl+Mayús+D')).toBe('<kbd>Ctrl</kbd>+<kbd>Mayús</kbd>+<kbd>D</kbd>');
  });
});

describe('zonas: dónde está el foco', () => {
  it('el código, los campos, los widgets con teclas propias y lo demás', () => {
    expect(zoneOf(el('.monaco-editor', 'textarea'), noDialog)).toBe('editor');
    expect(zoneOf(el('input'), noDialog)).toBe('text');
    expect(zoneOf(el('#doc-tabs'), noDialog)).toBe('own');
    expect(zoneOf(el('canvas'), noDialog)).toBe('view');
    expect(zoneOf(el('canvas'), { querySelector: () => ({}) })).toBe('dialog');
  });
});

describe('findBinding', () => {
  const log = [];
  const B = [
    { id: 'run', key: 'Ctrl+Intro', zone: 'all', run: () => log.push('run') },
    { id: 'rulers', key: 'R', run: () => {} },
    { id: 'del', key: 'Supr', also: ['Retroceso'], run: () => {} },
    { id: 'enter', key: 'Intro', when: () => false, run: () => {} },
  ];

  it('las letras, solo fuera del código y de los campos', () => {
    expect(findBinding(B, ev('r'), 'view')?.id).toBe('rulers');
    for (const z of ['editor', 'text', 'own', 'dialog']) expect(findBinding(B, ev('r'), z)).toBeNull();
  });

  it('los de la zona «all», en todas partes', () => {
    for (const z of ['view', 'editor', 'text', 'own', 'dialog']) expect(findBinding(B, ev('Enter', { ctrlKey: true }), z)?.id).toBe('run');
  });

  it('las teclas alternativas y el when', () => {
    expect(findBinding(B, ev('Backspace'), 'view')?.id).toBe('del');
    expect(findBinding(B, ev('Enter'), 'view')).toBeNull();
  });
});

describe('conflicts', () => {
  it('encuentra dos atajos con la misma tecla', () => {
    expect(conflicts([{ id: 'a', key: 'R' }, { id: 'b', key: 'Mayús+R' }, { id: 'c', key: 'R' }])).toEqual([['a', 'c', 'R']]);
    expect(conflicts([{ id: 'a', key: 'Ctrl+Y' }, { id: 'b', key: 'Ctrl+Mayús+Z', also: ['Ctrl+Y'] }])).toHaveLength(1);
  });
  it('los que se separan con when no chocan', () => {
    expect(conflicts([{ id: 'a', key: 'Esc', when: () => true }, { id: 'b', key: 'Esc' }])).toEqual([]);
  });
});

describe('keysHelpHtml', () => {
  it('primero los de todas partes, luego los demás por grupos; sin los que no tienen texto', () => {
    const html = keysHelpHtml([
      { id: 'r', key: 'R', label: 'Rejilla', group: 'Vista' },
      { id: 'run', key: 'Ctrl+Intro', zone: 'all', label: 'Ejecutar', group: 'Ejecutar' },
      { id: 'x', key: 'Esc' },
      { id: 'p', key: 'P', label: 'Punto <a>', group: 'Dibujo' },
    ]);
    expect(html.indexOf('Ejecutar')).toBeLessThan(html.indexOf('Rejilla'));
    expect(html).toContain('<h4 class="help-sub">Vista</h4>');
    expect(html).toContain('Punto &lt;a&gt;');
    expect(html).not.toContain('<kbd>Esc</kbd>');
  });
});

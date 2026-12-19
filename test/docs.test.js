import { describe, it, expect } from 'vitest';
import { DocStore, fileName, ago } from '../src/docs.js';

const mem = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => m.set(k, v), remove: (k) => m.delete(k), m };
};

describe('dibujos guardados', () => {
  it('convierte el código antiguo en «Mi dibujo»', () => {
    const st = mem({ 'trazo.code': 'circle([0, 0], 5);' });
    const d = new DocStore(st);
    const id = d.init('// nuevo');
    expect(d.get(id).name).toBe('Mi dibujo');
    expect(d.load(id)).toBe('circle([0, 0], 5);');
    expect(st.get('trazo.code')).toBeNull();
  });
  it('sin nada guardado crea el primero con el código inicial', () => {
    const d = new DocStore(mem());
    expect(d.load(d.init('// hola'))).toBe('// hola');
  });
  it('recuerda el abierto entre sesiones', () => {
    const st = mem();
    const d = new DocStore(st);
    d.init('a');
    const b = d.create('Otro', 'b');
    d.setCurrent(b);
    expect(new DocStore(st).init('x')).toBe(b);
  });
  it('crear, renombrar, duplicar y borrar (y recuperar)', () => {
    let t = 1;
    const d = new DocStore(mem(), { now: () => t++ });
    const a = d.create('Dibujo', '1');
    const b = d.create('Dibujo', '2');
    expect(d.get(b).name).toBe('Dibujo 2');
    expect(d.rename(a, 'Casa')).toBe(true);
    expect(d.rename(b, 'Casa')).toBe(true);
    expect(d.get(b).name).toBe('Casa 2');
    const c = d.duplicate(a);
    expect(d.get(c).name).toBe('Casa (copia)');
    expect(d.load(c)).toBe('1');
    d.save(a, 'cambiado');
    expect(d.list()[0].id).toBe(a); // el último cambiado, primero
    const gone = d.remove(a);
    expect(d.get(a)).toBeNull();
    d.restore(gone);
    expect(d.load(a)).toBe('cambiado');
  });
  it('las pestañas siguen el orden de creación y lo recuperado vuelve a su sitio', () => {
    let t = 0;
    const d = new DocStore(mem(), { now: () => ++t });
    const [a, b, c] = ['A', 'B', 'C'].map((n) => d.create(n, n));
    d.save(a, 'cambiado'); // cambiar no reordena las pestañas
    expect(d.tabs().map((x) => x.name)).toEqual(['A', 'B', 'C']);
    const gone = d.remove(b);
    expect(d.tabs().map((x) => x.id)).toEqual([a, c]);
    d.restore(gone);
    expect(d.tabs().map((x) => x.name)).toEqual(['A', 'B', 'C']);
    expect(d.get(b)).not.toHaveProperty('index');
    expect(d.load(b)).toBe('B');
  });
  it('un ejemplo sin tocar se reutiliza', () => {
    const d = new DocStore(mem());
    const id = d.create('Rosetón', 'code', { example: 'roseton' });
    expect(d.pristineExample('roseton', 'code').id).toBe(id);
    d.save(id, 'otro');
    expect(d.pristineExample('roseton', 'code')).toBeNull();
  });
  it('nombres de archivo y fechas', () => {
    expect(fileName('Montañas al atardecer')).toBe('montanas-al-atardecer.js');
    expect(fileName('')).toBe('dibujo.js');
    expect(ago(1000, 1000 + 5 * 60000)).toBe('hace 5 min');
  });
});

// Dibujos guardados en el navegador: varios documentos, cada uno con su nombre
// y su código. Antes había un solo código (clave «trazo.code»): la primera vez
// se convierte en el dibujo «Mi dibujo».
//
//   trazo.docs        [{ id, name, updated, example? }]
//   trazo.doc.<id>    código del dibujo
//   trazo.current     id del dibujo abierto
//
// No depende del DOM: recibe un almacén con get/set/remove (localStorage o, en
// los tests, un objeto en memoria).

const LIST = 'trazo.docs';
const CURRENT = 'trazo.current';
const LEGACY = 'trazo.code';
const codeKey = (id) => `trazo.doc.${id}`;

export class DocStore {
  constructor(store, { now = () => Date.now() } = {}) {
    this.store = store;
    this.now = now;
    this.docs = this._read();
  }

  _read() {
    try {
      const v = JSON.parse(this.store.get(LIST) || '[]');
      return Array.isArray(v) ? v.filter((d) => d && typeof d.id === 'string') : [];
    } catch {
      return [];
    }
  }

  _write() {
    this.store.set(LIST, JSON.stringify(this.docs));
  }

  /**
   * Prepara los dibujos al arrancar: convierte el código antiguo o crea el
   * primero con `initial`. Devuelve el id del dibujo que hay que abrir.
   */
  init(initial) {
    if (!this.docs.length) {
      const legacy = this.store.get(LEGACY);
      const id = this.create('Mi dibujo', legacy ?? initial);
      if (legacy != null) this.store.remove?.(LEGACY);
      this.setCurrent(id);
      return id;
    }
    const cur = this.store.get(CURRENT);
    const id = this.docs.some((d) => d.id === cur) ? cur : this.list()[0].id;
    this.setCurrent(id);
    return id;
  }

  /** Los dibujos, el último cambiado primero. */
  list() {
    return [...this.docs].sort((a, b) => b.updated - a.updated);
  }

  /** Los dibujos en el orden de sus pestañas (el de creación). */
  tabs() {
    return [...this.docs];
  }

  get(id) {
    return this.docs.find((d) => d.id === id) || null;
  }

  setCurrent(id) {
    this.store.set(CURRENT, id);
  }

  load(id) {
    return this.store.get(codeKey(id)) ?? '';
  }

  save(id, code) {
    const d = this.get(id);
    if (!d) return;
    if (this.store.get(codeKey(id)) === code) return;
    this.store.set(codeKey(id), code);
    d.updated = this.now();
    this._write();
  }

  /** Nombre libre: «Dibujo», «Dibujo 2»… */
  freeName(base) {
    const names = new Set(this.docs.map((d) => d.name));
    if (!names.has(base)) return base;
    let k = 2;
    while (names.has(`${base} ${k}`)) k++;
    return `${base} ${k}`;
  }

  create(name, code = '', extra = {}) {
    let id;
    do id = Math.random().toString(36).slice(2, 10);
    while (this.get(id));
    this.docs.push({ id, name: this.freeName(name.trim() || 'Dibujo'), updated: this.now(), ...extra });
    this.store.set(codeKey(id), code);
    this._write();
    return id;
  }

  rename(id, name) {
    const d = this.get(id);
    const n = String(name || '').trim();
    if (!d || !n || n === d.name) return false;
    d.name = this.docs.some((o) => o !== d && o.name === n) ? this.freeName(n) : n;
    this._write();
    return true;
  }

  duplicate(id) {
    const d = this.get(id);
    if (!d) return null;
    return this.create(`${d.name} (copia)`, this.load(id));
  }

  /** Borra un dibujo; devuelve lo borrado (para poder recuperarlo) o null. */
  remove(id) {
    const i = this.docs.findIndex((d) => d.id === id);
    if (i < 0) return null;
    const [d] = this.docs.splice(i, 1);
    const code = this.load(id);
    this.store.remove?.(codeKey(id));
    this._write();
    return { ...d, code, index: i };
  }

  /** Vuelve a poner un dibujo borrado (con su id, nombre y código) en su sitio. */
  restore(doc) {
    if (this.get(doc.id)) return doc.id;
    const { code, index, ...meta } = doc;
    this.docs.splice(index ?? this.docs.length, 0, meta);
    this.store.set(codeKey(doc.id), code);
    this._write();
    return doc.id;
  }

  /** El dibujo abierto desde un ejemplo que no se ha tocado (para no repetirlo). */
  pristineExample(exampleId, code) {
    return this.docs.find((d) => d.example === exampleId && this.load(d.id) === code) || null;
  }
}

/** Nombre de archivo a partir del nombre del dibujo. */
export function fileName(name) {
  const base = String(name || 'dibujo')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return `${base || 'dibujo'}.js`;
}

/** «hace 5 min», «ayer»… para la lista. */
export function ago(t, now = Date.now()) {
  const s = Math.max(0, (now - t) / 1000);
  if (s < 45) return 'ahora';
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  if (s < 172800) return 'ayer';
  if (s < 30 * 86400) return `hace ${Math.round(s / 86400)} días`;
  return new Date(t).toLocaleDateString();
}

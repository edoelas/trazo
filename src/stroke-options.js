// Opciones de la línea que comparten el panel Detalles y los botones Relleno y
// Trazo de la barra: nombres en español de cada valor, patrones de discontinuas
// habituales y cómo se escribe un patrón a mano («3, 2»).

export const CAP_LABELS = { butt: 'Recto', round: 'Redondeado', square: 'Cuadrado' };
export const JOIN_LABELS = { miter: 'En pico', round: 'Redondeadas', bevel: 'Cortadas' };
export const ALIGN_LABELS = { center: 'Sobre el borde', inside: 'Por dentro', outside: 'Por fuera' };

// Patrones en veces el grosor: dibujado, vacío, dibujado…
export const DASH_PRESETS = [
  { id: 'solid', label: 'Continua', dash: null },
  { id: 'dashed', label: 'Discontinua', dash: [3, 2] },
  { id: 'long', label: 'Rayas largas', dash: [8, 3] },
  { id: 'dotted', label: 'Puntos', dash: [0, 2] },
  { id: 'dashdot', label: 'Raya y punto', dash: [6, 2, 0, 2] },
];

/** «3, 2» → [3, 2]; vacío → null (continua). Lanza un Error con el motivo si no vale. */
export function parseDash(text) {
  const t = String(text ?? '').trim();
  if (!t || /^(continua|null|none)$/i.test(t)) return null;
  const parts = t.split(/[\s,;]+/).filter(Boolean);
  const out = parts.map((p) => {
    const v = Number(p.replace(',', '.'));
    if (!Number.isFinite(v) || v < 0) throw new Error(`«${p}» no es una longitud: escribe números mayores o iguales que 0, como 3, 2`);
    return v;
  });
  if (!out.some((v) => v > 0)) throw new Error('alguna longitud tiene que ser mayor que 0');
  return out;
}

/** [3, 2] → «3, 2»; null → «» */
export const formatDash = (dash) => (dash ? dash.join(', ') : '');

export const sameDash = (a, b) => (a || null) === (b || null) || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));

/** ¿A qué patrón habitual corresponde? (o 'custom') */
export function dashPreset(dash) {
  const p = DASH_PRESETS.find((q) => sameDash(q.dash, dash));
  return p ? p.id : 'custom';
}

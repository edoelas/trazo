// Ajustes que se recuerdan entre visitas (en localStorage, a través de store).
import { DEFAULT_MARGIN } from '../core/scene.js';

export const SETTINGS_KEY = 'trazo.settings';

function safeJSON(t) {
  try {
    return JSON.parse(t || '{}') || {};
  } catch {
    return {};
  }
}

/** Los valores de partida, sin nada guardado. */
export const DEFAULT_SETTINGS = () => ({
  theme: 'system', // dark | light | system
  themeChosen: false, // el tema se eligió a mano en Ajustes (si no, sigue al sistema)
  contrast: false,
  large: false,
  margin: DEFAULT_MARGIN,
  dimScale: 100, // tamaño de las cotas imprimibles, en % del automático (crecen con el dibujo)
  gridSize: 10,
  scale: 2,
  grid: true,
  snap: true,
  snapGeom: true,
  showHidden: false,
  showConstruction: true,
  construction: false,
  dims: true, // cotas de las restricciones en el visor
  rulers: true,
  console: true,
  details: true,
  leftPct: 44,
  detailsW: 320,
  tree: true, // panel Escena abierto
  paneW: {}, // peso de cada panel del lateral en el alto (lo cambian los separadores)
  work: 'both', // qué se ve en el centro: 'code' | 'both' (código y dibujo) | 'view'
  tbHidden: ['insert'], // grupos y botones ocultos de la barra (el menú Insertar sobra con las herramientas)
  variants: {}, // forma elegida en cada botón con desplegable (círculo: centro, tres puntos…)
});

/** Lee los ajustes guardados (también los de versiones anteriores) sobre los de partida. */
export function loadSettings(store) {
  const settings = {
    ...DEFAULT_SETTINGS(),
    ...safeJSON(store.get('trazo.view')), // versión anterior
    ...safeJSON(store.get(SETTINGS_KEY)),
  };
  // antes el tema por defecto era «oscuro» y se guardaba con cualquier ajuste: si no se eligió, sigue al sistema
  if (!settings.themeChosen) settings.theme = 'system';
  // antes cada zona se plegaba o maximizaba por separado: ahora, un solo modo
  if ('max' in settings || 'minCode' in settings || 'minView' in settings) {
    if (settings.max === 'view' || settings.minCode) settings.work = 'view';
    else if (settings.max === 'code' || settings.minView) settings.work = 'code';
    delete settings.max;
    delete settings.minCode;
    delete settings.minView;
  }
  if (!['code', 'both', 'view'].includes(settings.work)) settings.work = 'both';
  return settings;
}

/** Guarda los ajustes. */
export const saveSettingsTo = (store, settings) => store.set(SETTINGS_KEY, JSON.stringify(settings));

import { renderScene } from '../render/canvas.js';

export const pngExporter = {
  id: 'png',
  label: 'PNG',
  extension: 'png',
  options: { scale: [1, 2, 4] },

  /** @returns {Promise<Blob>} */
  async export(scene, { scale = 1 } = {}) {
    const b = scene.bounds;
    const w = Math.max(1, Math.round(b.w * scale));
    const h = Math.max(1, Math.round(b.h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    renderScene(ctx, scene, { base: [scale, 0, 0, scale, -b.x * scale, -b.y * scale] });
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo generar el PNG'))), 'image/png'),
    );
  },
};

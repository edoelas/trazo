// Compartir un dibujo con un enlace: el código va en la propia URL, tras el #
// (no llega a ningún servidor), comprimido con deflate y en base64 de URL:
//   https://…/trazo/#code=<código>&name=<nombre>
// Quien lo abre ve el dibujo en una pestaña nueva; el código se ejecuta como
// cualquier otro, en un Worker aparte de la página.

/** Bytes → base64 de URL (sin + / ni =). */
function toBase64Url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const s = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** El trozo de URL tras el #: code=… y, si lo hay, name=… */
export async function shareHash(code, name = '') {
  const packed = toBase64Url(await pipe(new TextEncoder().encode(code), new CompressionStream('deflate-raw')));
  return `code=${packed}${name ? `&name=${encodeURIComponent(name)}` : ''}`;
}

/** Enlace completo para compartir: la dirección de la página sin su # ni su ?, con el del dibujo. */
export async function shareUrl(location, code, name = '') {
  return `${location.origin}${location.pathname}#${await shareHash(code, name)}`;
}

/**
 * Lee un # de enlace compartido: { code, name } o null si no es uno. Lanza un
 * Error con un mensaje para el usuario si lo es pero está roto (cortado al
 * copiarlo, por ejemplo).
 */
export async function readShareHash(hash) {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const packed = params.get('code');
  if (packed == null) return null;
  let code;
  try {
    code = new TextDecoder('utf-8', { fatal: true }).decode(await pipe(fromBase64Url(packed), new DecompressionStream('deflate-raw')));
  } catch {
    throw new Error('El enlace del dibujo está incompleto o dañado: puede que se cortara al copiarlo');
  }
  return { code, name: params.get('name') || '' };
}

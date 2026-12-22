// Prueba en un teléfono emulado (pantalla táctil): node scripts/e2e-mobile.mjs [url]
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { EXAMPLES } from '../src/examples.js';

const url = process.argv[2] || 'http://localhost:4173/';
const shots = process.env.SHOTS || null;
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['Pixel 7'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const ok = (cond, msg) => {
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) process.exitCode = 1;
};

await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => window.__trazo?.run?.scene, null, { timeout: 15000 });
ok((await page.evaluate(() => window.__trazo.editor.getValue())).startsWith('// Primeros pasos'), 'el dibujo con el que arranca es «Primeros pasos»');
// el resto usa «Montañas al atardecer» (y sus números de línea): se carga como dibujo inicial
await page.evaluate((c) => {
  localStorage.clear();
  localStorage.setItem('trazo.code', c);
}, EXAMPLES.find((e) => e.id === 'montanas').code);
await page.reload();
await page.waitForFunction(() => window.__trazo?.run?.scene, null, { timeout: 15000 });
await page.waitForTimeout(300);
const code = () => page.evaluate(() => window.__trazo.editor.getValue());
// herramientas de líneas: están en el desplegable del botón de líneas
const chooseTool = async (id) => {
  if (await page.$(`#toolbar #${id}`)) return page.click(`#${id}`);
  await page.click('[data-more="slot-line"]');
  await page.click(`[data-variant="${id}"]`);
};
const settle = () =>
  page.waitForFunction(() => {
    const t = window.__trazo;
    return t.run && t.run.version === t.editor.getModel().getVersionId();
  });
const toScreen = (x, y) =>
  page.evaluate(([x, y]) => {
    const v = window.__trazo.viewer;
    const r = v.canvas.getBoundingClientRect();
    return { x: r.left + v.view.ox + x * v.view.s, y: r.top + v.view.oy + y * v.view.s };
  }, [x, y]);
const visible = (sel) => page.isVisible(sel);
const tap = async (x, y) => {
  const p = await toScreen(x, y);
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(400); // más que el doble toque
};
const cdp = await context.newCDPSession(page);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

// 1) disposición: un panel a la vez, pestañas abajo, barra en una fila
ok(await visible('#mobile-tabs'), 'pestañas Código / Dibujo / Detalles visibles');
ok((await visible('#viewer')) && !(await visible('#editor')) && !(await visible('#details')), 'empieza en el panel Dibujo');
// las pestañas son las de los dibujos (.tab), abajo: la elegida, del color del panel y unida a él
const tabLook = await page.evaluate(() => {
  const tabs = [...document.querySelectorAll('#mobile-tabs [data-pane]')];
  const cur = document.querySelector('#mobile-tabs [aria-pressed="true"]');
  const s = cur && getComputedStyle(cur);
  const k = getComputedStyle(document.querySelector('#kbd-toggle'));
  const m = getComputedStyle(document.querySelector('#new-menu'));
  return {
    tabs: tabs.length === 3 && tabs.every((t) => t.classList.contains('tab')),
    cur: !!s && s.borderTopWidth === '0px' && s.fontWeight === '600',
    kbd: k.borderTopLeftRadius === m.borderTopLeftRadius && k.borderTopWidth === m.borderTopWidth,
  };
});
ok(tabLook.tabs && tabLook.cur && tabLook.kbd, `pestañas como las de los dibujos y botón del teclado con el marco de lo que flota (${JSON.stringify(tabLook)})`);
const head = await page.locator('header').boundingBox();
ok(head.height < 60, `barra de herramientas en una sola fila (${Math.round(head.height)} px)`);
const fits = await page.evaluate(() => {
  const v = window.__trazo.viewer;
  const b = window.__trazo.run.scene.bounds;
  const r = v.canvas.getBoundingClientRect();
  return v.view.ox + b.x * v.view.s >= -1 && v.view.ox + (b.x + b.w) * v.view.s <= r.width + 1 && r.width > 300;
});
ok(fits, 'el dibujo se encuadra en el ancho del teléfono');
if (shots) await page.screenshot({ path: `${shots}/m1-dibujo.png` });

// 2) tocar el sol lo selecciona; la pestaña Detalles avisa
await tap(450, 240);
ok((await page.evaluate(() => window.__trazo.run.scene.byId.get(window.__trazo.viewer.selectedId)?.lib)) === true, 'un toque selecciona el sol');
ok((await page.getAttribute('#mobile-tabs [data-pane="details"]', 'data-dot')) !== null, 'la pestaña Detalles muestra un aviso');
await page.tap('#mobile-tabs [data-pane="details"]');
ok((await visible('#details')) && /circle\(\) · línea 16/.test(await page.textContent('#inspector [data-line="16"]')), 'Detalles muestra el círculo y su línea');
if (shots) await page.screenshot({ path: `${shots}/m2-detalles.png` });

// 3) un enlace de línea lleva al panel Código
await page.tap('#inspector [data-line="16"]');
ok((await visible('#editor')) && (await visible('#viewer')), 'un enlace de línea abre el panel Código (dibujo arriba, código abajo)');
{
  const v = await page.locator('.right').boundingBox();
  const e = await page.locator('.left').boundingBox();
  ok(v.y < e.y && Math.abs(v.height - e.height) < 4, `el código ocupa la mitad inferior (${Math.round(v.height)} / ${Math.round(e.height)} px)`);
}
ok((await page.evaluate(() => document.activeElement?.readOnly)) === true, 'tocar el código no abre el teclado (campo de solo lectura)');
{
  const e = await page.locator('#editor').boundingBox();
  const l = await page.locator('.left').boundingBox();
  ok(Math.abs(e.y + e.height - (l.y + l.height)) < 3, 'sin hueco bajo el código (consola vacía oculta)');
}
ok(await visible('#kbd-toggle'), 'botón de teclado visible en el código');
const before = await code();
await page.tap('#kbd-toggle');
ok(
  await page.evaluate(() => window.__trazo.keyboard && window.__trazo.editor.hasTextFocus() && !document.activeElement.readOnly),
  'el botón abre el teclado (foco en el código, se puede escribir)',
);
ok((await page.getAttribute('#kbd-toggle', 'aria-pressed')) === 'true', 'el botón se ve pulsado');
await page.keyboard.type('// hola');
ok((await code()).includes('// hola'), 'se escribe con el teclado');
await page.tap('#kbd-toggle');
ok(
  await page.evaluate(() => !window.__trazo.keyboard && document.activeElement.readOnly && window.__trazo.editor.hasTextFocus()),
  'el botón cierra el teclado y conserva el cursor',
);
for (let k = 0; k < 10 && (await code()) !== before; k++) await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
ok((await code()) === before, 'Ctrl+Z deja el código como estaba');
// teclado abierto: la app se ciñe a la parte visible y el código gana sitio
await page.evaluate(() => {
  document.documentElement.style.setProperty('--app-h', '480px');
  document.body.classList.add('kbd');
});
await page.waitForTimeout(150);
{
  const v = await page.locator('.right').boundingBox();
  const e = await page.locator('.left').boundingBox();
  ok(e.y + e.height <= 481 && e.height > v.height * 1.6 && !(await visible('#mobile-tabs')), `con teclado: todo cabe en lo visible y el código crece (${Math.round(v.height)} / ${Math.round(e.height)} px)`);
}
if (shots) await page.screenshot({ path: `${shots}/m3b-teclado.png` });
await page.evaluate(() => {
  document.documentElement.style.removeProperty('--app-h');
  document.body.classList.remove('kbd');
});
if (shots) await page.screenshot({ path: `${shots}/m3-codigo.png` });
await page.tap('#mobile-tabs [data-pane="view"]');
await page.waitForTimeout(200);

// 4) pellizco con dos dedos: zoom (escribir en el código quitó la selección: se vuelve a tocar el sol)
await settle();
await tap(450, 240);
const s0 = await page.evaluate(() => window.__trazo.viewer.view.s);
const c = await page.locator('#viewer canvas').boundingBox();
const cx = c.x + c.width / 2;
const cy = c.y + c.height / 2;
await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]]);
for (let k = 1; k <= 6; k++) await touch('touchMove', [[cx - 40 - k * 15, cy], [cx + 40 + k * 15, cy]]);
await touch('touchEnd', []);
await page.waitForTimeout(100);
const s1 = await page.evaluate(() => window.__trazo.viewer.view.s);
ok(s1 > s0 * 1.8, `el pellizco amplía (${s0.toFixed(2)} → ${s1.toFixed(2)})`);
ok((await page.evaluate(() => window.__trazo.viewer.selectedId)) !== null, 'el pellizco no cambia la selección');
await page.click('#fit');

// 5) varias líneas con el dedo: toques + botón Terminar (sin teclado)
await chooseTool('tool-polyline');
ok(await visible('#viewer'), 'elegir una herramienta muestra el dibujo');
await tap(100, -100);
await tap(160, -60);
ok(await visible('#draw-bar'), 'aparece la barra Terminar / Quitar último / Cancelar');
// arrastrar con un dedo mueve la vista y no añade punto
const ox0 = await page.evaluate(() => window.__trazo.viewer.view.ox);
await touch('touchStart', [[cx, cy]]);
for (let k = 1; k <= 5; k++) await touch('touchMove', [[cx + k * 12, cy]]);
await touch('touchEnd', []);
const panned = await page.evaluate(() => ({ ox: window.__trazo.viewer.view.ox, n: window.__trazo.viewer.toolPts.length }));
ok(panned.ox > ox0 + 40 && panned.n === 2, 'con una herramienta, arrastrar el dedo mueve la vista sin añadir puntos');
await tap(220, -100);
await tap(280, -60);
await page.tap('#draw-undo');
ok((await page.textContent('#draw-count')) === '3 puntos', 'Quitar último deja 3 puntos');
if (shots) await page.screenshot({ path: `${shots}/m4-trazo.png` });
await page.tap('#draw-finish');
await settle();
ok((await code()).includes('begin([100, -100]);\nlineTo([160, -60]);\nlineTo([220, -100]);\nend();'), 'Terminar pone end()');
ok(!(await visible('#draw-bar')), 'la barra se oculta al terminar');

// 6) polígono con doble toque
await chooseTool('tool-polygon');
for (const [x, y] of [[400, -100], [460, -100]]) await tap(x, y);
const q = await toScreen(430, -150);
await page.touchscreen.tap(q.x, q.y);
await page.waitForTimeout(450);
await page.touchscreen.tap(q.x, q.y);
await page.waitForTimeout(120);
await page.touchscreen.tap(q.x, q.y);
await settle();
ok((await code()).includes('begin([400, -100]);\nlineTo([460, -100]);\nlineTo([430, -150]);\nclose();'), 'doble toque termina el polígono con close()');

// 7) seleccionar con el dedo y borrar con el botón de la barra
await page.tap('#tool-select');
await tap(430, -120);
await page.tap('#delete');
await settle();
ok(!(await code()).includes('lineTo([430, -150]);'), 'el botón Eliminar borra la forma tocada');

// sin barra de actividad, la ayuda y los ajustes están en la barra de arriba
ok((await visible('#toolbar #quick')) && (await visible('#toolbar #settings')), 'en el móvil, ayuda y ajustes siguen en la barra de arriba');

// 8) pestañas de los dibujos y «+» dentro de la pantalla
await page.tap('#mobile-tabs [data-pane="code"]');
ok(await visible('#doc-tabs .doc-tab.cur'), 'en Código se ven las pestañas de los dibujos');
await page.tap('#doc-new');
const menu = await page.locator('#new-menu').boundingBox();
ok(menu.x >= 0 && menu.x + menu.width <= page.viewportSize().width, 'el menú «+» cabe en la pantalla');
await page.tap('[data-new="ex:roseton"]');
await settle();
ok(await visible('#viewer'), 'cargar un ejemplo muestra el dibujo');
if (shots) await page.screenshot({ path: `${shots}/m5-ejemplo.png` });

ok(errors.length === 0, `sin errores en la consola${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();

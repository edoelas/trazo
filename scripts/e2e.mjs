// Prueba de extremo a extremo con Playwright: node scripts/e2e.mjs [url]
import { createRequire } from 'node:module';
// Playwright puede estar instalado globalmente: require() lo encuentra también ahí
const { chromium } = createRequire(import.meta.url)('playwright');
import { EXAMPLES } from '../src/examples.js';

const url = process.argv[2] || 'http://localhost:4173/';
const shots = process.env.SHOTS || null;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 850 }, acceptDownloads: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message + ' @ ' + (e.stack || '').split('\n').slice(1, 4).join(' ')));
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
const code = () => page.evaluate(() => window.__trazo.editor.getValue());
// herramientas de líneas: están en el desplegable del botón de líneas
// un menú abierto usa el componente común: todos sus botones son .menu-item, con el mismo relleno
const menuOk = (sel) =>
  page.$eval(sel, (m) => {
    const bs = [...m.querySelectorAll('button')];
    const pad = bs.map((b) => getComputedStyle(b).padding);
    // los separadores, la misma línea que en Detalles (hr.sep)
    const seps = [...m.children].filter((c) => !c.matches('button, .menu-label'));
    return m.classList.contains('menu') && bs.length > 0 && bs.every((b) => b.classList.contains('menu-item')) && new Set(pad).size === 1 && seps.every((c) => c.matches('hr.sep'));
  });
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

const info = await page.evaluate(() => {
  const r = window.__trazo.run;
  return { items: r.scene.items.length, error: r.error, w: r.scene.width };
});
ok(!info.error && info.items > 10, `ejemplo ejecutado: ${info.items} objetos`);
ok((await page.evaluate(() => window.__trazo.viewer.handles().length)) === 0, 'sin selección no se muestran puntos');
await page.click('#opt-hidden');
const hidden = await page.evaluate(() => window.__trazo.viewer.handles().map((h) => h.label).join(','));
ok(hidden === 'sol', `geometría oculta muestra el punto sol (${hidden})`);
await page.click('#opt-hidden');
ok(await page.isVisible('#details'), 'la columna de detalles se ve a la derecha');
const corner = await page.evaluate(() => {
  const c = window.__trazo.viewer.canvas;
  return [...c.getContext('2d').getImageData(c.width - 4, c.height - 4, 1, 1).data].slice(0, 3);
});
// el color del fondo (#ffe3b3), quizá bajo una línea de la rejilla: no el gris del visor
ok(corner[0] > 225 && corner[1] > 200 && corner[2] > 165, `sin size() el fondo ocupa todo el visor (${corner})`);
if (shots) await page.screenshot({ path: `${shots}/1-inicio.png` });

// documento -> pantalla
const toScreen = (x, y) =>
  page.evaluate(([x, y]) => {
    const v = window.__trazo.viewer;
    const r = v.canvas.getBoundingClientRect();
    return { x: r.left + v.view.ox + x * v.view.s, y: r.top + v.view.oy + y * v.view.s };
  }, [x, y]);
// texto visible del panel de detalles, incluidos los valores de los campos
const inspText = (sel = '') =>
  page.evaluate((sel) => {
    const root = document.querySelector('#inspector ' + sel);
    if (!root) return '';
    const parts = [];
    const walk = (n) => {
      if (n.nodeType === 3) parts.push(n.textContent);
      else if (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA') parts.push(' ' + n.value + ' ');
      else n.childNodes.forEach(walk);
    };
    // sin selector: también el título del objeto, que va en la cabecera de Detalles
    if (!sel) parts.push(document.getElementById('details-what')?.textContent || '');
    walk(root);
    return parts.join(' ');
  }, sel);
// escribe en el campo de texto n de una fila del panel de detalles
const tpSet = (sel, value, n = 0) =>
  page.evaluate(([sel, value, n]) => {
    const i = document.querySelectorAll(`#inspector ${sel} input[type="text"]`)[n];
    i.value = value;
    i.dispatchEvent(new Event('change', { bubbles: true }));
  }, [sel, value, n]);
const tpGet = (sel, n = 0) =>
  page.evaluate(([sel, n]) => {
    const i = document.querySelectorAll(`#inspector ${sel} input[type="text"]`)[n];
    return i ? { value: i.value, disabled: i.disabled } : null;
  }, [sel, n]);
// color de Relleno o Trazo en el bloque Estilo (como si se eligiera en el selector)
const setColor = (prop, value) =>
  page.evaluate(([prop, value]) => {
    const i = document.querySelector(`#inspector [data-color="${prop}"]`);
    i.value = value;
    i.dispatchEvent(new Event('input', { bubbles: true }));
    i.dispatchEvent(new Event('change', { bubbles: true }));
  }, [prop, value]);
// el botoncito de dónde se escribe (Relleno o Trazo)
const scopeChip = (g) =>
  page.$eval(`#inspector .insp-scope[data-scope="${g}"]`, (b) => ({ mode: b.dataset.mode, text: b.textContent.replace(/\s+/g, ' ').trim(), tip: b.title, two: b.classList.contains('two') }));
const drag = async (from, to) => {
  const p = await toScreen(...from);
  const q = await toScreen(...to);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  for (let k = 1; k <= 8; k++) {
    await page.mouse.move(p.x + ((q.x - p.x) * k) / 8, p.y + ((q.y - p.y) * k) / 8);
    await page.waitForTimeout(30);
  }
  await page.mouse.up();
  await page.waitForTimeout(400);
  await settle();
};

let insp0;
// 1) el sol: clic selecciona el círculo y se cambia su relleno solo en él
let p = await toScreen(450, 240);
await page.mouse.click(p.x, p.y);
insp0 = await inspText();
ok(/circle/.test(insp0) && /circle\(\) · línea 16/.test(insp0) && !/biblioteca estándar/.test(insp0), 'clic selecciona el sol: circle() de la línea 16, sin avisos de más');
await setColor('fill', '#00ff00');
await page.waitForTimeout(400);
await settle();
ok((await code()).includes('circle(sol, 62, { fill: "#00ff00" });'), '«Solo este objeto» escribe el estilo en la llamada circle() del usuario');

// 2) una montaña dibujada por una función
p = await toScreen(60, 360);
await page.mouse.click(p.x, p.y);
let insp = await inspText();
ok(/forma/i.test(insp) && /close\(\) · línea 35/.test(insp) && /montana\(\) · línea 48/.test(insp), 'clic selecciona la montaña: close() de la línea 35 llamada desde montana() de la línea 48');
ok(/Dibujado por la función/.test(insp), 'avisa de que la dibujó una función');
ok((await page.evaluate(() => window.__trazo.viewer.handles().length)) === 3, 'la forma seleccionada muestra sus 3 vértices');

// 3) el relleno tiene dos sitios: close() en la función (5 objetos) o el
//    parámetro de esta llamada (1 objeto); por defecto, el que cambia menos
let chip = await scopeChip('fill');
ok(chip.two && /montana\(\) · línea 48: cambia 1 objeto/.test(chip.tip) && /close\(\) · línea 35 \(5 objetos\)/.test(chip.tip), `el relleno ofrece sus dos sitios con su alcance (${chip.tip.replace(/\n/g, ' ')})`);
ok(chip.mode === 'origin' && /^origen ?1/.test(chip.text), `por defecto, el sitio que cambia menos objetos («${chip.text}»)`);
await page.click('#inspector .insp-scope[data-scope="fill"]');
await page.waitForTimeout(100);
chip = await scopeChip('fill');
ok(chip.mode === 'local' && /^objeto ?5/.test(chip.text), `un clic en el botoncito cambia al otro sitio («${chip.text}»)`);
await page.click('#inspector .insp-scope[data-scope="fill"]');
await page.waitForTimeout(100);
ok((await scopeChip('fill')).mode === 'origin', 'otro clic vuelve al primero');
await setColor('fill', '#ff0000');
await page.waitForTimeout(400);
await settle();
let src = await code();
ok(src.includes('montana([-40, 400], [120, 230], [300, 400], "#ff0000");') && src.includes('  fill(color);'), 'el color se cambia en la llamada; la función no se toca');

// 4) arrastrar la cima (parámetro [x, y]) de (120, 230) a (140, 210)
await drag([120, 230], [140, 210]);
ok((await code()).includes('montana([-40, 400], [140, 210], [300, 400], "#ff0000");'), 'arrastrar la cima reescribe el argumento de la llamada');
if (shots) await page.screenshot({ path: `${shots}/2-editado.png` });
await page.evaluate(() => {
  window.__trazo.editor.focus();
  window.__trazo.editor.trigger('test', 'undo');
});
await settle();
ok((await code()).includes('montana([-40, 400], [120, 230], [300, 400], "#ff0000");'), 'un solo deshacer revierte todo el arrastre');

// 5) Supr sobre un pájaro: se borra la llamada a pajaro(), no la función
p = await toScreen(255, 124);
await page.mouse.click(p.x, p.y);
ok(/trazo/i.test(await inspText()), 'clic selecciona un pájaro (trazo abierto)');
await page.keyboard.press('Delete');
await settle();
src = await code();
ok(!src.includes('pajaro(255, 124, 1.2);') && src.includes('function pajaro(x, y, s) {') && src.includes('pajaro(210, 88, 0.8);'), 'Supr borra la llamada pajaro(255, 124, 1.2) y conserva la función');
await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
await settle();
ok((await code()).includes('pajaro(255, 124, 1.2);'), 'Ctrl+Z recupera la llamada');

// 6) objeto creado en un bucle: un rayo
await page.click('#tool-select');
const ray = await page.evaluate(() => {
  const it = window.__trazo.run.scene.items.find((i) => i.kind === 'path' && i.iter.length && i.iter[0][1] === 8);
  const [a, b] = it.segs;
  return { x: (a.p.x + b.p.x) / 2, y: (a.p.y + b.p.y) / 2 };
});
p = await toScreen(ray.x, ray.y);
await page.mouse.click(p.x, p.y);
ok(/Esta línea crea 12 objetos/.test(await inspText()), 'rayo del bucle: avisa de que la línea crea 12 objetos');

// 7) herramienta punto: clic en el visor
await page.evaluate(() => window.__trazo.editor.setPosition({ lineNumber: 13, column: 1 }));
await page.click('#tool-point');
p = await toScreen(53, -47);
await page.mouse.click(p.x, p.y);
await settle();
const lines = (await code()).split('\n');
ok(lines[12] === 'const p1 = point(50, -50);', `herramienta punto (ajustada a la rejilla): con el cursor al principio de la línea 13, se escribe en ella: "${lines[12]}"`);

// 8) herramienta polígono: begin + lineTo + close
await chooseTool('tool-polygon');
for (const [x, y] of [[100, -100], [140, -100], [120, -130]]) {
  const s = await toScreen(x, y);
  await page.mouse.click(s.x, s.y);
}
await page.keyboard.press('Enter');
await settle();
ok((await code()).includes('begin([100, -100]);\nlineTo([140, -100]);\nlineTo([120, -130]);\nclose();'), 'herramienta polígono inserta begin / lineTo / close');

// 8b) herramienta línea: begin + lineTo + end
await chooseTool('tool-line');
for (const [x, y] of [[100, -60], [140, -60]]) {
  const s = await toScreen(x, y);
  await page.mouse.click(s.x, s.y);
}
await settle();
ok((await code()).includes('begin([100, -60]);\nlineTo([140, -60]);\nend();'), 'herramienta línea inserta begin / lineTo / end');

// 8b2) herramienta varias líneas: clics + Retroceso + Intro -> end()
await chooseTool('tool-polyline');
for (const [x, y] of [[200, -100], [240, -80], [280, -100], [320, -80]]) {
  const s = await toScreen(x, y);
  await page.mouse.click(s.x, s.y);
}
await page.keyboard.press('Backspace');
await page.keyboard.press('Enter');
await settle();
ok((await code()).includes('begin([200, -100]);\nlineTo([240, -80]);\nlineTo([280, -100]);\nend();'), 'varias líneas: Retroceso quita el último punto e Intro pone end()');

// 8c) seleccionar el polígono nuevo y arrastrar un vértice escrito como [x, y]
await page.click('#tool-select');
p = await toScreen(120, -108);
await page.mouse.click(p.x, p.y);
await drag([120, -130], [127, -149]);
ok((await code()).includes('lineTo([130, -150]);\nclose();'), 'arrastrar un vértice [x, y] del polígono seleccionado (127,-149 → 130,-150 por la rejilla)');

// 8d) Supr sobre un trazo: se borran todas sus sentencias
await page.keyboard.press('Delete');
await settle();
src = await code();
ok(!src.includes('begin([100, -100]);') && !src.includes('lineTo([130, -150]);') && src.includes('begin([100, -60]);'), 'Supr borra las cuatro líneas del polígono');

// 6c) plegar y desplegar detalles
await page.click('#toggle-details');
const closed = !(await page.isVisible('#details'));
await page.click('#toggle-details');
ok(closed && (await page.isVisible('#details')), 'la columna de detalles se oculta y se muestra');
// redimensionar la columna de detalles y la consola
const sd = await page.locator('#split-details').boundingBox();
await page.mouse.move(sd.x + 3, sd.y + 200);
await page.mouse.down();
await page.mouse.move(sd.x - 97, sd.y + 200, { steps: 4 });
await page.mouse.up();
const dw = (await page.locator('#details').boundingBox()).width;
const ch0 = (await page.locator('#console-pane').boundingBox()).height;
const sc = await page.locator('#split-pane-console').boundingBox();
await page.mouse.move(sc.x + 100, sc.y + 3);
await page.mouse.down();
await page.mouse.move(sc.x + 100, sc.y - 97, { steps: 4 });
await page.mouse.up();
const ch = (await page.locator('#console-pane').boundingBox()).height;
ok(Math.abs(dw - 420) <= 5 && Math.abs(ch - ch0 - 100) <= 5, `columna y consola redimensionables (${Math.round(dw)} px, consola +${Math.round(ch - ch0)} px)`);
ok(!(await page.isVisible('#toolbar #quick')) && !(await page.isVisible('#toolbar #help')) && !(await page.isVisible('#toolbar #settings')), 'la barra de arriba no repite ayuda, referencia ni ajustes');
await page.click('#toggle-quick');
ok(await page.isVisible('#quick-help'), 'la ayuda rápida se abre');
ok((await page.$$('#quick-help .help-sec h3')).length >= 4, 'la ayuda rápida va por temas');
{
  // los atajos salen de una sola tabla: la ayuda los lista y no hay dos con la misma tecla
  const keysText = await page.textContent('#quick-keys');
  ok(/Atajos en todas partes/.test(keysText) && /Atajos fuera del código/.test(keysText) && /Previsualizar/.test(keysText) && /Ir del código al dibujo/.test(keysText), 'la ayuda rápida lista los atajos, generados de la tabla');
  ok((await page.evaluate(() => window.__trazo.keyConflicts())).length === 0, 'no hay dos atajos con la misma tecla');
  await page.click('#quick-close');
  // Ctrl+Mayús+D: del código al dibujo, donde las letras son atajos; Esc vuelve a Seleccionar
  await page.click('.monaco-editor .view-lines');
  await page.keyboard.press('Control+Shift+D');
  ok(await page.evaluate(() => document.activeElement === window.__trazo.viewer.canvas), 'Ctrl+Mayús+D lleva el foco del código al dibujo');
  await page.keyboard.press('b');
  const t1 = await page.evaluate(() => window.__trazo.tool);
  await page.keyboard.press('Escape');
  ok(t1 === 'rect' && (await page.evaluate(() => window.__trazo.tool)) === 'select', `allí B elige el rectángulo y Esc vuelve a Seleccionar (${t1})`);
  await page.keyboard.press('Control+Shift+D');
  ok(await page.evaluate(() => !!document.activeElement?.closest('.monaco-editor')), 'y otra vez Ctrl+Mayús+D vuelve al código');
  await page.click('#toggle-quick');
}
{
  const [win] = await Promise.all([page.waitForEvent('popup'), page.click('#quick-popout')]);
  await win.waitForLoadState();
  ok((await win.title()) === 'Ayuda rápida · Trazo' && (await win.$$('.help-sec h3')).length >= 4, 'la ayuda rápida se abre en una ventana nueva');
  ok((await win.evaluate(() => getComputedStyle(document.body).overflow)) !== 'hidden' && (await win.getAttribute('html', 'data-theme')) === (await page.getAttribute('html', 'data-theme')), 'con los mismos estilos y tema, y se puede desplazar');
  await win.close();
}
await page.click('#quick-close');
ok(!(await page.isVisible('#quick-help')), 'y se cierra');

// 8d2) la referencia F2: panel flotante con el núcleo (restricciones incluidas) y la biblioteca, y un buscador
await page.click('#toggle-quick');
await page.click('#toggle-ref');
ok((await page.isVisible('#help-ref')) && (await page.isVisible('#quick-help')) && !!(await page.$('#sidebar #help-ref')), 'la referencia es un panel del lateral, y puede estar abierta con la ayuda rápida');
ok((await page.isVisible('#split-pane-ref')) && (await page.getAttribute('#toggle-ref', 'aria-pressed')) === 'true', 'con su separador y su botón en la barra de actividad');
await page.click('#toggle-quick');
ok(!(await page.isVisible('#quick-help')), 'la barra de actividad también cierra la ayuda rápida');
const ref = await page.textContent('#help-body');
ok(/Núcleo/.test(ref) && /Biblioteca estándar/.test(ref) && /circle\(c, r, \[estilo\]\)/.test(ref) && /star\(/.test(ref), 'la referencia muestra el núcleo y la biblioteca (generada del JSDoc)');
ok(/keepDistance\(a, b, distancia, \[opciones\]\)/.test(ref) && /measureAngle\(/.test(ref), 'la referencia incluye las restricciones');
ok(!(await page.$('dialog[open]')), 'no es un diálogo: no bloquea el resto');
await page.fill('#ref-search', 'distancia');
const visibles = await page.$$eval('#help-body .ref-fn:not([hidden]) .ref-sig b', (bs) => bs.map((b) => b.textContent));
ok(visibles.includes('keepDistance') && visibles.includes('distance') && !visibles.includes('circle'), `el buscador filtra (${visibles.join(', ')})`);
ok(/de \d+/.test(await page.textContent('#ref-count')), 'y dice cuántas coinciden');
{
  const [win] = await Promise.all([page.waitForEvent('popup'), page.click('#ref-popout')]);
  await win.waitForLoadState();
  const names = await win.$$eval('.ref-fn:not([hidden]) .ref-sig b', (bs) => bs.map((b) => b.textContent));
  ok((await win.title()) === 'Referencia de la API · Trazo' && names.includes('circle') && names.includes('keepDistance'), `la referencia se abre entera en una ventana nueva aunque se esté buscando (${names.length} funciones)`);
  await win.close();
}
{
  const r = await page.evaluate(async () => {
    const a = await fetch('llms.txt');
    const b = await fetch('llms-full.txt');
    return { a: a.status, at: await a.text(), b: b.status, bt: await b.text() };
  });
  ok(r.a === 200 && r.at.startsWith('# Trazo') && r.b === 200 && r.bt.includes('#### `keepDistance(a, b, distancia, [opciones])`'), 'la web publica llms.txt y llms-full.txt (guía para asistentes de IA)');
  ok((await page.isVisible('#ref-llms')) && !!(await page.$('head link[rel="alternate"][href="llms.txt"]')), 'la referencia la enlaza, y la cabecera de la página también');
}
await page.fill('#ref-search', 'zzzz');
ok(await page.isVisible('#ref-empty'), 'sin coincidencias lo dice');
await page.fill('#ref-search', '');
await page.focus('#ref-search');
await page.keyboard.press('Escape');
ok(!(await page.isVisible('#help-ref')), 'Esc en el buscador cierra la referencia');
await page.click('#viewer');
await page.keyboard.press('F2');
ok(await page.isVisible('#help-ref'), 'F2 abre la referencia sin botón en la barra de arriba');
await page.click('#toggle-ref');
await page.click('#viewer');
await page.keyboard.press('Control+Comma');
ok(await page.isVisible('#prefs-pane'), 'Ctrl+, abre los ajustes');
await page.keyboard.press('Control+Comma');
ok(!(await page.isVisible('#prefs-pane')), 'y otra vez los cierra');

// 8e) «+» de las pestañas: vacío o un ejemplo
const tabNames = async () => page.$$eval('#doc-tabs .doc-tab', (ts) => ts.map((t) => t.querySelector('.dt-name, .dt-input')?.textContent ?? t.querySelector('input')?.value));
const curTab = async () => (await page.textContent('#doc-tabs .doc-tab.cur')).trim();
const tabsBefore = (await tabNames()).length;
ok(tabsBefore >= 1 && (await page.isVisible('#doc-tabs .doc-tab.cur')), 'el código tiene una pestaña por dibujo, con la abierta marcada');
ok(!(await page.$('#docs, #examples, #doc-name')), 'ya no hay botones de Mis dibujos ni Ejemplos en la barra');
await page.click('#doc-new');
ok(await page.isVisible('#new-menu'), 'el «+» abre la lista de opciones');
ok(await menuOk('#new-menu'), 'el menú Nuevo usa el componente de menú');
const opts = await page.$$eval('#new-menu [data-new]', (bs) => bs.map((b) => b.dataset.new));
ok(opts[0] === 'empty' && opts.includes('ex:casitas'), 'la lista empieza por «Vacío» y sigue con los ejemplos');
await page.click('[data-new="ex:casitas"]');
await page.waitForTimeout(300);
await settle();
ok((await code()).includes('function casa(') && !(await page.isVisible('#new-menu')), 'elegir «Funciones» (las casitas) lo abre y cierra el menú');
ok((await tabNames()).length === tabsBefore + 1 && (await curTab()) === 'Funciones', 'el ejemplo se abre en una pestaña nueva, a la derecha');
ok((await page.evaluate(() => window.__trazo.run.scene.items.length)) === 28, 'el ejemplo se ejecuta (28 objetos)');
p = await toScreen(110, 180);
await page.mouse.click(p.x, p.y);
await setColor('fill', '#00ff00');
await page.waitForTimeout(400);
await settle();
ok((await code()).includes('casa(60, 300, 100, "#f1faee", { fill: "#00ff00" });'), 'tejado: el estilo que llega por parámetro se cambia en la llamada');
await page.evaluate(() => {
  const ed = window.__trazo.editor;
  ed.trigger('t', 'undo');
  ed.trigger('t', 'undo');
});
await settle();
ok((await code()).includes('casa(60, 300, 100, "#f1faee", { fill: "#e63946" });'), 'Ctrl+Z deshace el cambio de estilo');

// 8f) pestañas de los dibujos
const prevName = (await tabNames()).find((n) => n !== 'Casitas');
await page.click(`#doc-tabs .doc-tab:has(.dt-name:text-is("${prevName}"))`);
await settle();
ok((await code()).includes('function montana(') && (await curTab()) === prevName, 'volver a la pestaña anterior recupera su código intacto');
await page.mouse.click(5, 5);
await page.keyboard.press('Shift+O');
ok(await page.isVisible('#new-menu'), 'Mayús+O abre el «+»');
await page.click('[data-new="empty"]');
await settle();
ok((await code()) === '' && /^Dibujo/.test(await curTab()), '«Vacío» crea un dibujo sin código (ni size())');
ok((await page.evaluate(() => window.__trazo.editor.getModel().getEOL())) === '\n', 'el dibujo vacío usa saltos de línea \\n (también en Windows)');
await page.evaluate(() => {
  const ed = window.__trazo.editor;
  ed.executeEdits('t', [{ range: ed.getModel().getFullModelRange(), text: 'size(600, 400);\ncircle([300, 200], 50);\n' }]);
});
await settle();
await page.dblclick('#doc-tabs .doc-tab.cur .dt-name');
await page.fill('#doc-tabs .dt-input', 'Círculo');
await page.keyboard.press('Enter');
await page.waitForTimeout(100);
ok(!(await page.isVisible('#doc-tabs .dt-input')), 'doble clic renombra en la pestaña; Enter termina (el campo no se reabre)');
ok((await curTab()) === 'Círculo' && (await page.title()).startsWith('Círculo'), 'renombrar cambia la pestaña y el título de la ventana');
ok((await page.$eval('main', (m) => m.dataset.work)) === 'both', 'el doble clic en la pestaña no cambia lo que se ve');
await page.click('#doc-tabs .doc-tab.cur', { button: 'right' });
ok(await page.isVisible('#tab-menu'), 'clic derecho en la pestaña abre sus opciones');
ok(await menuOk('#tab-menu'), 'el menú de la pestaña usa el componente de menú');
await page.click('#tab-menu [data-act="dup"]');
await settle();
ok(/Círculo \(copia\)/.test(await curTab()) && (await code()).includes('circle([300, 200], 50)'), `Duplicar abre la copia en otra pestaña (${(await tabNames()).join(', ')})`);
const nBefore = (await tabNames()).length;
const order = await tabNames();
const iCirc = order.indexOf('Círculo');
await page.click('#doc-tabs .doc-tab:has(.dt-name:text-is("Círculo")) .dt-close');
await settle();
ok((await tabNames()).length === nBefore - 1 && !(await tabNames()).includes('Círculo') && (await page.isVisible('#hint .hint-act')), 'la × cierra la pestaña y ofrece recuperarla');
await page.click('#hint .hint-act');
await settle();
ok((await tabNames()).indexOf('Círculo') === iCirc && (await curTab()) === 'Círculo' && (await code()).includes('circle([300, 200], 50)'), 'Recuperar la devuelve a su sitio, con su código');
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('trazo.docs')).length);
ok(stored === nBefore, `los dibujos se guardan en el navegador (${stored})`);
await page.focus('#doc-tabs .doc-tab.cur');
await page.keyboard.press('ArrowLeft');
await settle();
ok((await curTab()) === order[iCirc - 1], 'con el foco en las pestañas, ← abre la de la izquierda');
await page.keyboard.press('ArrowRight');
await settle();
ok((await curTab()) === 'Círculo', '→ vuelve a la de la derecha');

// compartir con un enlace: el código va en el # y quien lo abre lo ve en una pestaña nueva
await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
await page.click('#doc-tabs .doc-tab.cur', { button: 'right' });
await page.click('#tab-menu [data-act="link"]');
await page.waitForTimeout(300);
const link = await page.evaluate(() => navigator.clipboard.readText());
ok(link.startsWith(new URL(url).origin) && /#code=[\w-]+&name=C%C3%ADrculo$/.test(link) && /copiado/.test(await page.textContent('#hint')), `«Copiar enlace» copia un enlace con el código dentro (${link.length} caracteres)`);
{
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 850 } });
  const other = await ctx.newPage();
  other.on('pageerror', (e) => errors.push('enlace: ' + e.message));
  await other.goto(link);
  await other.waitForFunction(() => window.__trazo?.run?.scene && document.querySelector('#doc-tabs .doc-tab.cur')?.textContent.includes('Círculo'), null, { timeout: 15000 });
  const got = await other.evaluate(() => window.__trazo.editor.getValue());
  const tabs = await other.$$eval('#doc-tabs .doc-tab', (ts) => ts.length);
  ok(got.includes('circle([300, 200], 50)') && !(await other.evaluate(() => location.hash)), 'quien abre el enlace ve el dibujo en una pestaña nueva, y el # se quita de la dirección');
  await other.evaluate((h) => (location.hash = h), new URL(link).hash);
  await other.waitForTimeout(400);
  ok((await other.$$eval('#doc-tabs .doc-tab', (ts) => ts.length)) === tabs && /ya estaba abierto/.test(await other.textContent('#hint')), 'abrir otra vez el mismo enlace no repite la pestaña');
  await other.evaluate((h) => (location.hash = h), new URL(link).hash.slice(0, 30));
  await other.waitForTimeout(400);
  ok(/incompleto o dañado/.test(await other.textContent('#hint')), 'un enlace cortado avisa de que está incompleto');
  await ctx.close();
}

// 9a) eliminar con Supr una figura suelta
await page.evaluate(() => {
  const ed = window.__trazo.editor;
  ed.executeEdits('t', [{ range: ed.getModel().getFullModelRange(), text: 'const q = point(300, 300);\nbegin([100, 100]);\nlineTo([150, 100]);\nlineTo([125, 60]);\nclose();\n' }]);
});
await page.waitForTimeout(500);
await settle();
await page.click('#fit');
p = await toScreen(125, 90);
await page.mouse.click(p.x, p.y);
await page.keyboard.press('Delete');
await settle();
ok((await code()) === 'const q = point(300, 300);\n', 'Supr elimina la forma seleccionada del código');
await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
await settle();
ok((await code()).includes('lineTo([125, 60]);'), 'Ctrl+Z la recupera');

// 9) error de ejecución y de sintaxis
await page.evaluate(() => {
  const ed = window.__trazo.editor;
  ed.executeEdits('t', [{ range: ed.getModel().getFullModelRange(), text: 'size(200, 200);\nbegin([10, "x"]);' }]);
});
await page.waitForTimeout(500);
await settle();
ok(/debe ser un número/.test(await page.textContent('#status')) && /línea 2/.test(await page.textContent('#status')), 'error de ejecución con línea');
await page.evaluate(() => {
  const ed = window.__trazo.editor;
  ed.executeEdits('t', [{ range: ed.getModel().getFullModelRange(), text: 'size(200, 200;' }]);
});
await page.waitForTimeout(600);
ok(/Error de sintaxis/.test(await page.textContent('#status')), 'error de sintaxis detectado');
await page.evaluate(() => {
  const ed = window.__trazo.editor;
  ed.executeEdits('t', [{ range: ed.getModel().getFullModelRange(), text: 'while (true) {}' }]);
});
await page.waitForTimeout(1500);
ok(/bucle infinito|tardó/.test(await page.textContent('#status')), 'bucle infinito detenido');

// 10) exportar PNG
await page.evaluate(() => {
  const ed = window.__trazo.editor;
  ed.executeEdits('t', [{ range: ed.getModel().getFullModelRange(), text: 'size(300, 200);\nbackground("navy");\nbegin([100, 50]);\nlineTo([200, 150]);\nclose({ fill: "gold" });' }]);
});
await page.waitForTimeout(500);
await settle();
await page.click('#toggle-prefs');
await page.selectOption('#set-scale', '2');
await page.click('#prefs-close');
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
const file = await dl.path();
const { readFileSync } = await import('node:fs');
const buf = readFileSync(file);
const w = buf.readUInt32BE(16);
const h = buf.readUInt32BE(20);
ok(buf.slice(1, 4).toString() === 'PNG' && w === 600 && h === 400, `PNG exportado a 2×: ${w}×${h}`);

// SVG y PDF desde el desplegable; el botón (y Mayús+E) repite el último formato
async function exportFrom(variant) {
  await page.click('[data-more="export"]');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(`[data-variant="${variant}"]`)]);
  return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'latin1') };
}
const svgFile = await exportFrom('export-svg');
ok(svgFile.name === 'trazo.svg' && svgFile.text.includes('width="300" height="200" viewBox="0 0 300 200"') && svgFile.text.includes('fill="#ffd700"'), `SVG exportado: ${svgFile.name}, 300×200, con su relleno`);
ok((await page.getAttribute('#export', 'aria-label')) === 'Exportar SVG', 'el botón exporta ahora en SVG');
const pdfFile = await exportFrom('export-pdf');
ok(pdfFile.name === 'trazo.pdf' && pdfFile.text.startsWith('%PDF-1.4') && pdfFile.text.includes('/MediaBox [0 0 225 150]') && pdfFile.text.trimEnd().endsWith('%%EOF'), `PDF exportado: ${pdfFile.name}, 225×150 pt`);
await page.evaluate(() => window.__trazo.viewer.canvas.focus());
const [again] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Shift+E')]);
ok(again.suggestedFilename() === 'trazo.pdf', `Mayús+E repite el último formato: ${again.suggestedFilename()}`);
const pngAgain = await exportFrom('export-png');
ok(pngAgain.name === 'trazo.png' && (await page.getAttribute('#export', 'aria-label')) === 'Exportar PNG', 'y se vuelve a PNG desde el desplegable');

// 11) tamaño automático: contenido + margen
await page.evaluate(() => {
  const ed = window.__trazo.editor;
  ed.executeEdits('t', [{ range: ed.getModel().getFullModelRange(), text: 'stroke(null);\nbegin([100, 50]);\nlineTo([300, 50]);\nlineTo([300, 150]);\nlineTo([100, 150]);\nclose();' }]);
});
await page.waitForTimeout(500);
await settle();
let b = await page.evaluate(() => window.__trazo.run.scene.bounds);
ok(b.x === 80 && b.y === 30 && b.w === 240 && b.h === 140, `sin size(): documento = contenido + margen 20 (${JSON.stringify(b)})`);
await page.click('#toggle-prefs');
await page.evaluate(() => {
  const ed = window.__trazo.editor;
  ed.executeEdits('t', [{ range: ed.getModel().getFullModelRange(), text: 'stroke(null);\nrect([100, 50], 200, 100);' }]);
});
await settle();
await page.fill('#set-margin', '0');
await page.waitForFunction(() => window.__trazo.run.scene.bounds.w === 200, null, { timeout: 5000 }).catch(() => {});
b = await page.evaluate(() => window.__trazo.run.scene.bounds);
ok(b.w === 200 && b.h === 100, 'el margen se cambia en Ajustes');
// la escena se construye igual que en una ejecución normal: el rect conserva sus tiradores
ok(await page.evaluate(() => window.__trazo.run.scene.items.some((i) => i.kind === 'path' && i.handleCall != null)), 'con el margen nuevo, el rect sigue teniendo sus tiradores');
// las cotas imprimibles crecen con el dibujo; Ajustes las agranda sobre eso
{
  const dimK = () => page.evaluate(() => window.__trazo.run.scene.printDims?.[0]?.k ?? null);
  const setCode = (text) => page.evaluate((t) => {
    const ed = window.__trazo.editor;
    ed.executeEdits('t', [{ range: ed.getModel().getFullModelRange(), text: t }]);
  }, text);
  const dimCode = (n) => `const a = point(0, 0);\nconst b = point(${n}, 0);\nline(a, b);\nkeepDistance(a, b, ${n}, { print: true });`;
  await setCode(dimCode(200));
  await settle();
  const k1 = await dimK();
  await setCode(dimCode(2000));
  await settle();
  const k2 = await dimK();
  await page.fill('#set-dims', '200');
  await page.waitForFunction((k) => Math.abs(window.__trazo.run.scene.printDims[0].k - 2 * k) < 1e-6, k2, { timeout: 5000 }).catch(() => {});
  const k3 = await dimK();
  ok(k1 && k2 / k1 > 9.5 && k2 / k1 < 10.5 && Math.abs(k3 - 2 * k2) < 1e-6, `cotas a la escala del dibujo y del ajuste (${k1}, ${k2}, ${k3})`);
  await page.fill('#set-dims', '100');
  await page.waitForFunction((k) => Math.abs(window.__trazo.run.scene.printDims[0].k - k) < 1e-6, k2, { timeout: 5000 }).catch(() => {});
}

// 12) temas, alto contraste y tamaño grande
// por defecto, el tema sigue al del sistema (y cambia con él)
ok((await page.getAttribute('#prefs-pane [name="theme"][value="system"]', 'aria-checked')) === 'true', 'por defecto está marcado «Según el sistema»');
await page.emulateMedia({ colorScheme: 'dark' });
await page.waitForTimeout(100);
const themeDark = await page.evaluate(() => document.documentElement.dataset.theme);
await page.emulateMedia({ colorScheme: 'light' });
await page.waitForTimeout(100);
const themeLight = await page.evaluate(() => document.documentElement.dataset.theme);
ok(themeDark === 'dark' && themeLight === 'light', `sigue al sistema: oscuro → ${themeDark}, claro → ${themeLight}`);
await page.click('#prefs-pane [name="theme"][value="light"]');
// Ajustes usa las filas de Detalles, y el tema es una botonera como las de la barra
await page.mouse.move(5, 5);
const prefsLook = await page.evaluate(() => {
  const q = (s) => document.querySelector(s);
  const bg = (el) => el && getComputedStyle(el).backgroundColor;
  const pressed = q('#toolbar .tb-group > [aria-pressed="true"]');
  return {
    rows: [...document.querySelectorAll('#prefs-pane .settings label')].filter((l) => !l.closest('.tb-config')).every((l) => l.classList.contains('prop-row')),
    labels: [...document.querySelectorAll('#prefs-pane .prop-l')].map((l) => l.textContent),
    checked: [...document.querySelectorAll('#prefs-pane [name="theme"][aria-checked="true"]')].map((b) => b.value),
    key: bg(q('#prefs-pane [name="theme"][aria-checked="true"]')) === bg(pressed) && !!pressed,
    group: !!q('#prefs-pane .tb-group [name="theme"]'),
    box: [...document.querySelectorAll('#prefs-pane fieldset')].some((f) => getComputedStyle(f).borderTopStyle !== 'none'),
  };
});
ok(prefsLook.rows && prefsLook.labels.join() === 'Tema,Margen,Cotas,Celda,Escala' && prefsLook.checked.join() === 'light' && prefsLook.key && prefsLook.group && !prefsLook.box, `Ajustes con las filas de Detalles y el tema en una botonera (${JSON.stringify(prefsLook)})`);
await page.check('#set-contrast');
await page.check('#set-large');
const look = await page.evaluate(() => ({
  theme: document.documentElement.dataset.theme,
  contrast: document.documentElement.dataset.contrast,
  size: document.documentElement.dataset.size,
  ico: getComputedStyle(document.querySelector('#toolbar .ico')).width,
  monaco: document.querySelector('.monaco-editor').classList.contains('hc-light'),
}));
ok(look.theme === 'light' && look.contrast === 'high' && look.size === 'large' && look.ico === '28px' && look.monaco, `tema claro + alto contraste + grande (${JSON.stringify(look)})`);
if (shots) await page.screenshot({ path: `${shots}/3-claro-contraste.png` });
await page.click('#prefs-pane [name="theme"][value="dark"]');
await page.uncheck('#set-contrast');
await page.uncheck('#set-large');
await page.click('#prefs-close');

// 13) consola plegable, tooltip y atajos
await page.click('#toggle-console');
ok(!(await page.isVisible('#console')), 'la consola se oculta');
await page.evaluate(() => document.activeElement.blur());
await page.keyboard.press('Control+j');
ok(await page.isVisible('#console'), 'Ctrl+J vuelve a mostrar la consola');
await page.hover('#opt-snap');
const tipText = await page.textContent('#tip');
ok(/Ajustar a la rejilla/.test(tipText) && /S$/.test(tipText.trim()), `tooltip con nombre y atajo: "${tipText.trim()}"`);
// botones, listas y teclas son planos: el mismo borde arriba y abajo (sin canto)
const keyLook = await page.evaluate(() => [...document.querySelectorAll('kbd, button, select')].map((k) => { const s = getComputedStyle(k); return [k.id || k.className || k.tagName, s.borderTopWidth, s.borderBottomWidth]; }).filter(([, t, b]) => t !== b));
ok(!keyLook.length, `botones, listas y teclas planos, sin canto (${JSON.stringify(keyLook)})`);
// los botones con texto (.btn) tienen el color de los de la barra
const btnLook = await page.evaluate(() => {
  const bg = (sel) => { const el = document.querySelector(sel); return el && getComputedStyle(el).backgroundColor; };
  return { btn: bg('#draw-undo'), key: bg('#toolbar .tb-group > button:not([aria-pressed="true"])') };
});
ok(btnLook.btn && btnLook.btn === btnLook.key, `los botones con texto son como los de la barra (${JSON.stringify(btnLook)})`);
// todos los campos (texto, número, búsqueda, lista, color) tienen el mismo alto
const fieldLook = await page.evaluate(() => {
  const h = getComputedStyle(document.documentElement).getPropertyValue('--ctl-h').trim();
  const odd = [...document.querySelectorAll('input:not([type="checkbox"], [type="radio"], [type="range"]), select')]
    .filter((el) => !el.closest('.monaco-editor') && !el.matches('.dt-input'))
    .map((el) => [el.id || el.className || el.type, getComputedStyle(el).height])
    .filter(([, v]) => v !== h);
  return { h, odd };
});
ok(fieldLook.h && !fieldLook.odd.length, `los campos tienen todos el mismo alto (${JSON.stringify(fieldLook)})`);
// letra e iconos salen de una escala: con «grandes», crece todo (también lo pequeño)
const scaleLook = await page.evaluate(() => {
  const root = document.documentElement;
  const px = (sel, prop) => { const el = document.querySelector(sel); return el ? parseFloat(getComputedStyle(el)[prop]) : NaN; };
  const read = () => [px('footer', 'fontSize'), px('#work-head > .pane-info', 'fontSize'), px('.pane-title', 'fontSize'), px('.doc-tab', 'fontSize'), px('.doc-tab .dt-ico .ico', 'width')];
  const before = root.dataset.size;
  const small = read();
  root.dataset.size = 'large';
  const big = read();
  if (before === undefined) delete root.dataset.size;
  else root.dataset.size = before;
  return { small, big, grows: small.every((v, i) => v > 0 && big[i] > v) };
});
ok(scaleLook.grows, `con texto grande crece todo, también lo pequeño (${JSON.stringify(scaleLook)})`);
await page.mouse.move(5, 400);
await page.keyboard.press('r');
ok((await page.getAttribute('#opt-grid', 'aria-pressed')) === 'false', 'la tecla R oculta la rejilla');
await page.keyboard.press('r');
const btnText = await page.evaluate(() => [...document.querySelectorAll('#toolbar button:not(#doc-name)')].map((b) => b.textContent.trim()).join(''));
ok(btnText === '', 'los botones no tienen texto, solo iconos');

// 13b) una restricción que choca con una medida calculada: Detalles dice por qué y la arregla
{
  await page.evaluate(() => window.__trazo.editor.setValue('const p1 = point(100, 100);\nlet d = 2 * 16;\nconst r1 = rect(p1, d, 100);\nkeepDistance(p1, r1.points[1], 100);\n'));
  await settle();
  await page.click('#fit');
  await page.click('#tool-select');
  await page.waitForTimeout(150);
  const h = await page.evaluate(() => {
    const v = window.__trazo.viewer;
    const r = v.canvas.getBoundingClientRect();
    const k = v.dims.findIndex((x) => x.kind === 'linear');
    const hit = v._dimHits.find((x) => x.k === k);
    return hit ? { x: r.left + hit.x + hit.w / 2, y: r.top + hit.y + hit.h / 2 } : null;
  });
  ok(!!h, 'la cota de la restricción que no se cumple se ve');
  await page.mouse.click(h.x, h.y);
  await page.waitForTimeout(150);
  const why = await inspText();
  ok(/«ancho» de rect\(\) \(línea 3\) se calcula/.test(why) && (await page.isVisible('#inspector [data-cons="fix"] button')), `Detalles dice qué medida bloquea la restricción y ofrece arreglarlo (${why.slice(0, 160)})`);
  await page.click('#inspector [data-cons="fix"] button');
  await settle();
  await settle();
  ok(/const r1 = rect\(p1, (32|100), 100\);/.test(await code()), `«Escribir el número» pone el valor y el motor ya la cumple (${(await code()).split('\n')[2]})`);
  ok(await page.evaluate(() => window.__trazo.run.sketch.constraints.every((c) => c.ok)), 'la restricción se cumple');
}

// 14) tiradores declarados y geometría de construcción
await page.evaluate(() => window.__trazo.editor.setValue('const sol = point(200, 150);\ncircle(sol, 60);\nrect([320, 100], 80, 40);\n'));
await settle();
await page.click('#fit');
await page.waitForTimeout(100);
const dragTo = async (from, to) => {
  const a = await toScreen(from.x, from.y);
  const b = await toScreen(to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await page.mouse.up();
  await settle();
  await page.waitForTimeout(150);
  await settle();
};
{
  const s0 = await toScreen(200, 205);
  await page.mouse.click(s0.x, s0.y); // dentro del círculo
  await page.waitForTimeout(200);
  const hs = await page.evaluate(() => window.__trazo.viewer.handles().map((h) => [h.anchorIndex, Math.round(h.x), Math.round(h.y), h.role, h.editable]));
  ok(JSON.stringify(hs) === JSON.stringify([['h0', 200, 150, 'vertex', true], ['h1', 260, 150, 'value', true]]), `el círculo muestra centro y radio (${JSON.stringify(hs)})`);
  const secs = await page.$$eval('#inspector .insp-sec', (ss) => ss.map((s) => `${s.querySelector('.insp-sec-t').textContent.trim()}${s.classList.contains('closed') ? ' (plegado)' : ''}`).join());
  ok(secs === 'Geometría,Estilo,Más información (plegado)', `tres bloques: Geometría, Estilo y, plegado, Más información (${secs})`);
  ok(/^circle\(\) · línea \d+$/.test((await page.textContent('#inspector [data-group="geometry"] .insp-sec-link[data-line]')).trim()), 'la línea que crea la forma está en la cabecera de Geometría');
  // los enlaces (a una línea del código o a otra página) son el mismo componente
  const links = await page.evaluate(() => {
    const els = [...document.querySelectorAll('#inspector button[data-line]:not(.chip), #console a[data-line], .pane-body a')];
    return { n: els.length, cls: els.every((el) => el.matches('.link, .pane-body a')), colors: [...new Set(els.map((el) => getComputedStyle(el).color))] };
  });
  ok(links.n >= 3 && links.cls && links.colors.length === 1, `un solo estilo de enlace (${JSON.stringify(links)})`);
  // títulos de sección y flechas de plegar: un solo componente cada uno
  const secLook = await page.evaluate(() => {
    const look = (el) => { const s = getComputedStyle(el); return [s.color, s.fontSize, s.fontWeight, s.letterSpacing, s.textTransform].join(' '); };
    const titles = [...document.querySelectorAll('.insp-sec-t, .help-sec h3, .ref-group h3, .settings legend')];
    const chevs = [...document.querySelectorAll('#inspector [aria-expanded], #scene-tree .tr-row.group')].map((el) => el.querySelector('.chev'));
    const hrs = [...document.querySelectorAll('#inspector hr')];
    return { n: titles.length, looks: [...new Set(titles.map(look))], chevs: chevs.length, all: chevs.every(Boolean), hrs: hrs.length, sep: hrs.every((h) => h.classList.contains('sep')) };
  });
  ok(secLook.n >= 5 && secLook.looks.length === 1 && secLook.chevs >= 3 && secLook.all && secLook.hrs >= 1 && secLook.sep, `títulos de sección, flechas y separadores con un solo estilo (${JSON.stringify(secLook)})`);
  ok(!!(await page.$('#inspector [data-group="geometry"] [data-geo="m.diam"]')), 'las medidas que se pueden editar (diámetro) van en Geometría');
  ok(
    !(await page.$('#inspector [data-group="geometry"] [data-geo="m.area"], #inspector [data-group="geometry"] [data-geo="m.per"]')) &&
      !!(await page.$('#inspector [data-group="info"] [data-geo="m.area"]')) &&
      !!(await page.$('#inspector [data-group="info"] [data-geo="m.per"]')),
    'lo que nunca se edita (área, perímetro) va en Más información',
  );
  ok(!(await page.$('#inspector [data-group="info"] .insp-lock')), 'en Más información no hay candados: solo se consulta');
  const rad = await tpGet('[data-geo="h1"]');
  ok(rad && rad.value === '60' && !rad.disabled, `Geometría muestra el radio como campo editable (${JSON.stringify(rad)})`);
  await dragTo({ x: 260, y: 150 }, { x: 290, y: 150 });
  ok((await code()).includes('circle(sol, 90);'), 'arrastrar el rombo del radio cambia r en el código');
  await dragTo({ x: 200, y: 150 }, { x: 180, y: 140 });
  ok((await code()).includes('point(180, 140)'), 'arrastrar el centro mueve el point() de sol');
  const s1 = await toScreen(360, 120);
  await page.mouse.click(s1.x, s1.y);
  await page.waitForTimeout(200);
  await dragTo({ x: 400, y: 140 }, { x: 420, y: 170 });
  ok((await code()).includes('rect([320, 100], 100, 70);'), 'la esquina del rectángulo cambia ancho y alto');
}
await page.click('#doc-new');
await page.click('[data-new="ex:geometria"]');
await settle();
await page.click('#fit');
await page.waitForTimeout(300);
const rightAngle = () =>
  page.evaluate(() => {
    const it = window.__trazo.run.scene.items.find((i) => i.kind === 'path' && i.closed && i.segs.length === 5);
    const [a, b, q] = it.segs.map((s) => s.p);
    return Math.abs((a.x - b.x) * (q.x - b.x) + (a.y - b.y) * (q.y - b.y)) < 1e-6;
  });
ok(await rightAngle(), 'geometría: el trapecio tiene un ángulo recto en b');
{
  const s0 = await toScreen(180, 250);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(200);
  const hs = await page.evaluate(() => window.__trazo.viewer.handles().map((h) => [h.label, h.editable]));
  ok(JSON.stringify(hs) === JSON.stringify([['a', true], ['b', true], [null, false], ['p', true]]), `polygon([a, b, q, p]): q calculado, los demás arrastrables (${JSON.stringify(hs)})`);
  await dragTo({ x: 300, y: 300 }, { x: 330, y: 250 });
  ok((await code()).includes('const b = point(330, 250);'), 'arrastrar b reescribe su point()');
  ok(await rightAngle(), 'el ángulo recto se conserva al arrastrar');
}
{
  const n = await page.evaluate(() => window.__trazo.run.scene.items.filter((i) => i.kind === 'guide' || i.construction).length);
  ok(n >= 4, `las construcciones quedan en la escena: guías y figuras de construcción (${n})`);
}
await page.click('#opt-hidden');
{
  // la paralela por p: pasa por p (100,130) en dirección de la base
  const s0 = await toScreen(100 + (330 - 70) * 0.5, 130 + (250 - 340) * 0.5);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(200);
  const sel = await page.evaluate(() => window.__trazo.run.scene.byId.get(window.__trazo.viewer.selectedId));
  ok(sel && sel.kind === 'guide' && sel.shape === 'line', 'con geometría oculta, un clic selecciona una guía');
  ok(/de construcción/.test(await inspText()), 'el inspector explica que es geometría de construcción');
  const labels = await page.evaluate(() => window.__trazo.viewer.handles().map((h) => h.label).filter(Boolean));
  ok(!labels.includes('centro') && !labels.includes('t'), 'los nombres internos de la biblioteca no se muestran');
  if (shots) await page.screenshot({ path: `${shots}/4-geometria.png` });
}
await page.click('#opt-hidden');

// 15) herramienta Restricción
await page.evaluate(() =>
  window.__trazo.editor.setValue('size(500, 300);\nconst a = point(40, 60);\nconst b = point(260, 110);\nconst c = point(60, 200);\nconst d = point(300, 210);\nline(a, b);\nline(c, d);\npolygon([[340, 60], [460, 80], [420, 220]]);\n'),
);
await settle();
await page.click('#fit');
await page.waitForTimeout(100);
await page.mouse.move(5, 400);
await page.click('#cons-perpendicular');
ok(await page.isVisible('#cons-bar'), 'el botón Perpendicular activa la herramienta y su barra');
{
  let s0 = await toScreen(150, 85);
  await page.mouse.click(s0.x, s0.y);
  s0 = await toScreen(270, 209);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(150);
  await settle();
  await settle();
  ok(/polygon\(\[\[340, 60\], \[460, 80\], \[420, 220\]\]\);\nkeepPerpendicular\(\[a, b\], \[c, d\]\);\n$/.test(await code()), `elegir la relación la escribe como keepPerpendicular donde está el cursor, al final (${(await code()).split('\n').slice(-3).join(' ')})`);
  const isPerp = () =>
    page.evaluate(() => {
      const [l1, l2] = window.__trazo.run.scene.items.filter((i) => i.kind === 'path');
      const v = (it) => ({ x: it.segs[1].p.x - it.segs[0].p.x, y: it.segs[1].p.y - it.segs[0].p.y });
      const [u, w] = [v(l1), v(l2)];
      return Math.abs(u.x * w.x + u.y * w.y) / Math.hypot(u.x, u.y) / Math.hypot(w.x, w.y) < 1e-4;
    });
  ok(await isPerp(), 'el motor deja los dos lados perpendiculares');
  ok((await page.$$('#scene-tree .tr-row.cons')).length === 1, 'la restricción aparece en el árbol de la escena');
  // arrastrar b: se mantiene
  await page.keyboard.press('v');
  const bPos = await page.evaluate(() => window.__trazo.run.scene.items.filter((i) => i.kind === 'path')[0].segs[1].p);
  const aPos = await page.evaluate(() => window.__trazo.run.scene.items.filter((i) => i.kind === 'path')[0].segs[0].p);
  s0 = await toScreen((aPos.x + bPos.x) / 2, (aPos.y + bPos.y) / 2);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(150);
  const before = await code();
  await dragTo(bPos, { x: bPos.x, y: bPos.y - 30 });
  await settle();
  ok((await code()) !== before && (await isPerp()), 'al arrastrar un extremo, la perpendicularidad se mantiene y el código se actualiza');
  // vertical en un lado del polígono: los [x, y] reciben nombre
  await page.click('#cons-vertical');
  s0 = await toScreen(445, 160);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(150);
  await settle();
  await settle();
  ok(/const p1 = point\([-\d.]+, [-\d.]+\);\nconst p2 = point\([-\d.]+, [-\d.]+\);\npolygon\(\[\[340, 60\], p1, p2\]\);\nkeepPerpendicular\(\[a, b\], \[c, d\]\);\nkeepVertical\(\[p1, p2\]\);/.test(await code()), `vertical: ${(await code()).split('\n').slice(-5).join(' ')}`);
  // Ctrl+Z deshace de una vez (también lo que el motor escribió)
  await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
  await settle();
  await settle();
  ok((await code()).includes('polygon([[340, 60], [460, 80], [420, 220]]);'), 'Ctrl+Z deshace la restricción de una vez');
  // liberar d: quita su restricción
  const dScreen = await page.evaluate(() => window.__trazo.run.scene.items.filter((i) => i.kind === 'path')[1].segs[1].p);
  await page.click('#cons-free');
  s0 = await toScreen(dScreen.x, dScreen.y);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(150);
  await settle();
  ok(!(await code()).includes('keepPerpendicular'), 'Liberar quita las restricciones de d');
  // un botón por herramienta: se eligen solo los elementos que admite
  ok((await page.$$('#toolbar [data-group="constraints"] button')).length === 13 && !(await page.$('#toolbar #tool-constrain')) && !(await page.$('#cons-alignH, #cons-online, #cons-distanceLine')), 'la barra tiene un botón por herramienta (sin Misma altura, Sobre la recta… aparte)');
  await page.click('#cons-parallel');
  ok(/Paralela/.test(await page.textContent('#cons-bar')) && /elige dos lados/.test(await page.textContent('#cons-bar')), 'Paralela pide dos lados');
  const aP = await page.evaluate(() => window.__trazo.run.scene.items.filter((i) => i.kind === 'path')[0].segs[0].p);
  s0 = await toScreen(aP.x, aP.y);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(150);
  {
    const h = await page.textContent('#hint');
    const n = await page.evaluate(() => window.__trazo.cons.picks.length);
    ok(/elige dos lados/.test(h) && n === 0, `un punto no vale para Paralela: lo dice y no lo coge (${h} · ${n})`);
  }
  await page.click('#cons-vertical');
  ok(await page.getAttribute('#cons-vertical', 'aria-pressed') === 'true', 'el botón de la restricción queda marcado');
  s0 = await toScreen(445, 160);
  await page.mouse.click(s0.x, s0.y);
  await settle();
  ok(/keepVertical\(\[p1, p2\]\)/.test(await code()), 'el botón Vertical aplica la restricción al elegir el lado');
  ok(await page.getAttribute('#cons-vertical', 'aria-pressed') === 'true', 'sigue en Vertical para aplicar otra');
  await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
  await settle();
  await settle();
  if (shots) await page.screenshot({ path: `${shots}/5-restriccion.png` });
  await page.keyboard.press('v');
}

// 16) reglas y líneas guía: guideX / guideY son geometría de construcción
await page.evaluate(() => window.__trazo.editor.setValue('size(500, 300);\nconst a = point(40, 60);\nline(a, [260, 110]);\n'));
await settle();
await page.click('#fit');
await page.waitForTimeout(100);
{
  const guides = () => page.evaluate(() => JSON.stringify(window.__trazo.run.scene.items.filter((i) => i.kind === 'guide').map((g) => (g.a.x === g.b.x ? ['x', g.a.x] : ['y', g.a.y]))));
  const rect = await page.evaluate(() => {
    const r = window.__trazo.viewer.canvas.getBoundingClientRect();
    return { l: r.left, t: r.top, R: window.__trazo.viewer.rulerSize() };
  });
  ok(rect.R > 0, 'las reglas se muestran por defecto');
  const raw = async (a, z) => {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let k = 1; k <= 8; k++) {
      await page.mouse.move(a.x + ((z.x - a.x) * k) / 8, a.y + ((z.y - a.y) * k) / 8);
      await page.waitForTimeout(20);
    }
    await page.mouse.up();
    await settle();
  };
  let q = await toScreen(150, 100);
  await raw({ x: q.x, y: rect.t + rect.R / 2 }, { x: q.x, y: q.y + 2 });
  q = await toScreen(200, 150);
  await raw({ x: rect.l + rect.R / 2, y: q.y }, { x: q.x + 2, y: q.y });
  ok((await code()).endsWith('\nguideY(100);\nguideX(200);\n'), `arrastrar desde las reglas escribe guideY / guideX donde está el cursor: ${JSON.stringify((await code()).slice(-40))}`);
  ok((await guides()) === '[["y",100],["x",200]]', `son geometría de construcción de la escena (${await guides()})`);
  // un punto nuevo se pega al cruce de las guías y, cerca de una sola, a ella
  await page.keyboard.press('p');
  q = await toScreen(202, 102);
  await page.mouse.click(q.x, q.y);
  await settle();
  ok((await code()).includes('point(200, 100)'), 'los puntos nuevos se pegan al cruce de las líneas guía');
  await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
  await settle();
  q = await toScreen(202, 248);
  await page.mouse.click(q.x, q.y);
  await settle();
  ok((await code()).includes('point(200, 250)'), `cerca de una guía, el punto se pega a ella: ${(await code()).split('\n').slice(-2).join(' ')}`);
  await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
  await settle();
  await page.click('#tool-select');
  // mover la guía vertical: se arrastra entera, como cualquier figura
  q = await toScreen(200, 220);
  await raw(q, await toScreen(250, 220));
  ok((await code()).includes('guideX(250);') && (await guides()).includes('["x",250]'), `arrastrar una línea guía cambia su número en el código: ${(await code()).split('\n').slice(-2).join(' ')}`);
  // elegirla y borrarla con Supr
  q = await toScreen(420, 100);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(150);
  await page.keyboard.press('Delete');
  await settle();
  ok(!(await code()).includes('guideY') && (await guides()) === '[["x",250]]', 'Supr borra la guía elegida');
  await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
  await settle();
  ok((await code()).includes('guideY(100);'), 'Ctrl+Z la recupera');
  // guía calculada: se ve, no se arrastra
  await page.evaluate(() => window.__trazo.editor.setValue('size(500, 300);\nconst w = 500;\nguideX(w / 2);\nline([40, 60], [260, 110]);\n'));
  await settle();
  q = await toScreen(250, 220);
  await raw(q, await toScreen(300, 220));
  ok((await code()).includes('guideX(w / 2);') && /se calcula|No se puede mover/.test(await page.textContent('#hint')), `una guía calculada no se arrastra: ${await page.textContent('#hint')}`);
  // ocultar reglas
  await page.keyboard.press('Shift+R');
  await page.waitForTimeout(100);
  ok((await page.evaluate(() => window.__trazo.viewer.rulerSize())) === 0 && (await page.getAttribute('#opt-rulers', 'aria-pressed')) === 'false', 'Mayús+R oculta las reglas');
  await page.keyboard.press('Shift+R');
  if (shots) await page.screenshot({ path: `${shots}/6-guias.png` });
}

// 17) detalles: parámetros geométricos editables y bloqueados
await page.evaluate(() => window.__trazo.editor.setValue('size(300, 200);\nconst c = point(100, 100);\nconst r = 30;\ncircle(c, r * 2);\nconst q = point(c.x, 15);\n'));
await settle();
await page.click('#fit');
await page.waitForTimeout(100);
{
  let s0 = await toScreen(100, 150);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(200);
  const r0 = await tpGet('[data-geo="h1"]');
  ok(r0 && r0.disabled && (await page.$('#inspector [data-geo="h1"].insp-locked')), `un parámetro calculado (r * 2) sale bloqueado (${JSON.stringify(r0)})`);
  await page.click('#inspector [data-geo="h1"] .insp-lock');
  ok(/se calcula en la línea 4/.test(await inspText('.insp-why')), 'el candado explica por qué no se puede cambiar (debajo del valor)');
  await page.click('#inspector [data-geo="h1"] .insp-lock');
  ok(!(await page.$('#inspector .insp-why')), 'otro clic en el candado oculta el motivo');
  // candado, cierre de pestaña y botones de las cabeceras: el mismo botón de solo icono
  {
    const sels = ['#inspector [data-geo="h1"] .insp-lock', '#doc-tabs .dt-close', '.pane-actions .icon-btn'];
    const hoverBg = async (sel) => {
      await page.hover(sel);
      await page.waitForTimeout(60);
      return page.$eval(sel, (el) => { const s = getComputedStyle(el); return { cls: el.classList.contains('icon-btn'), bg: s.backgroundColor, edge: s.borderTopColor, r: s.borderTopLeftRadius }; });
    };
    const looks = [];
    for (const s of sels) looks.push(await hoverBg(s));
    await page.mouse.move(5, 5);
    const one = looks.every((l) => l.cls && l.edge === 'rgba(0, 0, 0, 0)' && l.bg === looks[0].bg && l.r === looks[0].r) && looks[0].bg !== 'rgba(0, 0, 0, 0)';
    ok(one, `los botones de solo icono son el mismo componente (${JSON.stringify(looks)})`);
  }
  await tpSet('[data-geo="h0"]', '120', 0);
  await settle();
  ok((await code()).includes('const c = point(120, 100);'), 'escribir x del centro cambia el point() en el código');
  // como en Blender: arrastrar el campo cambia el número; al soltar, un solo paso para deshacer
  {
    const box = await page.locator('#inspector [data-geo="h0"] input').first().boundingBox();
    const cy = box.y + box.height / 2;
    await page.mouse.move(box.x + 10, cy);
    await page.mouse.down();
    for (let dx = 5; dx <= 30; dx += 5) await page.mouse.move(box.x + 10 + dx, cy);
    await page.waitForTimeout(200); // el código se actualiza a su ritmo mientras se arrastra
    ok(/point\(150, 100\)/.test(await code()), `arrastrar el campo cambia el código en vivo (${(await code()).split('\n')[1]})`);
    await page.mouse.up();
    await settle();
    ok((await code()).includes('const c = point(150, 100);') && !(await page.evaluate(() => document.activeElement?.matches('#inspector input'))), 'al soltar queda el valor y el campo no se abre');
    await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
    await settle();
    ok((await code()).includes('const c = point(120, 100);'), 'un arrastre se deshace de una vez');
    // un clic sin arrastrar abre el campo para escribir; admite cuentas
    const inp = page.locator('#inspector [data-geo="h0"] input').first();
    await inp.click();
    ok(await inp.evaluate((i) => document.activeElement === i), 'un clic sin arrastrar abre el campo para escribir');
    await inp.fill('100 + 2*5');
    await inp.press('Enter');
    await settle();
    ok((await code()).includes('const c = point(110, 100);'), 'una cuenta se escribe como su resultado');
    await page.locator('#inspector [data-geo="h0"] input').first().click();
    await page.keyboard.press('ArrowUp');
    await settle();
    ok((await code()).includes('const c = point(111, 100);'), 'flecha arriba: un paso más');
    await page.keyboard.press('Escape');
    for (let k = 0; k < 2; k++) {
      await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
      await settle();
    }
    ok((await code()).includes('const c = point(120, 100);'), 'deshacer vuelve al valor de antes');
  }
  const diam = await tpGet('[data-geo="m.diam"]');
  ok(diam && diam.value === '120' && diam.disabled, 'Medidas: diámetro calculado y bloqueado (el radio es una expresión)');
  // punto parcialmente literal: x calculada, y editable
  await page.click('#opt-hidden'); // q no forma parte de ninguna forma: geometría oculta
  s0 = await toScreen(120, 15);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(200);
  await page.click('#opt-hidden');
  const px = await tpGet('[data-geo="pos"][data-f="0"]');
  const py = await tpGet('[data-geo="pos"][data-f="1"]');
  ok(px && px.disabled && py && !py.disabled, `point(c.x, 15): x bloqueada, y editable (${JSON.stringify([px, py])})`);
  await tpSet('[data-geo="pos"][data-f="1"]', '30');
  await settle();
  ok((await code()).includes('const q = point(c.x, 30);'), 'escribir y solo cambia el literal');
  await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
  await settle();
  ok((await code()).includes('const q = point(c.x, 15);'), 'Ctrl+Z deshace el cambio del panel');
  // línea: longitud y ángulo editables mueven el extremo b
  await page.evaluate(() => window.__trazo.editor.setValue('size(300, 200);\nline([20, 20], [120, 20]);\nbegin([20, 100]);\nlineTo([80, 100]);\nlineTo([80, 160]);\nend();\n'));
  await settle();
  s0 = await toScreen(70, 20);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(200);
  ok((await tpGet('[data-geo="m.len"]'))?.value === '100', 'línea: muestra su longitud');
  await tpSet('[data-geo="m.ang"]', '90');
  await settle();
  ok((await code()).includes('line([20, 20], [20, 120]);'), `línea: escribir el ángulo gira el extremo b (${(await code()).split('\n')[1]})`);
  await tpSet('[data-geo="m.len"]', '50');
  await settle();
  ok((await code()).includes('line([20, 20], [20, 70]);'), 'línea: escribir la longitud mueve b');
  // sucesión de líneas: carpeta de vértices
  s0 = await toScreen(80, 130);
  await page.mouse.click(s0.x, s0.y);
  await page.waitForTimeout(200);
  ok(
    !!(await page.$('#inspector [data-group="geometry"][data-shape="polyline"]')) &&
      (await page.$$('#inspector [data-group="vertices"] .insp-row[data-geo]')).length === 3,
    'sucesión de líneas: carpeta con sus 3 vértices',
  );
  await tpSet('[data-group="vertices"] [data-geo]:nth-child(2)', '90', 0);
  await settle();
  ok((await code()).includes('lineTo([90, 100]);'), `editar un vértice cambia su lineTo (${(await code()).split('\n')[3]})`);
  ok((await tpGet('[data-geo="m.per"]'))?.disabled, 'la longitud total es calculada');
  if (shots) await page.screenshot({ path: `${shots}/7-detalles.png` });
}

// 18) texto: textBox dibuja letras, el panel lo explica y el estilo va a sus opciones
{
  await page.evaluate(() =>
    window.__trazo.editor.setValue('size(300, 200);\nbackground("#ffffff");\ntextBox([20, 20, 120, 30], "Un texto demasiado largo para esta caja", { size: 20 });\ntext([20, 150], "Hola", { size: 40 });\n'),
  );
  await settle();
  await page.waitForFunction(() => window.__trazo.run.scene.items.filter((i) => i.kind === 'text').length === 2);
  const run = await page.evaluate(() => ({ logs: window.__trazo.run.logs.map((l) => l.text), items: window.__trazo.run.scene.items.filter((i) => i.kind === 'text').map((i) => ({ fits: i.fits, lines: i.lines.length })) }));
  ok(run.items[0].fits === false && run.items[0].lines > 1 && run.logs.some((t) => /no cabe en el alto de la caja/.test(t)), 'textBox: no cabe, se sale y avisa en la consola');
  // las letras se pintan: píxeles oscuros donde está «Hola»
  await page.waitForTimeout(300);
  const dark = await page.evaluate(() => {
    const v = window.__trazo.viewer;
    const c = v.canvas.getContext('2d');
    let n = 0;
    for (let x = 20; x < 110; x += 2) {
      const px = Math.round((x * v.view.s + v.view.ox) * v.dpr);
      const py = Math.round((138 * v.view.s + v.view.oy) * v.dpr);
      const d = c.getImageData(px, py, 1, 1).data;
      if (d[0] < 100 && d[1] < 100 && d[2] < 100) n++;
    }
    return n;
  });
  ok(dark > 3, `text(): las letras se dibujan (${dark} muestras oscuras)`);
  const s1 = await toScreen(40, 140);
  await page.mouse.click(s1.x, s1.y);
  await page.waitForTimeout(250);
  const t = await inspText();
  ok(/text\(\)/.test(t) && /Inter · normal/.test(t) && (await tpGet('[data-geo="m.size"]'))?.value === '40', 'panel: un texto muestra fuente y tamaño');
  await setColor('fill', '#ff0000');
  await settle();
  ok((await code()).includes('text([20, 150], "Hola", { size: 40, fill: "#ff0000" });'), 'panel: «este objeto» escribe el relleno en las opciones de text()');
  // el ejemplo de texto se carga sin errores
  await page.click('#doc-new');
  await page.click('[data-new="ex:texto"]');
  await page.waitForFunction(() => window.__trazo.run.scene && window.__trazo.run.scene.items.filter((i) => i.kind === 'text').length > 20);
  ok(!(await page.evaluate(() => window.__trazo.run.error)), 'el ejemplo «Texto» se ejecuta sin errores');
  if (shots) await page.screenshot({ path: `${shots}/8-texto.png` });
}

// 19. Árbol de la escena: grupos del código, selección en los dos sentidos
{
  await page.evaluate(() =>
    window.__trazo.editor.setValue('size(300, 200);\nfunction fila(y) {\n  for (let i = 0; i < 3; i++) circle([40 + i * 60, y], 20);\n}\nfila(50);\nfila(140);\nrect([0, 0], 10, 10);\n'),
  );
  await settle();
  await page.waitForFunction(() => document.querySelectorAll('#scene-tree .tr-row').length === 3);
  const rows = async () => page.$$eval('#scene-tree .tr-row', (rs) => rs.map((r) => ({ t: r.querySelector('.tr-label').textContent, lvl: r.getAttribute('aria-level'), sel: r.classList.contains('sel') })));
  let r = await rows();
  ok(r.map((x) => x.t).join('|') === 'forfila()|forfila()|Rectángulo' && (await page.textContent('#tree-count')) === '7', `árbol: una fila por llamada a fila() y el rectángulo (${r.map((x) => x.t).join('|')})`);
  // clic en un objeto del visor: el árbol se despliega hasta él y lo marca
  const p = await toScreen(160, 140);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(250);
  r = await rows();
  const sel = r.filter((x) => x.sel);
  ok(r.length === 6 && sel.length === 1 && sel[0].t.startsWith('Circunferencia') && sel[0].t.includes('#2') && sel[0].lvl === '2', 'árbol: seleccionar en el visor despliega y marca el objeto');
  // clic en un grupo: resalta sus objetos y deja de haber selección
  await page.locator('#scene-tree .tr-row[aria-level="1"]').nth(1).click(); // fila(140), desplegada
  const hl = await page.evaluate(() => window.__trazo.viewer.highlight.size);
  ok(hl === 3 && !(await page.$('#scene-tree .tr-row.sel[aria-level="2"]')), `árbol: elegir un grupo resalta sus ${hl} objetos`);
  // teclado: ↓ selecciona el objeto siguiente
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(150);
  ok(/circle/.test(await page.textContent('#details-what')), 'árbol: ↓ selecciona el siguiente objeto');
  // cerrar el panel y abrirlo desde la barra de actividad
  await page.click('#tree-close');
  const closedTree = !(await page.isVisible('#scene-tree')) && (await page.isVisible('#details'));
  await page.click('#toggle-tree');
  ok(closedTree && (await page.isVisible('#scene-tree')), 'árbol: se cierra y se abre desde la barra de actividad');
  // partes de un objeto: enlaces a sus puntos y atributos; un enlace salta al punto
  await page.evaluate(() => window.__trazo.editor.setValue('const a = point(40, 160, { fixed: true });\nconst b = point(240, 160);\nline(a, b);\nrect([20, 20], 100, 40);\n'));
  await settle();
  await page.waitForFunction(() => document.querySelectorAll('#scene-tree .tr-row').length === 4);
  await page.locator('#scene-tree .tr-row', { hasText: 'Línea' }).locator('.tr-chev').click();
  await page.locator('#scene-tree .tr-row', { hasText: 'Rectángulo' }).locator('.tr-chev').click();
  const links = await page.$$eval('#scene-tree .tr-row.link', (rs) => rs.map((r) => r.textContent));
  const attrs = await page.$$eval('#scene-tree .tr-row.attr', (rs) => rs.map((r) => r.querySelector('.tr-label').textContent));
  ok(links.length === 2 && links[0].includes('Punto a') && links[0].includes('fijo') && attrs.join('|') === 'p x 20 · y 20|tamaño ancho 100 · alto 40', `árbol: partes de la línea (${links.length} enlaces) y del rectángulo (${attrs.join('|')})`);
  await page.locator('#scene-tree .tr-row.link', { hasText: 'Punto b' }).click();
  await page.waitForTimeout(200);
  const focused = await page.evaluate(() => document.activeElement?.closest('.tr-row')?.querySelector('.tr-label')?.textContent);
  const selKind = await page.evaluate(() => window.__trazo.run.scene.items.find((i) => i.id === window.__trazo.viewer.selectedId)?.kind);
  ok(focused?.startsWith('Punto b') && selKind === 'point', `árbol: un enlace selecciona su punto y salta a él (${focused})`);
  // una booleana lleva dentro sus entradas (enlaces) y sus piezas; un objeto enlaza a sus restricciones
  await page.evaluate(() => window.__trazo.editor.setValue('const a = point(40, 160, { fixed: true });\nconst b = point(240, 160);\nkeepHorizontal(a, b);\nline(a, b);\nconst barra = rect([0, 30], 200, 20);\nconst corte = rect([60, 0], 20, 80);\nconst u = subtract(barra, corte);\n'));
  await settle();
  await page.waitForFunction(() => [...document.querySelectorAll('#scene-tree .tr-row')].some((r) => r.textContent.includes('Resta u')));
  await page.locator('#scene-tree .tr-row.group', { hasText: 'Resta u' }).locator('.tr-chev').click();
  const inBool = await page.$$eval('#scene-tree .tr-row[aria-level="2"]', (rs) => rs.map((r) => r.querySelector('.tr-label').textContent));
  ok(inBool.join('|').includes('entrada → Rectángulo barra|entrada → Rectángulo corte|pieza 1 de 2|pieza 2 de 2'), `árbol: la booleana enlaza a sus entradas y lleva sus piezas (${inBool.join('|')})`);
  await page.locator('#scene-tree .tr-row:not(.link)', { hasText: 'Punto a' }).locator('.tr-chev').click();
  await page.locator('#scene-tree .tr-row.link', { hasText: 'restricción' }).first().click();
  await page.waitForTimeout(200);
  ok((await page.textContent('#details-what')).startsWith('Restricción · Horizontal'), 'árbol: el enlace a una restricción la elige');
  // buscar: quedan las filas que coinciden y sus grupos
  await page.fill('#tree-search', 'rectangulos');
  await page.waitForTimeout(150);
  const found = await page.$$eval('#scene-tree .tr-row', (rs) => rs.map((r) => r.className.includes('hit') + ':' + r.querySelector('.tr-label').textContent));
  ok(found.length >= 2 && found.every((t) => !t.startsWith('true') || t.includes('Rectángulo')) && found.some((t) => t.startsWith('false:Resta')), `árbol: buscar «rectangulos» deja los rectángulos y su booleana (${found.join('|')})`);
  await page.fill('#tree-search', 'zzz');
  await page.waitForTimeout(150);
  ok((await page.textContent('#scene-tree')).includes('Nada coincide con «zzz»'), 'árbol: sin resultados lo dice');
  await page.focus('#tree-search');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  ok((await page.inputValue('#tree-search')) === '' && (await page.$$('#scene-tree .tr-row:not([aria-level="2"]):not([aria-level="3"])')).length >= 4, 'árbol: Esc borra la búsqueda y vuelve el árbol entero');
  // menú contextual: ponerle nombre a una figura sin nombre
  await page.evaluate(() => window.__trazo.editor.setValue('rect([20, 20], 100, 40);\ncircle([200, 100], 30);\n'));
  await settle();
  await page.waitForFunction(() => document.querySelectorAll('#scene-tree .tr-row').length === 2);
  await page.locator('#scene-tree .tr-row', { hasText: 'Circunferencia' }).click({ button: 'right' });
  await page.waitForTimeout(150);
  const menuItems = await page.$$eval('#tree-menu button', (bs) => bs.map((b) => b.textContent));
  ok(await page.isVisible('#tree-menu') && menuItems.some((t) => t.startsWith('Ir al código')) && menuItems.some((t) => t.startsWith('Ponerle nombre')), `árbol: clic derecho abre el menú de la fila (${menuItems.join(' | ')})`);
  await page.keyboard.press('Escape');
  ok(!(await page.isVisible('#tree-menu')), 'árbol: Esc cierra el menú');
  await page.locator('#scene-tree .tr-row', { hasText: 'Circunferencia' }).click({ button: 'right' });
  await page.locator('#tree-menu button', { hasText: 'Ponerle nombre' }).click();
  await settle();
  ok((await code()).includes('const k1 = circle([200, 100], 30);'), 'árbol: «Ponerle nombre» escribe const k1 = …');
  // el cursor del editor marca las filas de su línea
  await page.evaluate(() => {
    const ed = window.__trazo.editor;
    ed.focus();
    ed.setPosition({ lineNumber: 1, column: 3 });
  });
  await page.waitForTimeout(200);
  const at = await page.$$eval('#scene-tree .tr-row.at', (rs) => rs.map((r) => r.querySelector('.tr-label').textContent));
  ok(at.length === 1 && at[0].startsWith('Rectángulo'), `árbol: el cursor del editor marca las filas de su línea (${at.join('|')})`);
  if (shots) await page.screenshot({ path: `${shots}/9-arbol.png` });
}

// 20. Espacio de trabajo: una cabecera común (pestañas) y qué se ve: código, los dos o dibujo
{
  const box = async (sel) => page.locator(sel).boundingBox();
  const vis = (sel) => page.isVisible(sel);
  const mode = () => page.$eval('main', (m) => m.dataset.work);
  ok(!(await page.$('#act-max, #act-layout, #layout-menu, .min-btn, .max-btn, .area-strip')), 'sin botones de plegar ni maximizar por zona ni franjas');
  ok((await page.$$('#work-mode [data-mode]')).length === 3 && (await page.getAttribute('#work-mode [data-mode="both"]', 'aria-checked')) === 'true', 'el selector tiene tres modos y empieza en «Código y dibujo»');
  const head = await box('#work-head');
  const ed = await box('#editor');
  const vw0 = await box('#viewer');
  ok(head.x <= ed.x + 1 && head.x + head.width >= vw0.x + vw0.width - 1, 'la cabecera común abarca el código y el dibujo');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Shift+F');
  await page.waitForTimeout(200);
  const vw = (await box('#viewer')).width;
  ok((await mode()) === 'view' && !(await vis('#editor')) && (await vis('#sidebar')) && vw > 700, `Mayús+F deja solo el dibujo, con el lateral (${Math.round(vw)} px)`);
  ok(await vis('#doc-tabs .doc-tab.cur'), 'con el código oculto, las pestañas de los dibujos siguen a la vista');
  await page.keyboard.press('Shift+F');
  await page.waitForTimeout(200);
  ok((await mode()) === 'both' && (await vis('#editor')) && (await vis('#viewer')), 'Mayús+F otra vez vuelve a los dos');
  await page.click('#work-mode [data-mode="code"]');
  await page.waitForTimeout(200);
  ok(!(await vis('#viewer')) && (await vis('#editor')) && (await box('#editor')).width > 700, 'solo el código');
  // cambiar de dibujo con el código oculto
  await page.click('#work-mode [data-mode="view"]');
  await page.waitForTimeout(200);
  const other = await page.$('#doc-tabs .doc-tab:not(.cur)');
  if (other) {
    const name = await other.textContent();
    await other.click();
    await settle();
    ok((await page.textContent('#doc-tabs .doc-tab.cur')) === name, 'se cambia de dibujo desde las pestañas con solo el dibujo a la vista');
    await page.click('#doc-tabs .doc-tab:not(.cur)');
    await settle();
  }
  await page.click('#work-mode [data-mode="both"]');
  await page.waitForTimeout(200);
  // flechas dentro del selector
  await page.focus('#work-mode [data-mode="both"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(150);
  ok((await mode()) === 'view', 'las flechas cambian de modo en el selector');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(150);
  // doble clic en el separador: mitad y mitad
  const sp = await box('#split');
  await page.mouse.dblclick(sp.x + sp.width / 2, sp.y + sp.height / 2);
  await page.waitForTimeout(200);
  const e2 = await box('#editor');
  const v2 = await box('#viewer');
  ok(Math.abs(e2.width - v2.width) < 12, `doble clic en el separador los deja a la mitad (${Math.round(e2.width)} y ${Math.round(v2.width)})`);
  // Escena y dibujo sin código
  await page.click('#work-mode [data-mode="view"]');
  await page.waitForTimeout(200);
  ok((await vis('#scene-tree')) && (await vis('#viewer')) && !(await vis('#editor')), 'solo la escena y el dibujo a la vista');
  await page.click('#work-mode [data-mode="both"]');
  await page.waitForTimeout(200);
  ok((await vis('#editor')) && (await vis('#scene-tree')) && (await vis('#console')), 'todo vuelve a la vista');
  if (shots) await page.screenshot({ path: `${shots}/10-disposicion.png` });
}

// 21) menú Insertar y rectángulo redondeado
{
  await page.evaluate(() => {
    const m = window.__trazo.editor.getModel();
    window.__trazo.editor.setPosition({ lineNumber: m.getLineCount(), column: m.getLineMaxColumn(m.getLineCount()) });
  });
  ok((await page.$$('#toolbar [data-group="draw"] .tb-split')).length === 5 && !(await page.$('#insert')), 'la barra de dibujo tiene cinco botones con desplegable (sin el menú Insertar, oculto por defecto)');
  await page.click('#toolbar .brand');
  await page.keyboard.press('n');
  ok(await page.isVisible('#insert-menu'), 'N abre el menú Insertar aunque su botón esté oculto');
  ok((await page.$$('#insert-menu [data-insert]')).length >= 10, 'el menú tiene los componentes de la biblioteca');
  ok(await menuOk('#insert-menu'), 'el menú Insertar usa el componente de menú');
  const before = (await code()).split('\n').length;
  await page.click('#insert-menu [data-insert="roundRect"]');
  await page.waitForTimeout(400);
  await settle();
  const src = await code();
  ok(/roundRect\(\[-?\d+, -?\d+\], 120, 80, 16\);/.test(src) && src.split('\n').length > before, 'insertar añade roundRect(...) al código');
  const sel = await page.evaluate(() => {
    const it = window.__trazo.run.scene.byId.get(window.__trazo.viewer.selectedId);
    return it ? it.segs.filter((s) => s.type === 'C').length : -1;
  });
  ok(sel === 4, `el rectángulo redondeado queda seleccionado (${sel} esquinas curvas)`);
  ok((await tpGet('[data-geo="arg3"]'))?.value === '16' || !!(await page.$('#inspector [data-geo="h2"]')), 'Detalles muestra el radio');
  ok(/Se escribe en roundRect\(\) · línea \d+: cambia 1 objeto/.test((await scopeChip('fill')).tip), 'el estilo dice dónde se escribe y a cuántos afecta');
  // al cambiar una propiedad, el panel no vuelve arriba
  await page.evaluate(() => {
    // bajado, pero con la casilla del relleno a la vista (si no, el clic desplaza el panel)
    const el = document.getElementById('inspector');
    const cb = el.querySelector('[data-on="fill"]');
    el.scrollTop = cb.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 60;
  });
  const top0 = await page.evaluate(() => document.getElementById('inspector').scrollTop);
  await page.click('#inspector [data-on="fill"]');
  await page.waitForTimeout(500);
  await settle();
  await page.waitForTimeout(200);
  const top1 = await page.evaluate(() => document.getElementById('inspector').scrollTop);
  ok(Math.abs(top1 - top0) < 30 && /roundRect\(\[-?\d+, -?\d+\], 120, 80, 16, \{ fill: null \}\)/.test(await code()), `quitar el relleno escribe fill: null y no mueve el panel (${top0} → ${top1})`);
  // todo el estilo en la propia llamada: no hay nada que elegir
  await page.evaluate(() => {
    const m = window.__trazo.editor.getModel();
    const src = m.getValue().replace(/roundRect\((\[-?\d+, -?\d+\]), 120, 80, 16, \{ fill: null \}\)/, 'roundRect($1, 120, 80, 16, { fill: null, stroke: "#222222", strokeWidth: 2 })');
    m.setValue(src);
  });
  await page.waitForTimeout(500);
  await settle();
  const chips = await page.$$eval('#inspector .insp-scope', (bs) => bs.map((b) => ({ two: b.classList.contains('two'), tip: b.title, text: b.textContent.trim() })));
  ok(chips.length === 2 && chips.every((c) => !c.two && /^objeto ?1/.test(c.text) && /Se escribe en roundRect\(\) · línea \d+: cambia 1 objeto/.test(c.tip)), `si todo está en la llamada, no hay que elegir: «objeto 1» en Relleno y en Trazo (${chips.map((c) => c.text).join(', ')})`);
}

// 22) ajustes: secciones y botones de la barra
{
  await page.click('#toggle-prefs');
  ok((await page.isVisible('#sidebar #prefs-pane')) && !(await page.$('dialog[open]')), 'Ajustes es un panel del lateral, no un diálogo');
  ok((await page.$$('#set-toolbar [data-tb-group]')).length >= 7, 'Ajustes lista las secciones de la barra');
  await page.click('#set-toolbar input[data-tb="view"]');
  ok(!(await page.$('#toolbar #fit')) && !!(await page.$('#toolbar #tool-select')), 'ocultar la sección Vista la quita de la barra');
  ok(await page.isDisabled('#set-toolbar input[data-tb="fit"]'), 'sus botones quedan desactivados en Ajustes');
  await page.click('#set-toolbar input[data-tb="slot-rect"]');
  ok(!(await page.$('#toolbar #slot-rect')) && !!(await page.$('#toolbar #tool-point')), 'se puede ocultar un botón suelto');
  ok(!(await page.$('#set-toolbar input[data-tb="settings"]')), 'Ajustes no lista la ayuda ni los ajustes (están en la barra de actividad)');
  await page.reload();
  await page.waitForFunction(() => window.__trazo?.run?.scene);
  ok(!(await page.$('#toolbar #fit')) && !(await page.$('#toolbar #slot-rect')), 'la configuración de la barra se recuerda');
  await page.click('#toggle-prefs');
  await page.click('#reset-toolbar');
  ok(!!(await page.$('#toolbar #fit')) && !!(await page.$('#toolbar #slot-rect')), 'Restablecer vuelve a la barra por defecto');
  await page.keyboard.press('Escape');
  ok(!(await page.isVisible('#prefs-pane')), 'Esc dentro de Ajustes los cierra');
}

// 23) distancia, ángulo y fijo desde la barra
{
  await page.keyboard.press('Escape');
  await page.evaluate(() =>
    window.__trazo.editor.setValue('size(500, 300);\nconst a = point(100, 100);\nconst b = point(200, 100);\nconst c = point(200, 100);\nconst d = point(260, 180);\nline(a, b);\nline(c, d);\nconst c1 = point(100, 220);\nconst c2 = point(220, 230);\ncircle(c1, 20);\ncircle(c2, 15);\n'),
  );
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  // distancia entre los centros de dos círculos: se escribe al elegir el segundo
  await page.click('#cons-distance');
  let q = await toScreen(100, 220);
  await page.mouse.click(q.x, q.y);
  q = await toScreen(220, 230);
  await page.mouse.click(q.x, q.y);
  await settle();
  ok((await code()).includes('keepDistance(c1, c2, 120);'), 'Distancia escribe keepDistance con el valor medido');
  // ángulo entre dos lados
  await page.click('#cons-angle');
  q = await toScreen(150, 100);
  await page.mouse.click(q.x, q.y);
  q = await toScreen(230, 140);
  await page.mouse.click(q.x, q.y);
  await settle();
  await settle();
  ok((await code()).includes('keepAngle([c, d], [b, a], 127);'), `Ángulo escribe keepAngle, con los lados desde el cruce y el número positivo (${(await code()).split('\n').filter((l) => l.includes('keepAngle')).join('')})`);
  // fijo: a deja de arrastrarse
  const aNow = await page.evaluate(() => window.__trazo.run.scene.items.filter((i) => i.kind === 'path')[0].segs[0].p);
  await page.click('#cons-fixed');
  q = await toScreen(aNow.x, aNow.y);
  await page.mouse.click(q.x, q.y);
  await settle();
  ok(/const a = point\([-\d.]+, [-\d.]+, \{ fixed: true \}\);/.test(await code()), 'Fijo añade { fixed: true }');
  await page.click('#tool-select');
  q = await toScreen((aNow.x + 200) / 2, aNow.y);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(150);
  const before = await code();
  await dragTo(aNow, { x: 60, y: 60 });
  ok((await code()) === before, 'un punto fijo no se arrastra');
  // cotas: el ángulo y la distancia se ven en el visor; clic en el valor → se cambia en el código
  const hits = await page.evaluate(() => window.__trazo.viewer._dimHits.map((h) => ({ k: h.k, x: h.x + h.w / 2, y: h.y + h.h / 2 })));
  ok(hits.length === 2, `las restricciones con número se ven como cotas (${hits.length})`);
  const cr = await page.evaluate(() => { const r = window.__trazo.viewer.canvas.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  const angK = await page.evaluate(() => window.__trazo.viewer.dims.findIndex((d) => d.kind === 'angle'));
  const hA = hits.find((h) => h.k === angK);
  await page.mouse.click(cr.x + hA.x, cr.y + hA.y);
  await page.waitForTimeout(150);
  ok(/Restricción · Ángulo/.test(await page.textContent('#details-what')) && !(await page.$('.dim-input')), 'clic en la cota: la restricción se elige y se ve en Detalles (sin abrir el campo)');
  // un clic en su arco (no en el número) también la elige
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  const arcAt = await page.evaluate((k) => {
    const v = window.__trazo.viewer;
    const g = v._dimLines.find((x) => x.k === k && x.arc);
    const { c, r, a0, a1 } = g.arc;
    const m = a0 + (a1 - a0) * 0.25;
    return { x: c.x + r * Math.cos(m), y: c.y + r * Math.sin(m) };
  }, angK);
  await page.mouse.click(cr.x + arcAt.x, cr.y + arcAt.y);
  await page.waitForTimeout(150);
  ok(/Restricción · Ángulo/.test(await page.textContent('#details-what')), 'clic en el arco de la cota también la elige');
  // en el número de la ya elegida: se edita
  await page.mouse.click(cr.x + hA.x, cr.y + hA.y);
  await page.waitForSelector('.dim-input');
  await page.keyboard.type('60');
  await page.keyboard.press('Enter');
  await settle();
  await settle();
  ok((await code()).includes('keepAngle([c, d], [b, a], 60);'), 'editar la cota en el visor cambia el ángulo en el código');
  const ang = await page.evaluate(() => {
    const [l1, l2] = window.__trazo.run.scene.items.filter((i) => i.kind === 'path');
    const t = (it) => Math.atan2(it.segs[1].p.y - it.segs[0].p.y, it.segs[1].p.x - it.segs[0].p.x);
    return ((((t(l1) + Math.PI - t(l2)) * 180) / Math.PI) % 360 + 360) % 360; // de C→D a B→A
  });
  ok(Math.abs(ang - 60) < 0.01, `el motor gira el lado hasta 60° (${ang.toFixed(3)})`);
  // Detalles: cambiar el valor y quitar la restricción
  const inp = page.locator('#inspector [data-cons="value"] input');
  await inp.fill('45');
  await inp.press('Enter');
  await settle();
  await settle();
  ok((await code()).includes('keepAngle([c, d], [b, a], 45);'), 'el valor también se cambia en Detalles');
  // imprimir la cota: { print: true } en la llamada; se pinta en el dibujo
  await page.click('#inspector [data-cons="print"] label');
  await settle();
  await settle();
  ok((await code()).includes('keepAngle([c, d], [b, a], 45, { print: true });'), 'la casilla «imprimir la cota» escribe { print: true }');
  ok(await page.evaluate(() => window.__trazo.run.scene.printDims.length === 1 && window.__trazo.run.scene.printDims[0].text === '45°'), 'la cota imprimible es parte de la escena (sale en el PNG)');
  ok(await page.isChecked('#inspector [data-cons="print"] input'), 'la casilla queda marcada');
  // en el visor se distingue: la etiqueta de una cota imprimible va rellena (del azul de las cotas)
  const labelFill = () =>
    page.evaluate(() => {
      const v = window.__trazo.viewer;
      const k = v.dims.findIndex((d) => d.kind === 'angle');
      const h = v._dimHits.find((x) => x.k === k);
      const px = v.ctx.getImageData(Math.round((h.x + 2.5) * v.dpr), Math.round((h.y + 2.5) * v.dpr), 1, 1).data;
      return [px[0], px[1], px[2]];
    });
  const filled = await labelFill();
  ok(filled[2] > filled[0] + 40, `la etiqueta de la cota imprimible va rellena de azul (${filled})`);
  await page.click('#inspector [data-cons="print"] label');
  await settle();
  await settle();
  ok((await code()).includes('keepAngle([c, d], [b, a], 45);') && (await page.evaluate(() => window.__trazo.run.scene.printDims.length)) === 0, 'desmarcarla quita la opción');
  const plain = await labelFill();
  ok(Math.abs(plain[2] - plain[0]) < 20, `y la de una que no se imprime, sin rellenar (${plain})`);
  // arrastrar el número al sector opuesto del cruce: se reescribe el orden de los puntos de los dos lados
  const swap = await page.evaluate(() => {
    const v = window.__trazo.viewer;
    const k = v.dims.findIndex((d) => d.kind === 'angle');
    const h = v._dimHits.find((x) => x.k === k);
    const c = v.dims[k].sector.c;
    return { lx: h.x + h.w / 2, ly: h.y + h.h / 2, cx: v.view.ox + c.x * v.view.s, cy: v.view.oy + c.y * v.view.s };
  });
  await page.mouse.move(cr.x + swap.lx, cr.y + swap.ly);
  await page.mouse.down();
  await page.mouse.move(cr.x + 2 * swap.cx - swap.lx, cr.y + 2 * swap.cy - swap.ly, { steps: 8 });
  await page.mouse.up();
  await settle();
  await settle();
  ok((await code()).includes('keepAngle([d, c], [a, b], 45);') && !(await page.$('.dim-input')), `arrastrar la cota al sector opuesto le da la vuelta a los dos lados (${(await code()).split('\n').filter((l) => l.includes('keepAngle')).join('')})`);
  const st = (await page.textContent('#status')) + ' | ' + (await page.textContent('#hint'));
  ok(/cambiada de lado/.test(st), `la barra de estado dice que la cota ha cambiado de lado (${st})`);
  await page.click('#inspector [data-cons="delete"] button');
  await settle();
  ok(!(await code()).includes('keepAngle'), 'Quitar restricción borra su línea');
  // Horizontal con dos puntos: misma altura (keepHorizontal(a, b))
  await page.click('#cons-horizontal');
  q = await toScreen(100, 220);
  await page.mouse.click(q.x, q.y);
  ok(/elige un punto/.test(await page.textContent('#cons-bar')), 'Horizontal tras un punto pide otro punto');
  q = await toScreen(220, 230);
  await page.mouse.click(q.x, q.y);
  await settle();
  await settle();
  ok((await code()).includes('keepHorizontal(c1, c2);'), 'Horizontal con dos puntos los deja a la misma altura');
  // las restricciones sin cota se ven en el dibujo: clic → se elige y se resalta en el código
  await page.click('#tool-select');
  await page.waitForTimeout(150);
  const marks = await page.evaluate(() => window.__trazo.viewer._consHits.map((h) => ({ x: h.x + h.w / 2, y: h.y + h.h / 2, label: h.mark.label })));
  const mH = marks.find((m) => m.label === 'Horizontal');
  ok(!!mH, `la restricción Horizontal tiene su marca en el dibujo (${marks.map((m) => m.label).join(', ')})`);
  await page.mouse.click(cr.x + mH.x, cr.y + mH.y);
  await page.waitForTimeout(200);
  ok(/Restricción · Horizontal/.test(await page.textContent('#details-what')), 'clic en la marca: la restricción se elige y se ve en Detalles');
  const hl = await page.evaluate(() => {
    const m = window.__trazo.editor.getModel();
    const line = m.getLinesContent().findIndex((l) => l.startsWith('keepHorizontal')) + 1;
    const deco = m.getAllDecorations().filter((d) => d.options.className === 'deco-create').map((d) => d.range.startLineNumber);
    return deco.includes(line);
  });
  ok(hl, 'la restricción elegida se resalta en el código');
  ok((await page.evaluate(() => window.__trazo.viewer.consRefs.get(window.__trazo.viewer.selectedDim)?.pts.length)) === 2, 'en el dibujo se resaltan los dos puntos a los que se aplica');
  // Distancia entre dos lados: quedan paralelos a esa distancia
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst a = point(50, 50);\nconst b = point(300, 50);\nline(a, b);\nconst c = point(50, 150);\nconst d = point(300, 170);\nline(c, d);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  await page.click('#cons-distance');
  q = await toScreen(175, 50);
  await page.mouse.click(q.x, q.y);
  ok(/elige un punto o un lado|elige un lado o un punto/.test(await page.textContent('#cons-bar')), 'Distancia tras un lado admite un punto o un lado');
  q = await toScreen(175, 160);
  await page.mouse.click(q.x, q.y);
  await settle();
  await settle();
  ok((await code()).includes('keepDistance([a, b], [c, d], 110);'), `Distancia entre dos lados (${(await code()).split('\n').filter((l) => l.startsWith('keep')).join(' ')})`);
  // un cruce de las entradas de una booleana: intersectionPoint(lado, circunferencia, i)
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst p = point(50, 50);\nconst r1 = rect(p, 150, 100);\nconst c = point(200, 100);\nconst k1 = circle(c, 60);\nconst u1 = subtract(r1, k1);\nconst q = point(120, 250);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  // Distancia sigue activa del caso anterior: un clic la apagaría
  if ((await page.getAttribute('#cons-distance', 'aria-pressed')) !== 'true') await page.click('#cons-distance');
  q = await toScreen(166.8, 50);
  await page.mouse.click(q.x, q.y);
  ok(/cruce de r1\.sides\[0\] y k1/.test(await page.textContent('#cons-bar')), `se elige el cruce de una entrada de la booleana: ${await page.textContent('#cons-bar')}`);
  q = await toScreen(120, 250);
  await page.mouse.click(q.x, q.y);
  await settle();
  await settle();
  ok(/keepDistance\(intersectionPoint\(r1\.sides\[0\], k1, 0\), q, \d+\);/.test(await code()), `Distancia desde un cruce escribe intersectionPoint (${(await code()).split('\n').filter((l) => l.startsWith('keep')).join(' ')})`);
  ok(await page.evaluate(() => !!window.__trazo.run.sketch && window.__trazo.run.sketch.constraints.every((k) => k.ok)), 'la distancia desde el cruce se cumple');
  await page.keyboard.press('Escape');
  // Tangente: un lado y una circunferencia
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst a = point(50, 200);\nconst b = point(350, 200);\nline(a, b);\nconst c = point(200, 120);\nconst k = circle(c, 40);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  await page.click('#cons-tangent');
  ok(/un lado y una circunferencia o dos circunferencias/.test(await page.textContent('#cons-bar')), 'Tangente pide un lado y una circunferencia, o dos circunferencias');
  q = await toScreen(100, 200);
  await page.mouse.click(q.x, q.y);
  q = await toScreen(240, 120);
  await page.mouse.click(q.x, q.y);
  await settle();
  await settle();
  ok((await code()).includes('keepTangent([a, b], k);'), 'Tangente escribe keepTangent(lado, circunferencia)');
  // una distancia que ya está definida (dos puntos fijos) queda como cota de referencia
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst a = point(50, 50, { fixed: true });\nconst b = point(300, 50, { fixed: true });\nline(a, b);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  await page.click('#cons-distance');
  q = await toScreen(50, 50);
  await page.mouse.click(q.x, q.y);
  q = await toScreen(300, 50);
  await page.mouse.click(q.x, q.y);
  await settle();
  await settle();
  ok((await code()).includes('measureDistance(a, b);'), 'una cota que sobra se escribe como cota de referencia (measureDistance)');
  ok((await page.evaluate(() => window.__trazo.viewer.dims.map((d) => d.text).join())) === '(250)', 'la cota de referencia se ve entre paréntesis');
  await page.click('#tool-select');
  await page.click('#opt-dims');
  await page.waitForTimeout(150);
  ok((await page.evaluate(() => window.__trazo.viewer._dimHits.length + window.__trazo.viewer._consHits.length)) === 0, 'las restricciones del dibujo (cotas y marcas) se pueden ocultar');
  await page.click('#opt-dims');
  await page.keyboard.press('Escape');
}

// Previsualización (Mayús+P): el dibujo tal y como se exporta, con sus datos; al salir, la vista de antes
{
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 250);\nconst r = rect([40, 40], 160, 80);\ncircle([380, 200], 50);\nguideX(300);\n'));
  await settle();
  const rid = await page.evaluate(() => window.__trazo.run.scene.items.find((i) => i.kind === 'path').id);
  await page.evaluate((id) => window.__trazo.select(id), rid);
  const gridBefore = await page.getAttribute('#opt-grid', 'aria-pressed');
  await page.focus('#viewer canvas');
  await page.keyboard.press('Shift+P');
  await page.waitForTimeout(200);
  const bar = await page.textContent('#preview-bar');
  ok((await page.isVisible('#preview-bar')) && bar.includes('400 × 250') && /PNG ×\d: \d+ × \d+ px/.test(bar) && bar.includes('tamaño fijo'), `Mayús+P previsualiza con el tamaño del lienzo y del PNG (${bar})`);
  ok(bar.includes('1 objeto se sale del lienzo'), 'avisa de lo que se sale del lienzo');
  ok((await page.getAttribute('#opt-preview', 'aria-pressed')) === 'true', 'el botón de Vista queda pulsado');
  ok(await page.evaluate(() => window.__trazo.viewer.preview && window.__trazo.viewer.rulerSize() === 0 && !window.__trazo.viewer.selectedId), 'sin reglas ni selección');
  const before = await code();
  const v0 = await page.evaluate(() => ({ ...window.__trazo.viewer.view }));
  const at = await toScreen(100, 60);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 60, at.y + 30, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const v1 = await page.evaluate(() => window.__trazo.viewer.view);
  ok((await code()) === before && Math.abs(v1.ox - v0.ox - 60) < 1, 'no se edita: arrastrar sobre una figura mueve la vista');
  // lo que sale de Ajustes (puede cambiar en otro navegador) se avisa y, con un clic, se escribe en el código
  // con size() y sin cotas imprimibles, el margen y las cotas no cambian nada: solo la escala del PNG
  ok(bar.includes('escala del PNG: de Ajustes') && !bar.includes('margen, ') && !bar.includes('cotas, ') && (await page.isVisible('#preview-bar .pv-write')), 'avisa de las opciones que salen de Ajustes');
  await page.click('#preview-bar .pv-write');
  await settle();
  await page.waitForTimeout(100);
  {
    const src = await code();
    const bar2 = await page.textContent('#preview-bar');
    ok(/^options\(\{ pngScale: \d \}\);\nsize\(400, 250\);/.test(src) && !bar2.includes('de Ajustes') && !(await page.$('#preview-bar .pv-write')) && (await page.isVisible('#preview-bar')), `«Escribir en el código» fija las opciones en options() (${src.split('\n')[0]} · ${bar2})`);
  }
  await page.keyboard.press('Shift+P');
  await page.waitForTimeout(200);
  ok(!(await page.isVisible('#preview-bar')) && (await page.getAttribute('#opt-grid', 'aria-pressed')) === gridBefore && (await page.evaluate(() => window.__trazo.viewer.rulerSize() > 0)), 'otra vez Mayús+P: vuelven las reglas y las opciones de antes');
  await page.keyboard.press('Shift+P');
  await page.waitForTimeout(100);
  await page.keyboard.press('r');
  await page.waitForTimeout(100);
  ok(!(await page.evaluate(() => window.__trazo.viewer.preview)) && (await page.getAttribute('#opt-grid', 'aria-pressed')) !== gridBefore, 'cambiar una opción de la vista sale de la previsualización');
  await page.keyboard.press('r');
}

// Cualquier figura puede ser de construcción ({ construction: true }): no se pinta, se elige por su contorno
{
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nrect([50, 50], 200, 120, { construction: true, fill: "red" });\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  const showing = (await page.getAttribute('#opt-construction', 'aria-pressed')) === 'true';
  if (!showing) await page.click('#opt-construction');
  await page.waitForTimeout(100);
  let q = await toScreen(150, 110);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(150);
  ok(!(await page.evaluate(() => window.__trazo.viewer.selectedId)), 'por dentro no se elige: no tapa lo de debajo');
  q = await toScreen(150, 50);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(150);
  ok(!!(await page.evaluate(() => window.__trazo.viewer.selectedId)), 'por su contorno, sí');
  ok(/construcción/.test(await page.textContent('#scene-tree')), 'el árbol la marca como construcción');
  const red = await page.evaluate(() => {
    const v = window.__trazo.viewer;
    const d = v.dpr;
    const x = Math.round((v.view.ox + 150 * v.view.s) * d);
    const y = Math.round((v.view.oy + 110 * v.view.s) * d);
    const px = v.ctx.getImageData(x, y, 1, 1).data;
    return px[0] > 200 && px[1] < 80 && px[2] < 80;
  });
  ok(!red, 'no se pinta (su relleno rojo no sale)');
  await page.evaluate(() => window.__trazo.select(null));
  await page.click('#opt-construction');
  await page.waitForTimeout(100);
  q = await toScreen(150, 50);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(150);
  ok(!(await page.evaluate(() => window.__trazo.viewer.selectedId)), 'con la construcción oculta no se elige');
  if (showing) await page.click('#opt-construction');
}

// Pasar a construcción / a trazo (Detalles) y la herramienta Construcción (C) escriben { construction: true }
{
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nrect([50, 50], 200, 120, { fill: "red" });\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  let q = await toScreen(150, 110);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(200);
  const consBox = '#inspector [data-group="style"] [data-key="construction-on"]';
  ok((await page.$(consBox)) && !(await page.isChecked(consBox)) && (await page.isEnabled(consBox)), 'Detalles: en Estilo, la casilla Construcción sale sin marcar');
  await page.click(consBox);
  await settle();
  ok((await code()).includes('rect([50, 50], 200, 120, { fill: "red", construction: true });'), `Pasar a construcción escribe la propiedad: ${(await code()).split('\n')[1]}`);
  await page.waitForTimeout(200);
  if (!(await page.$(consBox))) {
    // ya no se elige por dentro: se elige por su contorno con la construcción visible
    const showing = (await page.getAttribute('#opt-construction', 'aria-pressed')) === 'true';
    if (!showing) await page.click('#opt-construction');
    q = await toScreen(150, 50);
    await page.mouse.click(q.x, q.y);
    await page.waitForTimeout(200);
  }
  ok(await page.isChecked(consBox), 'y luego sale marcada');
  await page.click(consBox);
  await settle();
  ok((await code()).includes('rect([50, 50], 200, 120, { fill: "red" });'), `Pasar a trazo quita la propiedad: ${(await code()).split('\n')[1]}`);
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\n'));
  await settle();
  await page.evaluate(() => window.__trazo.editor.setPosition({ lineNumber: 2, column: 1 }));
  await page.click('#tool-construction');
  await chooseTool('tool-line');
  for (const [x, y] of [[60, 60], [300, 60]]) {
    const s = await toScreen(x, y);
    await page.mouse.click(s.x, s.y);
  }
  await settle();
  ok(/line\(p\d*, p\d*, \{ construction: true \}\);/.test(await code()) && !(await code()).includes('segment('), `en modo Construcción, la línea se escribe con { construction: true }: ${(await code()).split('\n').slice(-3).join(' ')}`);
  await page.keyboard.press('Escape');
  await page.click('#tool-construction');
  await page.click('#tool-select');
}

// Dibujar sobre la geometría: un clic sobre un lado crea el punto con keepOnLine; Alt lo evita
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst p = point(50, 50);\nconst r = rect(p, 200, 100);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  await page.evaluate(() => window.__trazo.editor.setPosition({ lineNumber: 4, column: 1 }));
  await chooseTool('tool-line');
  for (const [x, y] of [[120, 152], [120, 260]]) {
    const s = await toScreen(x, y);
    await page.mouse.click(s.x, s.y);
  }
  await settle();
  const c = await code();
  ok(c.includes('const p1 = point(120, 150);') && c.includes('begin(p1);') && c.includes('keepOnLine(p1, r.sides[2]);'), `la línea empieza sobre el lado con keepOnLine: ${c.split('\n').slice(3).join(' ')}`);
  ok(/\+ keepOnLine\(p1, r\.sides\[2\]\)/.test(await page.textContent('#hint')), `la barra dice qué restricción ha creado: ${await page.textContent('#hint')}`);
  ok(await page.evaluate(() => window.__trazo.run.sketch.constraints.every((k) => k.ok)), 'la restricción se cumple');
  await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
  await settle();
  ok(!(await code()).includes('keepOnLine'), 'Ctrl+Z quita la línea y su restricción de una vez');
  // con Alt, sin imán: sus números
  await page.evaluate(() => window.__trazo.editor.setPosition({ lineNumber: 4, column: 1 }));
  await page.keyboard.down('Alt');
  for (const [x, y] of [[120, 152], [120, 260]]) {
    const s = await toScreen(x, y);
    await page.mouse.click(s.x, s.y);
  }
  await page.keyboard.up('Alt');
  await settle();
  ok(!(await code()).includes('keepOnLine') && (await code()).includes('begin(['), `con Alt no se pega ni crea restricciones: ${(await code()).split('\n').slice(3).join(' ')}`);
  await page.keyboard.press('Escape');
  await page.click('#tool-select');
}

// Dibujar desde el cruce de dos lados: intersectionPoint, y lo dibujado sigue al cruce
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst a = line([50, 50], [250, 250]);\nconst b = line([50, 250], [250, 50]);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  await chooseTool('tool-line');
  for (const [x, y] of [[151, 149], [350, 150]]) {
    const s = await toScreen(x, y);
    await page.mouse.click(s.x, s.y);
  }
  await settle();
  const c = await code();
  ok(c.includes('begin(intersectionPoint(a, b));'), `la línea empieza en el cruce con intersectionPoint: ${c.split('\n').slice(3).join(' ')}`);
  await page.evaluate(() => window.__trazo.editor.setValue(window.__trazo.editor.getValue().replace('[250, 50]', '[250, 150]')));
  await settle();
  const first = await page.evaluate(() => {
    const it = window.__trazo.run.scene.items.filter((i) => i.kind === 'path').at(-1);
    return it.segs[0].p;
  });
  ok(Math.abs(first.x - 550 / 3) < 1e-6 && Math.abs(first.y - 550 / 3) < 1e-6, `al mover un lado, la línea sigue al cruce: ${JSON.stringify(first)}`);
  await page.keyboard.press('Escape');
  await page.click('#tool-select');
}

// Derivadas exactas: la app resuelve con números duales (docs/MOTOR.md §10.1)
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst a = point(50, 50), b = point(250, 50);\nconst m = midpoint(a, b);\nkeepDistance(m, a, 60);\nline(a, b);\n'));
  await settle();
  const sk = await page.evaluate(() => window.__trazo.run.sketch);
  ok(sk && sk.dualRuns > 0 && sk.dualFallbacks === 0 && sk.constraints.every((k) => k.ok), `el motor usa las derivadas con números duales: ${JSON.stringify(sk && { dualRuns: sk.dualRuns, dualFallbacks: sk.dualFallbacks, runs: sk.runs })}`);
}

// Botones de booleanas (Combinar): escriben const uN = op(a, b) con lo seleccionado
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nrect([50, 50], 150, 100);\nrect([150, 100], 150, 100);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  ok(!!(await page.$('#bool-union')) && !!(await page.$('#bool-subtract')) && !!(await page.$('#bool-intersection')) && !!(await page.$('#bool-exclude')), 'la barra tiene los cuatro botones de booleanas');
  await page.click('#bool-union');
  await page.waitForTimeout(150);
  ok(/al menos dos figuras/.test(await page.textContent('#hint')), `sin dos figuras seleccionadas, avisa: ${await page.textContent('#hint')}`);
  const at = async (x, y, mods = []) => {
    const p = await toScreen(x, y);
    for (const m of mods) await page.keyboard.down(m);
    await page.mouse.click(p.x, p.y);
    for (const m of mods) await page.keyboard.up(m);
    await page.waitForTimeout(120);
  };
  await at(80, 80);
  await at(270, 170, ['Shift']);
  await page.click('#bool-subtract');
  await settle();
  const c = await code();
  ok(c.includes('const r1 = rect([50, 50], 150, 100);') && c.includes('const r2 = rect([150, 100], 150, 100);') && c.includes('const u1 = subtract(r1, r2);'), `Restar da nombre a las figuras y escribe subtract(r1, r2): ${c.split('\n').slice(1).join(' ')}`);
  await page.waitForTimeout(200);
  const st = await page.evaluate(() => {
    const items = window.__trazo.run.scene.items;
    const sel = window.__trazo.viewer.selectedId;
    return { pieces: items.filter((i) => i.boolean).length, cons: items.filter((i) => i.kind === 'path' && !i.boolean && i.construction).length, sel: items.find((i) => i.id === sel)?.boolean || null };
  });
  ok(st.pieces === 1 && st.cons === 2, `las entradas pasan a construcción y queda una pieza: ${JSON.stringify(st)}`);
  ok(st.sel === 'subtract', `queda seleccionado el resultado: ${JSON.stringify(st)}`);
  await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
  await settle();
  ok(!(await code()).includes('subtract('), 'Ctrl+Z la deshace de una vez');
  await page.evaluate(() => window.__trazo.select(null));
}

// Construir formas: se eligen regiones con clics y se escribe la booleana más corta
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nrect([50, 50], 150, 100, { fill: "tomato" });\nrect([150, 100], 150, 100);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  const at = async (x, y, mods = []) => {
    const p = await toScreen(x, y);
    for (const m of mods) await page.keyboard.down(m);
    await page.mouse.click(p.x, p.y);
    for (const m of mods) await page.keyboard.up(m);
    await page.waitForTimeout(120);
  };
  await page.click('#bool-build');
  await page.waitForTimeout(120);
  ok(/dos o más figuras/.test(await page.textContent('#hint')), `sin figuras elegidas, Construir formas avisa: ${await page.textContent('#hint')}`);
  await at(80, 80);
  await at(270, 170, ['Shift']);
  await page.click('#bool-build');
  await page.waitForTimeout(150);
  const on = await page.evaluate(() => ({ pressed: document.querySelector('#bool-build').getAttribute('aria-pressed'), sel: window.__trazo.viewer.selectedId }));
  ok(on.pressed === 'true' && !on.sel, `Construir formas se activa y quita la selección: ${JSON.stringify(on)}`);
  // la región solo del primero y la común; luego Alt+clic quita la común
  await at(80, 80);
  await at(175, 125);
  ok(/2 regiones · const u1 = r1|2 regiones · const u1 = .*r1/.test(await page.textContent('#hint')), `la pista dice cuántas regiones y lo que se escribiría: ${await page.textContent('#hint')}`);
  await at(175, 125, ['Alt']);
  ok(/1 región · const u1 = subtract\(r1, r2\) ·/.test(await page.textContent('#hint')), `Alt+clic quita una región: ${await page.textContent('#hint')}`);
  // un clic fuera de las figuras no elige nada
  await at(350, 250);
  ok(/ninguna de las figuras/.test(await page.textContent('#hint')), `fuera de las figuras, avisa: ${await page.textContent('#hint')}`);
  await page.keyboard.press('Enter');
  await settle();
  const c = await code();
  ok(c.includes('const r1 = rect([50, 50], 150, 100, { fill: "tomato" });') && c.includes('const r2 = rect([150, 100], 150, 100);') && c.includes('const u1 = subtract(r1, r2);'), `Intro escribe la booleana con las figuras nombradas: ${c.split('\n').slice(1).join(' ')}`);
  await page.waitForTimeout(200);
  const st = await page.evaluate(() => {
    const items = window.__trazo.run.scene.items;
    return { piece: items.find((i) => i.boolean)?.style?.fill || null, cons: items.filter((i) => i.kind === 'path' && !i.boolean && i.construction).length, pressed: document.querySelector('#bool-build').getAttribute('aria-pressed') };
  });
  ok(st.cons === 2 && st.pressed !== 'true', `las entradas pasan a construcción y la herramienta se apaga: ${JSON.stringify(st)}`);
  // Esc sale sin escribir nada
  await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
  await settle();
  ok(!(await code()).includes('subtract('), 'Ctrl+Z deshace la booleana de una vez');
  await at(80, 80);
  await at(270, 170, ['Shift']);
  await page.click('#bool-build');
  await page.waitForTimeout(120);
  await at(80, 80);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  ok(/clic en las regiones/.test(await page.textContent('#hint')), `el primer Esc vacía las regiones elegidas: ${await page.textContent('#hint')}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  ok((await page.getAttribute('#bool-build', 'aria-pressed')) !== 'true' && !(await code()).includes('u1'), 'el segundo Esc sale sin escribir nada');
  await page.evaluate(() => window.__trazo.select(null));
}

// Botones Relleno y Trazo: siempre escriben en el código el estilo de lo que se dibuje después
{
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('strokeWidth(4);\nfill("#f2cc8f");\npolygon([[40, 40], [200, 60], [180, 200], [60, 180]]);\n'));
  await settle();
  await page.evaluate(() => window.__trazo.editor.setPosition({ lineNumber: 2, column: 100 }));
  await page.click('#style-stroke');
  await page.waitForSelector('#style-pop:not([hidden])');
  ok((await page.getAttribute('#style-stroke', 'aria-pressed')) === 'true', 'Trazo abre su ventanita');
  // la ventanita usa las mismas filas y botoneras que Estilo en Detalles
  const popLook = await page.evaluate(() => {
    const pop = document.querySelector('#style-pop');
    const key = pop.querySelector('.opts > button');
    return {
      rows: pop.querySelectorAll('.prop-row > .prop-l').length,
      groups: [...pop.querySelectorAll('.tb-group.opts')].map((g) => g.getAttribute('aria-label')).join(','),
      key: key && [getComputedStyle(key).width, getComputedStyle(key).height].join('×'),
    };
  });
  ok(popLook.rows >= 7 && popLook.groups === 'Discontinua,Extremos,Esquinas,Posición' && popLook.key === '26px×26px', `la ventanita usa las filas y botoneras de Detalles (${JSON.stringify(popLook)})`);
  await page.click('#style-pop [data-dash="dashed"]');
  await page.click('#style-pop [data-choice="lineJoin"][data-value="bevel"]');
  ok((await page.textContent('#style-pop .sp-code')).includes('dash([3, 2]); lineJoin("bevel");'), 'enseña el código que va a escribir');
  await page.click('#style-pop .sp-insert');
  await settle();
  ok(/fill\("#f2cc8f"\);\ndash\(\[3, 2\]\);\nlineJoin\("bevel"\);\npolygon/.test(await code()), 'sin selección escribe dash() y lineJoin() donde está el cursor');
  ok(await page.evaluate(() => { const it = window.__trazo.run.scene.items.find((i) => i.kind === 'path'); return it.style.lineJoin === 'bevel' && it.style.dash.join() === '3,2'; }), 'el polígono recibe el estilo global');
  const pid = await page.evaluate(() => window.__trazo.run.scene.items.find((i) => i.kind === 'path').id);
  await page.evaluate((id) => window.__trazo.select(id), pid);
  await page.evaluate(() => window.__trazo.editor.setPosition({ lineNumber: 1, column: 100 }));
  const before = await code();
  await page.click('#style-stroke');
  await page.waitForSelector('#style-pop:not([hidden])');
  ok(/Detalles/.test(await page.textContent('#style-pop .sp-where')) && !!(await page.$('#style-pop .sp-insert')), 'con selección también escribe en el código (el objeto se cambia en Detalles)');
  await page.click('#style-pop [data-choice="strokeAlign"][data-value="inside"]');
  await page.waitForTimeout(300);
  ok((await code()) === before, 'elegir un valor no cambia el objeto seleccionado');
  await page.fill('#style-pop .sp-text', '3, x');
  await page.press('#style-pop .sp-text', 'Enter');
  await page.waitForTimeout(100);
  ok(!(await page.textContent('#style-pop .sp-code')).includes('dash('), 'un patrón mal escrito no entra en el código');
  await page.fill('#style-pop .sp-text', '4, 1, 1, 1');
  await page.press('#style-pop .sp-text', 'Enter');
  await page.click('#style-pop .sp-insert');
  await settle();
  {
    const c = await code();
    ok(c.startsWith('strokeWidth(4);\ndash([4, 1, 1, 1]);\nstrokeAlign("inside");\n') && c.includes('polygon([[40, 40], [200, 60], [180, 200], [60, 180]]);'), 'escribe una línea nueva con el estilo por defecto y no toca el polígono');
  }
  ok(await page.isHidden('#style-pop'), 'al escribir se cierra la ventanita');
  await page.evaluate(() => window.__trazo.select(window.__trazo.run.scene.items.find((i) => i.kind === 'path').id));
  await page.click('#style-stroke');
  await page.waitForSelector('#style-pop:not([hidden])');
  await page.keyboard.press('Escape');
  ok(await page.isHidden('#style-pop'), 'Esc cierra la ventanita');
  ok(!!(await page.$('#inspector [data-prop="dash"]')) && !!(await page.$('#inspector [data-prop="strokeAlign"]')), 'Detalles también tiene discontinua y posición');
  // bloque Estilo de Detalles: cada control escribe en el estilo propio del polígono
  const after = async () => {
    await page.waitForTimeout(300);
    await settle();
    await page.waitForTimeout(150);
  };
  await page.click('#inspector [data-choice="lineJoin"][data-value="miter"]');
  await after();
  ok((await code()).includes('lineJoin: "miter"') && (await page.getAttribute('#inspector [data-choice="lineJoin"][data-value="miter"]', 'aria-checked')) === 'true', 'Detalles: un clic en el icono cambia las esquinas');
  await page.click('#inspector [data-dash="dotted"]');
  await after();
  ok((await code()).includes('dash: [0, 2]'), 'Detalles: un clic en un patrón cambia la discontinua');
  await page.click('#inspector [data-dash="custom"]');
  await page.waitForSelector('#inspector [data-key="dash-text"]');
  await page.fill('#inspector [data-key="dash-text"]', '5, 1');
  await page.press('#inspector [data-key="dash-text"]', 'Enter');
  await after();
  ok((await code()).includes('dash: [5, 1]'), 'Detalles: el lápiz abre el patrón a mano');
  await page.fill('#inspector [data-key="strokeWidth"]', '5');
  await page.press('#inspector [data-key="strokeWidth"]', 'Enter');
  await after();
  ok((await code()).includes('strokeWidth: 5'), 'Detalles: el grosor se escribe al confirmar');
  await page.click('#inspector [data-on="stroke"]');
  await after();
  ok((await code()).includes('stroke: null') && !(await page.$('#inspector [data-key="strokeWidth"]')), 'Detalles: quitar el trazo escribe stroke: null y oculta sus opciones');
  await page.click('#inspector [data-on="stroke"]');
  await after();
  ok(/stroke: "#[0-9a-f]{6}"/.test(await code()) && !!(await page.$('#inspector [data-key="strokeWidth"]')), 'Detalles: volver a ponerlo recupera el color y las opciones');
  await page.evaluate(() => window.__trazo.editor.setPosition({ lineNumber: 1, column: 100 }));
  await page.click('#style-fill');
  await page.click('#style-pop [data-on="fill"]');
  await page.waitForTimeout(200);
  ok(!(await code()).includes('fill: null'), 'Relleno: «sin relleno» no cambia el objeto seleccionado');
  await page.click('#style-pop .sp-insert');
  await settle();
  ok((await code()).startsWith('strokeWidth(4);\nfill(null);\n') && !(await code()).includes('fill: null'), 'Relleno: escribe fill(null) en una línea nueva');
}

// Imán a la geometría: los puntos con nombre y los medios se reutilizan como variables
{
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst a = point(60, 60);\nconst b = point(300, 60);\nline(a, b);\ncircle([200, 200], 60);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  await page.evaluate(() => window.__trazo.editor.setPosition({ lineNumber: 6, column: 1 }));
  await chooseTool('tool-line');
  let s = await toScreen(60, 60);
  await page.mouse.click(s.x + 3, s.y - 2);
  s = await toScreen(180, 60);
  await page.mouse.move(s.x + 2, s.y + 3);
  await page.waitForTimeout(80);
  ok((await page.evaluate(() => window.__trazo.viewer.mouseSnap?.snap?.kind)) === 'midpoint', 'el imán marca el punto medio');
  await page.mouse.click(s.x + 2, s.y + 3);
  await settle();
  ok((await code()).includes('begin(a);\nlineTo(midpoint(a, b));\nend();'), 'la línea usa la variable a y midpoint(a, b)');
  await page.click('[data-more="slot-circle"]');
  ok(await menuOk('#variant-menu'), 'el menú de formas de dibujar usa el componente de menú');
  await page.click('[data-variant="tool-circle"]');
  s = await toScreen(200, 200);
  await page.mouse.click(s.x + 2, s.y + 2);
  s = await toScreen(300, 60);
  await page.mouse.click(s.x - 2, s.y + 1);
  await settle();
  // el centro es el del círculo que ya había: se reutiliza (los dos usan p1)
  const cc = await code();
  ok(cc.includes('const p1 = point(200, 200);\ncircle(p1, 60);') && cc.includes('circle(p1, distance(p1, b));'), `un círculo con el centro de otro y hasta un punto con nombre comparte el centro y pasa por él: ${cc.split('\n').slice(4).join(' ')}`);
  // con Alt no atrae
  await chooseTool('tool-point');
  s = await toScreen(60, 60);
  await page.keyboard.down('Alt');
  await page.mouse.move(s.x + 4, s.y + 4);
  await page.waitForTimeout(80);
  ok(!(await page.evaluate(() => window.__trazo.viewer.mouseSnap?.snap)), 'Alt desactiva el imán');
  await page.keyboard.up('Alt');
  await page.click('#opt-snapgeom');
  await page.mouse.move(s.x + 3, s.y + 3);
  await page.waitForTimeout(80);
  ok(!(await page.evaluate(() => window.__trazo.viewer.mouseSnap?.snap)), 'el botón apaga el imán');
  await page.click('#opt-snapgeom');
  await page.keyboard.press('Escape');
  await page.click('#tool-select');
}

// Mover la figura entera arrastrando su interior
{
  await page.keyboard.press('Escape');
  await page.click('#tool-select');
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nrect([40, 40], 100, 60);\nconst a = point(200, 200);\npolygon([a, [300, 200], [250, 120]]);\npolygon([[20, 200], [80, 200], midpoint([20, 200], [50, 280])]);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  const drag = async (x0, y0, x1, y1) => {
    const p0 = await toScreen(x0, y0);
    const p1 = await toScreen(x1, y1);
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    await page.mouse.move((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, { steps: 3 });
    await page.mouse.move(p1.x, p1.y, { steps: 3 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(250);
    await settle();
  };
  await drag(90, 70, 120, 90);
  ok((await code()).includes('rect([70, 60], 100, 60);'), 'arrastrar un rectángulo lo mueve (solo la esquina, no el tamaño)');
  ok(await page.evaluate(() => window.__trazo.viewer.selectedId != null), 'la figura movida queda seleccionada');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await settle();
  ok((await code()).includes('rect([40, 40], 100, 60);'), 'Ctrl+Z deshace todo el movimiento de una vez');
  await drag(250, 180, 250, 160);
  ok((await code()).includes('const a = point(200, 180);') && (await code()).includes('polygon([a, [300, 180], [250, 100]]);'), 'un polígono mueve sus vértices, también la variable');
  await drag(50, 215, 70, 215);
  ok((await code()).includes('polygon([[20, 200], [80, 200], midpoint('), 'si un vértice se calcula, no se mueve');
  ok(/No se puede mover entera/.test(await page.textContent('#hint')), 'y se explica por qué');
  // una coordenada calculada: se mueve solo por la otra y la barra de estado lo dice
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nfor (let i = 0; i < 2; i++) {\n  circle([100 + i * 150, 150], 40);\n}\n'));
  await settle();
  await drag(100, 150, 130, 180);
  ok((await code()).includes('circle([100 + i * 150, 180], 40);') && /La x se calcula \(línea 3\): solo se mueve en vertical/.test(await page.textContent('#hint')), `con la x calculada, solo baja y lo avisa (${await page.textContent('#hint')})`);
  // el resultado de una booleana: se mueven lo mismo todas sus figuras de entrada
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst a = rect([40, 40], 160, 100);\nconst b = circle([200, 90], 30);\nsubtract(a, b, { fill: "#f2cc8f" });\n'));
  await settle();
  await drag(70, 70, 100, 90);
  ok((await code()).includes('rect([70, 60], 160, 100);') && (await code()).includes('circle([230, 110], 30);'), `arrastrar el resultado de una booleana mueve a la vez sus figuras de entrada (${(await code()).split('\n').slice(1, 3).join(' ')})`);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await settle();
  ok((await code()).includes('rect([40, 40], 160, 100);') && (await code()).includes('circle([200, 90], 30);'), 'y Ctrl+Z lo deshace de una vez');
}

// Selección múltiple: Mayús+clic, marco, Ctrl+A; mover, estilo y borrar a la vez
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.select(null));
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nrect([20, 20], 60, 40);\nrect([120, 20], 60, 40);\ncircle([300, 200], 30);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  const at = async (x, y, mods = []) => {
    const p = await toScreen(x, y);
    for (const m of mods) await page.keyboard.down(m);
    await page.mouse.click(p.x, p.y);
    for (const m of mods) await page.keyboard.up(m);
    await page.waitForTimeout(120);
  };
  const selCount = () => page.evaluate(() => (window.__trazo.viewer.selectedId ? 1 : 0) + window.__trazo.viewer.multi.size);
  await at(50, 40);
  await at(150, 40, ['Shift']);
  ok((await selCount()) === 2, 'Mayús+clic añade a la selección');
  ok(/objetos? más seleccionad|otro objeto seleccionado/.test(await page.textContent('#inspector')), 'Detalles avisa de que hay más seleccionados');
  ok((await page.$$('#scene-tree .tr-row.sel')).length >= 2, 'el árbol marca los dos');
  // contadores del árbol y «objeto 1» son el mismo chip; los avisos de Detalles, la misma caja
  const chipLook = await page.evaluate(() => {
    const look = (el) => { const s = getComputedStyle(el); return [s.fontSize, s.borderTopWidth, s.borderRadius].join(' '); };
    const chips = [...document.querySelectorAll('.tr-count, .tr-tag, .insp-scope')];
    return { n: chips.length, looks: [...new Set(chips.map(look))], boxes: [...document.querySelectorAll('.insp-note, .insp-why-p')].every((el) => el.classList.contains('callout')) };
  });
  ok(chipLook.n >= 2 && chipLook.looks.length === 1 && chipLook.boxes, `chips y avisos con un solo estilo (${JSON.stringify(chipLook)})`);
  // lo seleccionado en una lista se marca como un botón pulsado, y nada lleva sombra
  const look = await page.evaluate(() => {
    const bg = (el) => getComputedStyle(el).backgroundColor;
    const pressed = document.querySelector('#toolbar .tb-group > [aria-pressed="true"]');
    return {
      row: bg(document.querySelector('#scene-tree .tr-row.sel')),
      key: pressed && bg(pressed),
      shadows: ['#tip', '#draw-bar', '#cons-bar', '#preview-bar', '#style-pop'].map((s) => document.querySelector(s)).filter(Boolean).map((el) => getComputedStyle(el).boxShadow).filter((v) => v !== 'none'),
    };
  });
  ok(look.key && look.row === look.key && !look.shadows.length, `selección del árbol como un botón pulsado y sin sombras (${JSON.stringify(look)})`);
  // la sugerencia elegida del autocompletado se lee bien y se distingue (el amarillo no se leía)
  {
    const src0 = await code();
    await page.evaluate(() => {
      const ed = window.__trazo.editor;
      const end = ed.getModel().getFullModelRange().getEndPosition();
      ed.setPosition(end);
      ed.focus();
    });
    await page.keyboard.type('\nrec');
    await page.waitForSelector('.suggest-widget .monaco-list-row.focused', { timeout: 3000 }).catch(() => {});
    const sug = await page.evaluate(() => {
      const r = document.querySelector('.suggest-widget .monaco-list-row.focused');
      if (!r) return null;
      const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = (c) => { const [R, G, B] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * R + 0.7152 * G + 0.0722 * B; };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
      const bg = getComputedStyle(r).backgroundColor;
      const label = r.querySelector('.label-name') || r;
      const list = getComputedStyle(document.querySelector('.suggest-widget')).backgroundColor;
      return { bg, text: +ratio(getComputedStyle(label).color, bg).toFixed(2), apart: bg !== list };
    });
    await page.keyboard.press('Escape');
    await page.evaluate((s) => window.__trazo.editor.setValue(s), src0);
    await settle();
    ok(sug && sug.text >= 7 && sug.apart, `la sugerencia elegida se lee bien y se distingue del resto (${JSON.stringify(sug)})`);
  }
  // arrastrar uno mueve los dos
  const p0 = await toScreen(50, 40);
  const p1 = await toScreen(60, 60);
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, { steps: 3 });
  await page.mouse.move(p1.x, p1.y, { steps: 3 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(250);
  await settle();
  let src = await code();
  ok(src.includes('rect([30, 40], 60, 40);') && src.includes('rect([130, 40], 60, 40);') && src.includes('circle([300, 200], 30);'), 'arrastrar uno de los seleccionados los mueve todos');
  ok((await selCount()) === 2, 'tras moverlos siguen seleccionados');
  // Trazo no cambia los seleccionados (escribe en el código)
  await page.click('#style-stroke');
  await page.click('#style-pop [data-dash="dashed"]');
  await page.waitForTimeout(300);
  ok((await code()) === src, 'Trazo no cambia los seleccionados');
  await page.keyboard.press('Escape');
  // Mayús+clic en uno seleccionado lo quita
  await at(160, 60, ['Shift']);
  ok((await selCount()) === 1, 'Mayús+clic en uno seleccionado lo quita');
  // Ctrl+A y borrar
  await page.mouse.click((await toScreen(390, 10)).x, (await toScreen(390, 10)).y);
  await page.keyboard.press('Control+a');
  await page.waitForTimeout(150);
  ok((await selCount()) === 3, 'Ctrl+A selecciona todas las figuras');
  await page.keyboard.press('Delete');
  await settle();
  src = await code();
  ok(!src.includes('rect(') && !src.includes('circle('), 'Supr borra todos los seleccionados');
  await page.evaluate(() => window.__trazo.editor.trigger('t', 'undo'));
  await settle();
  ok((await code()).includes('circle([300, 200], 30);') && (await code()).includes('rect([130, 40]'), 'un Ctrl+Z los recupera todos');
  // marco con Mayús
  await page.evaluate(() => window.__trazo.select(null));
  const m0 = await toScreen(10, 10);
  const m1 = await toScreen(220, 120);
  await page.keyboard.down('Shift');
  await page.mouse.move(m0.x, m0.y);
  await page.mouse.down();
  await page.mouse.move(m1.x, m1.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.waitForTimeout(150);
  ok((await selCount()) === 2, 'Mayús + arrastrar en el fondo: marco que selecciona lo que toca');
  await page.keyboard.press('Escape');
  ok((await selCount()) === 0, 'Esc deselecciona todo');
}

// geometría de las figuras: se eligen todas las esquinas y lados de un rect
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nrect([100, 80], 160, 90);\nconst p = point(300, 120);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  // altura del rect: dos esquinas que calcula la figura → cota que manda sobre el alto (fase 2)
  await page.click('#cons-distance');
  let q = await toScreen(260, 80);
  await page.mouse.click(q.x, q.y);
  q = await toScreen(260, 170);
  await page.mouse.click(q.x, q.y);
  await settle();
  const c1 = await code();
  ok(c1.includes('const r1 = rect([100, 80], 160, 90);') && c1.includes('keepDistance(r1.points[1], r1.points[2], 90);'), 'la altura de un rect se acota con sus esquinas');
  ok((await page.evaluate(() => window.__trazo.viewer.dims.map((d) => d.text))).includes('90'), 'la cota muestra la altura (90)');
  // cambiar la cota en el visor reescribe el alto del rect
  await page.click('#tool-select');
  const cr = await page.evaluate(() => { const r = window.__trazo.viewer.canvas.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  const h = await page.evaluate(() => window.__trazo.viewer._dimHits.map((d) => ({ x: d.x + d.w / 2, y: d.y + d.h / 2 }))[0]);
  await page.mouse.click(cr.x + h.x, cr.y + h.y);
  await page.waitForTimeout(150);
  await page.mouse.click(cr.x + h.x, cr.y + h.y);
  await page.waitForSelector('.dim-input');
  await page.keyboard.type('120');
  await page.keyboard.press('Enter');
  await settle();
  await settle();
  const c2 = await code();
  ok(c2.includes('const r1 = rect([100, 80], 160, 120);') && c2.includes('keepDistance(r1.points[1], r1.points[2], 120);'), 'cambiar la cota de la altura reescribe el alto del rect en el código');
  await page.keyboard.press('Escape');
  // un punto libre sobre el lado derecho del rect
  await page.click('#cons-coincident');
  q = await toScreen(300, 120);
  await page.mouse.click(q.x, q.y);
  q = await toScreen(260, 140);
  await page.mouse.click(q.x, q.y);
  await settle();
  await settle();
  ok((await code()).includes('keepOnLine(p, r1.sides[1]);') && /const p = point\(260, 120\);/.test(await code()), 'un punto se pone sobre el lado de un rect');
  await page.click('#tool-select');
}

// Distancia con un solo lado: su longitud (Enter o otro clic en el lado)
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst a = point(100, 100);\nconst b = point(220, 100);\nline(a, b);\nrect([100, 160], 160, 90);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  await page.click('#cons-distance');
  let q = await toScreen(160, 100);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(100);
  ok(/Enter o clic otra vez en el lado: longitud/.test(await page.textContent('#cons-text')), 'con un lado elegido, Distancia ofrece su longitud');
  await page.keyboard.press('Enter');
  await settle();
  ok((await code()).includes('keepDistance(a, b, 120);'), 'Enter acota la longitud de la línea');
  // la herramienta sigue activa
  q = await toScreen(260, 200);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(100);
  await page.mouse.click(q.x, q.y);
  await settle();
  ok((await code()).includes('keepDistance(r1.points[1], r1.points[2], 90);'), 'otro clic en el mismo lado acota su longitud');
  await page.click('#tool-select');
}

// la esquina escrita y la figura reciben nombre a la vez, al principio de la misma línea
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nrect([100, 80], 160, 90);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  // cursor al principio: la restricción no puede ir ahí (usa la esquina del rect)
  await page.evaluate(() => window.__trazo.editor.setPosition({ lineNumber: 1, column: 1 }));
  await page.click('#cons-distance');
  let q = await toScreen(100, 80);
  await page.mouse.click(q.x, q.y);
  q = await toScreen(260, 80);
  await page.mouse.click(q.x, q.y);
  await settle();
  await settle();
  const c = await code();
  ok(c.includes('const p1 = point(100, 80);\nconst r1 = rect(p1, 160, 90);\nkeepDistance(p1, r1.points[1], 160);'), 'dar nombre a una esquina escrita y a su figura a la vez deja el código bien');
  ok(/va detrás de la línea 2: el cursor estaba antes de lo que usa/.test(await page.textContent('#hint')), 'con el cursor antes de lo que usa, la restricción va detrás y lo avisa');
  ok(!(await page.evaluate(() => window.__trazo.run.error)), 'y se ejecuta sin errores');
  await page.click('#tool-select');
}

// un número que mandan las restricciones: el editor lo tacha con el valor calculado detrás
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.editor.setValue('const p1 = point(132, 72);\nconst r1 = rect(p1, 300, 151);\nkeepDistance(p1, r1.points[1], 200);\n'));
  await settle();
  await page.waitForSelector('.monaco-editor .solved-after', { timeout: 3000 }).catch(() => {});
  const after = await page.$$eval('.monaco-editor .solved-after', (es) => es.map((e) => e.textContent.trim()));
  const struck = await page.$$eval('.monaco-editor .solved-literal', (es) => es.map((e) => e.textContent));
  ok(after.length === 1 && /→\s*200/.test(after[0]) && struck.join() === '300', `el número que cambia la restricción se marca con el valor resuelto (${after} / ${struck})`);
  // acción rápida (Ctrl+.) sobre el número
  await page.evaluate(() => {
    const ed = window.__trazo.editor;
    const m = ed.getModel();
    ed.setPosition(m.getPositionAt(m.getValue().indexOf('300') + 1));
    ed.focus();
  });
  await page.keyboard.press('Control+Period');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await settle();
  await settle();
  ok((await code()).includes('const r1 = rect(p1, 200, 151);'), 'la acción rápida escribe el valor resuelto en el código');
  const struck2 = await page.$$eval('.monaco-editor .solved-literal', (es) => es.map((e) => e.textContent));
  const same = await page.$$eval('.monaco-editor .solved-same', (es) => es.map((e) => e.textContent));
  ok(struck2.length === 0 && same.join() === '200' && !(await page.$('.monaco-editor .solved-after')), `escrito, ya no se tacha: el número queda en el recuadro azul porque lo fija la restricción (${struck2} / ${same})`);
  // la acción del menú escribe todos
  await page.evaluate(() => window.__trazo.editor.setValue('const p1 = point(132, 72);\nconst r1 = rect(p1, 300, 151);\nkeepDistance(p1, r1.points[1], 200);\nkeepDistance(r1.points[1], r1.points[2], 90);\n'));
  await settle();
  await page.evaluate(() => window.__trazo.editor.getAction('trazo.writeSolved').run());
  await settle();
  await settle();
  ok((await code()).includes('const r1 = rect(p1, 200, 90);'), 'Escribir los valores resueltos escribe todos');
  // un número que usan varias figuras: el aviso lo dice; y el radio de circle también lo cambia el motor
  await page.evaluate(() => window.__trazo.editor.setValue('for (let i = 0; i < 3; i++) {\n  const r = rect([i * 200, 0], 100, 50);\n  if (i === 0) keepDistance(r.points[0], r.points[1], 150);\n}\n'));
  await settle();
  const hover = () => page.evaluate(() => window.__trazo.editor.getModel().getAllDecorations().filter((d) => /solved-(literal|same)/.test(d.options.inlineClassName || '')).map((d) => d.options.hoverMessage.value));
  const hs = await hover();
  ok(hs.length === 1 && /Lo usan 3 figuras/.test(hs[0]), `el aviso del número compartido dice cuántas figuras cambian (${hs})`);
  await page.evaluate(() => window.__trazo.editor.setValue('const c = point(100, 100, { fixed: true });\nconst p = point(160, 180, { fixed: true });\nkeepOnCircle(p, circle(c, 30));\n'));
  await settle();
  const rad = await page.$$eval('.monaco-editor .solved-after', (es) => es.map((e) => e.textContent.trim()));
  const hr = await hover();
  ok(rad.length === 1 && /→\s*100/.test(rad[0]) && /keepOnCircle\(\) de la línea 3/.test(hr[0]) && !/Lo usan/.test(hr[0]), `el radio de circle lo cambia el motor y se marca (${rad} / ${hr})`);
}

// cota: solo su línea (o su número) la elige; en los extremos manda la línea acotada
{
  await page.keyboard.press('Escape');
  await page.click('#tool-select');
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nconst a = point(100, 150);\nconst b = point(300, 150);\nline(a, b);\nkeepDistance(a, b, 200);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  await page.evaluate(() => window.__trazo.select(null));
  let q = await toScreen(300, 150);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(200);
  ok(!(await page.evaluate(() => window.__trazo.viewer.selectedDim)) && (await page.evaluate(() => window.__trazo.run.scene.byId.get(window.__trazo.viewer.selectedId)?.kind)) === 'path', 'clic en el extremo de una línea acotada: elige la línea, no la cota');
  q = await toScreen(200, 150);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(200);
  ok(!(await page.evaluate(() => window.__trazo.viewer.selectedDim)), 'clic en la línea acotada: tampoco elige la cota');
  const on = await page.evaluate(() => {
    const v = window.__trazo.viewer;
    const r = v.canvas.getBoundingClientRect();
    const [a, b] = v._dimLines[0].segs[0];
    return { x: r.left + a.x + (b.x - a.x) * 0.2, y: r.top + a.y + (b.y - a.y) * 0.2 };
  });
  await page.mouse.click(on.x, on.y);
  await page.waitForTimeout(200);
  ok(!!(await page.evaluate(() => window.__trazo.viewer.selectedDim)), 'clic en la línea de cota: elige la cota');
  await page.keyboard.press('Escape');
}

// una ejecución que no termina: se ve la imagen anterior, pero no se edita sobre ella
{
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\nrect([100, 80], 160, 90);\n'));
  await settle();
  await page.click('#fit');
  await page.waitForTimeout(150);
  const slow = 'size(400, 300);\nrect([100, 80], 160, 90);\nfor (let i = 0; i < 4000000; i++) JSON.stringify(Array(2000).fill(i));\n';
  await page.evaluate((c) => window.__trazo.editor.setValue(c), slow);
  await page.waitForFunction(() => /tardó más/.test(window.__trazo.run?.error?.message || ''), null, { timeout: 15000 }).catch(() => {});
  ok(/tardó más/.test(await page.evaluate(() => window.__trazo.run?.error?.message || '')), 'una ejecución demasiado larga se detiene');
  ok((await page.evaluate(() => window.__trazo.run.scene.items.filter((i) => i.kind === 'path').length)) === 1, 'se sigue viendo la imagen anterior');
  const q = await toScreen(180, 80);
  await page.mouse.click(q.x, q.y);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(200);
  ok((await code()) === slow, 'Supr no borra nada sobre la imagen anterior');
  ok(/no terminó/.test(await page.evaluate(() => document.querySelector('#hint').textContent)), 'y explica que la última ejecución no terminó');
  await page.evaluate(() => window.__trazo.editor.setValue('size(400, 300);\n'));
  await settle();
}

// botones siempre cuadrados; si no caben, la barra se desplaza (también con la rueda)
{
  await page.setViewportSize({ width: 900, height: 850 });
  await page.waitForTimeout(200);
  const m = await page.evaluate(() => {
    const t = document.getElementById('toolbar');
    const keys = [...t.querySelectorAll('.tb-group > .icon-btn, .tb-split > .icon-btn')].map((b) => b.getBoundingClientRect()).filter((r) => r.width);
    const act = [...document.querySelectorAll('#activity .icon-btn')].map((b) => b.getBoundingClientRect());
    return { square: [...keys, ...act].every((r) => Math.abs(r.width - r.height) < 0.5), rows: new Set(keys.map((r) => Math.round(r.top))).size, over: t.scrollWidth > t.clientWidth };
  });
  ok(m.square && m.rows === 1 && m.over, `ventana estrecha: botones cuadrados, una fila y la barra se desplaza (${JSON.stringify(m)})`);
  const box = await page.locator('#toolbar').boundingBox();
  await page.mouse.move(box.x + 200, box.y + box.height / 2);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(100);
  ok((await page.evaluate(() => document.getElementById('toolbar').scrollLeft)) > 0, 'la rueda desplaza la barra en horizontal');
  await page.setViewportSize({ width: 1400, height: 850 });
}

ok(errors.length === 0, `sin errores en la consola${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();

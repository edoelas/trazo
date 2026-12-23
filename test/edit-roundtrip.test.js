// Ida y vuelta de las ediciones del visor y de Detalles sobre un conjunto de
// dibujos variados. Para cada objeto de cada dibujo se hace cada edición que
// ofrece la interfaz (arrastrar sus tiradores, moverlo entero, cambiar sus
// números en Detalles, ponerle estilo propio, pasarlo a construcción y
// volver, borrarlo) y se comprueba lo que debe cumplirse siempre:
//
//   - el código nuevo se ejecuta sin errores y con los mismos objetos;
//   - el dibujo cambia como se pidió (el tirador acaba donde se soltó, el
//     objeto se desplaza justo lo pedido sin cambiar de tamaño, el número de
//     Detalles queda con el valor escrito…). Con una coordenada calculada, solo
//     por el otro eje, y entonces tiene que haber un aviso que lo diga;
//   - las ediciones que se deshacen dejan el código como estaba;
//   - si la edición no se puede hacer, lo dice con EditNotPossible (y un
//     motivo), nunca con otro error.
//
// Los fallos se reúnen en una lista con el dibujo, el objeto y la edición,
// para ver de una vez todo lo que falla.
import { describe, it, expect } from 'vitest';
import { compile, userError, compileDual } from '../src/core/program.js';
import { runSketch } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { buildScene, contentBounds, apply } from '../src/core/scene.js';
import { attachHandles, itemHandles, handleEdits, movablePoints, moveEdits, anchorEdits, dragNote } from '../src/core/handles.js';
import { constraintList } from '../src/core/sketch.js';
import { EXAMPLES } from '../src/examples.js';
import { applyEdits, EditNotPossible, setStyleLocal, constructionEdits, deleteItemEdits } from '../src/core/edits.js';
import { geometryParams } from '../src/core/params.js';

function exec(code) {
  const ins = compile(code);
  const res = runSketch({ fonts: FONTS, pointVars: ins.pointVars, numArgs: ins.numArgs }, ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId, dual: compileDual(code), pin: [] });
  const error = userError(res.error, ins.lib);
  const scene = res.trace && !error ? attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls) : null;
  return { ...ins, code, trace: res.trace, error, scene, hcalls: res.hcalls, sketch: res.sketch, pointVars: ins.pointVars };
}

/** Los objetos que se pueden elegir en el visor (sin fondo ni guías). */
const objects = (r) => r.scene.items.filter((it) => it.kind !== 'background' && !it.guide);

// Dibujos: figuras de la biblioteca y del núcleo, puntos con nombre,
// transformaciones, funciones, bucles, booleanas, texto y estilos.
const CORPUS = {
  formas: `rect([20, 30], 120, 80);
circle([250, 70], 40);
ellipse([380, 70], 50, 30);
roundRect([20, 150], 120, 70, 12);
regularPolygon([250, 190], 6, 45);
star([380, 190], 5, 50, 22);
polygon([[20, 280], [140, 280], [80, 350]]);
line([200, 280], [320, 350]);`,
  trazos: `begin([20, 20]);
lineTo([120, 20]);
curveTo([150, 60], [150, 100], [120, 140]);
lineTo([20, 140]);
close();
begin([200, 20]);
lineTo([260, 80]);
lineTo([320, 20]);
end();`,
  puntos: `const a = point(40, 40);
const b = point(200, 40);
const c = point(120, 160);
polygon([a, b, c]);
line(a, c);
circle(b, 30);`,
  transformaciones: `push();
translate(200, 150);
rotate(30);
rect([-50, -30], 100, 60);
circle([80, 0], 20);
pop();
push();
scale(2);
circle([40, 40], 10);
pop();`,
  funciones: `function casa(p, ancho, estilo) {
  rect(p, ancho, ancho * 0.8, estilo);
  polygon([[p[0], p[1]], [p[0] + ancho / 2, p[1] - ancho / 2], [p[0] + ancho, p[1]]], estilo);
}
casa([20, 100], 80);
casa([140, 100], 60, { fill: "#e07a5f" });`,
  // en un bucle, el mismo literal dibuja las cuatro copias: editarlo las cambia todas
  bucles: `for (let i = 0; i < 4; i++) {
  push();
  translate(i * 60, 0);
  circle([40, 60], 20);
  pop();
}
const r = rect([20, 120], 200, 40);`,
  booleanas: `const a = rect([20, 20], 160, 100);
const b = circle([180, 70], 50);
subtract(a, b);
const c = circle([300, 200], 40);
const d = circle([340, 200], 40);
union(c, d);`,
  texto: `textBox([20, 20, 200, 80], "Hola, mundo", { size: 18 });
text([20, 150], "Suelto", { size: 24 });`,
  estilos: `fill("#3d405b");
stroke(null);
rect([20, 20], 80, 80);
stroke("#000");
strokeWidth(4);
dash([4, 2]);
circle([200, 60], 40, { fill: "#f2cc8f" });
construction(true);
line([20, 160], [200, 160]);
construction(false);`,
};

const fmtP = (p) => `(${+p.x.toFixed(3)}, ${+p.y.toFixed(3)})`;
const close = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

/** Prueba una edición: EditNotPossible es una respuesta válida; otro error, un fallo. */
function attempt(bad, where, fn) {
  try {
    return fn();
  } catch (e) {
    if (e instanceof EditNotPossible) {
      if (!e.message) bad.push(`${where}: EditNotPossible sin motivo`);
      return null;
    }
    bad.push(`${where}: ${e.constructor.name}: ${e.message}`);
    return null;
  }
}

/**
 * Ejecuta el código editado y comprueba que va y tiene los mismos objetos;
 * devuelve la ejecución o null. Con booleanas, cambiar una entrada puede
 * cambiar cuántas piezas salen (es geometría, no un fallo): entonces no se
 * sigue comprobando ese objeto, porque ya no se sabe cuál es cuál.
 */
function rerun(bad, where, before, code) {
  const r = exec(code);
  if (r.error) {
    bad.push(`${where}: el código editado falla: ${r.error.message}\n${code}`);
    return null;
  }
  if (objects(r).length !== objects(before).length) {
    if (!objects(before).some((it) => it.consumedBy != null)) bad.push(`${where}: cambia el número de objetos (${objects(before).length} → ${objects(r).length})`);
    return null;
  }
  return r;
}

function checkProgram(name, code) {
  const bad = [];
  const stats = { edits: 0, refused: 0 };
  const r0 = exec(code);
  if (r0.error) return { bad: [`${name}: no se ejecuta: ${r0.error.message}`], stats };
  objects(r0).forEach((item0, idx) => {
    const tag = `${name} · objeto ${idx} (${item0.kind}${item0.from?.create != null ? `, op ${item0.from.create}` : ''})`;
    const itemIn = (r) => objects(r)[idx];

    // 1) arrastrar cada tirador a un sitio nuevo
    for (const h of itemHandles(item0, r0.scene)) {
      const p = { x: Math.round(h.x) + 7, y: Math.round(h.y) - 5 };
      const where = `${tag} · tirador ${h.key}${h.label ? ` «${h.label}»` : ''} → ${fmtP(p)}`;
      const edits = attempt(bad, where, () => handleEdits(item0, h.key, p, r0));
      if (!edits) {
        stats.refused++;
        continue;
      }
      if (!edits.length) {
        bad.push(`${where}: no escribe nada`);
        continue;
      }
      stats.edits++;
      const r1 = rerun(bad, where, r0, applyEdits(code, edits));
      if (!r1) continue;
      const h1 = itemHandles(itemIn(r1), r1.scene).find((x) => x.key === h.key);
      // con una coordenada calculada, avisa y solo se mueve por la otra
      const note = dragNote(item0, h.key, r0);
      const goal = note ? (/horizontal/.test(note) ? { x: p.x, y: h.y } : { x: h.x, y: p.y }) : p;
      if (!h1) bad.push(`${where}: el tirador desaparece`);
      else if (h.kind === 'point' && !(close(h1.x, goal.x) && close(h1.y, goal.y))) bad.push(`${where}: acaba en ${fmtP(h1)}${note ? ` (aviso: ${note})` : ''}`);
      else if (h.kind !== 'point' && Math.hypot(h1.x - p.x, h1.y - p.y) > Math.hypot(h.x - p.x, h.y - p.y) + 1e-6) bad.push(`${where}: se aleja del destino (${fmtP(h)} → ${fmtP(h1)})`);
    }

    // 2) moverlo entero: se desplaza justo lo pedido y no cambia de tamaño
    const pts = attempt(bad, `${tag} · mover`, () => movablePoints(item0, r0));
    if (pts) {
      const d = { x: 10, y: -4 };
      const edits = attempt(bad, `${tag} · mover`, () => moveEdits(item0, pts, d, r0));
      if (edits && edits.length) {
        stats.edits++;
        const r1 = rerun(bad, `${tag} · mover`, r0, applyEdits(code, edits));
        if (r1) {
          const m = item0.matrix;
          const o = apply(m, { x: 0, y: 0 });
          // con una coordenada calculada, solo por el otro eje (y con su aviso)
          const q = apply(m, pts.axis === 'x' ? { x: d.x, y: 0 } : pts.axis === 'y' ? { x: 0, y: d.y } : d);
          if (pts.axis && !pts.note) bad.push(`${tag} · mover: solo se mueve en un eje y no lo avisa`);
          const want = { x: q.x - o.x, y: q.y - o.y };
          const b0 = contentBounds([{ ...item0, construction: false }]);
          const b1 = contentBounds([{ ...itemIn(r1), construction: false }]);
          if (b0 && b1 && !(close(b1.x - b0.x, want.x, 1e-6) && close(b1.y - b0.y, want.y, 1e-6) && close(b1.w, b0.w, 1e-6) && close(b1.h, b0.h, 1e-6))) {
            bad.push(`${tag} · mover ${fmtP(d)}: se desplaza ${fmtP({ x: b1.x - b0.x, y: b1.y - b0.y })} (debía ${fmtP(want)}) y mide ${fmtP({ x: b1.w, y: b1.h })} (antes ${fmtP({ x: b0.w, y: b0.h })})`);
          }
        }
      } else if (edits) bad.push(`${tag} · mover: no escribe nada`);
    } else stats.refused++;

    // 3) Detalles: cambiar cada fila editable (todos sus números + 3)
    const g = attempt(bad, `${tag} · Detalles`, () => geometryParams(item0, r0));
    if (g) {
      for (const row of [...g.rows, ...g.measures]) {
        if (!row.edits || !row.fields.length || !row.fields.every((f) => f.editable)) continue;
        const vals = row.fields.map((f) => f.v + 3);
        const where = `${tag} · Detalles «${row.label}» → ${vals.join(', ')}`;
        const edits = attempt(bad, where, () => row.edits(vals));
        if (!edits) {
          stats.refused++;
          continue;
        }
        stats.edits++;
        const r1 = rerun(bad, where, r0, applyEdits(code, edits));
        if (!r1) continue;
        const g1 = geometryParams(itemIn(r1), r1);
        const row1 = [...g1.rows, ...g1.measures].find((x) => x.key === row.key);
        if (!row1) bad.push(`${where}: la fila desaparece`);
        else {
          const got = row1.fields.map((f) => f.v);
          if (got.some((v, k) => !close(v, vals[k], 0.011))) bad.push(`${where}: queda ${got.map((v) => +v.toFixed(3)).join(', ')}`);
        }
      }
    }

    // 4) estilo propio: el relleno (figuras cerradas) o el trazo
    const prop = item0.kind === 'path' && item0.closed ? 'fill' : 'stroke';
    const se = attempt(bad, `${tag} · estilo propio`, () => setStyleLocal(item0, prop, '#ff0000', r0));
    if (se) {
      stats.edits++;
      const r1 = rerun(bad, `${tag} · estilo propio`, r0, applyEdits(code, se));
      if (r1 && itemIn(r1).style[prop] !== '#ff0000') bad.push(`${tag} · estilo propio: ${prop} queda ${itemIn(r1).style[prop]}`);
    } else stats.refused++;

    // 5) a construcción y vuelta: el código queda como estaba
    if (item0.kind === 'path' && !item0.construction && item0.consumedBy == null) {
      const on = attempt(bad, `${tag} · a construcción`, () => constructionEdits(item0, true, r0));
      if (on) {
        stats.edits++;
        const c1 = applyEdits(code, on);
        const r1 = rerun(bad, `${tag} · a construcción`, r0, c1);
        if (r1) {
          if (!itemIn(r1).construction) bad.push(`${tag} · a construcción: no queda de construcción`);
          const off = attempt(bad, `${tag} · de vuelta a trazo`, () => constructionEdits(itemIn(r1), false, r1));
          if (off) {
            const c2 = applyEdits(c1, off);
            if (c2 !== code) bad.push(`${tag} · a construcción y vuelta: el código no queda igual\n--- antes\n${code}\n--- después\n${c2}`);
          }
        }
      }
    }

    // 6) borrarlo: el código sigue funcionando y hay un objeto menos (o más, si era una pieza)
    const de = attempt(bad, `${tag} · borrar`, () => deleteItemEdits(item0, r0));
    if (de) {
      stats.edits++;
      const c1 = applyEdits(code, de);
      const r1 = exec(c1);
      if (r1.error) bad.push(`${tag} · borrar: el código queda roto: ${r1.error.message}\n${c1}`);
      else if (objects(r1).length >= objects(r0).length) bad.push(`${tag} · borrar: no desaparece ningún objeto`);
    }
  });
  return { bad, stats };
}

// Bocetos con restricciones: arrastrar cualquier punto (cambiar su posición de
// partida en el código) deja el boceto resuelto, con todas las restricciones
// cumplidas, o lo explica.
const SKETCHES = {
  'ejemplo Restricciones': EXAMPLES.find((e) => e.id === 'restricciones').code,
  rectángulo: `const a = point(40, 40, { fixed: true });
const b = point(200, 45);
const c = point(205, 150);
const d = point(38, 148);
polygon([a, b, c, d]);
keepHorizontal(a, b);
keepVertical(b, c);
keepHorizontal(c, d);
keepVertical(d, a);
keepDistance(a, b, 160);`,
  'circunferencias tangentes': `const o = point(100, 100);
const p = point(220, 110);
const c1 = circle(o, 50);
const c2 = circle(p, 40);
keepTangent(c1, c2);
keepHorizontal(o, p);`,
  'triángulo con ángulo': `const a = point(50, 200, { fixed: true });
const b = point(250, 205);
const c = point(140, 60);
polygon([a, b, c]);
keepHorizontal(a, b);
keepEqual([a, c], [b, c]);
keepAngle([a, b], [a, c], -60);
keepDistance(a, b, 200);`,
  'punto sobre recta y simetría': `const a = point(20, 20);
const b = point(300, 200);
const m = point(150, 90);
const p = point(80, 160);
const q = point(260, 40);
line(a, b);
keepMidpoint(m, [a, b]);
keepSymmetric(p, q, [a, b]);
keepOnLine(m, [a, b]);`,
};

describe('arrastrar puntos de un boceto con restricciones', () => {
  for (const [name, code] of Object.entries(SKETCHES)) {
    it(`«${name}»: tras arrastrar cada punto, todas las restricciones se cumplen`, () => {
      const r0 = exec(code);
      expect(r0.error).toBeNull();
      expect(constraintList(r0).every((c) => c.ok)).toBe(true);
      const bad = [];
      let dragged = 0;
      for (const item of r0.scene.items.filter((it) => it.kind === 'point')) {
        const a = item.anchors?.[0];
        if (!a) continue;
        // un arrastre corto y uno largo
        for (const [dx, dy] of [[7, -5], [60, 45]]) {
          const p = { x: Math.round(item.x) + dx, y: Math.round(item.y) + dy };
          const where = `${name} · punto op ${item.from.create} → ${fmtP(p)}`;
          const edits = attempt(bad, where, () => anchorEdits(a, p, r0));
          if (!edits || !edits.length) continue;
          dragged++;
          const c1 = applyEdits(code, edits);
          const r1 = exec(c1);
          if (r1.error) {
            bad.push(`${where}: el código editado falla: ${r1.error.message}`);
            continue;
          }
          const off = constraintList(r1).filter((c) => !c.ok);
          if (r1.sketch?.unstable || off.length) bad.push(`${where}: quedan sin cumplir ${off.map((c) => c.label).join(', ') || '(inestable)'}`);
        }
      }
      expect(bad).toEqual([]);
      expect(dragged).toBeGreaterThan(0);
    });
  }
});

describe('ediciones de ida y vuelta sobre dibujos variados', () => {
  for (const [name, code] of Object.entries(CORPUS)) {
    it(`«${name}»: cada edición deja el código bien y hace lo pedido`, () => {
      const { bad, stats } = checkProgram(name, code);
      expect(bad).toEqual([]);
      // que el dibujo de verdad ejercite ediciones (no pase por no probar nada)
      expect(stats.edits).toBeGreaterThan(0);
    });
  }

  // docs/DISENO.md, principio 2: un punto con una coordenada calculada y la
  // otra escrita se mueve solo por la escrita, y se avisa
  it('un punto con una coordenada calculada: se mueve por la otra y lo avisa', () => {
    const code = 'for (let i = 0; i < 2; i++) {\n  circle([40 + i * 60, 60], 20);\n}';
    const { bad } = checkProgram('coordenada calculada', code);
    expect(bad).toEqual([]);
    const r = exec(code);
    const c = objects(r)[0];
    expect(dragNote(c, 'h0', r)).toBe('La x se calcula (línea 2): solo se mueve en vertical');
    const pts = movablePoints(c, r);
    expect(pts.axis).toBe('y');
    expect(pts.note).toBe('La x se calcula (línea 2): solo se mueve en vertical');
    expect(applyEdits(code, moveEdits(c, pts, { x: 10, y: -4 }, r))).toBe(code.replace('60]', '56]'));
    // sin coordenadas calculadas, ni aviso ni eje
    const r2 = exec('circle([40, 60], 20);');
    expect(dragNote(objects(r2)[0], 'h0', r2)).toBeNull();
    expect(movablePoints(objects(r2)[0], r2).axis).toBeNull();
  });

  it('unos puntos solo en horizontal y otros solo en vertical: no se mueve entera (se deformaría)', () => {
    const code = 'for (let i = 0; i < 2; i++) {\n  polygon([[10 + i * 50, 0], [40, 10 + i * 50], [60, 60]]);\n}';
    const r = exec(code);
    expect(r.error).toBeNull();
    expect(() => movablePoints(objects(r)[0], r)).toThrow(/unos puntos solo se mueven en horizontal y otros solo en vertical/);
    // cada vértice sí se arrastra, por su eje
    expect(dragNote(objects(r)[0], 'h0.0', r)).toMatch(/solo se mueve en vertical/);
    expect(dragNote(objects(r)[0], 'h0.1', r)).toMatch(/solo se mueve en horizontal/);
  });
});

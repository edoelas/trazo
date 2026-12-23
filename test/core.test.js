import { describe, it, expect } from 'vitest';
import { instrument } from '../src/core/instrument.js';
import { createRuntime } from '../src/core/runtime.js';
import FONTS from '../src/fonts/metrics.json';
import { compile, userError } from '../src/core/program.js';
import { attachHandles } from '../src/core/handles.js';
import { buildScene, sharingOrigin, siblings } from '../src/core/scene.js';
import {
  resolveAnchor,
  moveAnchorEdits,
  setStyleAtOrigin,
  setStyleLocal,
  describeOrigin,
  insertStatement,
  applyEdits,
  nextName,
  deleteItemEdits,
  outerCall,
  localTarget,
  EditNotPossible,
} from '../src/core/edits.js';

// Igual que la aplicación: biblioteca estándar + código del usuario
function exec(code) {
  const ins = compile(code);
  const rt = createRuntime({ fonts: FONTS });
  const res = rt.run(ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
  const error = userError(res.error, ins.lib);
  const scene = attachHandles(buildScene(res.trace, { lib: ins.lib.ids }), res.hcalls);
  return { ...ins, instrumented: ins.code, code, trace: res.trace, logs: res.logs, error, scene, hcalls: res.hcalls };
}

const lineOfLoc = (run, loc) => run.calls.get(loc).loc.start.line;

describe('instrumentación', () => {
  it('conserva los números de línea', () => {
    const code = 'let a = 1;\nfor (let i = 0; i < 3; i++)\n  begin([i, 0]);\nwhile (a < 2) { a++; }\n';
    const out = instrument(code).code;
    expect(out.split('\n').length).toBe(code.split('\n').length);
  });

  it('anida bien bucles sin llaves, etiquetas y llamadas', () => {
    const code = 'outer: for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { if (j) continue outer; point(i, j); }';
    const r = exec(code);
    expect(r.error).toBeNull();
    // ids en postorden: point=1, bucle interior=2, bucle exterior=3 (tras los de la biblioteca)
    const o = r.lib.nextId - 1;
    expect(r.trace.map((e) => e.iter)).toEqual([
      [[o + 3, 0], [o + 2, 0]],
      [[o + 3, 1], [o + 2, 0]],
    ]);
    expect(r.trace).toHaveLength(2);
  });

  it('envuelve los números escritos del usuario, con su signo', () => {
    const ins = instrument('const o = { 1: 2, w: -3 };\nconst f = () => 4;\nf(+5, o[1]);');
    expect([...ins.nums.values()].map((n) => n.start)).toEqual([15, 21, 43, 48, 54]);
    expect(ins.code).toContain('{ 1: __n(1,2), w: __n(2,-3) }');
    expect(ins.code).toContain('__n(5,1)');
    expect(ins.code.split('\n')).toHaveLength(3);
    // la biblioteca no se envuelve
    expect(instrument('const a = 1;', { lib: true }).nums.size).toBe(0);
  });

  it('el runtime puede dar otro valor a un número escrito', () => {
    const code = 'for (let i = 0; i < 2; i++) point(i * 20, 7);';
    const ins = compile(code);
    const k = [...ins.nums].find(([, n]) => n.value === 20)[0];
    const run = (numbers) => createRuntime({ fonts: FONTS, numbers }).run(ins.code, { lib: ins.lib.code, userStart: ins.lib.nextId });
    expect(run(null).trace.map((e) => e.data.x)).toEqual([0, 20]);
    expect(run({ [k]: 35 }).trace.map((e) => e.data.x)).toEqual([0, 35]);
  });

  it('informa de errores de sintaxis con línea', () => {
    expect(() => instrument('let x = ;')).toThrowError(/Unexpected/);
    try {
      instrument('\n\nlet x = ;');
    } catch (e) {
      expect(e.line).toBe(3);
    }
  });
});

describe('núcleo mínimo', () => {
  it('solo expone las órdenes básicas', () => {
    // Math, Number, Map y Set: las de JS (en modo dual, con derivadas o comparando por valor)
    const JS = new Set(['console', 'Math', 'Number', 'Map', 'Set']);
    const names = createRuntime({ fonts: FONTS }).names.filter((n) => !n.startsWith('__') && !JS.has(n));
    expect(names.sort()).toEqual(
      ['background', 'begin', 'close', 'construction', 'curveTo', 'dash', 'end', 'exclude', 'fill', 'font', 'intersection', 'keepAngle', 'keepCoincident', 'keepConcentric', 'keepDistance', 'keepEqual', 'keepHorizontal', 'keepMidpoint', 'keepOnCircle', 'keepOnLine', 'keepParallel', 'keepPerpendicular', 'keepSymmetric', 'keepTangent', 'keepVertical', 'lineCap', 'lineJoin', 'lineTo', 'measureAngle', 'measureDistance', 'measureText', 'options', 'point', 'pop', 'push', 'rotate', 'scale', 'size', 'stroke', 'strokeAlign', 'strokeWidth', 'subtract', 'textBox', 'translate', 'union'].sort(),
    );
  });
});

describe('traza', () => {
  it('registra origen, pila de llamadas y vueltas de bucle', () => {
    const code = [
      'function casa(x) {', //       1
      '  begin([x, 10]);', //        2
      '  close();', //               3
      '}', //                        4
      'for (let i = 0; i < 2; i++) {', // 5
      '  casa(i * 30);', //          6
      '}', //                        7
    ].join('\n');
    const r = exec(code);
    expect(r.error).toBeNull();
    expect(r.trace).toHaveLength(4);
    const [a, , b] = r.trace;
    expect(lineOfLoc(r, a.loc)).toBe(2);
    expect(a.stack.map((l) => lineOfLoc(r, l))).toEqual([6]);
    expect(a.iter[0][1]).toBe(0);
    expect(b.iter[0][1]).toBe(1);
    expect(r.scene.items[0].id).not.toBe(r.scene.items[1].id);
  });

  it('sitúa los errores de ejecución en su línea', () => {
    const r = exec('fill("red");\n\nbegin([0, "a"]);');
    expect(r.error.message).toMatch(/debe ser un número/);
    expect(lineOfLoc(r, r.error.loc)).toBe(3);
    const r2 = exec('let a = 1;\nnoExiste();');
    expect(r2.error.message).toMatch(/noExiste/);
    expect(r2.error.line).toBe(2);
  });

  it('detiene bucles infinitos', () => {
    const ins = instrument('while (true) {}');
    const rt = createRuntime({ maxIterations: 1000 });
    expect(rt.run(ins.code).error.message).toMatch(/bucle infinito/);
  });

  it('es determinista con Math.random()', () => {
    const a = exec('point(Math.random() * 100, Math.random() * 100);').trace[0].data;
    const b = exec('point(Math.random() * 100, Math.random() * 100);').trace[0].data;
    expect(a).toEqual(b);
  });
});

describe('escena', () => {
  it('resuelve estilo y de dónde procede cada valor', () => {
    const code = [
      'fill("red");', //                          1
      'stroke("blue");', //                       2
      'push();', //                               3
      'fill("green");', //                        4
      'begin([10, 10]);', //                      5
      'close();', //                              6
      'pop();', //                                7
      'begin([20, 10]);', //                      8
      'close({ stroke: "black" });', //           9
      'fill(null);', //                           10
      'begin([0, 0]);', //                        11
      'close();', //                              12
    ].join('\n');
    const r = exec(code);
    const [c1, c2, c3] = r.scene.items;
    expect(c1.style.fill).toBe('green');
    expect(c2.style.fill).toBe('red');
    expect(c2.style.stroke).toBe('black');
    expect(c3.style.fill).toBe(null);
    expect(lineOfLoc(r, r.trace[c1.from.fill.op].loc)).toBe(4);
    expect(lineOfLoc(r, r.trace[c2.from.fill.op].loc)).toBe(1);
    expect(c2.from.stroke.via).toBe('opts');
    expect(c1.from.stroke.via).toBe('call');
  });

  it('guarda las transformaciones como matriz y origen', () => {
    const r = exec('translate(100, 50);\nrotate(90);\nbegin([0, 0]);\nlineTo([10, 0]);\nend();');
    const it0 = r.scene.items[0];
    expect(it0.from.transform).toHaveLength(2);
    expect(it0.matrix[4]).toBeCloseTo(100);
    expect(it0.matrix[1]).toBeCloseTo(1);
  });

  it('construye trazos abiertos y cerrados', () => {
    const r = exec('begin([0,0]);\nlineTo([10,0]);\ncurveTo([10,10],[0,10],[0,0]);\nclose({ fill: "red" });\nbegin([0,0]);\ncurveTo([3,5],[7,5],[10,0]);\nend();');
    const [p, q] = r.scene.items;
    expect(p.kind).toBe('path');
    expect(p.closed).toBe(true);
    expect(p.segs.map((s) => s.type)).toEqual(['M', 'L', 'C', 'Z']);
    expect(p.anchors).toHaveLength(5);
    expect(p.style.fill).toBe('red');
    expect(q.closed).toBe(false);
    expect(q.segs.map((s) => s.type)).toEqual(['M', 'C']);
  });

  it('exige begin() y que el trazo termine', () => {
    expect(exec('lineTo([1, 1]);').error.message).toMatch(/begin/);
    expect(exec('begin([0, 0]);\nlineTo([1, 1]);').error.message).toMatch(/end\(\) o close\(\)/);
    expect(exec('begin([0, 0]);\nbegin([1, 1]);').error.message).toMatch(/ya hay un trazo/);
  });

  it('agrupa hermanos y objetos que comparten origen', () => {
    const r = exec('fill("red");\npoint(1, 1);\nfor (let i = 0; i < 3; i++) {\n  begin([i * 10, 0]);\n  close();\n}\nbegin([0, 0]);\nend();');
    const c = r.scene.items.find((i) => i.kind === 'path');
    expect(siblings(r.scene, c)).toHaveLength(3);
    expect(sharingOrigin(r.scene, r.trace, c, 'fill')).toHaveLength(4);
  });
});

describe('eliminar', () => {
  it('borra todas las sentencias de un trazo', () => {
    const r = exec('fill("red");\n  begin([0, 0]);\n  lineTo([1, 1]);\n  end();\npoint(1, 1);');
    expect(applyEdits(r.code, deleteItemEdits(r.scene.items[0], r))).toBe('fill("red");\npoint(1, 1);');
  });
  it('borra un punto que no se usa y se niega si se usa', () => {
    const r = exec('const a = point(1, 2);\nconst b = point(3, 4);\nbegin(b);\nend();');
    expect(applyEdits(r.code, deleteItemEdits(r.scene.items[0], r))).toBe('const b = point(3, 4);\nbegin(b);\nend();');
    expect(() => deleteItemEdits(r.scene.items[1], r)).toThrow(/se usa/);
  });
  it('se niega si la llamada está dentro de otra expresión', () => {
    const r = exec('const x = [point(0, 0)];');
    expect(() => deleteItemEdits(r.scene.items[0], r)).toThrow(EditNotPossible);
  });
  it('en una línea compartida borra solo las sentencias del objeto', () => {
    const r = exec('point(0, 0); begin([0, 0]); end();');
    expect(applyEdits(r.code, deleteItemEdits(r.scene.items[1], r))).toBe('point(0, 0);  ');
  });
});

describe('tamaño del documento', () => {
  it('se ajusta al contenido más el margen si no hay size()', () => {
    const r = exec('stroke(null);\nbegin([100, 50]);\nlineTo([-20, 0]);\nclose();');
    const b = buildScene(r.trace, { margin: 5 }).bounds;
    expect(b).toEqual({ x: -25, y: -5, w: 130, h: 60 });
  });
  it('incluye transformaciones y medio grosor de línea', () => {
    const r = exec('strokeWidth(4);\ntranslate(100, 100);\nbegin([0, 0]);\nlineTo([10, 0]);\nend();');
    expect(buildScene(r.trace, { margin: 0 }).bounds).toEqual({ x: 98, y: 98, w: 14, h: 4 });
  });
  it('usa size() cuando está', () => {
    const r = exec('size(300, 200);\nbegin([1000, 0]);\nend();');
    expect(r.scene.bounds).toEqual({ x: 0, y: 0, w: 300, h: 200 });
  });
});

describe('ediciones', () => {
  it('mueve un point() literal', () => {
    const r = exec('const a = point(10, 20);\nbegin(a);\nend();');
    const t = resolveAnchor(r.scene.items[1].anchors[0], r);
    expect(applyEdits(r.code, moveAnchorEdits(t, 33.4, -7))).toBe('const a = point(33, -7);\nbegin(a);\nend();');
  });

  it('mueve un punto escrito como [x, y] o {x, y}', () => {
    const r = exec('begin([0, 0]);\nlineTo([10, 0]);\nlineTo({ x: 5, y: -8 });\nclose();');
    const [a0, , a2] = r.scene.items[0].anchors;
    expect(applyEdits(r.code, moveAnchorEdits(resolveAnchor(a2, r), 6, -9))).toContain('lineTo({ x: 6, y: -9 });');
    expect(applyEdits(r.code, moveAnchorEdits(resolveAnchor(a0, r), 1, 2))).toContain('begin([1, 2]);');
  });

  it('rechaza mover puntos calculados', () => {
    // con una coordenada literal se arrastra solo esa (ver restricciones)
    const r0 = exec('const x = 4;\nbegin([x * 2, 0]);\nend();');
    const t0 = resolveAnchor(r0.scene.items[0].anchors[0], r0);
    expect(t0.xNode).toBeNull();
    expect(applyEdits(r0.code, moveAnchorEdits(t0, 50, 60))).toBe('const x = 4;\nbegin([x * 2, 60]);\nend();');
    const r = exec('const x = 4;\nbegin([x * 2, x]);\nend();');
    expect(() => resolveAnchor(r.scene.items[0].anchors[0], r)).toThrow(EditNotPossible);
  });

  it('cambia un color en su origen', () => {
    const r = exec("fill('red');\nbegin([0, 0]);\nclose();");
    const e = setStyleAtOrigin(r.scene.items[0], 'fill', '#00ff00', r);
    expect(applyEdits(r.code, e)).toBe("fill('#00ff00');\nbegin([0, 0]);\nclose();");
  });

  it('fill(null) ↔ fill("#…")', () => {
    const r = exec('fill(null);\nbegin([0, 0]);\nclose();');
    expect(describeOrigin(r.scene.items[0], 'fill', r).possible).toBe(true);
    expect(applyEdits(r.code, setStyleAtOrigin(r.scene.items[0], 'fill', '#123456', r))).toBe('fill("#123456");\nbegin([0, 0]);\nclose();');
    const r2 = exec('fill("red");\nbegin([0, 0]);\nclose();');
    expect(applyEdits(r2.code, setStyleAtOrigin(r2.scene.items[0], 'fill', null, r2))).toBe('fill(null);\nbegin([0, 0]);\nclose();');
  });

  it('añade estilo local a end() y close()', () => {
    const r = exec('begin([0,0]);\nlineTo([1,1]);\nend({ stroke: "red" });\nbegin([0,0]);\nlineTo([1,1]);\nclose();\nbegin([0,0]);\nclose({});');
    const [ln, p, q] = r.scene.items;
    expect(applyEdits(r.code, setStyleLocal(ln, 'stroke', '#000', r))).toContain('end({ stroke: "#000" });');
    expect(applyEdits(r.code, setStyleLocal(ln, 'strokeWidth', 3, r))).toContain('{ stroke: "red", strokeWidth: 3 }');
    expect(applyEdits(r.code, setStyleLocal(p, 'fill', 'red', r))).toContain('close({ fill: "red" });');
    expect(applyEdits(r.code, setStyleLocal(q, 'fill', 'blue', r))).toContain('close({ fill: "blue" });');
  });

  it('añade el estilo dentro de la llamada sin argumentos aunque le siga otro paréntesis', () => {
    const r = exec('begin([0,0]);\nlineTo([1,1]);\n(close());');
    expect(applyEdits(r.code, setStyleLocal(r.scene.items[0], 'fill', 'red', r))).toContain('(close({ fill: "red" }));');
  });

  it('explica cuándo no se puede editar el origen', () => {
    const r = exec('const c = "red";\nfill(c);\nbegin([0, 0]);\nclose();');
    expect(describeOrigin(r.scene.items[0], 'fill', r).possible).toBe(false);
    expect(describeOrigin(r.scene.items[0], 'stroke', r).possible).toBe(false); // por defecto
  });

  it('inserta sentencias tras la del cursor, con sangría', () => {
    const code = 'size(100, 100);\nfunction f() {\n  point(0, 0); // hola\n}\n';
    const r = exec(code);
    const off = code.indexOf('point') + 1;
    expect(applyEdits(code, insertStatement(r.ast, code, off, 'const p1 = point(1, 2);'))).toBe(
      'size(100, 100);\nfunction f() {\n  point(0, 0); // hola\n  const p1 = point(1, 2);\n}\n',
    );
    expect(applyEdits(code, insertStatement(r.ast, code, code.indexOf(';') + 1, 'x();'))).toBe('size(100, 100);\nx();\nfunction f() {\n  point(0, 0); // hola\n}\n');
    // con el cursor al principio de una línea, la nueva ocupa esa línea
    expect(applyEdits(code, insertStatement(r.ast, code, 0, 'x();'))).toBe('x();\nsize(100, 100);\nfunction f() {\n  point(0, 0); // hola\n}\n');
    expect(applyEdits(code, insertStatement(r.ast, code, code.indexOf('function'), 'x();'))).toBe('size(100, 100);\nx();\nfunction f() {\n  point(0, 0); // hola\n}\n');
    // con comentarios delante de la línea del cursor, se escribe en ella, no encima de los comentarios
    const com = 'a();\n\n// comentario\nb();\n';
    const rc = exec(com);
    expect(applyEdits(com, insertStatement(rc.ast, com, com.indexOf('b'), 'x();'))).toBe('a();\n\n// comentario\nx();\nb();\n');
    // en una línea que sigue una sentencia de varias líneas, detrás de ella
    const multi = 'f(1,\n  2);\n';
    const rm = exec('function f() {}\n' + multi);
    const m2 = 'function f() {}\n' + multi;
    expect(applyEdits(m2, insertStatement(rm.ast, m2, m2.indexOf('  2'), 'x();'))).toBe('function f() {}\nf(1,\n  2);\nx();\n');
    expect(nextName('const p1 = 1, p7 = 2;')).toBe('p8');
  });
});

describe('funciones del usuario', () => {
  const code = [
    'function montana(izq, cima, der, color) {',
    '  fill(color);',
    '  begin(izq);',
    '  lineTo(cima);',
    '  lineTo(der);',
    '  close();',
    '}',
    'function cordillera(c) {',
    '  montana([0, 100], [50, 0], [100, 100], c);',
    '}',
    'montana([0, 100], [50, 20], [100, 100], "#335577");',
    'cordillera("red");',
  ].join('\n');

  it('borra la llamada, nunca la función', () => {
    const r = exec(code);
    const [m1, m2] = r.scene.items;
    expect(outerCall(m1, r).line).toBe(11);
    const out = applyEdits(r.code, deleteItemEdits(m1, r));
    expect(out).toContain('function montana(izq, cima, der, color) {');
    expect(out).not.toContain('"#335577"');
    // creada a través de dos funciones: se borra la llamada más externa
    const out2 = applyEdits(r.code, deleteItemEdits(m2, r));
    expect(out2).toContain('function cordillera(c) {\n  montana(');
    expect(out2.trimEnd().endsWith('"#335577");')).toBe(true);
  });

  it('cambia un color que llega por parámetro en la llamada', () => {
    const r = exec(code);
    const [m1, m2] = r.scene.items;
    const info = describeOrigin(m1, 'fill', r);
    expect(info.possible && info.param).toBe(true);
    expect(applyEdits(r.code, setStyleAtOrigin(m1, 'fill', '#000000', r))).toContain('[100, 100], "#000000");');
    // a través de dos niveles de funciones
    expect(applyEdits(r.code, setStyleAtOrigin(m2, 'fill', '#00ff00', r))).toContain('cordillera("#00ff00");');
  });

  it('arrastra vértices que llegan por parámetro', () => {
    const r = exec(code);
    const [m1, m2] = r.scene.items;
    const t = resolveAnchor(m1.anchors[1], r);
    expect(applyEdits(r.code, moveAnchorEdits(t, 60, 10))).toContain('montana([0, 100], [60, 10], [100, 100], "#335577");');
    const t2 = resolveAnchor(m2.anchors[1], r);
    expect(applyEdits(r.code, moveAnchorEdits(t2, 40, 5))).toContain('  montana([0, 100], [40, 5], [100, 100], c);');
  });

  it('no sigue un parámetro que se reasigna', () => {
    const r = exec('function f(c) {\n  c = "blue";\n  fill(c);\n  begin([0, 0]);\n  close();\n}\nf("red");');
    expect(describeOrigin(r.scene.items[0], 'fill', r).possible).toBe(false);
  });

  it('inserta varias líneas con la misma sangría', () => {
    const src = 'function f() {\n  begin([0, 0]);\n  end();\n}\n';
    const r = exec(src);
    const out = applyEdits(src, insertStatement(r.ast, src, src.indexOf('end') + 1, 'begin([0, 0]);\nlineTo([1, 1]);\nend();'));
    expect(out).toBe('function f() {\n  begin([0, 0]);\n  end();\n  begin([0, 0]);\n  lineTo([1, 1]);\n  end();\n}\n');
  });

  it('«Solo este objeto» escribe el estilo en la llamada si la función lo recibe como parámetro', () => {
    const src = [
      'function bola(c, estilo) {', //      1
      '  begin([c[0], c[1]]);', //           2
      '  lineTo([c[0] + 1, c[1]]);', //      3
      '  close(estilo);', //                 4
      '}', //                                5
      'bola([0, 0], { fill: "red" });', //   6
      'bola([5, 0]);', //                    7
      'function caja(c) {', //               8
      '  begin(c);', //                      9
      '  close({ fill: c[0] > 1 ? "red" : "blue" });', // 10
      '}', //                                11
      'caja([3, 3]);', //                    12
    ].join('\n');
    const r = exec(src);
    const [b1, b2, c1] = r.scene.items;
    expect(applyEdits(src, setStyleLocal(b1, 'fill', '#000000', r))).toContain('bola([0, 0], { fill: "#000000" });');
    expect(applyEdits(src, setStyleLocal(b2, 'stroke', null, r))).toContain('bola([5, 0], { stroke: null });');
    expect(applyEdits(src, setStyleLocal(b1, 'stroke', '#fff', r))).toContain('{ fill: "red", stroke: "#fff" }');
    // estilo origen 'opts' que llega por parámetro: también en la llamada
    expect(applyEdits(src, setStyleAtOrigin(b1, 'fill', '#123456', r))).toContain('bola([0, 0], { fill: "#123456" });');
    // un valor calculado dentro de la función no se pisa
    expect(() => setStyleLocal(c1, 'fill', '#000000', r)).toThrow(EditNotPossible);
    expect(localTarget(b1, r).call.callee.name).toBe('bola');
  });
});

describe('biblioteca estándar', () => {
  it('dibuja con órdenes del núcleo y atribuye el objeto a la llamada del usuario', () => {
    const r = exec('fill("red");\ncircle([50, 50], 10);\nrect([0, 0], 20, 10);');
    expect(r.error).toBeNull();
    const [c, q] = r.scene.items;
    expect(new Set(r.trace.map((e) => e.op))).toEqual(new Set(['fill', 'begin', 'curveTo', 'close', 'lineTo']));
    expect(c.segs.map((s) => s.type)).toEqual(['M', 'C', 'C', 'C', 'C', 'Z']);
    expect(c.lib).toBe(true);
    expect(lineOfLoc(r, c.userLoc)).toBe(2);
    expect(lineOfLoc(r, q.userLoc)).toBe(3);
    expect(c.style.fill).toBe('red'); // estilo global
    expect(siblings(r.scene, c)).toHaveLength(1);
  });

  it('Supr borra la llamada del usuario', () => {
    const r = exec('circle([50, 50], 10);\nrect([0, 0], 20, 10);');
    expect(applyEdits(r.code, deleteItemEdits(r.scene.items[0], r))).toBe('rect([0, 0], 20, 10);');
  });

  it('el estilo propio va en la llamada del usuario, nunca en la biblioteca', () => {
    const r = exec('circle([50, 50], 10);\nrect([0, 0], 20, 10, { stroke: null });');
    const [c, q] = r.scene.items;
    expect(applyEdits(r.code, setStyleLocal(c, 'fill', '#00ff00', r))).toBe('circle([50, 50], 10, { fill: "#00ff00" });\nrect([0, 0], 20, 10, { stroke: null });');
    expect(applyEdits(r.code, setStyleLocal(q, 'fill', 'red', r))).toContain('rect([0, 0], 20, 10, { stroke: null, fill: "red" });');
    expect(applyEdits(r.code, setStyleAtOrigin(q, 'stroke', '#000', r))).toContain('{ stroke: "#000" }');
    expect(describeOrigin(q, 'stroke', r).line).toBe(2);
  });

  it('arrastra lo que llega por parámetro y explica lo que calcula la biblioteca', () => {
    const r = exec('rect([10, 20], 30, 40);\ncircle([0, 0], 5);\nline([0, 0], [9, 9]);');
    const [q, c, l] = r.scene.items;
    expect(applyEdits(r.code, moveAnchorEdits(resolveAnchor(q.anchors[0], r), 11, 22))).toContain('rect([11, 22], 30, 40);');
    expect(() => resolveAnchor(q.anchors[1], r)).toThrow(/rect\(\) de la biblioteca/);
    expect(() => resolveAnchor(c.anchors[0], r)).toThrow(/circle\(\) de la biblioteca/);
    expect(applyEdits(r.code, moveAnchorEdits(resolveAnchor(l.anchors[1], r), 5, 6))).toContain('line([0, 0], [5, 6]);');
  });

  it('sitúa sus errores en la línea del usuario', () => {
    const r = exec('point(1, 1);\ncircle([0, "a"], 5);');
    expect(r.error.message).toMatch(/circle\(\): c debe ser un punto/);
    expect(lineOfLoc(r, r.error.loc)).toBe(2);
  });

  it('el usuario puede redefinir sus funciones sin romperla', () => {
    const r = exec('function circle(c) {\n  begin(c);\n  end();\n}\ncircle([1, 1]);\nellipse([0, 0], 4, 2);');
    expect(r.error).toBeNull();
    expect(r.scene.items[0].segs).toHaveLength(1);
    expect(r.scene.items[1].segs).toHaveLength(6);
  });

  it('funciones de cálculo: lerp, polar, hsl, random', () => {
    const r = exec('const p = lerp([0, 0], [10, 20], 0.5);\nconst q = polar([0, 0], 10, 90);\npoint(p.x, p.y);\npoint(Math.round(q.x), q.y);\nfill(hsl(120, 50, 50));\nbegin([0, 0]);\nclose();\npoint(random(5, 6), lerp(1, 3, 0.5));');
    expect(r.error).toBeNull();
    const pts = r.trace.filter((e) => e.op === 'point').map((e) => e.data);
    expect(pts[0]).toEqual({ x: 5, y: 10 });
    expect(pts[1]).toEqual({ x: 0, y: 10 });
    expect(pts[2].x).toBeGreaterThanOrEqual(5);
    expect(pts[2].y).toBe(2);
    expect(r.scene.items.find((i) => i.kind === 'path').style.fill).toBe('hsla(120, 50%, 50%, 1)');
  });
});

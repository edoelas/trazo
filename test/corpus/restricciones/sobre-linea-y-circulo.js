// un punto sobre una línea y otro sobre una circunferencia
const c = point(100, 100, { fixed: true });
const rueda = circle(c, 60, { fill: null, stroke: "black" });
const p = point(170, 120);
keepOnCircle(p, rueda);
const a = point(0, 200, { fixed: true }), b = point(200, 210, { fixed: true });
line(a, b);
const q = point(90, 170);
keepOnLine(q, [a, b]);
line(p, q, { stroke: "crimson" });

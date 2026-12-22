// puntos calculados: medio, proyección, simétrico y cortes
const a = point(0, 0), b = point(200, 40), p = point(80, 120);
const s = line(a, b);
circle(midpoint(a, b), 4, { fill: "red" });
const pr = project(p, s);
line(p, pr, { dash: [2, 2] });
circle(mirror(p, s), 4, { fill: "blue" });
circle(p, 4, { fill: "black" });
const k = circle([100, 60], 50, { fill: null, stroke: "#999" });
for (const x of intersectionPoints(s, k)) circle(x, 4, { fill: "green" });

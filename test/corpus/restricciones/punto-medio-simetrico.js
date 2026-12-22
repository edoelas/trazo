// punto medio y simétrico
const a = point(0, 0, { fixed: true }), b = point(200, 0, { fixed: true });
const eje = line(a, b, { stroke: "#999" });
const m = point(90, 10);
keepMidpoint(m, eje);
const p = point(60, -60), q = point(70, 50);
keepSymmetric(p, q, eje);
circle(m, 5, { fill: "red" });
polygon([a, p, b, q], { fill: "rgba(0, 0, 255, 0.2)", stroke: "blue" });

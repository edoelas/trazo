// tangencia y circunferencias concéntricas
const c1 = point(60, 60, { fixed: true });
const c2 = point(150, 70);
const a = circle(c1, 40, { fill: "#bde0fe" });
const b = circle(c2, 30, { fill: "#ffc8dd" });
keepTangent(a, b);
keepHorizontal(c1, c2);
const c3 = point(65, 62);
const d = circle(c3, 20, { fill: null, stroke: "black" });
keepConcentric(a, d);

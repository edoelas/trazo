// figuras de construcción: no se pintan pero se restringen
const marco = rect([0, 0], 300, 200, { construction: true });
const c = point(150, 40);
keepOnLine(c, marco.sides[0]);
circle(c, 20, { fill: "#f28482" });
construction(true);
polygon([[0, 0], [80, 0], [40, 60]]);
construction(false);
rect([20, 120], 60, 40, { fill: "#84a59d" });

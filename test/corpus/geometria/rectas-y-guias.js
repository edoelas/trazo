// rectas infinitas: guías, mediatriz, bisectriz, desplazada, con ángulo
const a = point(0, 0), b = point(160, 40);
const s = line(a, b);
const g = guideX(100);
const h = guideY(80);
const m = bisector(a, b);
const o = offset(s, 30);
const an = angledLine(s, a, 30);
circle(intersectionPoint(g, h), 5, { fill: "red" });
circle(intersectionPoint(m, h), 5, { fill: "blue" });
circle(intersectionPoint(o, g), 5, { fill: "green" });
circle(intersectionPoint(an, g), 5, { fill: "orange" });

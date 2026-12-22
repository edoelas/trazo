// una restricción cambia el radio escrito de un círculo
const c = point(60, 60, { fixed: true });
const k = circle(c, 30, { fill: "#90be6d" });
const a = point(0, 140, { fixed: true }), b = point(200, 140, { fixed: true });
line(a, b);
keepTangent([a, b], k);

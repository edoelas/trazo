// cotas imprimibles: lineales, de referencia y de ángulo
const r = rect([40, 40], 160, 80);
keepDistance(r.points[0], r.points[1], 160, { print: true });
measureDistance(r.points[1], r.points[2], { print: true });
const a = point(260, 160), b = point(340, 160), c = point(320, 100);
line(a, b);
line(a, c);
keepAngle([a, b], [a, c], -36.87, { print: true });

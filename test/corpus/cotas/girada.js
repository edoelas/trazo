// una cota inclinada se lee desde abajo o desde la derecha
const a = point(0, 0), b = point(120, -90), c = point(-60, -100);
line(a, b);
line(a, c);
keepDistance(a, b, 150, { print: true });
measureDistance(a, c, { print: true });

// restringir un punto que calcula la biblioteca (midpoint): el motor mueve
// los puntos de los que sale
const a = point(0, 0), b = point(100, 0);
const m = midpoint(a, b);
keepDistance(m, a, 10);
line(a, b);

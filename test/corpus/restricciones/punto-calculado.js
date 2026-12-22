// restringir un punto calculado: no para el dibujo; la restricción sale en
// rojo con el motivo y el motor no la usa
// espera: incumplida
const a = point(0, 0), b = point(100, 0);
const m = midpoint(a, b);
keepDistance(m, a, 10);
line(a, b);

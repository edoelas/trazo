// restringir un point() escrito con cuentas sobre otro punto: no para el
// dibujo; la restricción sale en rojo con el motivo y el motor no la usa
// espera: incumplida
const a = point(0, 0), b = point(100, 0);
const m = point(a.x + 50, 0);
keepDistance(m, b, 10);
line(a, b);

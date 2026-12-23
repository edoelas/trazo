// un point() con cuentas que solo sale de puntos fijos cuenta como fijo: la
// restricción no se puede cumplir, sale en rojo con el motivo y no para el dibujo
// espera: incumplida
const a = point(0, 0, { fixed: true }), b = point(100, 0, { fixed: true });
const m = point(a.x + 50, 0);
keepDistance(m, b, 10);
line(a, b);

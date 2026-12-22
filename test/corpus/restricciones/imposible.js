// restricciones que no se pueden cumplir: quedan lo más cerca posible
// espera: incumplida
const a = point(0, 0, { fixed: true }), b = point(100, 0, { fixed: true });
line(a, b);
keepDistance(a, b, 50);

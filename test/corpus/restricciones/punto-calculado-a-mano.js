// restringir un point() escrito con cuentas sobre otro punto: las derivadas
// dicen que sale de a, y el motor mueve a (docs/MOTOR.md §10.1)
const a = point(0, 0), b = point(100, 0);
const m = point(a.x + 50, 0);
keepDistance(m, b, 10);
line(a, b);

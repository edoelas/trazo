// un punto que sale solo de números y constantes entra en el motor como
// fijo: la restricción mueve el otro
const alto = 110;
const a = point(0, 0);
const b = point(40, alto + 10);
keepDistance(a, b, 100);
line(a, b);

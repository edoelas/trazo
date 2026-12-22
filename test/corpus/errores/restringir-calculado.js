// restringir un punto calculado
// espera: error /se calcula a partir de otros puntos/
const a = point(0, 0), b = point(100, 0);
const m = midpoint(a, b);
keepDistance(m, a, 10);

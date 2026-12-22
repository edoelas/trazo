// un corte que desaparece (los lados ya no se cortan): la restricción sale
// en rojo y no se usa; el dibujo sigue y no se engancha a otro corte
// espera: incumplida
const c = point(160, 30);
const r1 = rect([0, 0], 100, 60);
const k1 = circle(c, 40, { construction: true });
const x = intersectionPoint(r1.sides[1], k1, 1);
const q = point(150, 120);
keepDistance(x, q, 50);
circle(q, 4);

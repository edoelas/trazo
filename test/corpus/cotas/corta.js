// una cota que no cabe entre sus flechas lleva el número fuera
const p = point(0, 0), q = point(8, 0);
line(p, q);
keepDistance(p, q, 8, { print: true });

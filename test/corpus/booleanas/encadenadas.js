// booleanas encadenadas
const a = circle([50, 50], 40);
const b = circle([100, 50], 40);
const c = rect([40, 40], 70, 70);
subtract(union(a, b), c, { fill: "#b5838d", stroke: "#3d405b", strokeWidth: 2 });

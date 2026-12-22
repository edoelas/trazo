// un resultado de varias piezas
const barra = rect([0, 30], 200, 20);
const u = subtract(barra, rect([60, 0], 20, 80), rect([130, 0], 20, 80), { fill: "#6d6875" });
console.log(u.pieces.length);

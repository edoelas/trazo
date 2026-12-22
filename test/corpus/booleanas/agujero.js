// una pieza con agujero
const placa = rect([0, 0], 120, 80);
const taladro = circle([60, 40], 15);
subtract(placa, taladro, { fill: "#f2cc8f", stroke: "black" });

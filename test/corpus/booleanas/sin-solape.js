// una intersección vacía no dibuja nada
const a = circle([0, 0], 10);
const b = circle([100, 0], 10);
const i = intersection(a, b, { fill: "red" });
circle([50, 0], 5, { fill: "black" });
console.log(i.pieces.length);

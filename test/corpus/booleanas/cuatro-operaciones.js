// las cuatro operaciones booleanas
const par = (x) => [circle([x, 40], 30), circle([x + 30, 40], 30)];
union(...par(40), { fill: "#e63946" });
subtract(...par(160), { fill: "#457b9d" });
intersection(...par(280), { fill: "#2a9d8f" });
exclude(...par(400), { fill: "#f4a261" });

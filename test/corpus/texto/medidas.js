// las medidas que devuelve textBox sirven para colocar lo siguiente
const titulo = textBox([0, 0, 240, null], "Un título que puede ocupar dos líneas", { size: 24, weight: "bold", maxLines: 2, fit: "shrink" });
const b = titulo.bounds;
line([b.x, b.y + b.h + 4], [b.x + b.w, b.y + b.h + 4], { stroke: "#e76f51", strokeWidth: 2 });
textBox([0, b.y + b.h + 12, 240, null], "Y el texto que sigue, justo debajo.", { size: 14, fill: "#555" });

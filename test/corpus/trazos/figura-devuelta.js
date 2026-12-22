// la figura devuelta: points y sides
const t = polygon([[0, 0], [100, 0], [50, 80]], { fill: "#eee", stroke: "black" });
for (const p of t.points) circle(p, 4, { fill: "red" });
const s = t.sides[1];
line(s.a, s.b, { stroke: "blue", strokeWidth: 3 });
console.log(t.points.length, t.sides.length);

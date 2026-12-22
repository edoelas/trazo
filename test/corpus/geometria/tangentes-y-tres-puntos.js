// tangentes desde un punto y circunferencia por tres puntos
const c = circle([100, 100], 40, { fill: "#eee", stroke: "black" });
const p = point(220, 60);
for (const t of tangents(c, p)) line(t.a, t.b, { stroke: "crimson" });
const k = circleThrough([0, 200], [60, 170], [120, 210], { fill: null, stroke: "teal", strokeWidth: 2 });
console.log(Math.round(k.r));

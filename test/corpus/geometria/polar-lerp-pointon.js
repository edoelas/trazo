// polar, lerp y pointOn
const c = [100, 100];
for (let i = 0; i < 8; i++) circle(polar(c, 60, i * 45), 6, { fill: hsl(i * 45, 70, 50) });
const a = [0, 200], b = [200, 200];
for (let t = 0; t <= 1; t += 0.25) circle(lerp(a, b, t), 4);
const k = circle(c, 30, { fill: null, stroke: "black" });
circle(pointOn(k, 90), 5, { fill: "red" });
circle(pointOn(line(a, b), 50), 5, { fill: "blue" });
console.log(distance(a, b), lerp(10, 20, 0.5));

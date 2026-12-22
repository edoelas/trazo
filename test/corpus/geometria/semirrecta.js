// una semirrecta solo corta en su tramo
const r = ray([0, 0], [100, 50]);
const s1 = line([150, -50], [150, 150]);
const s2 = line([-50, -50], [-50, 150]);
const x1 = intersectionPoint(r, s1);
const x2 = intersectionPoint(r, s2);
if (x1) circle(x1, 5, { fill: "green" });
if (!x2) text([-40, 160], "sin corte", { size: 12 });

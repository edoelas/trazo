// un triángulo acotado
const a = point(80, 220, { fixed: true });
const b = point(280, 220);
const c = point(190, 90);
keepHorizontal(a, b);
keepDistance(a, b, 200);
keepDistance(b, c, 170);
keepAngle([a, b], [a, c], -50);
polygon([a, b, c], { fill: "#ffe8d6", stroke: "black" });

// la cota de un ángulo va en el sector que dice el orden de los puntos: aquí, en el hueco (21,8°)
const p1 = point(0, 0, { fixed: true });
begin(p1);
const p2 = point(220, 0);
lineTo(p2);
const p3 = point(220, 60);
lineTo(p3);
const p5 = point(100, 60);
lineTo(p5);
const p4 = point(0, 20);
lineTo(p4);
const f1 = close({ dash: null, fill: "#b0b0b0" });
keepDistance(p1, p2, 220);
keepDistance(p2, p3, 60);
const p8 = point(0, 20);
begin(p8);
const p6 = point(0, 60);
lineTo(p6);
const p7 = point(100, 60);
lineTo(p7);
end({ dash: [3, 2] });
keepDistance(p4, p1, 20, { print: true });
keepDistance(p5, p6, 100, { print: true });
keepVertical(p6, p1);
keepHorizontal(p6, p5);
keepOnLine(p5, [p6, p7]);
keepOnLine(p4, [p8, p6]);
keepHorizontal([p3, p5]);
keepHorizontal([p1, p2]);
keepVertical([p8, p6]);
keepVertical([p2, p3]);
keepCoincident(p7, p5);
measureAngle([p7, p6], [p5, p4], { print: true });

let u1 = f1;
for( let x = 0; x <= 3; x++){
  const k1 = circle([100+ 30 * x, 29], 8);
  u1 = subtract(u1, k1, { fill: "#918888" });
}

keepCoincident(p8, p4);

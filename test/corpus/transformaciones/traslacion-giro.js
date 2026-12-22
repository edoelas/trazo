// translate y rotate
for (let i = 0; i < 12; i++) {
  push();
  translate(100, 100);
  rotate(i * 30);
  rect([40, -5], 50, 10, { fill: hsl(i * 30, 60, 50) });
  pop();
}

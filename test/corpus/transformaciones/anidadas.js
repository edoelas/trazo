// transformaciones anidadas
push();
translate(80, 80);
rotate(45);
rect([-30, -30], 60, 60, { fill: "#2a9d8f" });
push();
translate(30, 0);
scale(0.5);
rotate(-45);
rect([-30, -30], 60, 60, { fill: "#e76f51" });
pop();
pop();

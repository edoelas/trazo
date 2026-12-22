// entradas con transformaciones distintas
const base = rect([0, 0], 100, 100);
push();
translate(50, 50);
rotate(45);
const rombo = rect([-30, -30], 60, 60);
pop();
exclude(base, rombo, { fill: "#219ebc" });

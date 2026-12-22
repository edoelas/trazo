// escala negativa: espejo
const forma = (estilo) => polygon([[0, 0], [60, 10], [20, 50]], estilo);
forma({ fill: "#8ecae6" });
push();
translate(140, 0);
scale(-1, 1);
forma({ fill: "#ffb703" });
pop();

// colores CSS en sus formatos
const cs = ["red", "#0a0", "#0000ff", "rgb(255, 128, 0)", "rgba(0, 0, 0, 0.4)", "hsl(280, 60%, 50%)", "gold", "#12345680"];
cs.forEach((c, i) => circle([20 + i * 45, 20], 18, { fill: c }));

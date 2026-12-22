// iconos dentro del texto
const iconos = {
  moneda: (c, info) => { fill("#e0b000"); circle([c.cx, c.cy], c.h * 0.42); },
  espada: { width: 1.4, draw: (c, info) => { fill(info.color); rect(c, c.w, c.h * 0.2); } },
};
textBox([0, 0, 260, null], "Gana 2 {:moneda:} y roba una carta; con {red|una {:espada:} roja} atacas", { markup: true, icons: iconos, size: 18 });

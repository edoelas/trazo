// rgb y hsl, con y sin opacidad
for (let i = 0; i < 6; i++) {
  rect([i * 40, 0], 36, 36, { fill: rgb(i * 50, 100, 255 - i * 50) });
  rect([i * 40, 40], 36, 36, { fill: hsl(i * 60, 80, 50, 0.7) });
}

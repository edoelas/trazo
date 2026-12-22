// formas en un bucle
for (let i = 0; i < 5; i++) {
  star([40 + i * 70, 40], 3 + i, 30, 12, { fill: hsl(i * 60, 70, 55) });
}

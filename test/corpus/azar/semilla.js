// Math.random() y random() tienen semilla: el mismo dibujo siempre
for (let i = 0; i < 40; i++) {
  circle([random(0, 300), random(0, 200)], random(3, 15), { fill: pick(["#264653", "#2a9d8f", "#e9c46a", "#f4a261", "#e76f51"]) });
}
rect([Math.random() * 100, 210], 50, 10);

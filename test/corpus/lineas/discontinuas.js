// patrones de discontinuas, en veces el grosor
strokeWidth(4);
line([0, 0], [200, 0], { dash: [3, 2] });
line([0, 20], [200, 20], { dash: [0, 2] });
line([0, 40], [200, 40], { dash: [6, 2, 0, 2] });
line([0, 60], [200, 60], { dash: [3, 2, 3] });
line([0, 80], [200, 80], { dash: [0, 2], lineCap: "butt" });

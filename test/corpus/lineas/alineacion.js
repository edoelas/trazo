// la línea por dentro, centrada o por fuera del borde
strokeWidth(10);
stroke("rgba(0, 0, 0, 0.5)");
fill("#e9c46a");
rect([0, 0], 80, 80, { strokeAlign: "inside" });
rect([110, 0], 80, 80, { strokeAlign: "center" });
rect([220, 0], 80, 80, { strokeAlign: "outside" });
line([0, 110], [300, 110], { strokeAlign: "outside" });

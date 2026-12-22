// esquinas de las líneas
strokeWidth(10);
fill(null);
polyline([[0, 60], [40, 0], [80, 60]], { lineJoin: "miter" });
polyline([[100, 60], [140, 0], [180, 60]], { lineJoin: "round" });
polyline([[200, 60], [240, 0], [280, 60]], { lineJoin: "bevel" });

// fit: 'shrink' y 'fit'
rect([0, 0], 200, 40, { fill: "#eee" });
textBox([0, 0, 200, 40], "Este texto se encoge hasta caber en la caja", { fit: "shrink", size: 30, minSize: 6 });
rect([0, 60], 200, 60, { fill: "#eee" });
textBox([0, 60, 200, 60], "Grande", { fit: "fit", weight: "bold" });

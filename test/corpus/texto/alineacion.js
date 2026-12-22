// alineación horizontal y vertical
const t = "Texto alineado en una caja con varias líneas para ver la alineación";
["left", "center", "right", "justify"].forEach((align, i) => {
  rect([i * 160, 0], 150, 120, { fill: "#f1f1f1" });
  textBox([i * 160, 0, 150, 120], t, { align, valign: i % 2 ? "middle" : "bottom", size: 14 });
});

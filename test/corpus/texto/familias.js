// las cuatro familias, en normal, negrita y cursiva
const fams = ["sans", "serif", "condensed", "mono"];
fams.forEach((family, i) => {
  text([0, 20 + i * 60], family, { family, size: 20 });
  text([0, 42 + i * 60], "Negrita", { family, size: 16, weight: "bold" });
  text([100, 42 + i * 60], "Cursiva", { family, size: 16, style: "italic" });
});

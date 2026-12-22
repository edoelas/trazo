// rest: lo que no cabe sigue en otra caja
const largo = "Primera parte del texto, que no cabe entera en la primera caja y sigue en la segunda caja sin perder nada.";
const a = textBox([0, 0, 160, 50], largo, { size: 14, overflow: "clip", warn: false });
textBox([180, 0, 160, 120], a.rest, { size: 14 });

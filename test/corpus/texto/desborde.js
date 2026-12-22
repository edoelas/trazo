// overflow: el aviso de un texto que no cabe, y clip y ellipsis
// espera: aviso /no cabe/
const largo = "Uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince";
textBox([0, 0, 120, 40], largo, { size: 14 });
textBox([150, 0, 120, 40], largo, { size: 14, overflow: "clip", warn: false });
textBox([300, 0, 120, 40], largo, { size: 14, overflow: "ellipsis", warn: false });

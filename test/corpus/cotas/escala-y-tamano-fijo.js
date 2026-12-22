// con size() la cota crece con el documento; dimScale la agranda
size(800, 300);
options({ dimScale: 1.5 });
const a = point(100, 150), b = point(700, 150);
line(a, b, { strokeWidth: 3 });
keepDistance(a, b, 600, { print: true });

// una función propia que recibe el estilo
function flecha(a, b, estilo) {
  begin(a);
  lineTo(b);
  lineTo([b[0] - 10, b[1] - 6]);
  lineTo([b[0] - 10, b[1] + 6]);
  lineTo(b);
  return end(estilo);
}
flecha([0, 0], [100, 0]);
flecha([0, 30], [150, 30], { stroke: "crimson", strokeWidth: 2 });

// una restricción dentro de un bucle se aplica en cada vuelta
const pts = [point(0, 0, { fixed: true }), point(50, 20), point(100, -10), point(150, 30)];
for (let i = 0; i + 1 < pts.length; i++) {
  keepDistance(pts[i], pts[i + 1], 60);
  keepHorizontal(pts[i], pts[i + 1]);
}
polyline(pts, { strokeWidth: 3 });

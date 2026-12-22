// dos puntos en el mismo sitio
const a = point(0, 0, { fixed: true }), b = point(100, 0);
const c = point(110, 10), d = point(150, 80);
line(a, b); line(c, d);
keepCoincident(b, c);
keepDistance(a, b, 100);
keepHorizontal(a, b);

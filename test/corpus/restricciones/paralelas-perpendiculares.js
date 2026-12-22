// paralelas, perpendiculares e iguales
const a = point(0, 0, { fixed: true }), b = point(100, 10);
const c = point(10, 60), d = point(120, 80);
const e = point(150, 0), f = point(160, 90);
line(a, b); line(c, d); line(e, f);
keepHorizontal(a, b);
keepParallel([a, b], [c, d]);
keepPerpendicular([a, b], [e, f]);
keepEqual([a, b], [c, d]);
keepDistance(a, b, 120);

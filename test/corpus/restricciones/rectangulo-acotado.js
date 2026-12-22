// un rectángulo con su ancho y su alto acotados
const p = point(20, 20, { fixed: true });
const r = rect(p, 100, 60, { fill: "#cdb4db" });
keepDistance(r.points[0], r.points[1], 160);
keepDistance(r.points[1], r.points[2], 90);

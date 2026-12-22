// construcciones que se recalculan
const a = point(70, 340), b = point(300, 300), p = point(100, 130);
const base = line(a, b, { construction: true });
const q = intersectionPoint(parallel(base, p), perpendicular(base, b));
polygon([a, b, q, p], { fill: "#f5cac3", stroke: "black" });

// measureDistance y measureAngle solo miden
const a = point(0, 0), b = point(120, 30), c = point(40, 90);
polygon([a, b, c], { fill: "#e9edc9" });
measureDistance(a, b);
measureAngle([a, b], [a, c]);

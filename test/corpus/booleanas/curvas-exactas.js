// las curvas del resultado se conservan
const r = roundRect([0, 0], 160, 100, 30);
const e = ellipse([80, 50], 60, 25);
subtract(r, e, { fill: "#ffafcc" });

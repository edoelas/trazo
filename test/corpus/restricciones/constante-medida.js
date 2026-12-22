// una constante escrita con un número que solo es medida de figuras: la
// restricción la cambia en su declaración y cambian las dos figuras
const p = point(40, 40, { fixed: true });
const lado = 32;
const r = rect(p, lado, 60, { fill: "#f2cc8f" });
rect([160, 40], lado, 20, { fill: "#81b29a" });
keepDistance(p, r.points[1], 100);

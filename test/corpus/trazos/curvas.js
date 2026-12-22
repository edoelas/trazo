// curvas de Bézier
begin([0, 80]);
curveTo([40, 0], [80, 0], [120, 80]);
curveTo([160, 160], [200, 160], [240, 80]);
end({ stroke: "teal", strokeWidth: 4 });
begin([0, 120]);
curveTo([60, 60], [180, 180], [240, 120]);
lineTo([240, 200]);
lineTo([0, 200]);
close({ fill: "#a8dadc" });

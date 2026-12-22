// push() y pop() guardan y recuperan el estilo
fill("red");
push();
fill("blue");
strokeWidth(5);
stroke("black");
circle([30, 30], 20);
pop();
circle([90, 30], 20);

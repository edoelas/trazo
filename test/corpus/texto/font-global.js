// font() fija la tipografía de lo siguiente y se guarda con push()/pop()
push();
font({ family: "mono", size: 14 });
text([0, 20], "const a = 1;");
pop();
text([0, 50], "Otra vez la de siempre");

# Trazo: instrucciones para asistentes de IA

**Sigue siempre [docs/DISENO.md](docs/DISENO.md).** Recoge cómo debe funcionar
Trazo, las decisiones de diseño tomadas (y las descartadas) y cómo se trabaja:
flujo de una tarea, tests, comprobaciones, commits y normas para asistentes de
IA. Léelo al empezar cualquier tarea. Si una petición lo contradice, dilo antes
de implementar nada y propón cómo actualizarlo.

Lo esencial (el detalle está en `docs/DISENO.md`):

- Responde en **español**. La interfaz, los mensajes, los comentarios, la
  documentación y los commits van en español; los nombres de la API, en
  inglés.
- **El código manda**: el visor solo hace ediciones mínimas de texto, sin
  estado oculto.
- Antes de un cambio de diseño o grande, **propón opciones y espera** a que se
  acuerden.
- Todo cambio de comportamiento lleva **tests**. Antes de darlo por terminado:
  `npm test`, `npm run build` y, si toca la interfaz, `npm run e2e` y
  `npm run e2e:mobile` (con `npx vite preview --port 4173 --strictPort`
  sirviendo la versión compilada).
- **Un commit por cambio lógico**, cada uno compila y pasa los tests, mensaje
  en español con el formato de §12.4. **Commit sobre la marcha**: en cuanto
  un cambio está terminado y comprobado. **Push solo cuando se pida**: cada
  push a `main` publica la web.
- Actualiza `README.md` y `docs/DISENO.md` en el mismo cambio cuando cambie lo
  que hace la herramienta o una decisión.
- Para saber cómo se escriben los dibujos (la API, las restricciones, el
  texto), lee la guía que se publica para asistentes de IA: la genera
  `src/llms.js` (en marcha, `/llms-full.txt`). Si cambias la API o una regla
  básica, comprueba que sigue siendo correcta.
- Antes de tocar el motor geométrico (restricciones, resolver, cruces,
  booleanas), lee [docs/MOTOR.md](docs/MOTOR.md); `npm run coste` dice si un
  cambio hace más ejecuciones o pasadas.
- No cierres procesos que no hayas abierto (por ejemplo, el `npm run dev` del
  usuario en el puerto 5173).

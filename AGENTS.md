# AGENTS.md — Olimpiadas del Caos

## 1. Fuente de Verdad del Proyecto
Antes de escribir o modificar código, lee las especificaciones relevantes en estas 4 carpetas (son la fuente de verdad del diseño):
* `01-core-rules/` — Reglas del torneo, puntuación progresiva (`3/1`, `4/2`, `4/2`, `5/3`), doble snake draft, tiradas de orden con desempate recursivo, `lastPositionSeq`, tableros Clásico/Caos y pipeline de turnos.
* `02-athletes-and-powers/` — Catálogo de los 36 atletas (`athletes.json`), hooks extendidos, prioridades (`10/20/30/40/50`) y reglas anti-bucles/eliminación/reacción.
* `03-ui-ux-and-flow/` — Pantallas, flujo multijugador por salas, iconografía de casillas, tema/FX (`ui_theme.json`), protocolo (`events_protocol.ts`), TTS, tirada manual (10s), AFK (45s/60s), abandono limpio y `MATCH_ABORTED`.
* `04-tech-architecture-and-codex/` — Arquitectura técnica (`SPEC.md`) y plan por hitos (`IMPLEMENTATION_PLAN.md`).

**No modifiques los archivos JSON ni los `SPEC.md` de los módulos 01 a 03** salvo que el usuario lo pida explícitamente.

## 2. Reglas de Ejecución por Hitos
* Implementa **únicamente el hito solicitado por el usuario** en el turno actual según `04-tech-architecture-and-codex/IMPLEMENTATION_PLAN.md`. No te adelantes a hitos posteriores.
* Al terminar cada hito, ejecuta siempre las comprobaciones disponibles (`npm run typecheck`, `npm test` y/o `npm run build`) y asegúrate de dejarlo todo en verde antes de responder.

## 3. Invariantes Críticas del Juego (No Romper Nunca)
1. **Sin Bots:** El juego es exclusivamente multijugador humano por salas (2 a 6 jugadores). No añadas bots ni relleno automático con IA.
2. **Servidor Autoritativo y Motor Puro:** `packages/engine` no debe tener timers (`setTimeout`/`setInterval`), ni sockets, ni imports de React. Toda aleatoriedad debe pasar por un `RngProvider` inyectable.
3. **Anti-bucles de Tablero y Poderes:**
   * `maxTileTriggersPerTurn = 1` (una segunda casilla especial alcanzada en el mismo turno no se activa).
   * Los movimientos reactivos (`isReactiveMove = true`) actualizan `lastPositionSeq`, pueden cruzar meta y activan los poderes pasivos de contacto y reacción. No disparan casillas especiales ni abren decisiones anidadas.
   * Cada reacción se ejecuta una vez por turno y por `(sourcePlayerId, effectId, targetPlayerId)`, sin objetivo en las globales. El registro se conserva al pausar y reanudar el turno. Cada cadena admite hasta `maxReactionDepth = 8` niveles.
   * Un turno extra (`isExtraTurn = true`) nunca otorga otro turno extra al mismo jugador.
   * Nunca se puede eliminar a un corredor en la casilla `0` (`START`).
4. **Sesión y AFK:**
   * La tirada de dado es manual (límite 10s). El auto-lanzamiento por timeout **no** reinicia `lastInteractionAt`.
   * Aviso AFK a los 45s, expulsión a los 60s.
   * Abandono voluntario sin penalización, migración automática de host y cancelación inmediata (`MATCH_ABORTED`) si queda menos de 2 jugadores en una partida activa.
5. **UI de Draft y Arte:**
   * Misma cinemática de zoom de carta para todos los jugadores; solo el jugador en turno ve `Confirmar`/`Cancelar` y el banner `"Elige a tu atleta"`.
   * El botón `"Omitir presentación"` en `DRAFT_*_REVEAL` solo es visible y ejecutable por el host (`isHost: true`).
   * Las ilustraciones cargan desde `/assets/athletes/{id}.png` con fallback automático limpio al emoji y color de arquetipo de `ui_theme.json`.

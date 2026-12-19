# Plan de Implementación por Hitos (Guía para Codex)

> **Cómo usar este archivo:** El usuario pedirá a Codex **un solo hito por sesión** (ej. *"Implementa el Hito 1 de `04-tech-architecture-and-codex/IMPLEMENTATION_PLAN.md`"*).  
> **Regla estricta:** No iniciar el siguiente hito sin cumplir al 100% los criterios de aceptación del hito actual (`typecheck` y `test` en verde).

---

## Hito 1: Scaffolding del Monorepo y `packages/shared`
**Objetivo:** Crear la base compilable del proyecto sin lógica de juego todavía.

* **Entregables:**
  * Configurar `package.json` raíz (`npm workspaces`), `tsconfig.base.json`, `.gitignore` y Vitest.
  * Crear `packages/shared` que importe, valide y exporte de forma fuertemente tipada:
    * `01-core-rules/tournament_config.json`, `boards.json` y tipos base.
    * `02-athletes-and-powers/athletes.json` y `power_types.ts`.
    * `03-ui-ux-and-flow/ui_theme.json` y `events_protocol.ts`.
  * Crear esqueletos vacíos pero compilables de `packages/engine`, `apps/server` y `apps/web`.
* **Criterios de aceptación:**
  * `npm run typecheck` pasa sin errores.
  * Un test smoke en `packages/shared` valida que existen exactamente 36 atletas, 2 tableros (31 posiciones `0..30`) y que los 36 IDs tienen entrada en `ui_theme.json`.

---

## Hito 2: Motor Base (`packages/engine` sin poderes)
**Objetivo:** Implementar el núcleo del Módulo 1 de forma 100% pura y determinista.

* **Entregables:**
  * `rng.ts` (inyectable).
  * `diceOrder.ts` (`resolveDiceOrder` con historial `rollRounds[]` y desempates recursivos).
  * `draft.ts` (doble snake draft con pool `N*2`, sin repetidos entre Draft 1 y 2, auto-pick por timeout).
  * `board.ts` (Tablero Clásico y Caos, las 7 casillas especiales, `RESET_START` en 23, `WARP` 12->18, `maxTileTriggersPerTurn = 1`).
  * `tournament.ts` (máquina de estados completa, blind pick de carrera sin repetir atleta, `lastPositionSeq`, orden inverso en Carreras 2-4, puntuación progresiva `3/1`, `4/2`, `4/2`, `5/3`, podio final y desempate).
  * Suites de test: `diceOrder.test.ts`, `draft.test.ts` y `board.test.ts`.
* **Criterios de aceptación:**
  * `npm test` y `npm run typecheck` pasan al 100%.
  * Cero dependencias de red, timers o React dentro de `packages/engine`.

---

## Hito 3: Sistema de Poderes y las 36 Criaturas (`PowerRegistry`)
**Objetivo:** Integrar completamente el Módulo 2 en el pipeline de turnos del motor.

* **Entregables:**
  * Ampliar `turnPipeline.ts` con todos los hooks extendidos (`ON_RACE_START`, `ON_TURN_START`, `PRE_ROLL`, `ROLL`, `POST_ROLL`, `MODIFY_ROLL`, `MOVE`, `ON_PASS_PLAYER`, `ON_SHARE_TILE`, `ON_LAND`, `ON_OTHER_ROLL`, `ON_OTHER_MOVE`, `ON_OTHER_TRIP`, `ON_OTHER_TURN_END`, `ON_RACE_END`).
  * Implementar prioridades (`10/20/30/40/50`), `ignoreModifiers`, `isEliminated`, `attachedToPlayerId`, `isReactiveMove`, `extraTurnQueue` y generación de `AnimationStep[]` + `ActivePowerPrompt`.
  * Implementar los 6 archivos de `packages/engine/src/powers/` cubriendo los **36 `effectId`** de `athletes.json`.
  * Suites de test: `powers.test.ts` (36/36 criaturas) e `interactions.test.ts` (combos y reglas anti-bucles de `04-tech-architecture-and-codex/SPEC.md`).
* **Criterios de aceptación:**
  * Los 36 `effectId` están registrados y verificados por test.
  * `npm test` y `npm run typecheck` pasan al 100%.

---

## Hito 4: Servidor Multijugador por Salas (`apps/server`)
**Objetivo:** Conectar el motor puro a salas en tiempo real sin bots y con control de sesión completo.

* **Entregables:**
  * `roomManager.ts`: creación/unión por código de 4 letras, 2–6 jugadores humanos, actualización de cosméticos (`avatarId`/`colorId`), `sessionToken` para reconexión y migración automática de host (`HOST_CHANGED`).
  * `sessionTimers.ts`: timers autoritativos para tirada manual (10s, auto-roll sin resetear AFK), draft (25s), lineup (20s), poder activo (10s), aviso AFK (45s) y expulsión AFK (60s).
  * Manejo de `LEAVE_MATCH` (abandono limpio sin penalización) y cierre automático `MATCH_ABORTED` si quedan menos de 2 jugadores activos.
  * `socketHandlers.ts`: todos los `ClientCommand` y `ServerEvent` definidos en `03-ui-ux-and-flow/events_protocol.ts`, ocultando elecciones secretas hasta revelación.
  * Tests de integración del servidor (salas, timers simulados con fake timers de Vitest, AFK, host migration y `MATCH_ABORTED`).
* **Criterios de aceptación:**
  * `npm test` (engine + server) y `npm run typecheck` pasan al 100%.

---

## Hito 5: Frontend Core — Lobby, Tiradas de Orden, Reveal TTS y Draft
**Objetivo:** Construir el flujo completo de cliente hasta el arranque de la Carrera 1.

* **Entregables:**
  * Configuración de Tailwind, Framer Motion, Zustand (`gameStore.ts`), cliente Socket.io con reconexión por `sessionToken`, botón global de audio/silencio y menú de **"Abandonar partida"** + modal de aviso AFK (45s).
  * Servicio `tts.ts` (`Web Speech API`, `es-ES`, `1.25x`, desbloqueo de audio en interacción de Lobby, cancelación instantánea en `REVEAL_SKIPPED`).
  * Pantallas implementadas y responsive (PC + móvil):
    1. Menú inicial (Crear Sala / Unirse por código) + `LOBBY` (cosméticos y botón "Iniciar Partida" solo host >= 2 jugadores).
    2. `DRAFT_1_ORDER_ROLL`, `DRAFT_2_ORDER_ROLL` y `RACE_1_ORDER_ROLL` (botón manual de dado con 10s y resaltado de empatados).
    3. `DRAFT_1_REVEAL` y `DRAFT_2_REVEAL` (animación 1 a 1 + TTS + botón "Omitir presentación" solo host).
    4. `DRAFT_1_PICKING` y `DRAFT_2_PICKING` (colores por arquetipo, banners `"Elige a tu atleta"` / `"{playerName} está eligiendo"`, barra 25s, **modal de zoom idéntico para todos** con `Confirmar`/`Cancelar` para el activo y `Cerrar` para el resto).
    5. `RACE_LINEUP_SELECT` (tablero y puntos en juego, cartas usadas marcadas `USADO`, selección secreta y revelación simultánea).
    6. `MATCH_ABORTED` (aviso de cancelación y retorno).
* **Criterios de aceptación:**
  * `npm run typecheck` y `npm run build` pasan sin errores.
  * Se puede abrir 2 pestañas de navegador en local (`npm run dev`), crear sala, jugar los 2 drafts completos con TTS/zoom y llegar a la revelación de Carrera 1.

---

## Hito 6: Estadio en Vivo, `AnimationQueue`, 10 FX, Podio y Build Final
**Objetivo:** Completar las carreras jugables con animaciones secuenciales, resultados y preparación para despliegue.

* **Entregables:**
  * `services/animationQueue.ts`: reproducción secuencial estricta de `AnimationStep[]` (respetando tiempos de `ui_theme.json`), toasts flotantes de `1.8s` y feed colapsable de los últimos 5 eventos.
  * `BoardTrackS`: tablero en serpiente en "S" de 3 filas (`0–10`, `11–20`, `21–30`), iconografía exacta de las 10 casillas de `ui_theme.json` (incluida línea punteada `WARP` `12 -> 18`), orden visual de fichas por `lastPositionSeq` y bandeja de eliminados.
  * `FxLayer`: implementación visual en Framer Motion/CSS de los **10 `animationFxId`** + indicadores de estado (`isTripped`, `attachedToPlayerId`, `isExtraTurn`) y fallback automático de arte (`/assets/athletes/{id}.png` -> emoji + color).
  * `PowerPromptModal`: panel interactivo de 10s para los 11 poderes activos y banner de espera para rivales.
  * Pantallas `RACE_RESULTS` (desglose de puntos + aviso de orden inverso) y `TOURNAMENT_PODIUM` (clasificación final, estadísticas divertidas y revancha).
  * Configurar `apps/server` para servir `apps/web/dist` en `NODE_ENV=production` y documentar comandos de arranque/despliegue en `README.md`.
* **Criterios de aceptación:**
  * `npm test`, `npm run typecheck` y `npm run build` pasan al 100%.
  * Se puede jugar un torneo completo de 4 carreras con 2–6 pestañas en local, incluyendo poderes activos, reacciones, eliminaciones, abandono y podio final.

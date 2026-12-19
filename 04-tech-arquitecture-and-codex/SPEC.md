# Módulo 4: Arquitectura Técnica, Stack, Pruebas y Despliegue

> **Ruta en el repositorio:** `/04-tech-architecture-and-codex/SPEC.md`  
> **Objetivo:** Definir el stack tecnológico, la estructura del monorepo, las reglas del servidor autoritativo, la estrategia de reconexión, la batería de tests obligatorios y el empaquetado para producción.

---

## 1. Stack Tecnológico (100% TypeScript)

| Capa | Tecnología | Responsabilidad |
| :--- | :--- | :--- |
| **Monorepo** | `npm workspaces` + TypeScript (`strict: true`) | Separación estricta entre contratos (`shared`), motor puro (`engine`), servidor (`server`) e interfaz (`web`). |
| **Motor de Reglas** | TypeScript puro + `Vitest` | Lógica determinista de torneo, drafts, tableros y `PowerRegistry` (36 criaturas) sin dependencias de red ni DOM. |
| **Backend / Salas** | Node.js (v20+) + Express + `Socket.io` | Servidor autoritativo en tiempo real, salas privadas de 4 letras en memoria RAM (sin base de datos en v1), timers y control AFK. |
| **Frontend Web** | React 18 + Vite + Tailwind CSS + Framer Motion + Zustand | Interfaz responsive (PC y móvil), 9 pantallas mapeadas a `ExtendedGamePhase`, `AnimationQueue`, 10 `animationFxId` y TTS nativo (`Web Speech API`). |
| **Despliegue** | Servicio único (Render / Railway / Fly.io) | En producción, Express sirve los archivos estáticos compilados de `apps/web/dist` y escucha WebSockets de `Socket.io` en el mismo puerto/origen (sin problemas de CORS). |

---

## 2. Estructura del Repositorio

Las 4 carpetas de especificación permanecen en la raíz como **fuente de verdad inmutable** (no modificar sus reglas sin autorización explícita):

    /
    ├── AGENTS.md                           # Instrucciones globales para Codex
    ├── package.json                        # npm workspaces + scripts (dev, test, typecheck, build)
    ├── tsconfig.base.json                  # Configuración TypeScript estricta compartida
    ├── 01-core-rules/                      # Especificación y JSONs del Módulo 1
    ├── 02-athletes-and-powers/             # Especificación, tipos y 36 atletas del Módulo 2
    ├── 03-ui-ux-and-flow/                  # Especificación UI/UX, tema y protocolo del Módulo 3
    ├── 04-tech-architecture-and-codex/     # Este Módulo 4 (SPEC.md e IMPLEMENTATION_PLAN.md)
    ├── packages/
    │   ├── shared/
    │   │   └── src/
    │   │       ├── config.ts               # Carga tipada de tournament_config.json, boards.json, athletes.json y ui_theme.json
    │   │       └── types.ts                # Re-exportación unificada de tipos de los Módulos 1, 2 y 3
    │   └── engine/
    │       ├── src/
    │       │   ├── rng.ts                  # Interfaz RNG inyectable (random real en prod / secuencia fija en tests)
    │       │   ├── diceOrder.ts            # Algoritmo recursivo de tiradas simultáneas y desempates
    │       │   ├── draft.ts                # Doble Snake Draft (pool = N*2), zoom y auto-pick
    │       │   ├── board.ts                # Tablero Clásico y Caos, casillas especiales y maxTileTriggersPerTurn=1
    │       │   ├── turnPipeline.ts         # Pipeline de hooks (ON_RACE_START -> ... -> ON_RACE_END)
    │       │   ├── powers/                 # PowerRegistry dividido en 6 archivos por arquetipo
    │       │   │   ├── index.ts
    │       │   │   ├── speed.ts            # ath_01 - ath_06
    │       │   │   ├── gamble.ts           # ath_07 - ath_12
    │       │   │   ├── sabotage.ts         # ath_13 - ath_18
    │       │   │   ├── tactical.ts         # ath_19 - ath_24
    │       │   │   ├── reaction.ts         # ath_25 - ath_30
    │       │   │   └── scorer.ts           # ath_31 - ath_36
    │       │   └── tournament.ts           # Máquina de estados completa y cálculo de standings/orden inverso
    │       └── tests/
    │           ├── diceOrder.test.ts
    │           ├── draft.test.ts
    │           ├── board.test.ts
    │           ├── powers.test.ts          # Mínimo 1 test por cada uno de los 36 effectId
    │           └── interactions.test.ts    # Choques complejos y casos límite anti-bucles
    └── apps/
        ├── server/
        │   └── src/
        │       ├── index.ts                # Express + Socket.io + servir frontend en producción
        │       ├── roomManager.ts          # Creación/unión por código de 4 letras, reconexión y host migration
        │       ├── sessionTimers.ts        # Timers sincronizados (10s dado/poder, 25s draft, 20s lineup, 45s/60s AFK)
        │       └── socketHandlers.ts       # Validación estricta de ClientCommand y emisión de ServerEvent
        └── web/
            ├── public/assets/athletes/     # Carpeta preparada para futuras ilustraciones {id}.png
            └── src/
                ├── store/gameStore.ts      # Estado Zustand + conexión Socket.io + sessionToken
                ├── services/tts.ts         # Motor Web Speech API (es-ES, 1.25x, cancelación inmediata)
                ├── services/animationQueue.ts # Cola secuencial estricta para AnimationStep[]
                ├── components/             # AthleteCard, CardZoomModal, BoardTrackS, PowerPromptModal, FxLayer, EventFeed
                └── screens/                # 1 vista por cada ExtendedGamePhase

---

## 3. Reglas de Arquitectura Obligatorias

### 3.1. Servidor 100% Autoritativo
* El cliente **nunca** tira dados, **nunca** calcula posiciones ni aplica poderes, y **nunca** valida si un pick o un abandono es legal.
* El servidor valida identidad (`playerId`), rol (`isHost`), turno activo y expiración de timers antes de ejecutar cualquier `ClientCommand`.
* El servidor envía a cada cliente solo lo que le corresponde en fases secretas (ej. en `RACE_LINEUP_SELECT` no envía las elecciones secretas de los rivales hasta emitir `RACE_LINEUP_REVEALED`).

### 3.2. Motor Puro, Sin Bots y con RNG Inyectable
* **Cero bots:** No implementar IA ni jugadores ficticios. Toda sala requiere entre 2 y 6 jugadores humanos.
* **RNG inyectable:** Todas las llamadas aleatorias en `packages/engine` (`1d6`, moneda 50/50, barajado de pools de draft, auto-pick por timeout) deben pasar por un objeto `RngProvider` inyectado para garantizar reproducibilidad en pruebas.
* **Resultado por eventos:** Cada transición del motor devuelve `{ state, animationSteps, pendingPrompt, serverEvents }`. El motor nunca usa `setTimeout` ni `setInterval`; todos los temporizadores viven exclusivamente en `apps/server/src/sessionTimers.ts`.

### 3.3. Reconexión Tolerante en Móvil
* Al crear o unirse a una sala, el servidor devuelve un `sessionToken` que el cliente guarda en `sessionStorage` / `localStorage` junto con `roomCode`.
* Si un socket se desconecta temporalmente (ej. bloqueo de pantalla en móvil), el jugador queda marcado `connected: false` sin ser expulsado al instante; puede recuperar su asiento automáticamente si reconecta antes de cumplirse su límite AFK de **60 segundos**.

### 3.4. Reglas de Timers y AFK en el Servidor
* **Tirada manual (`10s`):** Si expira en orden o en turno, el servidor ejecuta tirada automática (`autoRolled: true`) **sin actualizar `lastInteractionAt`**.
* **Inactividad (`45s` aviso / `60s` expulsión):** El reloj AFK solo acumula tiempo mientras el jugador tiene acción pendiente o la partida está en juego activo (pausado en `LOBBY`, `DRAFT_*_REVEAL`, `RACE_RESULTS`, `TOURNAMENT_PODIUM`).
* **Salida limpia (`LEAVE_MATCH`):** Retira al jugador inmediatamente sin penalización, migra el host si era líder y evalúa si quedan menos de 2 jugadores activos para emitir `MATCH_ABORTED`.

---

## 4. Matriz de Tests Obligatorios (`Vitest`)

El proyecto no pasa a la capa de red/UI hasta que `npm test` supere el 100% de estos bloques:

1. **Ordenación y Desempates (`diceOrder.test.ts`):**
   * Empate simple (2 jugadores) y empate múltiple recursivo (3 jugadores en 2 sub-rondas).
   * Clasificación de carrera con desempate exacto por `lastPositionSeq` (quien llegó antes a la casilla queda por delante).
   * Generación exacta del orden inverso para Carreras 2, 3 y 4.
2. **Doble Snake Draft y Torneo (`draft.test.ts`):**
   * Pools de tamaño `numJugadores * 2` sin repetición entre Draft 1 y Draft 2.
   * Orden serpiente exacto (`[0..N-1]` y `[N-1..0]`), auto-pick por timeout de 25s y prohibición de repetir atleta entre las 4 carreras.
   * Puntuación progresiva exacta (`3/1`, `4/2`, `4/2`, `5/3`) + desempate final del torneo.
3. **Tableros y Anti-bucles (`board.test.ts`):**
   * Comportamiento exacto de las 7 casillas especiales de `board_chaos` (`BOOST`, `BACK`, `TRIP`, `BONUS_PT`, `SWAP`, `RESET_START` en casilla 23, `WARP` 12->18).
   * Regla `maxTileTriggersPerTurn = 1` (un `BOOST`/`BACK`/`SWAP`/`WARP` hacia otra casilla especial nunca dispara la segunda).
   * Actualización correcta de `lastPositionSeq` tras `SWAP` y cualquier efecto de casilla.
4. **Cobertura Total de 36 Poderes (`powers.test.ts`):**
   * Al menos 1 test unitario dedicado para cada uno de los 36 `effectId` definidos en `02-athletes-and-powers/athletes.json`.
5. **Interacciones Complejas y Casos Límite (`interactions.test.ts`):**
   * Prioridades en `MODIFY_ROLL`: *Slime Pegajoso (-1)* vs *Pato en Patinete (mínimo 3)* vs *Avestruz Metronómica (5 fijas con `ignoreModifiers: true`)*.
   * *Tiburón Devorador*: no elimina en casilla `0`; elimina en casilla `1-29`, suma `+1 pt` por víctima, suelta automáticamente a *Garrapata Chicle* si iba pegada y cierra la carrera si queda menos de 2 corredores activos.
   * *Urraca Roba-Unos* + *Buitre Carroñero*: verificar que `isReactiveMove = true` puede cruzar meta pero no encadena reacciones ni casillas especiales.
   * *Gato Colado*: obtiene turno extra en `extraTurnQueue`, pero sacar otro 2 durante `isExtraTurn` no encadena turnos infinitos para el mismo jugador.
   * *Hormiga Fantasma*: ignora `BACK`, `TRIP`, `RESET_START` y tropiezos de poderes (*Mofeta*, *Erizo*, *Medusa*).
6. **Sesión y AFK (en `apps/server`):**
   * Auto-tirada a 10s no reinicia AFK; aviso a 45s; expulsión a 60s; migración de host; emisión automática de `MATCH_ABORTED` cuando queda 1 solo jugador.

---

## 5. Scripts Globales y Despliegue

El `package.json` raíz debe exponer:
* `npm run dev` — Arranca servidor (`apps/server`) y frontend Vite (`apps/web`) en paralelo con proxy de WebSockets.
* `npm test` — Ejecuta toda la suite de Vitest (`packages/engine` y `apps/server`).
* `npm run typecheck` — Ejecuta `tsc --noEmit` en todos los workspaces.
* `npm run build` — Compila `shared`, `engine`, `web` y `server` listo para `npm start` en producción.

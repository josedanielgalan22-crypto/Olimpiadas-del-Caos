# Módulo 1: Reglas Base, Sistema de Draft, Tableros y Motor de Turnos

> **Ruta en el repositorio:** `/01-core-rules/SPEC.md`  
> **Objetivo:** Especificación completa del núcleo lógico del juego (sin depender aún del catálogo de personajes ni del arte final) para implementar y testear el motor de reglas, los drafts y el ciclo de carreras.

---

## 1. Estructura General del Torneo y Puntuación

* **Jugadores:** Mínimo 2, máximo 6 (humanos o bots). Un jugador actúa como líder de la sala (`isHost: true`).
* **Equipo por jugador:** Cada jugador draftea **4 atletas** antes de empezar a correr y debe usar **1 atleta distinto en cada carrera** (sin repetir).
* **Selección previa a cada carrera (*Blind Pick*):** Antes de iniciar cada carrera, todos los jugadores eligen en secreto qué atleta de los que les quedan disponibles usarán. Al confirmar todos (o expirar el temporizador), se revelan simultáneamente y comienza la carrera.
* **Fin de carrera:** Una carrera termina inmediatamente en cuanto **2 corredores cruzan la meta** (`position >= 30`).
* **Calendario de 4 carreras y puntuación progresiva:**

| N.º Carrera | Tablero asignado | Puntos 1.º puesto | Puntos 2.º puesto | Orden de turnos |
| :--- | :--- | :---: | :---: | :--- |
| **Carrera 1** | Tablero A (`NORMAL`) | **3 pts** | **1 pt** | Tirada simultánea de dados |
| **Carrera 2** | Tablero B (`CHAOS`) | **4 pts** | **2 pts** | Inverso a clasificación de Carrera 1 |
| **Carrera 3** | Tablero A (`NORMAL`) | **4 pts** | **2 pts** | Inverso a clasificación de Carrera 2 |
| **Carrera 4** | Tablero B (`CHAOS`) | **5 pts** | **3 pts** | Inverso a clasificación de Carrera 3 |

* **Puntos adicionales:** Se suman al marcador global los puntos extra conseguidos en casillas (`BONUS_PT`) o por habilidades de atletas.
* **Desempate final del torneo (tras Carrera 4):** 1) Más puntos totales, 2) mayor número de 1.º puestos, 3) mayor número de 2.º puestos, 4) tirada de desempate simultánea a `1d6`.

---

## 2. Mecánica de Ordenación: Tiradas de Dados y Clasificación de Carrera

### 2.1. Algoritmo de Tirada Simultánea + Desempate Recursivo (`resolveDiceOrder`)
Este algoritmo se ejecuta en **3 momentos obligatorios** de la partida:
1. Antes del **Draft 1** (define `draft1Order`).
2. Antes del **Draft 2** (define `draft2Order`).
3. Antes de la **Carrera 1** (define `raceTurnOrder` inicial).

**Funcionamiento:**
1. Todos los jugadores lanzan `1d6` a la vez.
2. Se agrupan los jugadores por su resultado de mayor a menor (`6` a `1`).
3. Si un grupo contiene más de 1 jugador empatado, **solo esos jugadores empatados** vuelven a lanzar `1d6` simultáneamente para resolver su orden interno. Se repite recursivamente hasta eliminar todos los empates.
4. El motor emite un array `rollRounds[]` con el detalle de cada ronda y sub-ronda de desempate para que el cliente anime el proceso paso a paso.

### 2.2. Clasificación de Carrera y Orden Inverso (Carreras 2, 3 y 4)
Para calcular el orden de turnos de las **Carreras 2, 3 y 4**, el motor calcula primero la clasificación completa (`raceStandings`, del 1.º al último) al terminar la carrera anterior usando este criterio estricto:

1. **1.º y 2.º puesto:** Los dos corredores que cruzaron la meta (`finishRank: 1` y `finishRank: 2`).
2. **Resto de posiciones (3.º a N.º):** Ordenados por su casilla actual (`position`) de mayor a menor.
3. **Regla de desempate en la misma casilla:** Si dos o más corredores terminan la carrera en la misma casilla, **queda por delante en la clasificación el corredor que haya llegado antes a esa casilla**.
   * *Implementación obligatoria:* Mantener un contador incremental global por carrera (`moveSequenceCounter`, empezando en `0`). Cada vez que la `position` de un corredor cambia (por dado, poder o efecto de casilla), se incrementa el contador y se asigna `runner.lastPositionSeq = ++moveSequenceCounter`. En la casilla `0` al inicio, los corredores parten con `lastPositionSeq` igual a su índice en el orden de turno inicial. A igual `position`, gana el menor `lastPositionSeq`.
4. **Orden de la siguiente carrera:** Se invierte el array `raceStandings` (`nextRaceTurnOrder = [...raceStandings].reverse()`). Quien quedó último sale primero y quien ganó la carrera anterior sale último.

---

## 3. Sistema de Doble Draft Serpiente, Presentación y UI de Selección

El reclutamiento consta de **2 drafts independientes** previos a la Carrera 1.

### 3.1. Pool y Formato Serpiente (*Snake Draft*)
* **Tamaño del pool por draft:** `numJugadores * 2` atletas aleatorios del catálogo maestro (sin repetirse entre Draft 1 y Draft 2).
* **Orden en cada draft:**
  * **Draft 1:** Usa `draft1Order` (obtenido por dados). Ronda 1: del 1.º al último; Ronda 2: del último al 1.º.
  * **Draft 2:** Se vuelven a tirar dados (`draft2Order`). Ronda 1: del 1.º al último; Ronda 2: del último al 1.º.
* Al terminar ambos drafts, cada jugador posee exactamente **4 atletas**.

### 3.2. Animación de Presentación + Voz (TTS)
Al inicio de cada draft (`DRAFT_1_REVEAL` y `DRAFT_2_REVEAL`):
1. Los atletas del pool aparecen **uno a uno** secuencialmente.
2. Al mostrarse cada atleta, el motor de voz (Web Speech API / TTS nativo o audio) lee en voz alta el **nombre del atleta** y la **descripción corta de su poder** a ritmo ágil (`speechRate: 1.25`).
3. Al acabar la locución (más una pausa de `400 ms`), pasa automáticamente al siguiente atleta.
4. **Omisión exclusiva del líder:** Solo el jugador con `isHost === true` tiene el botón **"Omitir presentación"**. Al pulsarlo, se emite `REVEAL_SKIPPED`, se detiene la locución (`speechSynthesis.cancel()`), se muestran todos los atletas de golpe y pasa al estado de selección (`PICKING`).

### 3.3. Flujo de Selección de Atletas (Interacción, Zoom y Temporizador)
Durante `DRAFT_1_PICKING` y `DRAFT_2_PICKING`:

* **Vista del tablero de draft:** Todos los atletas del pool (`numJugadores * 2`) permanecen visibles en cuadrícula. Los ya elegidos se marcan como bloqueados/asignados con el avatar o color de su dueño.
* **Misma cinemática de zoom para todos los jugadores:**
  * Al hacer clic sobre cualquier atleta disponible, su carta ejecuta una animación de ampliación (modal/overlay centrado en pantalla) mostrando la carta en grande para leer cómodamente su nombre, ilustración y poder completo.
  * Esta cinemática visual es idéntica para todos los jugadores en la sala (todos pueden hacer clic en cartas para inspeccionarlas y leer poderes mientras esperan).
* **Diferencia de textos y controles según el turno:**
  * **Jugador en turno (`playerId === activePickerId`):**
    * Banner superior: **`"Elige a tu atleta"`**.
    * Debajo de la carta ampliada aparecen dos botones: **`Confirmar`** (asigna el atleta y pasa el turno) y **`Cancelar`** (cierra el zoom y vuelve a la cuadrícula).
  * **Resto de jugadores (`playerId !== activePickerId`):**
    * Banner superior: **`"[NombreJugador] está eligiendo"`**.
    * Al ampliar una carta para leerla, solo aparece el botón de cierre (**`Cerrar`** / **`Cancelar`**), sin botón de confirmar.
* **Temporizador de selección (`25 segundos`):**
  * Cada turno de elección tiene un límite estricto de **25 segundos** (`pickTimeoutSeconds: 25`), sincronizado desde el servidor/motor y visible mediante una barra o cuenta atrás.
  * **Regla de tiempo agotado (*timeout*):** Si el contador llega a `0` sin confirmación, el motor selecciona automáticamente un atleta disponible al azar del pool, emite `AUTO_PICK_TIMEOUT` y avanza al siguiente jugador para evitar bloqueos.

---

## 4. Diseño de los Tableros

Ambos tableros tienen **31 posiciones** indexadas de `0` a `30` (`0` = `START`, `1..29` = recorrido, `30` = `FINISH`).

### Tablero A: Circuito Clásico (`board_normal`)
* Todas las casillas de la `1` a la `29` son `NORMAL`.

### Tablero B: Circuito Caos (`board_chaos`)
Mezcla **15 casillas normales** y **14 casillas especiales** entre los índices `1` y `29`:

| Tipo (`type`) | Cantidad | Efecto exacto al caer |
| :--- | :---: | :--- |
| `NORMAL` | 15 | Sin efecto. |
| `BOOST` | 3 | Avanza **+2 casillas** extra inmediatamente. |
| `BACK` | 3 | Retrocede **-2 casillas** (mínimo casilla `0`). |
| `TRIP` | 2 | **Tropiezo:** Marca `isTripped = true`. El corredor pierde su siguiente turno. |
| `BONUS_PT` | 3 | Suma **+1 punto de torneo** al instante al jugador. |
| `SWAP` | 1 | Intercambia su posición con el corredor que vaya inmediatamente por delante (si hay empate en esa posición, elige al que llegó antes a esa casilla). Si ya va primero, no hace nada. |
| `RESET_START` | 1 | **Vuelta al inicio:** Devuelve inmediatamente al corredor a la casilla `0` (`START`). |
| `WARP` | 1 | **Atajo:** Teletransporta directamente de la casilla `12` a la `18`. |

### Reglas anti-bucle del tablero
* **`maxTileTriggersPerTurn = 1`:** El efecto de casilla solo se dispara una vez por turno y corredor. Si un efecto (`BOOST`, `BACK`, `SWAP`, `WARP`, `RESET_START`) te desplaza a otra casilla especial, esta segunda no se activa.
* **Actualización de `lastPositionSeq`:** Cualquier desplazamiento (incluido el provocado por `BOOST`, `BACK`, `SWAP`, `WARP` o `RESET_START`) actualiza `lastPositionSeq` con el nuevo valor de `++moveSequenceCounter`. En un `SWAP`, ambos corredores actualizan su `lastPositionSeq` (primero el desplazado, luego el jugador activo).
* **Doble cruce simultáneo de meta:** Si un poder hace cruzar a dos corredores en el mismo turno, clasifica antes quien tenga mayor posición sin clampar; si siguen empatados, prioriza al jugador del turno activo.

---

## 5. Motor de Turnos (Pipeline de 6 Fases)

Cada turno se ejecuta en **6 fases fijas (hooks)** donde se inyectarán los poderes del Módulo 2:

1. **`ON_TURN_START`**: Si `isTripped === true`, limpia `isTripped = false`, emite `TURN_SKIPPED` y termina el turno. Ejecuta poderes de inicio de turno.
2. **`PRE_ROLL`**: Decisiones o efectos antes de lanzar el dado (ej. apuestas o predicciones).
3. **`ROLL`**: Genera el valor base `baseRoll = randomInt(1, 6)`.
4. **`MODIFY_ROLL`**: Aplica modificadores de poderes activos en orden estricto:
   1. *Overrides* (sustituciones directas del dado).
   2. *Multiplicadores*.
   3. *Sumas y restas*.
   * El resultado mínimo es `0` (`finalMove = Math.max(0, calculatedMove)`).
5. **`MOVE`**: Actualiza `position = position + finalMove` y `lastPositionSeq = ++moveSequenceCounter`. Dispara hooks de paso (`ON_PASS_PLAYER`). Verifica cruce de meta (`position >= 30`).
6. **`ON_LAND`**: Si el corredor aún no ha cruzado la meta:
   * Ejecuta hooks al compartir casilla (`ON_SHARE_TILE`).
   * Si `tileTriggersThisTurn < 1`, aplica el efecto de la casilla, actualiza `lastPositionSeq` si hubo movimiento y marca `tileTriggersThisTurn = 1`.
   * Vuelve a comprobar si cruzó la meta. Si ya hay 2 finalistas, cierra la carrera, calcula `raceStandings` (con desempate por `lastPositionSeq`), asigna puntos y prepara el orden inverso para la siguiente carrera.

---

## 6. Archivos Asociados del Módulo

Los contratos de datos y configuraciones de este módulo residen en la misma carpeta:
* `tournament_config.json` — Parámetros del torneo, puntuación progresiva, reglas de draft y temporizador.
* `boards.json` — Definición de casillas del Circuito Clásico y del Circuito Caos.
* `types.ts` — Máquina de estados (`GamePhase`) e interfaces principales (`RunnerState`).

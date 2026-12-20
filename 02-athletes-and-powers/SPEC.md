# Módulo 2: Temática, Sistema de Poderes y Catálogo de 36 Criaturas

> **Ruta en el repositorio:** `/02-athletes-and-powers/SPEC.md`  
> **Temática:** Olimpiadas de Criaturas Absurdas  
> **Objetivo:** Definir la arquitectura extensible del motor de poderes (`PowerRegistry`), los hooks adicionales sobre el Módulo 1, las reglas anti-bucles/conflictos y el catálogo completo de 36 atletas equilibrados en 6 arquetipos.

---

## 1. Integración con el Motor del Módulo 1 (Hooks Extendidos)

Este módulo amplía el pipeline de 6 fases del Módulo 1 (`ON_TURN_START`, `PRE_ROLL`, `ROLL`, `MODIFY_ROLL`, `MOVE`, `ON_LAND`) añadiendo hooks específicos para reacciones globales, decisiones tras ver el dado y eventos de carrera:

| Hook | Cuándo se dispara | Uso principal |
| :--- | :--- | :--- |
| `ON_RACE_START` | Una vez al inicio de cada carrera, tras revelar los atletas elegidos y antes del turno 1. | Apuestas de carrera (ej. Pulpo Oráculo). |
| `ON_TURN_START` | Inicio del turno del corredor activo (antes de comprobar/ejecutar tirada). | Comprobar tropiezo, soltarse de un rival, bonos por ir último o dormirse si vas 1.º. |
| `PRE_ROLL` | Antes de lanzar el dado base. | Predicciones, elegir movimiento fijo, moneda, copiar, atraer o cambiar posición. |
| `ROLL` | Al generar el dado base (`1d6`). | Doble dado, repetición por sacar 6, premios o efectos ligados al resultado base. |
| `POST_ROLL` | Justo después de ver `baseRoll` y antes de `MODIFY_ROLL`. | Decisiones reactivas al número obtenido (ej. Canguro Kamikaze). |
| `MODIFY_ROLL` | Cálculo aritmético del desplazamiento final. | Overrides -> Multiplicadores -> Sumas/Restas -> Mínimos garantizados. |
| `MOVE` | Durante el desplazamiento casilla a casilla. | Hitos de casilla (`10`, `20`) y detección de adelantamientos. |
| `ON_PASS_PLAYER` | Cuando el corredor que se desplaza adelanta a un rival, también en un movimiento reactivo. | Zancadilla (Erizo) y empujón (Cangrejo). |
| `ON_SHARE_TILE` | Cuando un corredor termina su movimiento compartiendo casilla (> 0) con otro. | Mofeta Tóxica, Garrapata Chicle y Tiburón Devorador si el rival llega por reacción. |
| `ON_LAND` | Al aterrizar al final de `MOVE` (antes de activar la casilla del tablero). | Toro Embiste, Tiburón Devorador, inmunidad de Hormiga Fantasma. |
| `ON_OTHER_ROLL` | Listener pasivo tras el `ROLL` de cualquier otro jugador. | Gato Colado, Urraca Roba-Unos, Loro Envidioso, Perro Eco. |
| `ON_OTHER_MOVE` | Listener pasivo tras moverse otro jugador. | Movimiento sincronizado de Garrapata Chicle. |
| `ON_OTHER_TRIP` | Listener pasivo cuando otro jugador recibe `isTripped = true`. | Hiena Risueña y, en un desplazamiento reactivo, Buitre Carroñero. |
| `ON_OTHER_TURN_END` | Listener pasivo al cerrar el turno de otro jugador. | Buitre Carroñero. |
| `ON_RACE_END` | Al finalizar la carrera (2 finalistas o menos de 2 activos), antes de cerrar el marcador. | Pulpo Oráculo, Pingüino Bronce. |

---

## 2. Orden de Resolución y Reglas Anti-Conflictos

Para garantizar un comportamiento 100% determinista sin bucles infinitos:

### 2.1. Prioridad dentro de `MODIFY_ROLL`
Todos los modificadores activos se ordenan estrictamente por su campo numérico `priority` (de menor a mayor) y se agrupan por tipo:
1. **Priority 10 — `OVERRIDE`**: Sustituye el valor del dado o fija el movimiento (Caracol con Nitro, Avestruz Metronómica, Mimo Espejo, Urraca Roba-Unos).
   * *Regla especial `ignoreModifiers: true`*: Si un poder fija un movimiento inmune a modificadores (ej. Avestruz eligiendo `5`), se omiten los pasos 2 y 3.
2. **Priority 20 — `MULTIPLIER`**: Multiplica el valor actual (Duende Ludópata, Canguro Kamikaze, Rana Doble o Nada).
3. **Priority 30 — `ADD_SUB`**: Sumas y restas propias o auras rivales (Guepardo Perezoso `+2`, Slime Pegajoso `-1`, Koala Rebufo `+2`, Fénix Cenicienta `+3`).
4. **Priority 40 — `CLAMP_MIN`**: Garantías de suelo mínimo (Pato en Patinete mínimo `3`; suelo global mínimo `0`).

### 2.2. Regla de Eliminación (`isEliminated`)
* **Zona segura:** Nunca se puede eliminar a un corredor en la casilla `0` (`START`). Solo en casillas `1` a `29`.
* **Efectos de estar eliminado:**
  * El corredor queda fuera de la rotación de turnos el resto de esa carrera.
  * Sus auras pasivas (ej. Slime Pegajoso) y sus listeners reactivos dejan de dispararse.
  * No cuenta para determinar quién va último (Tortuga Mártir) ni primero.
  * Si la Garrapata Chicle estaba pegada a un corredor eliminado, se suelta automáticamente en esa misma casilla (no muere salvo que el Tiburón también caiga sobre ella).
* **Clasificación de eliminados:** Quedan por detrás de todos los corredores activos. Si hubo varios eliminados, clasifica por delante el que haya sido eliminado más tarde (`eliminatedOrder` más alto).
* **Fin de carrera por supervivencia:** Si tras una eliminación queda **1 o 0 corredores activos** y todavía no hay 2 finalistas, la carrera finaliza inmediatamente; el único superviviente ocupa la siguiente plaza de podio disponible (`1.º` si nadie había llegado, o `2.º` si ya había un finalista).

### 2.3. Regla de Movimientos Reactivos (`isReactiveMove`)
* Los avances gratuitos por reacción y los desplazamientos provocados por poderes de arrastre, empuje o intercambio se resuelven con `isReactiveMove = true`. El corredor desplazado es el actor de los contactos. La tirada, la distancia y el titular del turno principal se conservan. Un intercambio es instantáneo y solo evalúa los contactos en destino.
* Cada desplazamiento actualiza `position` y `lastPositionSeq = ++moveSequenceCounter` y puede cruzar la meta. Solo el movimiento normal del turno puede activar una casilla especial, con `maxTileTriggersPerTurn = 1`.
* Se evalúan los adelantamientos, la llegada y los oyentes pasivos (`ON_PASS_PLAYER`, `ON_SHARE_TILE`, `MOVE`, `ON_OTHER_MOVE`, `ON_OTHER_TRIP` y los poderes de contacto de `ON_LAND`). Los efectos se resuelven en orden y generan sus propios pasos en `AnimationStep[]`. La cadena no abre nuevos `ActivePowerPrompt` ni consume la respuesta de otra decisión.
* Alcanzar la casilla del Erizo no es adelantarlo. Si el desplazamiento reactivo parte de la misma casilla (> 0), adelanta al Erizo cuando este llegó antes según `lastPositionSeq`. El Erizo detiene al rival una casilla por delante y lo hace tropezar. La Hormiga es inmune incluso antes de su primer turno.
* La Hiena avanza dos casillas por cada rival que tropieza. El Buitre también avanza dos si otro corredor tropieza durante un desplazamiento reactivo. Este avance y su reacción al turno corto comparten un único disparo global por turno.
* Si un corredor llega por reacción a la casilla del Tiburón (1–29), el Tiburón lo elimina y suma el punto correspondiente. Este contacto solo afecta al recién llegado. La salida sigue siendo segura.
* El motor registra cada disparo **antes** de resolver sus consecuencias. La clave es `(sourcePlayerId, effectId, targetPlayerId)` para contactos dirigidos y `(sourcePlayerId, effectId)` para reacciones globales. El registro sobrevive a las pausas por decisión y se vacía al iniciar el siguiente turno, también si es extra.
* Cada rama admite hasta `maxReactionDepth = 8` disparos anidados. El octavo resuelve su movimiento y se omiten los disparos del noveno nivel. Al volver de esa rama continúan los demás efectos válidos, salvo que haya terminado la carrera.

### 2.4. Regla de Turnos Extra (`extraTurnQueue`)
* Cuando un poder otorga un turno extra inmediato (ej. Gato Colado al sacar otro un `2`), el `playerId` se inserta en `extraTurnQueue`.
* Si varios jugadores consiguen turno extra en el mismo turno, se resuelven por orden de turno actual.
* Un turno ejecutado desde `extraTurnQueue` lleva la bandera `isExtraTurn = true` y **no puede generar un nuevo turno extra para el mismo jugador** durante su resolución.

### 2.5. Regla de Interacción y Temporizador (`requiresInput`)
* Cualquier poder que requiera decisión del usuario (`ON_RACE_START`, `PRE_ROLL`, `POST_ROLL`, `ON_SHARE_TILE`, `ON_TURN_START`) abre un prompt UI sincronizado con un límite de **10 segundos** (`timeoutSeconds: 10`).
* Si el jugador no responde a tiempo (o es un bot), el motor aplica automáticamente `defaultAction` (normalmente tirar el dado normal, rechazar la apuesta o elegir un rival válido al azar).

### 2.6. Regla de Voz (TTS) vs Carta Ampliada
* `ttsSummary`: Frase breve (máximo 12 palabras) optimizada para la locución automática del draft (`speechRate: 1.25`).
* `fullDescription`: Regla completa con todos los casos límite mostrada cuando el jugador hace clic/zoom sobre la carta.

---

## 3. Distribución de los 36 Atletas (6 Arquetipos x 6)

1. **`SPEED` (`ath_01` – `ath_06`):** Guepardo Perezoso, Avestruz Metronómica, Canguro Kamikaze, Caracol con Nitro, Liebre Hiperactiva, Pato en Patinete.
2. **`GAMBLE` (`ath_07` – `ath_12`):** Duende Ludópata, Pulpo Oráculo, Rana Doble o Nada, Mapache Tramposo, Morsa Moneda, Búho Crupier.
3. **`SABOTAGE` (`ath_13` – `ath_18`):** Slime Pegajoso, Erizo Zancadilla, Mofeta Tóxica, Toro Embiste, Cangrejo Pinzas, Medusa Somnífera.
4. **`TACTICAL` (`ath_19` – `ath_24`):** Garrapata Chicle, Sapo Lengualarga, Mimo Espejo, Cuervo Cambiazo, Koala Rebufo, Hormiga Fantasma.
5. **`REACTION` (`ath_25` – `ath_30`):** Gato Colado, Urraca Roba-Unos, Buitre Carroñero, Loro Envidioso, Hiena Risueña, Perro Eco.
6. **`SCORER` (`ath_31` – `ath_36`):** Tiburón Devorador, Tortuga Mártir, Pavo Real Presumido, Fénix Cenicienta, Hámster Coleccionista, Pingüino Bronce.

---

## 4. Archivos Asociados del Módulo
* `power_types.ts` — Contratos TypeScript para el registro modular de poderes (`PowerRegistry`), inputs y extensión de `RunnerState`.
* `athletes.json` — Base de datos completa con los 36 atletas, textos TTS, descripciones, hooks, prioridades y parámetros.

# Módulo 3: Flujo de Pantallas, UI/UX, Animaciones, Sesión y Audio

> **Ruta en el repositorio:** `/03-ui-ux-and-flow/SPEC.md`  
> **Modo de juego:** Multijugador web en tiempo real por salas privadas (2 a 6 jugadores humanos, sin bots).  
> **Objetivo:** Definir la experiencia de usuario completa, el mapa de pantallas 1:1 con `GamePhase`, la gestión de sesión (tirada manual, AFK, abandono limpio y cierre automático), la iconografía del tablero, las animaciones de poderes activos/pasivos y el sistema de audio/TTS.

---

## 1. Modo de Juego y Gestión de Salas

* **Multijugador por salas (sin bots):** No existe lógica de IA ni relleno automático con bots.
* **Creación y unión:** Un jugador crea una sala y recibe un código de **4 letras mayúsculas** (ej. `SAPO`) para compartir. El creador comienza como líder (`isHost: true`).
* **Rango de jugadores:** Mínimo **2** y máximo **6** jugadores humanos.
* **Inicio libre:** En cuanto haya al menos 2 jugadores en la sala, el líder puede pulsar **"Iniciar Partida"** en cualquier momento.
* **Cosméticos desacoplados:** Cada jugador selecciona en el Lobby un `avatarId` y un `colorId` desde el catálogo base (`ui_theme.json`). La estructura guarda `unlocked: boolean` y `unlockSource` para permitir añadir en el futuro una tienda o desbloqueo por niveles sin refactorizar el modelo de jugador.

---

## 2. Reglas de Sesión, Tirada Manual, Inactividad (AFK) y Abandono

### 2.1. Tirada Manual de Dado (Límite 10 segundos)
* Tanto en las tiradas de orden (`DRAFT_1_ORDER_ROLL`, `DRAFT_2_ORDER_ROLL`, `RACE_1_ORDER_ROLL`) como en los turnos de carrera (`RACE_ACTIVE`), **el jugador debe pulsar manualmente el botón del dado** para lanzar.
* **Temporizador de tirada (`10 segundos`):** Cada vez que un jugador tiene que tirar, corre una barra visible de 10 segundos.
* **Auto-tirada por timeout:** Si los 10 segundos expiran sin pulsar, el servidor lanza el dado automáticamente (`autoRolled: true`) para no frenar la partida. Esta tirada automática **no** reinicia el contador de inactividad del jugador.

### 2.2. Control de Inactividad (Expulsión a los 60 segundos)
* El servidor almacena `lastInteractionAt` para cada jugador, actualizándolo únicamente ante acciones manuales reales (`ROLL_DICE`, `CONFIRM_DRAFT_PICK`, `SELECT_RACE_ATHLETE`, `SUBMIT_POWER_DECISION`, `PING_ALIVE`).
* El reloj de AFK solo corre mientras el jugador tiene acciones pendientes o durante la partida activa (nunca durante cinemáticas pasivas como `DRAFT_REVEAL`).
* **Aviso previo (45 segundos):** Si un jugador acumula 45 segundos sin interacción real, aparece un banner/modal local con botón *"Sigo aquí"* (`PING_ALIVE`): *"¿Sigues ahí? Serás expulsado en 15s"*.
* **Expulsión (60 segundos):** Al llegar a 60 segundos sin interacción, el servidor emite `PLAYER_KICKED_AFK`, desconecta al jugador de la partida y retira a su corredor de la pista/torneo.

### 2.3. Abandonar Partida (Sin Penalización)
* Siempre visible en la esquina superior (dentro de un menú discreto de ajustes/salida): botón **"Abandonar partida"**.
* Al pulsarlo, muestra un diálogo rápido de confirmación: *"¿Seguro que quieres abandonar? No recibirás ninguna penalización"*.
* Al confirmar, emite `LEAVE_MATCH` -> el servidor responde con `PLAYER_LEFT`, retira al jugador limpiamente del orden de turnos/carrera y permite que el resto continúe sin bloqueos.

### 2.4. Migración de Líder y Cierre Automático (`MATCH_ABORTED`)
* **Migración de Host:** Si el jugador que abandona o es expulsado por AFK era el host (`isHost: true`), el servidor transfiere automáticamente el rol al siguiente jugador conectado más antiguo (`HOST_CHANGED`).
* **Cierre automático con 1 solo jugador:** Si en cualquier fase de partida activa (`!== "LOBBY"`) el número de jugadores activos cae por debajo de **2** (queda solo 1 jugador), el servidor cancela la partida inmediatamente sin finalizarla ni contar victoria:
  * Transiciona al estado `MATCH_ABORTED`.
  * Emite el evento `MATCH_ABORTED` con motivo `"NOT_ENOUGH_PLAYERS"`.
  * Muestra al jugador restante el aviso *"Partida cancelada: se necesitan al menos 2 jugadores para continuar"* con opción de volver al menú principal o regresar al Lobby.

---

## 3. Mapa de Pantallas (1:1 con `GamePhase`)

| Fase (`GamePhase`) | Pantalla | Componentes y flujo principal |
| :--- | :--- | :--- |
| `LOBBY` | **Sala de Espera** | Código de sala copiable, lista de 2–6 jugadores, selector de avatar y color, control de volumen/TTS y botón **"Iniciar Partida"** (solo host, habilitado con >= 2 jugadores). |
| `DRAFT_1_ORDER_ROLL` / `DRAFT_2_ORDER_ROLL` / `RACE_1_ORDER_ROLL` | **Tirada de Orden** | Fila con todos los jugadores y su botón de dado interactivo (límite 10s). Tras resolverse la ronda, los jugadores ya ordenados se atenúan y solo los empatados vuelven a ver el botón de dado activo hasta eliminar empates. |
| `DRAFT_1_REVEAL` / `DRAFT_2_REVEAL` | **Presentación TTS** | Escenario central que revela 1 atleta a la vez (`1 / N*2`) mientras el TTS lee `name` + `ttsSummary`. Botón **"Omitir presentación"** visible solo para el host. |
| `DRAFT_1_PICKING` / `DRAFT_2_PICKING` | **Mesa de Draft** | Banner superior (`"Elige a tu atleta"` o `"{playerName} está eligiendo"`), temporizador de **25s**, cuadrícula con los `N*2` atletas y barra inferior con los 4 huecos de tu equipo. |
| `RACE_LINEUP_SELECT` | **Selección Secreta** | Encabezado con el tablero asignado (`Clásico` o `Caos`) y puntos en juego (ej. `4 pts / 2 pts`). Muestra tus 4 atletas (los ya usados en carreras previas aparecen deshabilitados con sello `USADO`). Cuenta atrás de 20s; al confirmar todos, revelación simultánea. |
| `RACE_ACTIVE` | **Estadio / Pista** | Tablero de 31 casillas (`0–30`), barra superior de turnos y marcador, feed de los últimos 5 eventos, botón de tirar dado (10s), paneles de poderes activos y animaciones en pista. |
| `RACE_RESULTS` | **Meta de Carrera** | Podio de la carrera, desglose animado de puntos (puesto + casillas `BONUS_PT` + poderes de puntuación) y vista previa del **orden inverso** para la siguiente carrera. |
| `TOURNAMENT_PODIUM` | **Podio Final** | Clasificación definitiva tras la Carrera 4, medallas (oro/plata/bronce), estadísticas divertidas de la partida (*Más tropiezos*, *Más puntos bonus*, *Más eliminaciones*) y botón de **Volver a la Sala / Revancha**. |
| `MATCH_ABORTED` | **Partida Cancelada** | Pantalla informativa si queda 1 solo jugador en sala, con retorno rápido al menú o al Lobby. |

---

## 4. Diseño Detallado de las Pantallas Críticas

### 4A. Mesa de Draft (`DRAFT_*_PICKING`)
* **Codificación visual por Arquetipo:** Borde de carta, fondo degradado sutil e insignia de color según `ui_theme.json` (`SPEED` azul eléctrico, `GAMBLE` morado neón, `SABOTAGE` rojo carmesí, `TACTICAL` verde esmeralda, `REACTION` naranja ámbar, `SCORER` dorado).
* **Cinemática de Zoom (idéntica para toda la sala):**
  * Hacer clic en cualquier carta disponible abre un modal centrado con animación de ampliación (`220 ms`) mostrando ilustración, nombre, badge de arquetipo y `fullDescription` completa.
  * **Si es tu turno (`activePickerId === self`):** Debajo de la carta aparecen **`Confirmar`** (verde primario) y **`Cancelar`** (secundario).
  * **Si estás esperando (`activePickerId !== self`):** Solo aparece **`Cerrar`**. Si el jugador en turno escoge esa misma carta mientras la estás leyendo, se muestra un aviso breve (*"Elegido por [Nombre]"*) y el modal se cierra automáticamente.

---

### 4B. Pantalla de Carrera (`RACE_ACTIVE`): Tablero, Iconografía y Poderes

#### Trazado del Tablero (`0` a `30`)
* Diseño en **serpiente en "S" de 3 filas**:
  * **Fila 1:** Casillas `0` a `10` (de izquierda a derecha).
  * **Fila 2:** Casillas `11` a `20` (de derecha a izquierda, con conector curvo entre `10` y `11`).
  * **Fila 3:** Casillas `21` a `30` (de izquierda a derecha, con conector curvo entre `20` y `21`).
* **Responsive:** En PC ocupa la zona central en formato horizontal panorámico; en móvil se adapta con scroll/zoom suave o vista compacta de 3 filas manteniendo los números e iconos siempre legibles.

#### Iconografía Completa de las Casillas (`board_normal` y `board_chaos`)
Cada casilla muestra su número de índice en la esquina superior izquierda, su color de fondo/borde, un icono central de alta legibilidad y una etiqueta corta de efecto (con tooltip o pulsación larga para ver la explicación completa):

| Tipo (`type`) | Color Base | Icono Visual | Etiqueta Corta | Detalle Visual y Animación al Caer |
| :--- | :--- | :---: | :---: | :--- |
| `START` (`0`) | Gris Pizarra (`#334155`) | Bandera de salida / Línea blanca | `SALIDA` | Casilla ligeramente más ancha para alojar hasta 6 fichas juntas al arrancar. Zona segura (inmune a eliminaciones). |
| `NORMAL` | Neutro Crema/Gris (`#E2E8F0`) | Ninguno (solo número) | — | Superficie limpia de pista para dar contraste visual a las casillas especiales y a las fichas. |
| `FINISH` (`30`) | Ajedrezado Blanco/Negro + Dorado | Bandera a cuadros (`🏁`) | `META` | Borde brillante dorado; al cruzarla dispara confeti y marca `1.º` o `2.º` en el marcador. |
| `BOOST` | Verde Neón (`#22C55E`) | Doble flecha / Rayo (`⚡`) | `+2` | Fondo con flechas diagonales animadas; al caer, destello verde y salto rápido de +2 casillas. |
| `BACK` | Rojo Coral (`#EF4444`) | Flecha retroceso (`↩️`) | `-2` | Franjas de advertencia sutiles; al caer, sacudida roja y deslizamiento de -2 casillas. |
| `TRIP` | Amarillo Ámbar (`#F59E0B`) | Cáscara / Piedra (`🍌` / `💫`) | `TROPIEZO` | Borde discontinuo amarillo; al caer, sonido cómico y estrellas girando sobre la ficha (`isTripped`). |
| `BONUS_PT` | Dorado (`#EAB308`) | Estrella / Moneda (`⭐`) | `+1 PT` | Brillo metálico suave; al caer, una moneda/estrella sale volando desde la casilla hasta el marcador del jugador. |
| `SWAP` | Cian Eléctrico (`#06B6D4`) | Flechas cruzadas (`⇄`) | `SWAP` | Icono giratorio sutil; al caer, ambos corredores describen un arco luminoso cian intercambiando posición. |
| `RESET_START` | Carmesí Oscuro / Negro (`#991B1B`) | Bomba / Espiral a cero (`💣` / `↺0`) | `INICIO` | Aspecto de "casilla trampa" muy reconocible (borde rojo intenso + icono de peligro en casilla 23); al caer, explosión cómica y teletransporte a la casilla `0`. |
| `WARP` | Morado Portal (`#9333EA`) | Vórtice / Portal (`🌀`) | `→ 18` | Casilla `12` con vórtice morado conectado mediante una **línea curva punteada luminosa** hasta la casilla `18` (que muestra un halo de salida sutil) para que todos vean el atajo antes de caer. |

#### Desempate Visual y Estados sobre la Ficha del Corredor
* **Orden en la misma casilla (`lastPositionSeq`):** Cuando 2 o más corredores comparten casilla, se apilan en micro-slots ordenados hacia el sentido de avance de esa fila; la ficha con **menor `lastPositionSeq`** se sitúa más adelantada para reflejar visualmente quién va delante en la clasificación.
* **Indicadores de estado sobre la ficha:**
  * `isTripped`: Halo amarillo + estrellas girando sobre el avatar.
  * `attachedToPlayerId` (Garrapata Chicle): Mini-ficha de la Garrapata enganchada al borde del avatar huésped.
  * `isEliminated` (Tiburón Devorador): Animación de mordisco y traslado de la ficha en escala de grises a la bandeja lateral de *"Eliminados"*.
  * `isExtraTurn` (Gato Colado): Destello naranja + banner relámpago *"¡Turno Extra!"*.

#### Interfaz y Animaciones de Poderes: Activos vs. Pasivos
* **Poderes Activos (`requiresInput !== null` — 11 criaturas):**
  * Cuando el motor alcanza el hook interactivo (`ON_RACE_START`, `PRE_ROLL`, `POST_ROLL`, `ON_SHARE_TILE` o soltarse en `ON_TURN_START`), la UI muestra al jugador dueño un **panel modal limpio sobre la zona inferior del tablero** con el nombre de su criatura, la pregunta (`promptText`), los botones exactos de decisión (`1–6`, opciones o lista de rivales vivos) y una barra de **10 segundos**.
  * El resto de jugadores ven un banner compacto no intrusivo: *"[Nombre] está decidiendo con [Criatura]..."*.
  * Al enviar la decisión (o agotarse los 10s), el panel se cierra y se reproduce la animación correspondiente en la cola.
* **Poderes Pasivos y Reactivos (`requiresInput === null` — 25 criaturas):**
  * Nunca muestran menús ni piden clic.
  * Se comunican exclusivamente mediante **animación dedicada (`animationFxId`) + toast flotante de `1.8s`** anclado sobre la criatura que disparó el efecto (ej. *"Urraca Roba-Unos: ¡Robo de 1! +1"*) + registro automático en el **feed colapsable de los últimos 5 eventos**.

#### Catálogo de 10 Efectos Visuales Reutilizables (`animationFxId`)
1. `FX_SPEED_BURST`: Estela de velocidad + flash azul/blanco al ganar avance extra.
2. `FX_GAMBLE_SPARK`: Destello dorado de ruleta al acertar apuesta o nube gris al fallar.
3. `FX_AURA_DEBUFF`: Onda violeta/verde que recorre a los rivales mostrando `-1`.
4. `FX_TRIP_STARS`: Impacto seco + estrellas amarillas orbitando la ficha tropezada.
5. `FX_PUSH_BACK`: Sacudida lateral + nube de polvo al retroceder por choque o pinza.
6. `FX_TETHER_PULL`: Línea elástica / lengua animada uniendo al dueño con el objetivo.
7. `FX_SWAP_TELEPORT`: Dos arcos luminosos cruzados intercambiando coordenadas (o portal `WARP`).
8. `FX_SHIELD_BLOCK`: Escudo translúcido verde/blanco que rebota una casilla negativa o tropiezo.
9. `FX_REACTION_PING`: Destello/exclamación naranja enlazando al jugador origen con el oportunista.
10. `FX_CHOMP_AND_SCORE`: Animación de mordisco (eliminación) y estrellas `+1 pt` volando al marcador global.

---

## 5. Arte Desacoplado, Cola de Animaciones y Audio / TTS

* **Arte progresivo con fallback automático:** Todas las cartas y fichas intentan cargar `/assets/athletes/{id}.png`. Si el archivo no existe todavía, renderizan un diseño fallback limpio usando el color del arquetipo + el emoji asignado en `ui_theme.json` + nombre de la criatura.
* **Cola secuencial (`AnimationQueue`):** El servidor envía eventos atómicos con `stepId` secuencial. El cliente **nunca** superpone dos movimientos ni dos reacciones: cada paso espera a que termine el anterior (`300–650 ms`) para que los combos en cadena sean 100% claros.
* **Audio y TTS (`Web Speech API`):**
  * Idioma `es-ES`, velocidad `1.25x`.
  * El primer clic del usuario en el Lobby (*"Entrar"* / *"Iniciar Partida"*) desbloquea automáticamente `AudioContext` y `speechSynthesis`.
  * Botón global de volumen/silencio siempre accesible en la barra superior.

---

## 6. Archivos Asociados del Módulo
* `ui_theme.json` — Colores de arquetipos, iconografía completa de las 10 casillas, catálogo de cosméticos del Lobby, mapeo visual/FX de las 36 criaturas y tiempos de animación.
* `events_protocol.ts` — Contratos TypeScript de comandos cliente->servidor (`ClientCommand`), eventos servidor->cliente (`ServerEvent`), cola de animaciones y estado de sala.

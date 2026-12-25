# Servidor de salas

Desde la raíz, ejecuta `npm run build` y luego `npm start --workspace apps/server`.
Escucha en `0.0.0.0` y usa el puerto `PORT` o, por defecto, el 3000.
`GET /health` comprueba que Express responde. Las salas y sesiones se pierden al reiniciar el proceso.

En desarrollo, `npm run dev` levanta ambos servicios. Desde el móvil, abre la URL
`Network` de Vite correspondiente a la Wi-Fi del PC. Vite reenvía `/health` y
`/socket.io` al servidor local. Express y Socket.io permiten CORS abierto fuera de producción.

## Contrato de Socket.io

- En el lobby, el anfitrión puede usar `ADD_BOT` con `personality` (`KAMIKAZE`, `SABOTEADOR` o `ESTRATEGA`),
  `REMOVE_BOT` con `botId` y `SET_MATCH_SETTINGS` con `circuit` y `chaosEnabled`.
  Cada sincronización incluye `payload.settings`. Los bots comparten la alarma de la sala y carecen de credenciales
  y reloj AFK. Al salir el último humano se destruye la sala. Una desconexión temporal conserva la reserva.
- La ruleta usa un generador con semilla independiente por sala. El paso `CHAOS_ALERT` dura 2200 ms.
  `payload.chaosEndsAt` indica el vencimiento en el reloj del servidor. `game.race.roundNumber` y
  `game.race.chaosEvent` identifican la ronda y su efecto incluso tras reconectar.
  El motor sin configuración mantiene la rotación original y desactiva los eventos.

- El cliente envía un `ClientCommand` por `command`. La respuesta opcional al comando es
  `{ ok: true }` o `{ ok: false, code }`. El servidor emite los `ServerEvent` por `event`,
  incluidos los errores `ERROR_NOTICE`.
- Abre la conexión inicial sin credenciales. Envía `CREATE_ROOM` o `JOIN_ROOM` y guarda
  `roomCode` junto con `payload.sessionToken` del primer `ROOM_STATE_SYNC` privado.
  Para reconectar usa `auth: { roomCode, sessionToken }` en Socket.io. Un asiento admite
  una sola conexión. La reconexión conserva identidad, turno e inactividad acumulada.
- Tanto `CREATE_ROOM` como `JOIN_ROOM` admiten un `teamName` opcional. Se eliminan los
  espacios exteriores y se aceptan hasta 24 caracteres. En el lobby, `UPDATE_TEAM_NAME`
  lo cambia para el asiento conectado. Una cadena vacía lo elimina de la lista pública.
- Cada `ROOM_STATE_SYNC` contiene la lista pública de jugadores y una vista por destinatario.
  En `payload`, `selfId` identifica al receptor, `game` contiene la vista del torneo,
  `serverTime` y `expiresAt` son milisegundos Unix y `lastTurnRoll` indica si la última
  tirada de carrera fue automática. Cada tirada de orden manual genera un `ORDER_ROLL_PRIVATE`
  para su autor. Puede recuperar su valor en `game.ownRoll` si se reconecta durante la ronda.
  `ORDER_ROLL_RESULT` publica la ronda completa. Los dados automáticos constan en `rollRounds`.
  `stats` agrupa los tropiezos, eliminaciones y puntos de casillas por carrera y jugador.
- En la selección de carrera, `game.selection` es la elección propia y `game.confirmedIds`
  solo indica quién confirmó. Las asignaciones se publican en `RACE_LINEUP_REVEALED`.
  Durante los 7 segundos de `RACE_INTRO`, `game.assignments` conserva la alineación
  y `expiresAt` indica el inicio de la carrera, también si se recupera la sesión.
  Los dados y los poderes se habilitan al entrar en `RACE_ACTIVE`.
  Solo el dueño de la decisión recibe `POWER_DECISION_PROMPT`.
- Si `game.race.mustStandUp` es verdadero, la sala recibe `STAND_UP_PROMPT` y el jugador
  en turno solo puede enviar `STAND_UP` como acción de carrera. Se levanta sin tirar
  ni usar poderes activos. Los poderes pasivos siguen funcionando. Si pasan 20 segundos
  tras las animaciones, el servidor lo levanta sin reiniciar su reloj AFK. En ambos
  casos se publica `RUNNER_STOOD_UP` en la cola y termina el turno.
- El cliente envía `{ type: "PLAYER_ACTIVITY" }` por `command` sin callback, como máximo
  una vez cada 5 segundos si hubo gestos en la pestaña visible o al volver a ella.
  El servidor identifica al jugador por su socket y usa su propio reloj. Solo responde
  con `AFK_CLEARED` al jugador que tenía un aviso. El siguiente `ROOM_STATE_SYNC` ordinario
  ya incluye la nueva marca `lastInteractionAt`.
- `PING_ALIVE` permite confirmar la presencia manualmente y recibe una vista privada.
  `LEAVE_MATCH` libera el asiento y revoca el token. En el podio,
  `REQUEST_REMATCH` del anfitrión devuelve la sala al lobby con las puntuaciones a cero.

## Plazos

El servidor controla todos los vencimientos. Una respuesta parcial conserva el plazo común.
Las tiradas manuales disponen de 20 segundos y las decisiones de poder de 30. En carrera
ambos plazos empiezan tras la duración de la cola pendiente, incluidos 700 ms de giro y
350 ms para leer el dado. Cada `POWER_TRIGGERED` añade un aviso de 3 segundos.
Los avisos se muestran de uno en uno en paralelo a las animaciones de pista.
El servidor espera a que terminen ambas colas y pausa el reloj AFK durante esos pasos para todos y
durante la decisión para su titular. Ver el tablero o volver a decidir registra actividad
sin alargar la decisión.
En el draft, cada carta se presenta durante 1800 ms más 80 ms por carácter de `name + ". " + ttsSummary`,
con un mínimo de 4200 ms y un máximo de 8500 ms. El anfitrión puede enviar `SKIP_DRAFT_REVEAL`
para pasar a la siguiente carta y reiniciar su plazo. En la última carta se emite
`REVEAL_SKIPPED` y se abre la selección. Los resultados disponen de 5 segundos después
de la animación de llegada o de resolver el desempate del podio.

Los gestos y los comandos manuales válidos reinician el reloj AFK sin prolongar el turno.
Las acciones automáticas, el seguimiento de la ficha y los latidos de Socket.io no cuentan.
El servidor avisa tras 45 segundos de inactividad acumulada y expulsa a los 60.
El reloj AFK se pausa en lobby, presentaciones, resultados y podio. Durante el torneo, el
asiento desconectado se conserva hasta el límite AFK. Fuera de una partida en curso se reserva
durante 60 segundos tras la desconexión y después se libera sin sanción ni aviso AFK.
La última salida elimina la sala y sus temporizadores.

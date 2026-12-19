# Servidor de salas

Desde la raíz, ejecuta `npm run build` y luego `npm start --workspace apps/server`.
Escucha en `127.0.0.1` y usa el puerto `PORT` o, por defecto, el 3000.
`GET /health` comprueba que Express responde. Las salas y sesiones se pierden al reiniciar el proceso.

## Contrato de Socket.io

- El cliente envía un `ClientCommand` por `command`. La respuesta opcional al comando es
  `{ ok: true }` o `{ ok: false, code }`. El servidor emite los `ServerEvent` por `event`,
  incluidos los errores `ERROR_NOTICE`.
- Abre la conexión inicial sin credenciales. Envía `CREATE_ROOM` o `JOIN_ROOM` y guarda
  `roomCode` junto con `payload.sessionToken` del primer `ROOM_STATE_SYNC` privado.
  Para reconectar usa `auth: { roomCode, sessionToken }` en Socket.io. Un asiento admite
  una sola conexión. La reconexión conserva identidad, turno e inactividad acumulada.
- Cada `ROOM_STATE_SYNC` contiene la lista pública de jugadores y una vista por destinatario.
  En `payload`, `selfId` identifica al receptor, `game` contiene la vista del torneo,
  `serverTime` y `expiresAt` son milisegundos Unix y `lastTurnRoll` indica si la última
  tirada de carrera fue automática. Los dados de orden automáticos constan en `rollRounds`.
- En la selección de carrera, `game.selection` es la elección propia y `game.confirmedIds`
  solo indica quién confirmó. Las asignaciones se publican en `RACE_LINEUP_REVEALED`.
  Solo el dueño de la decisión recibe `POWER_DECISION_PROMPT`.
- Envía `PING_ALIVE` al confirmar presencia manualmente. El transporte ya gestiona sus
  propios latidos. `LEAVE_MATCH` libera el asiento y revoca el token. En el podio,
  `REQUEST_REMATCH` del anfitrión devuelve la sala al lobby con las puntuaciones a cero.

## Plazos

El servidor controla todos los vencimientos. Una respuesta parcial conserva el plazo común.
Para el reveal se usan los 2200 ms de presentación de la configuración de audio y los 400 ms
entre cartas. El anfitrión puede omitir la secuencia. Los resultados se muestran durante
5 segundos una vez resuelto cualquier desempate.

El reloj AFK se pausa en lobby, presentaciones, resultados y podio. Durante el torneo, el
asiento desconectado se conserva hasta el límite AFK. Fuera de una partida en curso se reserva
durante 60 segundos tras la desconexión y después se libera sin sanción ni aviso AFK.
La última salida elimina la sala y sus temporizadores.

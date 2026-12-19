import type { ServerEvent } from "@olimpiadas/shared";
import type { Server } from "socket.io";
import { commandSchema, CommandError, credentials } from "./commands.js";
import type { Connection, RoomManager } from "./roomManager.js";

type Receipt = { ok: true } | { ok: false; code: string };
type GameIO = Server<
  { command: (input: unknown, ack?: (receipt: Receipt) => void) => void },
  { event: (event: ServerEvent) => void }
>;

export function attachSocketHandlers(io: GameIO, rooms: RoomManager) {
  io.on("connection", socket => {
    const connection: Connection = {
      send: event => { socket.emit("event", event); },
      disconnect: () => { socket.disconnect(true); },
    };
    socket.on("disconnect", () => rooms.disconnect(connection));

    function receive(run: () => void): Receipt {
      try {
        run();
        return { ok: true };
      } catch (error) {
        const { code, message } = error instanceof CommandError ? error :
          new CommandError("INVALID_ACTION", "Acción no permitida para este jugador en el estado actual");
        connection.send({ type: "ERROR_NOTICE", code, message });
        return { ok: false, code };
      }
    }

    const auth = socket.handshake.auth;
    if (Object.keys(auth).length) {
      const result = receive(() => {
        const parsed = credentials.safeParse(auth);
        if (!parsed.success) throw new CommandError("INVALID_SESSION", "Credenciales no válidas");
        rooms.reconnect(connection, parsed.data.roomCode, parsed.data.sessionToken);
      });
      if (!result.ok) return connection.disconnect();
    }

    socket.on("command", (input, ack) => {
      const result = receive(() => {
        const parsed = commandSchema.safeParse(input);
        if (!parsed.success) throw new CommandError("INVALID_COMMAND", "Comando o datos no válidos");
        rooms.command(connection, parsed.data);
      });
      if (typeof ack === "function") ack(result);
    });
  });
}

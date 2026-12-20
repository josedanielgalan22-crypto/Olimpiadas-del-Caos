import { createServer } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { extname, join } from "node:path";
import type { RngProvider } from "@olimpiadas/engine";
import cors from "cors";
import express from "express";
import { Server } from "socket.io";
import { RoomManager } from "./roomManager.js";
import { attachSocketHandlers } from "./socketHandlers.js";

export function createGameServer(rng?: RngProvider) {
  const app = express();
  const development = process.env.NODE_ENV !== "production";
  app.disable("x-powered-by");
  if (development) app.use(cors());
  app.get("/health", (_request, response) => { response.json({ ok: true }); });
  if (!development) {
    const dist = fileURLToPath(new URL("../../web/dist/", import.meta.url));
    app.use(express.static(dist));
    app.get("/{*path}", (request, response, next) => {
      if (extname(request.path) || /^\/(assets|socket\.io)(\/|$)/.test(request.path) || !request.accepts("html")) {
        return next();
      }
      response.sendFile(join(dist, "index.html"));
    });
  }
  const http = createServer(app);
  const io = new Server(http, {
    serveClient: false, maxHttpBufferSize: 16_384,
    cors: development ? { origin: "*" } : undefined,
  });
  const rooms = new RoomManager(rng);
  attachSocketHandlers(io, rooms);
  return {
    http,
    async close() {
      rooms.dispose();
      await io.close();
    },
  };
}

export function listen() {
  const port = Number(process.env.PORT || 3000);
  createGameServer().http.listen(port, "0.0.0.0", () => {
    console.log(`Olimpiadas del Caos escuchando en 0.0.0.0:${port}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) listen();

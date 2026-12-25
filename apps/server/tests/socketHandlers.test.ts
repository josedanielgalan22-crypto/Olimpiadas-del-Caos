import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { ServerEvent } from "@olimpiadas/shared";
import { io, type Socket } from "socket.io-client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createGameServer } from "../src/index.js";

const create = { type: "CREATE_ROOM", playerName: "Ada", avatarId: "av_star", colorId: "col_red" };
const clients: Socket[] = [];
let server: ReturnType<typeof createGameServer>;
let url: string;

beforeEach(async () => {
  server = createGameServer();
  server.http.listen(0, "127.0.0.1");
  await once(server.http, "listening");
  url = "http://127.0.0.1:" + (server.http.address() as AddressInfo).port;
});

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  await server.close();
});

function open(auth = {}) {
  const events: ServerEvent[] = [];
  const socket = io(url, { autoConnect: false, forceNew: true, reconnection: false, auth, transports: ["websocket"] });
  clients.push(socket);
  socket.on("event", event => events.push(event));
  socket.connect();
  return {
    socket, events,
    send: (cmd: unknown) => socket.timeout(1500).emitWithAck("command", cmd),
    sync: () => events.filter(e => e.type === "ROOM_STATE_SYNC").at(-1)!,
  };
}

it("acepta el origen LAN en Express y Socket.io fuera de producción", async () => {
  const headers = { Origin: "http://192.168.1.25:5173" };
  const health = await fetch(url + "/health", { headers });
  expect(health.headers.get("access-control-allow-origin")).toBe("*");
  const preflight = await fetch(url + "/socket.io/?EIO=4&transport=polling", {
    method: "OPTIONS", headers: { ...headers, "Access-Control-Request-Method": "GET" },
  });
  expect(preflight.ok).toBe(true);
  expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
});

it("sirve Express y rechaza comandos internos, cosméticos inválidos e identidad o dados falsificados", async () => {
  expect(await (await fetch(url + "/health")).json()).toEqual({ ok: true });
  const a = open();
  expect(await a.send({ type: "START_MATCH" })).toEqual({ ok: false, code: "NO_SESSION" });
  for (const cmd of [null, { ...create, avatarId: "falso" }, { ...create, playerName: "   " },
    { type: "ORDER_ROLL_TIMEOUT" }, { type: "REMOVE_PLAYER", playerId: "otro" },
    { type: "STAND_UP_TIMEOUT" }, { type: "STAND_UP", playerId: "otro" },
    { ...create, type: "JOIN_ROOM", roomCode: "abcd" },
    { type: "LEAVE_MATCH", playerId: "otro" }, { type: "ROLL_TURN_DICE", roll: 6 }]) {
    expect(await a.send(cmd)).toEqual({ ok: false, code: "INVALID_COMMAND" });
    expect(a.events.at(-1)).toMatchObject({ type: "ERROR_NOTICE", code: "INVALID_COMMAND" });
  }
  expect(await a.send(create)).toEqual({ ok: true });
  expect(await a.send({ type: "START_MATCH" })).toMatchObject({ code: "NOT_ENOUGH_PLAYERS" });
  const b = open();
  expect(await b.send({ ...create, type: "JOIN_ROOM", roomCode: a.sync().roomCode, playerName: "Bea" })).toEqual({ ok: true });
  expect(await b.send({ type: "START_MATCH" })).toMatchObject({ code: "HOST_ONLY" });
  expect(await a.send({ type: "START_MATCH" })).toEqual({ ok: true });
  expect(await b.send({ type: "ROLL_ORDER_DICE" })).toEqual({ ok: true });
  expect(b.events).toContainEqual({ type: "ORDER_ROLL_PRIVATE", roundNumber: 1, value: expect.any(Number) });
  expect(a.events.some(e => e.type === "ORDER_ROLL_PRIVATE" || e.type === "ORDER_ROLL_RESULT")).toBe(false);
  expect(a.sync().payload).not.toHaveProperty("game.ownRoll");
  expect(await b.send({ type: "ROLL_ORDER_DICE" })).toMatchObject({ code: "INVALID_ACTION" });
  expect(b.sync().payload).not.toHaveProperty("game.dice.pendingRolls");
  expect(await b.send({ type: "LEAVE_MATCH" })).toEqual({ ok: true });
  expect(await a.send({ type: "PING_ALIVE" })).toEqual({ ok: true });
  expect(a.sync().phase).toBe("MATCH_ABORTED");
});

it("rechaza reacciones de sockets sin sesión, fuera de catálogo o con identidad suplantada", async () => {
  const a = open();
  const valid = { type: "SEND_EMOTE", emote: "👏" };
  expect(await a.send(valid)).toMatchObject({ ok: false, code: "NO_SESSION" });
  await a.send(create);
  for (const extra of [{ emote: "🎉" }, { playerId: "otro" }, { roomCode: a.sync().roomCode }]) {
    expect(await a.send({ ...valid, ...extra })).toMatchObject({ ok: false, code: "INVALID_COMMAND" });
  }
  expect(a.events.some(e => e.type === "EMOTE")).toBe(false);
});

it("vincula la actividad al asiento del socket y no retransmite la sala por cada gesto", async () => {
  const a = open(), b = open();
  const activity = { type: "PLAYER_ACTIVITY" };
  expect(await a.send(activity)).toMatchObject({ code: "NO_SESSION" });
  await a.send(create);
  const { roomCode } = a.sync();
  await b.send({ ...create, type: "JOIN_ROOM", roomCode, playerName: "Bea" });
  for (const extra of [{ playerId: b.sync().players[1]!.playerId }, { lastInteractionAt: Date.now() }, { roomCode }]) {
    expect(await a.send({ ...activity, ...extra })).toMatchObject({ code: "INVALID_COMMAND" });
  }
  const counts = [a.events.length, b.events.length];
  // El cliente real envía sin callback. El segundo comando hace de barrera para la prueba.
  a.socket.emit("command", activity);
  expect(await a.send(activity)).toEqual({ ok: true });
  expect([a.events.length, b.events.length]).toEqual(counts);
  await a.send({ type: "LEAVE_MATCH" });
  expect(await a.send(activity)).toMatchObject({ code: "NO_SESSION" });
});

it("entrega el token en privado y restaura la misma identidad mediante auth sin duplicar conexiones", async () => {
  const a = open();
  await a.send(create);
  const { roomCode, payload } = a.sync();
  const { selfId, sessionToken } = payload as { selfId: string; sessionToken: string };
  expect(sessionToken).toMatch(/^[\w-]{43}$/);
  const b = open();
  await b.send({ ...create, type: "JOIN_ROOM", roomCode, playerName: "Bea" });
  expect(JSON.stringify(b.events)).not.toContain(sessionToken);
  const duplicate = open({ roomCode, sessionToken });
  await new Promise<void>(resolve => duplicate.socket.once("disconnect", () => resolve()));
  expect(duplicate.events).toMatchObject([{ type: "ERROR_NOTICE", code: "INVALID_SESSION" }]);
  await a.send({ type: "START_MATCH" });
  const offline = new Promise<void>(resolve => b.socket.on("event", (event: ServerEvent) => {
    if (event.type === "ROOM_STATE_SYNC" && event.players.some(p => !p.connected)) resolve();
  }));
  a.socket.disconnect();
  await offline;
  const back = open({ roomCode, sessionToken });
  expect(await back.send({ type: "PING_ALIVE" })).toEqual({ ok: true });
  expect(back.events[0]).toMatchObject({
    type: "ROOM_STATE_SYNC",
    roomCode, phase: "DRAFT_1_ORDER_ROLL", payload: { selfId, sessionToken },
    players: [{ playerId: selfId, isHost: true, connected: true }, { connected: true }],
  });
  expect(back.sync().payload).not.toHaveProperty("sessionToken");
  expect(back.events.some(e => e.type === "ORDER_ROLL_PROMPT")).toBe(true);
  expect(JSON.stringify(b.events)).not.toContain(sessionToken);
});

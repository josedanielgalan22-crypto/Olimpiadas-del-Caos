import type { TournamentPlayer } from "@olimpiadas/engine";
import { athletes, emotes, stepDurationMs, type AthleteId, type RaceHistory, type ServerEvent } from "@olimpiadas/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commandSchema, type Command } from "../src/commands.js";
import { botFeedback, RoomManager, type Connection } from "../src/roomManager.js";
import { revealDurationMs } from "../src/sessionTimers.js";

const cosmetics = { avatarId: "av_star", colorId: "col_red" };
const tick = (ms: number) => vi.advanceTimersByTime(ms);
const rolls: number[] = [];
const poolIndexes: number[] = [];
let rooms: RoomManager;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
  rolls.length = 0;
  poolIndexes.length = 0;
  // El pool se genera en orden de catálogo, los dados usan la cola de la prueba.
  rooms = new RoomManager({
    randomInt: (min, max) => min === 1 && max === 6 ? rolls.shift() ?? 1 : poolIndexes.shift() ?? min,
  });
});

afterEach(() => {
  rooms.dispose();
  vi.useRealTimers();
});

class Peer implements Connection {
  events: ServerEvent[] = [];
  disconnect = vi.fn();
  send(event: ServerEvent) { this.events.push(structuredClone(event)); }
  act(command: Command) { rooms.command(this, command); }
  all<T extends ServerEvent["type"]>(type: T) {
    return this.events.filter((e): e is Extract<ServerEvent, { type: T }> => e.type === type);
  }
  get state() { return this.all("ROOM_STATE_SYNC").at(-1)!; }
  get data() {
    return this.state.payload as {
      selfId: string; expiresAt: number | null;
      game: { players: TournamentPlayer[]; turnOrder?: string[]; podium?: string[] };
    };
  }
  get id() { return this.data.selfId; }
  get token() { return (this.all("ROOM_STATE_SYNC")[0]!.payload as { sessionToken: string }).sessionToken; }
  get interaction() { return this.state.players.find(p => p.playerId === this.id)!.lastInteractionAt; }
  get draftTurn() { return this.all("DRAFT_TURN_CHANGED").at(-1)!; }
  get prompt() { return this.all("POWER_DECISION_PROMPT").at(-1)!.prompt; }
}

function finishIntro(peer: Peer) {
  expect(peer.state.phase).toBe("RACE_INTRO");
  expect(peer.data.expiresAt).toBe(Date.now() + 7000);
  tick(7000);
  expect(peer.state.phase).toBe("RACE_ACTIVE");
}

function create() {
  const host = new Peer();
  host.act({ type: "CREATE_ROOM", playerName: "Ada", ...cosmetics });
  return host;
}

function join(host: Peer, playerName = "Bea") {
  const player = new Peer();
  player.act({ type: "JOIN_ROOM", roomCode: host.state.roomCode, playerName, ...cosmetics });
  return player;
}

function start() {
  const a = create();
  const b = join(a);
  a.act({ type: "START_MATCH" });
  return { a, b };
}

function rollOrder(peers: Peer[]) {
  rolls.push(...peers.map((_, i) => 6 - i));
  for (const p of peers) p.act({ type: "ROLL_ORDER_DICE" });
}

function advanceByHost(host: Peer) {
  const count = host.all("REVEAL_CARD_SHOW").at(-1)!.totalCards;
  for (let i = 0; i < count; i++) {
    expect(host.all("REVEAL_CARD_SHOW").at(-1)!.cardIndex).toBe(i);
    host.act({ type: "SKIP_DRAFT_REVEAL" });
  }
  expect(host.state.phase).toMatch(/_PICKING$/);
}

function pickDraft(peers: Peer[], firstPicks: AthleteId[] = []) {
  const host = peers[0]!;
  advanceByHost(host);
  for (const p of [...peers, ...[...peers].reverse()]) {
    expect(host.draftTurn.activePickerId).toBe(p.id);
    const athleteId = firstPicks.shift() ?? host.draftTurn.remainingPool[0] as AthleteId;
    p.act({ type: "CONFIRM_DRAFT_PICK", athleteId });
  }
}

function lineup(peers: Peer[], firstPicks: AthleteId[] = ["ath_02", "ath_03"]) {
  peers[0]!.act({ type: "START_MATCH" });
  rollOrder(peers);
  pickDraft(peers, firstPicks);
  rollOrder(peers);
  pickDraft(peers);
  rollOrder(peers);
  expect(peers[0]!.state.phase).toBe("RACE_LINEUP_SELECT");
}

function intro() {
  const a = create(), b = join(a);
  lineup([a, b]);
  a.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_02" });
  b.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_03" });
  return { a, b };
}

it("valida títulos del catálogo, permite quitarlos y solo admite cambios propios en el lobby", () => {
  const command = { type: "UPDATE_PLAYER_TITLE", playerTitle: "Agitador Oficial" } as const;
  for (const playerTitle of ["a".repeat(29), "<b>Jefe</b>", "Desconocido", null, 3]) {
    expect(commandSchema.safeParse({ ...command, playerTitle }).success).toBe(false);
    expect(commandSchema.safeParse({ type: "CREATE_ROOM", playerName: "Ada", ...cosmetics, playerTitle }).success).toBe(false);
  }
  const host = new Peer(), guest = new Peer();
  host.act(commandSchema.parse({ type: "CREATE_ROOM", playerName: "Ada", ...cosmetics, playerTitle: "  Inmortal " }));
  guest.act({ type: "JOIN_ROOM", playerName: "Bea", roomCode: host.state.roomCode,
    ...cosmetics, playerTitle: "Aspirante Olímpico" });
  expect(host.state.players.map(p => p.playerTitle)).toEqual(["Inmortal", "Aspirante Olímpico"]);
  expect(commandSchema.safeParse({ ...command, playerId: host.id }).success).toBe(false);
  guest.act(command);
  expect(host.state.players[1]?.playerTitle).toBe("Agitador Oficial");
  guest.act({ ...command, playerTitle: "" });
  expect(host.state.players[1]).not.toHaveProperty("playerTitle");
  host.act({ type: "START_MATCH" });
  expect(() => guest.act(command)).toThrow(/lobby/);
});

it("al reconectar conserva el torneo y solo los emotes propios aceptados", () => {
  const { a, b } = intro();
  const command = { type: "SEND_EMOTE", emote: "👏" } as const;
  const { tournamentId } = a.state.payload as { tournamentId: string };
  expect(tournamentId).toBeTruthy();
  a.act(command);
  a.act(command);
  b.act(command);
  tick(3000);
  b.act(command);
  rooms.disconnect(a);
  const back = new Peer();
  rooms.reconnect(back, b.state.roomCode, a.token);
  expect(back.state.payload).toMatchObject({ tournamentId, emotesSent: 1 });
  expect(b.state.payload).toMatchObject({ tournamentId, emotesSent: 2 });
});

it("acepta solo los seis emotes, sin identidad ni sala del cliente y nunca sin asiento", () => {
  const command = { type: "SEND_EMOTE", emote: "👏" } as const;
  for (const emote of emotes) expect(commandSchema.safeParse({ ...command, emote }).success).toBe(true);
  for (const invalid of [{ emote: "🧨" }, { emote: "👏👏" }, { playerId: "b" }, { roomCode: "AZUL" }]) {
    expect(commandSchema.safeParse({ ...command, ...invalid }).success).toBe(false);
  }
  expect(() => new Peer().act(command)).toThrow(/sesión/);
  const host = create();
  host.act(command);
  expect(host.all("EMOTE")).toHaveLength(0);
});

it("difunde en la sala sin sync, limita por asiento a 3 s y al reconectar solo recupera la espera", () => {
  const { a, b } = intro();
  const external = create();
  const command = { type: "SEND_EMOTE", emote: "🔥" } as const;
  const before = b.events.length;
  a.act(command);
  b.act(command);
  expect(b.events.slice(before)).toEqual([a,b].map(p => ({ type: "EMOTE", playerId: p.id, emote: "🔥" })));
  expect(external.all("EMOTE")).toHaveLength(0);
  tick(1000);
  rooms.disconnect(a);
  const back = new Peer();
  rooms.reconnect(back, b.state.roomCode, a.token);
  expect(back.all("EMOTE")).toHaveLength(0);
  expect(back.state.payload).toHaveProperty("emoteWaitMs", 2000);
  tick(1999);
  const count = back.events.length;
  back.act(command);
  expect(back.events).toHaveLength(count);
  tick(1);
  back.act(command);
  expect(b.all("EMOTE")).toHaveLength(3);
  expect(back.all("EMOTE")).toHaveLength(1);
});

it("reaccionar retira el aviso AFK privado y no compra más tiempo de turno", () => {
  const { a, b } = intro();
  finishIntro(a);
  tick(30_000);
  const deadline = b.data.expiresAt!;
  tick(deadline - Date.now() - 5000);
  expect(b.all("AFK_WARNING")).toHaveLength(1);
  const last = Date.now();
  b.act({ type: "SEND_EMOTE", emote: "🤬" });
  expect(b.all("AFK_CLEARED")).toHaveLength(1);
  expect(a.all("AFK_CLEARED")).toHaveLength(0);
  tick(4999);
  b.act({ type: "SEND_EMOTE", emote: "💀" });
  tick(1);
  expect(b.interaction).toBe(last + 4999);
  expect(b.data).toMatchObject({ lastTurnRoll: { playerId: b.id, autoRolled: true } });
  expect(b.all("PLAYER_KICKED_AFK")).toHaveLength(0);
});

it("mantiene la gráfica al volver a los resultados y no reemite pasos ni emotes antiguos", () => {
  const { a, b } = intro();
  finishIntro(a);
  rolls.push(...Array(40).fill(5));
  for (let n = 0; n < 100 && a.state.phase === "RACE_ACTIVE"; n++) {
    for (const p of [a, b]) p.act({ type: "PLAYER_ACTIVITY" });
    expect(a.data.game).not.toHaveProperty("race.history");
    tick(a.data.expiresAt! - Date.now());
  }
  expect(a.state.phase).toBe("RACE_RESULTS");
  const history = (a.data.game as { raceResults?: { race: { history: RaceHistory } }[] }).raceResults![0]!.race.history;
  expect(history.frames[0]?.positions).toEqual([0, 0]);
  expect(history.frames.at(-1)?.positions).toEqual([30, 30]);
  a.act({ type: "SEND_EMOTE", emote: "😂" });
  rooms.disconnect(b);
  const back = new Peer();
  rooms.reconnect(back, a.state.roomCode, b.token);
  expect(back.data.game).toHaveProperty("raceResults.0.race.history", history);
  expect(back.all("EMOTE")).toHaveLength(0);
  expect(back.all("ANIMATION_BATCH")).toHaveLength(0);
});

it("los bots reaccionan a bomba, intercambio y meta con probabilidad baja y recarga propia", () => {
  const a = create();
  a.act({ type: "ADD_BOT", personality: "ESTRATEGA" });
  const bot = { player: a.state.players[1]!, connection: null };
  const react = (now: number, roll: number, event: object) => botFeedback({ type: "ANIMATION_BATCH",
    steps: [{ actorPlayerId: a.id, stepId: "1", kind: "RUNNER_MOVED", feedText: "", toastText: "", ...event }],
  }, [bot], now, { randomInt: (min, max) => max === 100 ? roll : min }).steps[0]!.botReaction;
  const bomb = { kind: "TILE_TRIGGERED", tileType: "RESET_START" };
  expect(react(0, 19, bomb)).toBeUndefined();
  expect(react(0, 1, bomb)).toEqual({ playerId: bot.player.playerId, emote: "😂" });
  expect(react(2999, 1, { toTile: 30 })).toBeUndefined();
  expect(react(3000, 1, { toTile: 30 })?.emote).toBe("👏");
  expect(react(6000, 1, { moveStyle: "SWAP" })?.emote).toBe("🤡");
  expect(react(9000, 1, { toTile: 11 })).toBeUndefined();
});

it("valida los equipos en creación, unión y edición, y sincroniza también su borrado", () => {
  const a = new Peer(), b = new Peer();
  const create = { type: "CREATE_ROOM", playerName: "Ada", ...cosmetics } as const;
  a.act(commandSchema.parse({ ...create, teamName: "  Rayo Vallecano " }));
  const join = { ...create, type: "JOIN_ROOM", playerName: "Bea", roomCode: a.state.roomCode } as const;
  b.act(commandSchema.parse({ ...join, teamName: "   " }));
  expect(b.state.players[0]?.teamName).toBe("Rayo Vallecano");
  expect(a.state.players[1]).not.toHaveProperty("teamName");
  for (const cmd of [create, join, { type: "UPDATE_TEAM_NAME" }]) {
    for (const teamName of ["x".repeat(25), 3, null, "A\nB"]) {
      expect(commandSchema.safeParse({ ...cmd, teamName }).success).toBe(false);
    }
    expect(commandSchema.parse({ ...cmd, teamName: " " + "x".repeat(24) })).toHaveProperty("teamName", "x".repeat(24));
  }
  a.act({ type: "UPDATE_TEAM_NAME", teamName: " " });
  expect(b.state.players[0]).not.toHaveProperty("teamName");
  b.act({ type: "UPDATE_TEAM_NAME", teamName: "  Las Águilas  " });
  expect(a.state.players[1]?.teamName).toBe("Las Águilas");
  a.act({ type: "START_MATCH" });
  expect(() => b.act({ type: "UPDATE_TEAM_NAME", teamName: "Otra" })).toThrow(/lobby/);
  expect(a.state.players[1]?.teamName).toBe("Las Águilas");
});

it("presenta durante 7 s sin dados ni poderes y conserva equipos y plazo si hay reconexión y cambio de host", () => {
  const a = create(), b = new Peer();
  b.act({ type: "JOIN_ROOM", roomCode: a.state.roomCode, playerName: "Bea", teamName: " Sol ", ...cosmetics });
  const c = join(a, "Cris");
  lineup([a, b, c], ["ath_03", "ath_04", "ath_06"]);
  for (const p of [a, b, c]) {
    p.act({ type: "SELECT_RACE_ATHLETE", athleteId: p.data.game.players.find(x => x.playerId === p.id)!.team[0]! });
  }
  const end = Date.now() + 7000;
  for (const p of [a, b, c]) {
    expect(p.state.phase).toBe("RACE_INTRO");
    expect(p.data.expiresAt).toBe(end);
    expect(p.all("TURN_ROLL_PROMPT")).toHaveLength(0);
    expect(p.all("POWER_DECISION_PROMPT")).toHaveLength(0);
  }
  expect(() => a.act({ type: "ROLL_TURN_DICE" })).toThrow();
  tick(2500);
  rooms.disconnect(b);
  const back = new Peer();
  rooms.reconnect(back, a.state.roomCode, b.token);
  expect(back.state.players[1]?.teamName).toBe("Sol");
  expect(back.data).toMatchObject({ expiresAt: end, game: { assignments: a.all("RACE_LINEUP_REVEALED")[0]!.assignments } });
  expect(back.all("RACE_LINEUP_REVEALED")).toHaveLength(0);
  a.act({ type: "LEAVE_MATCH" });
  expect(back.data.game).toMatchObject({ turnOrder: [b.id, c.id] });
  expect(back.data.game).not.toHaveProperty(["assignments", a.id]);
  tick(4499);
  expect(back.state.phase).toBe("RACE_INTRO");
  expect(() => back.act({ type: "ROLL_TURN_DICE" })).toThrow();
  tick(1);
  expect(back.state.phase).toBe("RACE_ACTIVE");
  expect(back.data.expiresAt).toBe(end + 20_000);
  expect(back.state.players[0]?.teamName).toBe("Sol");
  back.act({ type: "ROLL_TURN_DICE" });
  expect(c.data).toMatchObject({ lastTurnRoll: { playerId: b.id, autoRolled: false } });
  expect(c.all("ANIMATION_BATCH").at(-1)?.steps[0]?.kind).toBe("DICE_ROLLED");
});

it("reserva la lectura de dos poderes seguidos sin consumir segundos de la tirada siguiente", () => {
  const a = create(), b = join(a);
  poolIndexes.push(27, 3);
  lineup([a, b], ["ath_04", "ath_28"]);
  a.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_04" });
  b.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_28" });
  finishIntro(a);
  rolls.push(6);
  a.act({ type: "ROLL_TURN_DICE" });
  const powers = b.all("ANIMATION_BATCH").at(-1)!.steps.filter(step => step.kind === "POWER_TRIGGERED");
  expect(powers.map(step => step.athleteId)).toEqual(["ath_28", "ath_04"]);
  expect(b.data.expiresAt).toBe(Date.now() + 1050 + 2 * 3000 + 20_000);
});

it("aísla salas de cuatro letras, admite hasta seis personas y limita los cambios de cosméticos al lobby", () => {
  const a = create();
  const other = create();
  expect(a.state.roomCode).toMatch(/^[A-Z]{4}$/);
  expect(other.state.roomCode).not.toBe(a.state.roomCode);
  expect(() => a.act({ type: "START_MATCH" })).toThrow();
  expect(() => a.act({ type: "CREATE_ROOM", playerName: "Ada", ...cosmetics })).toThrow();
  expect(() => new Peer().act({ type: "LEAVE_MATCH" })).toThrow();
  const b = join(a);
  b.act({ type: "UPDATE_COSMETICS", avatarId: "av_fire", colorId: "col_green" });
  expect(a.state.players[1]).toMatchObject({ avatarId: "av_fire", colorId: "col_green", isHost: false });
  for (let i = 3; i <= 6; i++) join(a, String(i));
  expect(() => join(a)).toThrow();
  expect(a.state.players).toHaveLength(6);
  expect(() => b.act({ type: "START_MATCH" })).toThrow();
  a.act({ type: "START_MATCH" });
  expect(() => b.act({ type: "UPDATE_COSMETICS", ...cosmetics })).toThrow();
  expect(() => join(a)).toThrow();
  expect(other.state.players).toHaveLength(1);
  expect(other.state.phase).toBe("LOBBY");
});

it("reserva la plaza desconectada en el lobby sin activar AFK y libera las salas vacías", () => {
  const a = create();
  const b = join(a);
  rooms.disconnect(a);
  tick(59_999);
  const back = new Peer();
  rooms.reconnect(back, b.state.roomCode, a.token);
  tick(60_000);
  expect(back.state.players[0]).toMatchObject({ playerId: a.id, connected: true, isHost: true });
  rooms.disconnect(back);
  tick(60_000);
  expect(b.all("HOST_CHANGED")).toMatchObject([{ newHostPlayerId: b.id }]);
  expect(b.all("AFK_WARNING")).toHaveLength(0);
  expect(b.all("PLAYER_KICKED_AFK")).toHaveLength(0);
  expect(b.state.phase).toBe("LOBBY");
  rooms.disconnect(b);
  tick(60_000);
  expect(() => join(b)).toThrow("Sala inexistente");
  expect(vi.getTimerCount()).toBe(0);
});

it("resuelve vencimientos antes de aceptar comandos aunque la alarma aún no haya corrido", () => {
  const { a, b } = start();
  vi.setSystemTime(Date.now() + 20_000);
  expect(() => a.act({ type: "ROLL_ORDER_DICE" })).toThrow("caducado");
  expect(a.all("ORDER_ROLL_RESULT")).toHaveLength(1);
  b.act({ type: "PING_ALIVE" });
  rooms.disconnect(a);
  vi.setSystemTime(Date.now() + 50_000);
  expect(() => rooms.reconnect(new Peer(), b.state.roomCode, a.token)).toThrow();
  expect(b.all("PLAYER_KICKED_AFK")).toMatchObject([{ playerId: a.id }]);
  expect(b.state.phase).toBe("MATCH_ABORTED");
});

it("conserva el plazo de Pulpo al salir el primer corredor y solo admite rivales presentes", () => {
  const a = create();
  const b = join(a);
  const c = join(a, "Cris");
  lineup([a, b, c]);
  a.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_02" });
  b.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_08" });
  c.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_01" });
  finishIntro(a);
  const { promptId, expiresAt } = b.prompt;
  tick(7_000);
  a.act({ type: "LEAVE_MATCH" });
  expect(b.prompt).toMatchObject({ promptId, expiresAt, options: [{ id: c.id }] });
  expect(() => b.act({ type: "SUBMIT_POWER_DECISION", promptId, decision: a.id })).toThrow();
  tick(23_000);
  expect(c.all("TURN_ROLL_PROMPT").at(-1)).toMatchObject({ activePlayerId: b.id });
  expect(c.data.game).not.toHaveProperty("race.runners.0.powerMemory");
});

it("migra al conectado más antiguo y un abandono limpio del lobby no cancela ni penaliza", () => {
  const a = create();
  const b = join(a);
  const c = join(a, "Cris");
  rooms.disconnect(b);
  a.act({ type: "LEAVE_MATCH" });
  expect(c.all("HOST_CHANGED")).toMatchObject([{ newHostPlayerId: c.id }]);
  expect(c.state.players).toMatchObject([{ connected: false, isHost: false }, { isHost: true }]);
  expect(c.all("PLAYER_LEFT")).toMatchObject([{ playerId: a.id }]);
  expect(c.all("PLAYER_KICKED_AFK")).toHaveLength(0);
  expect(a.disconnect).not.toHaveBeenCalled();
  expect(() => c.act({ type: "START_MATCH" })).toThrow();
  expect(c.all("MATCH_ABORTED")).toHaveLength(0);
  expect(() => rooms.reconnect(new Peer(), c.state.roomCode, a.token)).toThrow();
  a.act({ type: "JOIN_ROOM", playerName: "Ada", roomCode: c.state.roomCode, ...cosmetics });
  expect(a.state.players.at(-1)).toMatchObject({ totalPoints: 0, connected: true });
});

it("solo el autor recibe el dado privado, lo recupera al volver y todos ven la ronda completa al final", () => {
  const { a, b } = start();
  rolls.push(6, 2);
  a.act({ type: "ROLL_ORDER_DICE" });
  expect(a.all("ORDER_ROLL_PRIVATE")).toMatchObject([{ roundNumber: 1, value: 6 }]);
  expect(a.data.game).toMatchObject({ ownRoll: 6 });
  expect(b.all("ORDER_ROLL_PRIVATE")).toHaveLength(0);
  expect(b.data.game).not.toHaveProperty("ownRoll");
  expect(b.all("ORDER_ROLL_RESULT")).toHaveLength(0);
  rooms.disconnect(a);
  const back = new Peer();
  rooms.reconnect(back, b.state.roomCode, a.token);
  expect(back.data.game).toMatchObject({ ownRoll: 6 });
  expect(b.data.game).not.toHaveProperty("ownRoll");
  b.act({ type: "ROLL_ORDER_DICE" });
  expect(b.all("ORDER_ROLL_PRIVATE")).toMatchObject([{ value: 2 }]);
  for (const p of [back, b]) expect(p.all("ORDER_ROLL_RESULT")).toMatchObject([
    { rolls: { [a.id]: 6, [b.id]: 2 } },
  ]);
});

it("auto-tira solo los dados pendientes a 20 s y conserva el plazo común y lastInteractionAt", () => {
  const { a, b } = start();
  const initial = a.interaction;
  tick(6_000);
  b.act({ type: "ROLL_ORDER_DICE" });
  expect(a.data.expiresAt).toBe(initial + 20_000);
  expect(a.data.game).not.toHaveProperty("dice.pendingRolls");
  expect(() => b.act({ type: "ROLL_ORDER_DICE" })).toThrow();
  tick(13_999);
  expect(a.all("ORDER_ROLL_RESULT")).toHaveLength(0);
  tick(1);
  expect(a.all("ORDER_ROLL_RESULT")).toMatchObject([{ tiedGroups: [[a.id, b.id]] }]);
  expect(a.data.game).toMatchObject({ dice: { rollRounds: [{ autoRolled: [a.id] }] } });
  expect(a.interaction).toBe(initial);
  expect(b.interaction).toBe(initial + 6_000);
  expect(a.data.expiresAt).toBe(initial + 40_000);
  expect(b.data.game).not.toHaveProperty("ownRoll");
});

it("retira la alerta solo para el asiento que vuelve y vuelve a contar 45 s desde su último gesto", () => {
  const { a, b } = start();
  tick(30_000);
  b.act({ type: "PLAYER_ACTIVITY" });
  tick(15_000);
  expect(a.all("AFK_WARNING")).toHaveLength(1);
  const sent = a.events.length, other = b.events.length;
  a.act({ type: "PLAYER_ACTIVITY" });
  tick(5000);
  a.act({ type: "PLAYER_ACTIVITY" });
  expect(a.events.slice(sent)).toEqual([{ type: "AFK_CLEARED" }]);
  expect(b.events).toHaveLength(other);
  const last = Date.now();
  tick(10_000);
  expect(a.interaction).toBe(last);
  expect(a.data).toMatchObject({ afkSecondsRemaining: null });
  b.act({ type: "PLAYER_ACTIVITY" });
  tick(34_999);
  expect(a.all("PLAYER_KICKED_AFK")).toHaveLength(0);
  expect(a.all("AFK_WARNING")).toHaveLength(1);
  tick(1);
  expect(a.all("AFK_WARNING")).toHaveLength(2);
});

it("los gestos durante una espera mantienen la presencia sin renovar el plazo del poder ni el del dado", () => {
  const a = create(), b = join(a);
  lineup([a, b]);
  a.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_02" });
  b.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_03" });
  const introEnd = Date.now() + 7000;
  tick(4000);
  b.act({ type: "PLAYER_ACTIVITY" });
  tick(3000);
  expect(a.state.phase).toBe("RACE_ACTIVE");
  expect(b.interaction).toBe(introEnd - 3000);
  expect(a.prompt.expiresAt).toBe(introEnd + 30_000);
  const events = a.events.length;
  for (let i = 0; i < 5; i++) {
    tick(5000);
    for (const peer of [a, b]) peer.act({ type: "PLAYER_ACTIVITY" });
  }
  tick(4999);
  expect(a.events).toHaveLength(events);
  tick(1);
  expect(a.data.game).toMatchObject({ race: { activePlayerId: b.id, runners: [{ position: 5 }, { position: 0 }] } });
  expect(a.interaction).toBe(introEnd + 25_000);
  const rollEnd = b.data.expiresAt!;
  for (let i = 0; i < 4; i++) {
    tick(5000);
    for (const peer of [a, b]) peer.act({ type: "PLAYER_ACTIVITY" });
  }
  const last = Date.now();
  tick(rollEnd - last - 1);
  expect(b.all("POWER_DECISION_PROMPT")).toHaveLength(0);
  tick(1);
  expect(b.data).toMatchObject({ lastTurnRoll: { playerId: b.id, autoRolled: true } });
  expect(b.interaction).toBe(last);
  for (const peer of [a, b]) expect(peer.all("AFK_WARNING")).toHaveLength(0);
});

it("cuenta comandos manuales del lobby y del reveal, sin reiniciar el plazo de selección por un gesto", () => {
  const a = create(), b = join(a);
  tick(1200);
  b.act({ type: "UPDATE_TEAM_NAME", teamName: "Sol" });
  expect(b.interaction).toBe(Date.now());
  tick(1000);
  a.act({ type: "UPDATE_COSMETICS", avatarId: "av_fire", colorId: "col_green" });
  expect(a.interaction).toBe(Date.now());
  tick(1000);
  a.act({ type: "START_MATCH" });
  expect(a.interaction).toBe(Date.now());
  rollOrder([a, b]);
  tick(3000);
  advanceByHost(a);
  const start = Date.now();
  expect(a.interaction).toBe(start);
  tick(24_999);
  a.act({ type: "PLAYER_ACTIVITY" });
  b.act({ type: "PLAYER_ACTIVITY" });
  tick(1);
  expect(a.all("DRAFT_PICK_CONFIRMED")).toMatchObject([{ playerId: a.id, autoPicked: true }]);
  expect(a.interaction).toBe(start + 24_999);
  expect(b.draftTurn.activePickerId).toBe(b.id);
});

it("avisa en privado a 45 s, expulsa al host a 60 s incluso tras reconectar y cancela sin victoria", () => {
  const { a, b } = start();
  const { roomCode } = a.state;
  const initial = a.interaction;
  tick(30_000);
  b.act({ type: "PING_ALIVE" });
  expect(() => a.act({ type: "ROLL_TURN_DICE" })).toThrow();
  tick(14_999);
  expect(a.all("AFK_WARNING")).toHaveLength(0);
  tick(1);
  expect(a.all("AFK_WARNING")).toEqual([{ type: "AFK_WARNING", secondsRemaining: 15 }]);
  expect(b.all("AFK_WARNING")).toHaveLength(0);
  rooms.disconnect(a);
  expect(b.state.players[0]?.connected).toBe(false);
  expect(() => rooms.reconnect(new Peer(), roomCode, "incorrecto")).toThrow();
  tick(14_999);
  const back = new Peer();
  rooms.reconnect(back, roomCode, a.token);
  expect(back.id).toBe(a.id);
  expect(back.interaction).toBe(initial);
  expect(back.all("AFK_WARNING")).toMatchObject([{ secondsRemaining: 1 }]);
  expect(back.data.expiresAt).toBe(initial + 60_000);
  expect(() => a.act({ type: "PING_ALIVE" })).toThrow();
  tick(1);
  expect(back.disconnect).toHaveBeenCalledOnce();
  expect(b.all("PLAYER_KICKED_AFK")).toMatchObject([{ playerId: a.id }]);
  expect(b.all("HOST_CHANGED")).toMatchObject([{ newHostPlayerId: b.id }]);
  expect(b.all("MATCH_ABORTED")).toMatchObject([{ reason: "NOT_ENOUGH_PLAYERS" }]);
  expect(b.state).toMatchObject({ phase: "MATCH_ABORTED", players: [{ totalPoints: 0, isHost: true }] });
  expect(() => rooms.reconnect(new Peer(), roomCode, a.token)).toThrow();
  expect(vi.getTimerCount()).toBe(0);
});

it("tramita el torneo completo, pausa AFK en los resultados y en el podio y devuelve la revancha al lobby", () => {
  const a = create();
  const b = join(a);
  b.act({ type: "UPDATE_PLAYER_TITLE", playerTitle: "Rey del Hielo" });
  b.act({ type: "UPDATE_TEAM_NAME", teamName: "Rayo" });
  lineup([a, b]);
  const { tournamentId } = a.state.payload as { tournamentId: string };
  expect(() => a.act({ type: "REQUEST_REMATCH" })).toThrow();
  rolls.push(...Array.from({ length: 300 }, (_, i) => 6 - i % 4));
  for (let race = 1; race <= 4; race++) {
    expect(a.state.phase).toBe("RACE_LINEUP_SELECT");
    for (const p of [a, b]) {
      const player = p.data.game.players.find(item => item.playerId === p.id)!;
      const athleteId = player.team.find(id => !player.usedAthleteIds.includes(id))!;
      p.act({ type: "SELECT_RACE_ATHLETE", athleteId });
    }
    expect(a.state.players[1]?.playerTitle).toBe("Rey del Hielo");
    finishIntro(a);
    expect(a.state.players[1]?.teamName).toBe("Rayo");
    for (let n = 0; n < 100 && a.state.phase === "RACE_ACTIVE"; n++) {
      for (const p of [a, b]) p.act({ type: "PING_ALIVE" });
      tick(a.data.expiresAt! - Date.now());
    }
    expect(a.state.phase).toBe("RACE_RESULTS");
    expect(a.data.game.players.map(p => p.usedAthleteIds.length)).toEqual([race, race]);
    expect(a.state.players.map(p => p.totalPoints)).toEqual(a.data.game.players.map(p => p.totalPoints));
    const tie = a.events.at(-1)?.type === "ORDER_ROLL_PROMPT";
    for (const p of [a, b]) p.act({ type: "PING_ALIVE" });
    if (tie) tick(20_000);
    const playback = a.data.expiresAt! - Date.now() - 5_000;
    expect(playback).toBeGreaterThanOrEqual(0);
    tick(playback);
    tick(4_999);
    expect(a.state.phase).toBe("RACE_RESULTS");
    tick(1);
    if (race < 4) {
      // Los 5 s de resultados no cuentan para el siguiente aviso.
      tick(15_000);
    }
  }
  expect(a.state.phase).toBe("TOURNAMENT_PODIUM");
  expect(a.state.players[1]?.teamName).toBe("Rayo");
  expect(a.data.game.podium).toHaveLength(2);
  const { totals, awards } = a.state.payload as { totals: object; awards: { count: number }[] };
  expect(awards).toHaveLength(3);
  expect(awards.every(award => award.count > 0)).toBe(true);
  expect(totals).toMatchObject({ [a.id]: { sixes: expect.any(Number), powers: expect.any(Number) } });
  rooms.disconnect(b);
  const recovered = new Peer();
  rooms.reconnect(recovered, a.state.roomCode, b.token);
  expect(recovered.state.payload).toMatchObject({ totals, awards });
  expect(recovered.state.players[1]?.playerTitle).toBe("Rey del Hielo");
  expect(recovered.state.payload).toMatchObject({ tournamentId });
  expect(recovered.all("ANIMATION_BATCH")).toHaveLength(0);
  rooms.disconnect(recovered);
  rooms.reconnect(b, a.state.roomCode, b.token);
  expect(a.all("RACE_LINEUP_REVEALED").map(e => e.raceNumber)).toEqual([1, 2, 3, 4]);
  tick(120_000);
  expect(a.all("AFK_WARNING")).toHaveLength(0);
  expect(() => b.act({ type: "REQUEST_REMATCH" })).toThrow();
  a.act({ type: "REQUEST_REMATCH" });
  expect(b.state.payload).toMatchObject({ stats: {} });
  expect(b.state).toMatchObject({ phase: "LOBBY", players: [{ totalPoints: 0 }, { totalPoints: 0 }] });
  a.act({ type: "START_MATCH" });
  expect(a.state.payload).not.toMatchObject({ tournamentId });
  expect(a.state.payload).toMatchObject({ emotesSent: 0 });
  expect(b.state.phase).toBe("DRAFT_1_ORDER_ROLL");
});

it("limita la duración del nombre y resumen entre 4200 y 8500 ms, incluyendo el punto y el espacio", () => {
  expect(revealDurationMs({ name: "A", ttsSummary: "B" })).toBe(4200);
  expect(revealDurationMs({ name: "Pato", ttsSummary: "a".repeat(34) })).toBe(5000);
  expect(revealDurationMs({ name: "Pato", ttsSummary: "a".repeat(100) })).toBe(8500);
});

it("avanzar una carta sustituye su alarma, sincroniza la siguiente y solo la última abre el draft", () => {
  const { a, b } = start();
  rollOrder([a, b]);
  const old = a.data.expiresAt!;
  tick(old - Date.now() - 100);
  a.act({ type: "SKIP_DRAFT_REVEAL" });
  const second = b.all("REVEAL_CARD_SHOW").at(-1)!;
  expect(second.cardIndex).toBe(1);
  expect(b.all("REVEAL_SKIPPED")).toHaveLength(0);
  expect(a.data.expiresAt).toBe(Date.now() + revealDurationMs(athletes.find(p => p.id === second.athleteId)!));
  tick(100);
  expect(b.all("REVEAL_CARD_SHOW")).toHaveLength(2);
  tick(b.data.expiresAt! - Date.now());
  expect(b.all("REVEAL_CARD_SHOW").at(-1)?.cardIndex).toBe(2);
  a.act({ type: "SKIP_DRAFT_REVEAL" });
  expect(b.state.phase).toBe("DRAFT_1_REVEAL");
  a.act({ type: "SKIP_DRAFT_REVEAL" });
  expect(b.state.phase).toBe("DRAFT_1_PICKING");
  expect(b.all("REVEAL_SKIPPED")).toHaveLength(1);
});

function advanceReveal(peer: Peer, draftNumber: 1 | 2) {
  const count = peer.all("REVEAL_CARD_SHOW").at(-1)!.totalCards;
  for (let cardIndex = 0; cardIndex < count; cardIndex++) {
    const card = peer.all("REVEAL_CARD_SHOW").at(-1)!;
    expect(card).toMatchObject({ draftNumber, cardIndex });
    const athlete = athletes.find(a => a.id === card.athleteId)!;
    const length = athlete.name.length + 2 + athlete.ttsSummary.length;
    const duration = Math.min(8500, Math.max(4200, 1800 + length * 80));
    expect(peer.data.expiresAt).toBe(Date.now() + duration);
    tick(duration - 1);
    expect(peer.state.phase).toBe(`DRAFT_${draftNumber}_REVEAL`);
    expect(peer.all("REVEAL_CARD_SHOW").at(-1)).toBe(card);
    tick(1);
  }
  expect(peer.state.phase).toBe(`DRAFT_${draftNumber}_PICKING`);
}

it("sustituye el reloj de la presentación omitida y calcula cada carta del segundo draft", () => {
  const { a, b } = start();
  rollOrder([a, b]);
  tick(1500);
  pickDraft([a, b]);
  rollOrder([a, b]);
  advanceReveal(b, 2);
  expect(b.draftTurn.expiresAt).toBe(Date.now() + 25_000);
});

it("pausa AFK en lobby y reveal, avanza cada carta, elige a 25 s y reinicia el aviso con PING_ALIVE", () => {
  const a = create();
  const b = join(a);
  tick(120_000);
  expect(a.all("AFK_WARNING")).toHaveLength(0);
  a.act({ type: "START_MATCH" });
  rolls.push(6, 1);
  tick(20_000);
  expect(a.state.phase).toBe("DRAFT_1_REVEAL");
  expect(a.data.game).not.toHaveProperty("firstDraftPool");
  expect(a.data.game).not.toHaveProperty("draft.pool");
  expect(() => b.act({ type: "SKIP_DRAFT_REVEAL" })).toThrow();
  advanceReveal(a, 1);
  expect(a.draftTurn).toMatchObject({ activePickerId: a.id, expiresAt: Date.now() + 25_000 });
  expect(() => b.act({ type: "CONFIRM_DRAFT_PICK", athleteId: "ath_01" })).toThrow();
  tick(24_999);
  expect(a.all("AFK_WARNING")).toHaveLength(0);
  expect(a.all("DRAFT_PICK_CONFIRMED")).toHaveLength(0);
  tick(1);
  expect(a.all("DRAFT_PICK_CONFIRMED")).toMatchObject([{ playerId: a.id, autoPicked: true }]);
  expect(a.draftTurn.activePickerId).toBe(b.id);
  expect(a.all("AFK_WARNING")).toHaveLength(1);
  for (const p of [a, b]) p.act({ type: "PING_ALIVE" });
  tick(25_000);
  expect(a.all("PLAYER_KICKED_AFK")).toHaveLength(0);
  expect(a.all("DRAFT_PICK_CONFIRMED")).toHaveLength(2);
});

it("oculta elecciones incluso al reconectar y revela a los 20 s sin alargar la selección por respuestas parciales", () => {
  const a = create();
  const b = join(a);
  lineup([a, b]);
  expect(a.all("REVEAL_SKIPPED").map(e => e.draftNumber)).toEqual([1, 2]);
  const start = Date.now();
  tick(7_000);
  expect(() => b.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_02" })).toThrow();
  a.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_02" });
  expect(() => a.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_04" })).toThrow();
  expect(a.data.game).toMatchObject({ selection: "ath_02", confirmedIds: [a.id] });
  rooms.disconnect(b);
  const back = new Peer();
  rooms.reconnect(back, a.state.roomCode, b.token);
  for (const p of [b, back]) {
    expect(p.data.expiresAt).toBe(start + 20_000);
    expect(p.data.game).not.toHaveProperty("selections");
    expect(p.data.game).toMatchObject({ confirmedIds: [a.id] });
    expect(p.data.game).not.toHaveProperty("selection", "ath_02");
    expect(p.data.game.players.every(player => !player.usedAthleteIds.length)).toBe(true);
  }
  tick(12_999);
  expect(a.all("RACE_LINEUP_REVEALED")).toHaveLength(0);
  tick(1);
  expect(back.all("RACE_LINEUP_REVEALED")).toMatchObject([
    { raceNumber: 1, assignments: { [a.id]: "ath_02", [b.id]: "ath_03" } },
  ]);
  finishIntro(back);
  expect(back.all("POWER_DECISION_PROMPT")).toHaveLength(0);
  expect(back.data.game).toMatchObject({ race: { pendingPrompt: null, decidingPlayerId: a.id } });
  expect(back.data.game).not.toHaveProperty("race.turn");
  expect(a.prompt).toMatchObject({ targetPlayerId: a.id, hook: "PRE_ROLL", expiresAt: Date.now() + 30_000 });
  expect(back.interaction).toBe(start);
});

it("respeta 30 s de decisión y 20 s de tirada además de las animaciones sin simular interacción", () => {
  const a = create();
  const b = join(a);
  lineup([a, b]);
  a.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_02" });
  b.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_03" });
  finishIntro(a);
  const start = Date.now();
  const choice = { type: "SUBMIT_POWER_DECISION", promptId: a.prompt.promptId, decision: "ROLL" } as const;
  expect(() => b.act(choice)).toThrow();
  expect(() => a.act({ ...choice, decision: "no" })).toThrow();
  expect(() => a.act({ type: "ROLL_TURN_DICE" })).toThrow();
  tick(29_999);
  expect(a.all("TURN_ROLL_PROMPT")).toHaveLength(0);
  tick(1);
  expect(a.data.game).toMatchObject({ race: { runners: [{ position: 5 }, { position: 0 }] } });
  const playback = Math.max(3000, b.all("ANIMATION_BATCH").at(-1)!.steps.reduce((ms, s) => ms + stepDurationMs(s), 0));
  expect(b.all("TURN_ROLL_PROMPT").at(-1)).toMatchObject({ activePlayerId: b.id, expiresAt: start + 50_000 + playback });
  expect(() => a.act({ type: "ROLL_TURN_DICE" })).toThrow();
  tick(playback + 19_999);
  expect(b.all("POWER_DECISION_PROMPT")).toHaveLength(0);
  tick(1);
  expect(b.data).toMatchObject({ lastTurnRoll: { playerId: b.id, baseRoll: 1, autoRolled: true } });
  expect(b.interaction).toBe(start - 7000);
  expect(b.prompt.hook).toBe("POST_ROLL");
  expect(a.all("POWER_DECISION_PROMPT")).toHaveLength(1);
  expect(b.prompt.expiresAt).toBe(Date.now() + 31_050);
  expect(b.data.expiresAt).toBe(b.prompt.expiresAt);
  tick(31_049);
  expect(b.all("PLAYER_KICKED_AFK")).toHaveLength(0);
  tick(1);
  expect(a.data.game).toMatchObject({ race: { runners: [{ position: 5 }, { position: 1, isTripped: false }] } });
  expect(a.interaction).toBe(start - 7000);
  expect(() => a.act(choice)).toThrow();
  a.act({ ...choice, promptId: a.prompt.promptId });
  expect(a.interaction).toBe(Date.now());
  tick(2_000);
  a.act({ type: "ROLL_TURN_DICE" });
  expect(a.data).toMatchObject({ lastTurnRoll: { playerId: a.id, baseRoll: 1, autoRolled: false } });
  expect(a.interaction).toBe(Date.now());
  expect(b.all("ANIMATION_BATCH").flatMap(e => e.steps).some(s => s.kind === "DICE_ROLLED")).toBe(true);
});

it.each([true, false])("el Canguro pierde exactamente un turno al levantarse tras reconectar (manual = %s)", manual => {
  const a = create();
  const b = join(a);
  lineup([a, b], ["ath_03", "ath_04"]);
  a.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_03" });
  b.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_04" });
  finishIntro(a);
  rolls.push(2, 4, 3, 5);
  expect(() => a.act({ type: "STAND_UP" })).toThrow(/tropiezo/);
  a.act({ type: "ROLL_TURN_DICE" });
  const jump = { type: "SUBMIT_POWER_DECISION", promptId: a.prompt.promptId, decision: true } as const;
  a.act(jump);
  expect(a.data.game).toMatchObject({ race: { activePlayerId: b.id, mustStandUp: false,
    runners: [{ position: 4, isTripped: true }, { position: 0 }] } });
  tick(b.data.expiresAt! - Date.now() - 20_000);
  const priorRollPrompts = a.all("TURN_ROLL_PROMPT").length;
  b.act({ type: "ROLL_TURN_DICE" });
  const playback = Math.max(1050 + 3000, b.all("ANIMATION_BATCH").at(-1)!.steps.reduce((ms, s) => ms + stepDurationMs(s), 0));
  const expiresAt = Date.now() + playback + 20_000;
  expect(a.all("TURN_ROLL_PROMPT")).toHaveLength(priorRollPrompts);
  expect(a.all("STAND_UP_PROMPT").at(-1)).toMatchObject({ activePlayerId: a.id, expiresAt });
  expect(b.all("STAND_UP_PROMPT").at(-1)).toEqual(a.all("STAND_UP_PROMPT").at(-1));
  expect(() => b.act({ type: "STAND_UP" })).toThrow(/turno/);
  expect(() => a.act({ type: "ROLL_TURN_DICE" })).toThrow(/levantarte/);
  expect(() => a.act(jump)).toThrow(/pendiente/);
  rooms.disconnect(a);
  tick(playback + 5000);
  const back = new Peer();
  rooms.reconnect(back, b.state.roomCode, a.token);
  expect(back.all("STAND_UP_PROMPT")).toMatchObject([{ activePlayerId: a.id, expiresAt }]);
  expect(back.all("TURN_ROLL_PROMPT")).toHaveLength(0);
  expect(back.all("POWER_DECISION_PROMPT")).toHaveLength(0);
  tick(expiresAt - Date.now() - 1);
  expect(back.data.game).toMatchObject({ race: { activePlayerId: a.id, mustStandUp: true } });
  if (manual) back.act({ type: "STAND_UP" });
  else tick(1);
  expect(back.interaction).toBe(manual ? Date.now() : a.interaction);
  expect(back.data.game).toMatchObject({ race: { activePlayerId: b.id, mustStandUp: false,
    runners: [{ position: 4, isTripped: false }, { position: 2 }] } });
  expect(back.all("ANIMATION_BATCH").at(-1)?.steps).toMatchObject([{ kind: "RUNNER_STOOD_UP", actorPlayerId: a.id }]);
  expect(() => back.act({ type: "STAND_UP" })).toThrow();
  expect(rolls).toEqual([3, 5]);
  b.act({ type: "ROLL_TURN_DICE" });
  back.act({ type: "ROLL_TURN_DICE" });
  expect(back.prompt).toMatchObject({ hook: "POST_ROLL", targetPlayerId: a.id });
  expect(rolls).toEqual([]);
});

it("acepta el poder durante el último segundo real y conserva la gracia tras PING y reconexión", () => {
  const a = create();
  const b = join(a);
  lineup([a, b]);
  a.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_02" });
  b.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_03" });
  finishIntro(a);
  a.act({ type: "SUBMIT_POWER_DECISION", promptId: a.prompt.promptId, decision: "ROLL" });
  rolls.push(2, 6);
  a.act({ type: "ROLL_TURN_DICE" });
  tick(1050 + 2 * 140);
  b.act({ type: "ROLL_TURN_DICE" });
  const { promptId, expiresAt } = b.prompt;
  expect(expiresAt).toBe(Date.now() + 1050 + 30_000);
  tick(12_000);
  b.act({ type: "PING_ALIVE" });
  expect(b.data.expiresAt).toBe(expiresAt);
  rooms.disconnect(b);
  const back = new Peer();
  rooms.reconnect(back, a.state.roomCode, b.token);
  expect(back.prompt).toMatchObject({ promptId, expiresAt });
  tick(expiresAt - Date.now() - 1);
  back.act({ type: "SUBMIT_POWER_DECISION", promptId, decision: "YES" });
  expect(back.data.game).toMatchObject({ race: { runners: [{ position: 2 }, { position: 12, isTripped: true }] } });
});

it("resuelve el último dado pendiente al salir el host y recompone el snake sin reutilizar el primer pool", () => {
  const a = create();
  const b = join(a);
  const c = join(a, "Cris");
  const d = join(a, "Dani");
  a.act({ type: "START_MATCH" });
  rollOrder([b, c, d]);
  a.act({ type: "LEAVE_MATCH" });
  expect(b.state.phase).toBe("DRAFT_1_REVEAL");
  expect(b.data.game).toMatchObject({ hostId: b.id });
  advanceByHost(b);
  const original = b.draftTurn.remainingPool;
  expect(original).toHaveLength(6);
  b.act({ type: "CONFIRM_DRAFT_PICK", athleteId: "ath_02" });
  const deadline = c.data.expiresAt;
  tick(3_000);
  b.act({ type: "LEAVE_MATCH" });
  expect(c.data.expiresAt).toBe(deadline);
  expect(c.draftTurn.remainingPool).toHaveLength(4);
  for (const p of [c, d, d, c]) {
    p.act({ type: "CONFIRM_DRAFT_PICK", athleteId: c.draftTurn.remainingPool[0] as AthleteId });
  }
  rollOrder([c, d]);
  advanceByHost(c);
  expect(c.draftTurn.remainingPool.every(id => !original.includes(id))).toBe(true);
  expect(d.all("MATCH_ABORTED")).toHaveLength(0);
});

it.each([true, false])("mantiene los plazos ante Garrapata pegada al Guepardo dormido (se suelta = %s)", detach => {
  const a = create();
  const b = join(a);
  poolIndexes.push(0, 17);
  lineup([a, b], ["ath_01", "ath_19"]);
  a.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_01" });
  b.act({ type: "SELECT_RACE_ATHLETE", athleteId: "ath_19" });
  finishIntro(a);
  rolls.push(1, 3);
  for (const p of [a, b]) p.act({ type: "ROLL_TURN_DICE" });
  expect(b.prompt.hook).toBe("ON_SHARE_TILE");
  tick(b.prompt.expiresAt - Date.now());
  expect(b.prompt.hook).toBe("ON_TURN_START");
  if (detach) {
    b.act({ type: "SUBMIT_POWER_DECISION", promptId: b.prompt.promptId, decision: true });
    b.act({ type: "ROLL_TURN_DICE" });
    expect(a.data.game).toMatchObject({ race: { runners: [{ position: 3 }, { position: 4, attachedToPlayerId: null }] } });
  } else {
    a.act({ type: "PING_ALIVE" });
    tick(b.prompt.expiresAt - Date.now());
    expect(b.all("AFK_WARNING")).toHaveLength(0);
    expect(a.state.phase).toBe("RACE_ACTIVE");
    expect(a.all("PLAYER_KICKED_AFK")).toHaveLength(0);
  }
});

it("continúa al salir el último por elegir o el dueño de un poder, y cancela de inmediato con un solo corredor", () => {
  const a = create();
  const b = join(a);
  const c = join(a, "Cris");
  const d = join(a, "Dani");
  lineup([a, b, c, d]);
  for (const p of [a, b, c]) {
    const athleteId = p.data.game.players.find(player => player.playerId === p.id)!.team[0]!;
    p.act({ type: "SELECT_RACE_ATHLETE", athleteId });
  }
  d.act({ type: "LEAVE_MATCH" });
  finishIntro(a);
  expect(a.prompt.athleteId).toBe("ath_02");
  a.act({ type: "LEAVE_MATCH" });
  expect(b.data.game).toMatchObject({ race: {
    activePlayerId: b.id, pendingPrompt: null, runners: [{ playerId: b.id }, { playerId: c.id }],
  } });
  b.act({ type: "ROLL_TURN_DICE" });
  expect(b.prompt.athleteId).toBe("ath_03");
  c.act({ type: "LEAVE_MATCH" });
  expect(b.state.phase).toBe("MATCH_ABORTED");
  expect(b.all("PLAYER_LEFT").map(e => e.playerId)).toEqual([d.id, a.id, c.id]);
  expect(b.all("MATCH_ABORTED")).toMatchObject([{ reason: "NOT_ENOUGH_PLAYERS" }]);
  expect(b.all("PLAYER_KICKED_AFK")).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});

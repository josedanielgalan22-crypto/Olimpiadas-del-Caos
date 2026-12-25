import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRace, type TournamentPlayer } from "@olimpiadas/engine";
import { chaosSpinMs, type ActivePowerPrompt, type AnimationStep, type AthleteId, type BotPersonality,
  type MatchSettings, type ServerEvent, type TournamentAward, type Totals } from "@olimpiadas/shared";
import { botDecision } from "../src/bots.js";
import { commandSchema, type Command } from "../src/commands.js";
import { RoomManager, seededChaos, type Connection } from "../src/roomManager.js";
import { recordStats } from "../src/raceStats.js";

let rooms: RoomManager;
const cosmetics = { avatarId: "av_star", colorId: "col_red" };
const config = { type: "SET_MATCH_SETTINGS", circuit: "board_ice", chaosEnabled: true } as const;

class Client implements Connection {
  state!: Extract<ServerEvent, { type: "ROOM_STATE_SYNC" }>;
  token = "";
  steps: AnimationStep[] = [];
  picks: string[] = [];
  warnings = 0;
  kicked = false;
  disconnect = vi.fn();
  send(event: ServerEvent) {
    if (event.type === "ROOM_STATE_SYNC") {
      this.state = structuredClone(event);
      this.token = this.info.sessionToken ?? this.token;
    }
    if (event.type === "ANIMATION_BATCH") this.steps.push(...event.steps);
    if (event.type === "DRAFT_PICK_CONFIRMED" && !event.autoPicked) this.picks.push(event.playerId);
    if (event.type === "AFK_WARNING") this.warnings++;
    if (event.type === "PLAYER_KICKED_AFK") this.kicked = true;
  }
  get info() {
    return this.state.payload as {
      selfId: string; settings: MatchSettings; sessionToken?: string; expiresAt: number; chaosEndsAt: number;
      totals: Record<string, Totals>; awards: TournamentAward[];
      game: {
        players: TournamentPlayer[]; dice?: { groups: string[][] }; rolledIds: string[];
        draft?: { remainingPool: AthleteId[]; pickOrder: string[] }; selection?: AthleteId;
        race?: { roundNumber: number; activePlayerId: string; boardId: string; chaosEvent?: string;
          mustStandUp: boolean; decidingPlayerId: string | null; pendingPrompt: ActivePowerPrompt | null };
        podium: string[]; raceResults: { race: { boardId: string } }[];
      };
    };
  }
  act(command: Command) { rooms.command(this, command); }
  bot(personality: BotPersonality = "KAMIKAZE") { this.act({ type: "ADD_BOT", personality }); }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
  const dice = seededChaos(1729);
  rooms = new RoomManager({ randomInt: (min, max) => min === 1 ? dice.randomInt(min,max) : min,
    chaos: { randomInt: () => 1 } });
});
afterEach(() => { rooms.dispose(); vi.useRealTimers(); });

function create() {
  const host = new Client();
  host.act({ type: "CREATE_ROOM", playerName: "Ada", ...cosmetics });
  return host;
}

it("valida los comandos, limita a seis y mantiene bots, circuito y permisos al migrar el host", () => {
  const a = create();
  expect(a.info.settings).toEqual({ circuit: "board_chaos", chaosEnabled: true });
  expect(commandSchema.safeParse({ type: "ADD_BOT", personality: "ROOT" }).success).toBe(false);
  expect(commandSchema.safeParse({ ...config, circuit: "board_x" }).success).toBe(false);
  expect(commandSchema.safeParse({ type: "ADD_BOT", personality: "ESTRATEGA", isHost: true }).success).toBe(false);
  a.bot();
  const b = new Client();
  b.act({ type: "JOIN_ROOM", roomCode: a.state.roomCode, playerName: "Bea", ...cosmetics });
  const botId = a.state.players[1]!.playerId;
  expect(() => b.bot()).toThrow(/anfitrión/);
  expect(() => b.act(config)).toThrow(/anfitrión/);
  expect(() => b.act({ type: "REMOVE_BOT", botId })).toThrow(/anfitrión/);
  expect(() => a.act({ type: "REMOVE_BOT", botId: b.info.selfId })).toThrow(/inexistente/);
  a.act({ type: "REMOVE_BOT", botId });
  a.act({ ...config, chaosEnabled: false });
  expect(b.info.settings).toEqual({ circuit: "board_ice", chaosEnabled: false });
  for (let i=0; i<4; i++) a.bot("SABOTEADOR");
  expect(() => a.bot()).toThrow(/llena/);
  a.act({ type: "LEAVE_MATCH" });
  expect(b.state.players.find(p => p.isHost)?.playerId).toBe(b.info.selfId);
  b.bot("ESTRATEGA");
  expect(b.state.players).toHaveLength(6);
  expect(new Set(b.state.players.map(p => p.name)).size).toBe(6);
  b.act({ type: "START_MATCH" });
  expect(() => b.bot()).toThrow(/lobby/);
  expect(() => b.act(config)).toThrow(/lobby/);
  vi.advanceTimersByTime(799);
  expect(b.info.game.rolledIds).toHaveLength(0);
  vi.advanceTimersByTime(401);
  expect(b.info.game.rolledIds).toHaveLength(5);
  const code = b.state.roomCode;
  b.act({ type: "LEAVE_MATCH" });
  expect(vi.getTimerCount()).toBe(0);
  expect(() => rooms.reconnect(new Client(), code, b.token)).toThrow();
  expect(() => new Client().act({ type: "JOIN_ROOM", roomCode: code, playerName: "C", ...cosmetics })).toThrow(/inexistente/);
});

it("libera la reserva de conexión si el único humano no regresa al lobby", () => {
  const a = create();
  a.bot();
  rooms.disconnect(a);
  vi.advanceTimersByTime(60_000);
  expect(vi.getTimerCount()).toBe(0);
  expect(() => rooms.reconnect(new Client(), a.state.roomCode, a.token)).toThrow();
});

it("no reserva asientos para bots ni les aplica AFK, y cierra al expulsar al último humano", () => {
  const a = create();
  a.bot();
  a.bot();
  a.act({ type: "START_MATCH" });
  vi.advanceTimersByTime(600_000);
  expect(a.warnings).toBe(1);
  expect(a.disconnect).toHaveBeenCalledOnce();
  expect(a.state.players.filter(p => p.isBot)).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
  expect(() => rooms.reconnect(new Client(), a.state.roomCode, a.token)).toThrow();
});

// Automatiza solo el asiento humano de la prueba. El servidor decide todas las acciones de los bots.
function manual(a: Client): Command | undefined {
  const { selfId: id, game } = a.info;
  const { race, draft, dice } = game;
  if (dice && dice.groups.some(g => g.length > 1 && g.includes(id)) && !game.rolledIds.includes(id)) {
    return { type: "ROLL_ORDER_DICE" };
  }
  if (a.state.phase.endsWith("_REVEAL")) return { type: "SKIP_DRAFT_REVEAL" };
  if (draft && draft.pickOrder[draft.pickOrder.length - draft.remainingPool.length] === id) {
    return { type: "CONFIRM_DRAFT_PICK", athleteId: draft.remainingPool[0]! };
  }
  if (a.state.phase === "RACE_LINEUP_SELECT" && !game.selection) {
    const me = game.players.find(p => p.playerId === id)!;
    return { type: "SELECT_RACE_ATHLETE", athleteId: me.team.find(t => !me.usedAthleteIds.includes(t))! };
  }
  if (race?.pendingPrompt) {
    return { type: "SUBMIT_POWER_DECISION", promptId: race.pendingPrompt.promptId,
      decision: race.pendingPrompt.options[0]!.id };
  }
  if (race?.activePlayerId === id && !race.decidingPlayerId) {
    return { type: race.mustStandUp ? "STAND_UP" : "ROLL_TURN_DICE" };
  }
}

it("torneo en solitario, draft doble, decisiones, tropiezos, alertas, reconexión y premios", () => {
  const a = create();
  a.act(config);
  a.bot("KAMIKAZE");
  a.bot("ESTRATEGA");
  a.bot("SABOTEADOR");
  const bots = a.state.players.filter(p => p.isBot).map(p => p.playerId);
  a.act({ type: "START_MATCH" });
  let reconnected = false;
  for (let i=0; i<2000 && a.state.phase !== "TOURNAMENT_PODIUM"; i++) {
    a.act({ type: "PLAYER_ACTIVITY" });
    if (a.info.chaosEndsAt > Date.now()) {
      if (!reconnected) {
        vi.advanceTimersByTime(a.info.chaosEndsAt - Date.now() - chaosSpinMs + 1);
        expect(() => a.act({ type: "ROLL_TURN_DICE" })).toThrow(/ruleta/);
        const before = a.steps.length;
        rooms.disconnect(a);
        rooms.reconnect(a, a.state.roomCode, a.token);
        expect(a.steps).toHaveLength(before);
        expect(a.info.game.race).toMatchObject({ boardId: "board_ice", roundNumber: 3, chaosEvent: "WET" });
        expect(a.info.settings.circuit).toBe("board_ice");
        reconnected = true;
      }
      vi.advanceTimersByTime(a.info.chaosEndsAt - Date.now());
    }
    const command = manual(a);
    if (command) a.act(command);
    else vi.advanceTimersToNextTimer();
  }
  expect(a.state.phase).toBe("TOURNAMENT_PODIUM");
  expect(reconnected).toBe(true);
  expect(a.kicked).toBe(false);
  expect(a.info.game.raceResults.map(r => r.race.boardId)).toEqual(Array(4).fill("board_ice"));
  expect(a.info.game.podium).toHaveLength(4);
  expect(a.info.awards).toHaveLength(3);
  for (const id of bots) {
    expect(a.picks.filter(p => p === id)).toHaveLength(4);
    expect(a.info.totals[id]!.rolls).toBeGreaterThan(3);
    expect(a.info.totals[id]!.powers).toBeGreaterThan(0);
  }
  expect(a.steps.some(s => s.kind === "RUNNER_STOOD_UP" && bots.includes(s.actorPlayerId))).toBe(true);
  expect(a.steps.some(s => s.kind === "POWER_TRIGGERED" && s.athleteId === "ath_03" && bots.includes(s.actorPlayerId))).toBe(true);
  expect(a.steps.filter(s => s.kind === "CHAOS_ALERT").every(s => s.roundNumber! % 3 === 0)).toBe(true);
  a.act({ type: "REQUEST_REMATCH" });
  vi.advanceTimersByTime(65_000);
  expect(a.state.players).toHaveLength(4);
  expect(vi.getTimerCount()).toBe(0);
});

it("el saboteador apunta al líder y el estratega reserva el ataque si no hay ventaja", () => {
  const state = createRace("board_normal", ["a","b","c"], { a: "ath_20", b: "ath_33", c: "ath_25" });
  state.runners[2]!.position = 4;
  state.pendingPrompt = {
    type: "PICK_RIVAL", promptId: "1", promptText: "", targetPlayerId: "a", hook: "PRE_ROLL",
    expiresAt: 30_000, athleteId: "ath_20", options: ["b","c","SKIP_POWER"].map(id => ({ id, label: id })),
  };
  expect(botDecision(state, "SABOTEADOR", seededChaos(1))).toBe("c");
  expect(botDecision(state, "ESTRATEGA", seededChaos(1))).toBe("SKIP_POWER");
  state.runners[2]!.position = 9;
  expect(botDecision(state, "ESTRATEGA", seededChaos(1))).toBe("c");
});

it("ni el bot kamikaze repite automáticamente una ruta de cinco pasos a la misma bomba", () => {
  const race = createRace("board_mine", ["a","b"], { a: "ath_02", b: "ath_33" });
  race.pendingPrompt = {
    type: "CHOOSE_OPTION", promptId: "1", promptText: "", targetPlayerId: "a", hook: "PRE_ROLL",
    expiresAt: 30_000, athleteId: "ath_02", options: ["FIXED_5","ROLL"].map(id => ({ id, label: id })),
  };
  expect(botDecision(race, "KAMIKAZE", seededChaos(1))).toBe("FIXED_5");
  race.runners[0]!.position = 10;
  expect(botDecision(race, "KAMIKAZE", seededChaos(1))).toBe("ROLL");
});

it("las estadísticas conservan caras físicas y el importe exacto de Fiebre del Oro", () => {
  const stats = {};
  const data = { actorPlayerId: "a", toastText: "", feedText: "" };
  recordStats(stats, { boardId: "board_turbo", raceNumber: 1 }, [
    { ...data, kind: "DICE_ROLLED", stepId: "1", diceValues: [1], effectiveDice: [6] },
    { ...data, kind: "TILE_TRIGGERED", stepId: "2", tileType: "BONUS_PT", fromTile: 6 },
    { ...data, kind: "POINTS_AWARDED", stepId: "3", tileType: "BONUS_PT", deltaPoints: 2 },
  ]);
  expect(stats).toMatchObject({ 1: { a: { tilePoints: 2, rolls: 1, ones: 1 } } });
});

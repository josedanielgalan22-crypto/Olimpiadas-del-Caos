import { randomBytes, randomInt, randomUUID } from "node:crypto";
import {
  createRngProvider, createTournament, pendingAction, playerView, selectAwards, tournamentTotals, transition, type EngineEvent, type RngProvider,
  type TournamentAction, type TournamentState, type Transition,
} from "@olimpiadas/engine";
import {
  allowsEmotes, emoteCooldownMs, playerTitleSchema, sprintIndex, teamNameSchema, tournamentConfig,
  type Emote, type LobbyPlayer, type MatchSettings, type ServerEvent, type TournamentStats,
} from "@olimpiadas/shared";
import { botAction, makeBot } from "./bots.js";
import { recordStats } from "./raceStats.js";
import { CommandError, type Command } from "./commands.js";
import { SessionTimers } from "./sessionTimers.js";

export interface Connection {
  send(event: ServerEvent): void;
  disconnect(): void;
}

interface Seat {
  player: LobbyPlayer;
  lastEmoteAt?: number;
  emotesSent?: number;
  sessionToken?: string;
  connection: Connection | null;
}

interface Room {
  settings: MatchSettings;
  rng: RngProvider;
  code: string;
  seats: Map<string, Seat>;
  timers: SessionTimers;
  game: TournamentState | null;
  aborted: boolean;
  stats: TournamentStats;
  tournamentId?: string;
  sprintRace?: number;
  lastTurnRoll: Extract<EngineEvent, { type: "TURN_ROLLED" }> | null;
}

const abortEvent = {
  type: "MATCH_ABORTED", reason: "NOT_ENOUGH_PLAYERS",
  message: "Partida cancelada: se necesitan al menos 2 jugadores para continuar",
} as const;

const defaultRng: RngProvider = { randomInt: (min, max) => randomInt(min, max + 1) };

// Un flujo por sala. La ruleta no cambia los resultados del dado ni el orden del draft.
export function seededChaos(seed: number) {
  return createRngProvider(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  });
}

function generateCode() {
  return Array.from({ length: 4 }, () => String.fromCharCode(65 + randomInt(26))).join("");
}

function broadcast(room: Room, event: ServerEvent) {
  for (const seat of room.seats.values()) seat.connection?.send(event);
}

function cooldown(seat: Seat, now: number) {
  return seat.lastEmoteAt === undefined ? 0 : Math.max(0, seat.lastEmoteAt + emoteCooldownMs - now);
}

// Como máximo una reacción por lote. Viaja en el paso en directo, nunca en la
// instantánea de reconexión. El azar social no consume el generador de la partida.
export function botFeedback(batch: Extract<ServerEvent, { type: "ANIMATION_BATCH" }>,
  seats: Iterable<Seat>, now: number, rng: RngProvider) {
  const index = batch.steps.findIndex(s => s.kind === "TILE_TRIGGERED" && s.tileType === "RESET_START" ||
    s.kind === "RUNNER_MOVED" && (s.moveStyle === "SWAP" || s.toTile === 30));
  if (index < 0) return batch;
  const bots = [...seats].filter(seat => seat.player.isBot && !cooldown(seat, now));
  if (!bots.length || rng.randomInt(1, 100) > 18) return batch;
  const bot = bots[rng.randomInt(0, bots.length - 1)]!;
  const { playerId } = bot.player;
  const step = batch.steps[index]!;
  const self = step.actorPlayerId === playerId;
  const emote: Emote = step.moveStyle === "SWAP" ? (self ? "🤬" : "🤡") :
    step.tileType === "RESET_START" ? (self ? "💀" : "😂") : (self ? "🔥" : "👏");
  bot.lastEmoteAt = now;
  const steps = batch.steps.slice();
  steps[index] = { ...step, botReaction: { playerId, emote } };
  return { ...batch, steps };
}

function sendPrompt(room: Room, seat: Seat) {
  const { game, timers } = room;
  if (!game || !timers.deadline || !seat.connection) return;
  const { expiresAt } = timers.deadline;
  const pending = pendingAction(game);
  if ("cardIndex" in game) {
    seat.connection.send({
      type: "REVEAL_CARD_SHOW", draftNumber: game.draft.draftNumber, cardIndex: game.cardIndex,
      totalCards: game.draft.pool.length, athleteId: game.draft.pool[game.cardIndex]!,
    });
  } else if (pending?.type === "ORDER_ROLL_TIMEOUT" && "dice" in game && game.dice) {
    seat.connection.send({
      type: "ORDER_ROLL_PROMPT", eligiblePlayerIds: pending.playerIds,
      roundNumber: game.dice.rollRounds.length + 1, expiresAt,
    });
  } else if (pending?.type === "DRAFT_PICK_TIMEOUT" && "draft" in game) {
    seat.connection.send({
      type: "DRAFT_TURN_CHANGED", activePickerId: pending.playerIds[0], remainingPool: game.draft.remainingPool, expiresAt,
    });
  } else if (game.phase === "RACE_ACTIVE") {
    const { pendingPrompt, activePlayerId, isExtraTurn } = game.race;
    if (pending?.type === "STAND_UP_TIMEOUT") {
      seat.connection.send({ type: "STAND_UP_PROMPT", activePlayerId, isExtraTurn, expiresAt });
    } else if (!pendingPrompt) {
      seat.connection.send({ type: "TURN_ROLL_PROMPT", activePlayerId, isExtraTurn, expiresAt });
    } else if (pendingPrompt.targetPlayerId === seat.player.playerId) {
      seat.connection.send({ type: "POWER_DECISION_PROMPT", prompt: pendingPrompt });
    }
  }
}

function visibleGame(game: TournamentState | null, id: string) {
  if (!game) return null;
  const { firstDraftPool, raceResults, ...visible } = playerView(game, id);
  // En carrera no reenviar todos los gráficos anteriores con cada tirada.
  const view = { ...visible, raceResults: raceResults.map((result, index) => {
    if (game.phase === "TOURNAMENT_PODIUM" ||
        (game.phase === "RACE_RESULTS" && index === raceResults.length - 1)) return result;
    const { history, ...race } = result.race;
    return { ...result, race };
  }) };
  if ("dice" in game && game.dice && Object.hasOwn(game.dice.pendingRolls, id)) {
    return { ...view, ownRoll: game.dice.pendingRolls[id] };
  }
  if ("cardIndex" in view) {
    const { draft, cardIndex } = view;
    return { ...view, draft: {
      draftNumber: draft.draftNumber, totalCards: draft.pool.length, revealed: draft.pool.slice(0, cardIndex + 1),
    } };
  }
  return view;
}

function sync(room: Room, initial?: Seat, recipients: Iterable<Seat> = room.seats.values()) {
  const players = Array.from(room.seats.values(), seat => seat.player);
  const totals = room.game ? tournamentTotals(room.game, room.stats) : undefined;
  const awards = room.game?.phase === "TOURNAMENT_PODIUM" && totals ? selectAwards(room.game.podium, totals) : undefined;
  for (const seat of recipients) {
    if (!seat.connection) continue;
    const selfId = seat.player.playerId;
    seat.connection.send({
      type: "ROOM_STATE_SYNC", roomCode: room.code, players,
      phase: room.aborted ? "MATCH_ABORTED" : room.game?.phase ?? "LOBBY",
      payload: {
        selfId, ...(initial === seat && { sessionToken: seat.sessionToken, emoteWaitMs: cooldown(seat, Date.now()) }),
        game: visibleGame(room.game, selfId), expiresAt: room.timers.deadline?.expiresAt ?? null,
        serverTime: Date.now(), lastTurnRoll: room.lastTurnRoll, stats: room.stats, totals, awards,
        tournamentId: room.tournamentId, emotesSent: seat.emotesSent ?? 0,
        sprintStarted: room.game?.phase === "RACE_ACTIVE" && room.game.race.raceNumber === room.sprintRace,
        settings: room.settings, chaosEndsAt: room.timers.chaosEndsAt,
        afkSecondsRemaining: room.timers.warning(selfId, Date.now()) ?? null,
      },
    });
  }
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly connections = new Map<Connection, { room: Room; seat: Seat }>();

  constructor(private readonly rng: RngProvider = defaultRng, private readonly socialRng: RngProvider = defaultRng) {}

  private createRoom(): Room {
    let code = generateCode();
    while (this.rooms.has(code)) code = generateCode();
    const room: Room = {
      settings: { circuit: "board_chaos", chaosEnabled: true },
      rng: { randomInt: (min, max) => this.rng.randomInt(min, max),
        chaos: this.rng.chaos ?? (this.rng === defaultRng ? seededChaos(randomInt(2 ** 32)) : this.rng) },
      code, seats: new Map(), game: null, aborted: false, lastTurnRoll: null, stats: {},
      timers: new SessionTimers(() => this.expire(room, Date.now())),
    };
    this.rooms.set(code, room);
    return room;
  }

  private join(connection: Connection, cmd: Extract<Command, { type: "CREATE_ROOM" | "JOIN_ROOM" }>, now: number) {
    if (this.connections.has(connection)) throw new CommandError("ALREADY_JOINED", "Ya tienes un asiento");
    const teamName = teamNameSchema.parse(cmd.teamName ?? "");
    const playerTitle = playerTitleSchema.parse(cmd.playerTitle ?? "");
    const room = cmd.type === "CREATE_ROOM" ? this.createRoom() : this.rooms.get(cmd.roomCode);
    if (room && !room.game && cmd.type === "JOIN_ROOM") this.expire(room, now);
    if (!room || !this.rooms.has(room.code)) throw new CommandError("ROOM_NOT_FOUND", "Sala inexistente");
    if (room.game || room.aborted) throw new CommandError("ROOM_CLOSED", "La partida ya ha comenzado");
    if (room.seats.size >= tournamentConfig.maxPlayers) throw new CommandError("ROOM_FULL", "La sala está llena");
    const player: LobbyPlayer = {
      ...(teamName && { teamName }),
      ...(playerTitle && { playerTitle }),
      playerId: randomUUID(), name: cmd.playerName, avatarId: cmd.avatarId, colorId: cmd.colorId,
      connected: true, isHost: !room.seats.size, lastInteractionAt: now, totalPoints: 0,
    };
    const seat = { player, sessionToken: randomBytes(32).toString("base64url"), connection };
    room.seats.set(player.playerId, seat);
    this.connections.set(connection, { room, seat });
    room.timers.reset(player.playerId, now);
    sync(room, seat);
  }

  reconnect(connection: Connection, code: string, token: string) {
    const now = Date.now();
    const room = this.rooms.get(code);
    if (room) this.expire(room, now);
    const seat = room && [...room.seats.values()].find(s => !s.player.isBot && s.sessionToken === token);
    if (!room || !seat || seat.connection || this.connections.has(connection)) {
      throw new CommandError("INVALID_SESSION", "Sesión inexistente, caducada o ya conectada");
    }
    seat.connection = connection;
    seat.player.connected = true;
    room.timers.reconnected(seat.player.playerId);
    room.timers.schedule(now);
    this.connections.set(connection, { room, seat });
    sync(room, seat);
    sendPrompt(room, seat);
    const secondsRemaining = room.timers.warning(seat.player.playerId, now);
    if (secondsRemaining) connection.send({ type: "AFK_WARNING", secondsRemaining });
  }

  disconnect(connection: Connection) {
    const binding = this.connections.get(connection);
    if (!binding) return;
    this.connections.delete(connection);
    binding.seat.connection = null;
    binding.seat.player.connected = false;
    const now = Date.now();
    binding.room.timers.reserveOfflineSeat(binding.seat.player.playerId, now);
    binding.room.timers.schedule(now);
    sync(binding.room);
  }

  command(connection: Connection, cmd: Command) {
    const now = Date.now();
    if (cmd.type === "CREATE_ROOM" || cmd.type === "JOIN_ROOM") return this.join(connection, cmd, now);
    const binding = this.connections.get(connection);
    if (!binding) throw new CommandError("NO_SESSION", "Se necesita una sesión");
    const { room, seat } = binding;
    if (cmd.type === "SEND_EMOTE" && cooldown(seat, now)) return;
    const expired = this.expire(room, now);
    if (seat.connection !== connection) throw new CommandError("NO_SESSION", "La sesión ha terminado");
    const { playerId, isHost } = seat.player;
    if (cmd.type === "LEAVE_MATCH") return this.leave(room, seat, false, now);
    if (cmd.type === "PLAYER_ACTIVITY" || cmd.type === "PING_ALIVE" || cmd.type === "SEND_EMOTE") {
      if (cmd.type === "SEND_EMOTE" && (!room.game || !allowsEmotes(room.game.phase))) return;
      // Solo reiniciar presencia. El vencimiento de la acción se conserva, incluso en el último ms.
      const wasWarned = this.interact(room, seat, now);
      room.timers.schedule(now);
      if (cmd.type === "PING_ALIVE") return sync(room, undefined, [seat]);
      if (wasWarned) connection.send({ type: "AFK_CLEARED" });
      if (cmd.type === "SEND_EMOTE") {
        seat.lastEmoteAt = now;
        seat.emotesSent = (seat.emotesSent ?? 0) + 1;
        broadcast(room, { type: "EMOTE", playerId, emote: cmd.emote });
      }
      return;
    }
    if (expired) throw new CommandError("ACTION_EXPIRED", "La acción ha caducado");
    if (["START_MATCH", "SKIP_DRAFT_REVEAL", "REQUEST_REMATCH", "ADD_BOT", "REMOVE_BOT", "SET_MATCH_SETTINGS"]
      .includes(cmd.type) && !isHost) {
      throw new CommandError("HOST_ONLY", "Solo puede hacerlo el anfitrión");
    }
    const before = room.game;
    switch (cmd.type) {
      case "SET_MATCH_SETTINGS":
      case "ADD_BOT":
      case "REMOVE_BOT": {
        if (before || room.aborted) throw new CommandError("INVALID_PHASE", "Solo se puede configurar en el lobby");
        if (cmd.type === "SET_MATCH_SETTINGS") {
          room.settings = { circuit: cmd.circuit, chaosEnabled: cmd.chaosEnabled };
        } else if (cmd.type === "ADD_BOT") {
          if (room.seats.size >= tournamentConfig.maxPlayers) throw new CommandError("ROOM_FULL", "La sala está llena");
          const bot = makeBot(Array.from(room.seats.values(), s => s.player), randomUUID(), cmd.personality, now);
          room.seats.set(bot.playerId, { player: bot, connection: null });
        } else {
          if (!room.seats.get(cmd.botId)?.player.isBot) throw new CommandError("INVALID_BOT", "Bot inexistente");
          room.seats.delete(cmd.botId);
        }
        this.interact(room, seat, now);
        return sync(room);
      }
      case "UPDATE_PLAYER_TITLE": {
        if (before || room.aborted) throw new CommandError("INVALID_PHASE", "Solo puedes cambiar en el lobby");
        const title = playerTitleSchema.parse(cmd.playerTitle);
        if (title) seat.player.playerTitle = title;
        else delete seat.player.playerTitle;
        this.interact(room, seat, now);
        return sync(room);
      }
      case "UPDATE_TEAM_NAME": {
        if (before || room.aborted) throw new CommandError("INVALID_PHASE", "Solo puedes cambiar en el lobby");
        const teamName = teamNameSchema.parse(cmd.teamName);
        if (teamName) seat.player.teamName = teamName;
        else delete seat.player.teamName;
        this.interact(room, seat, now);
        return sync(room);
      }
      case "UPDATE_COSMETICS":
        if (before || room.aborted) throw new CommandError("INVALID_PHASE", "Solo puedes cambiar en el lobby");
        seat.player.avatarId = cmd.avatarId;
        seat.player.colorId = cmd.colorId;
        this.interact(room, seat, now);
        return sync(room);
      case "START_MATCH": {
        if (before || room.aborted) throw new CommandError("INVALID_PHASE", "La partida ya ha comenzado");
        if ([...room.seats.values()].filter(s => s.connection || s.player.isBot).length < tournamentConfig.minPlayers) {
          throw new CommandError("NOT_ENOUGH_PLAYERS", "Se necesitan al menos dos jugadores conectados");
        }
        const lobby = createTournament([...room.seats.keys()], playerId, room.settings);
        room.tournamentId = randomUUID();
        delete room.sprintRace;
        for (const participant of room.seats.values()) participant.emotesSent = 0;
        this.interact(room, seat, now);
        return this.commit(room, transition(lobby, { type: cmd.type, playerId }, room.rng, now), null, now);
      }
      case "REQUEST_REMATCH":
        if (before?.phase !== "TOURNAMENT_PODIUM") throw new CommandError("INVALID_PHASE", "El torneo no ha terminado");
        room.game = null;
        room.stats = {};
        room.lastTurnRoll = null;
        room.timers.transition(before, null, null, now);
        this.interact(room, seat, now);
        for (const { player } of room.seats.values()) {
          player.totalPoints = 0;
          if (!player.isBot) room.timers.reset(player.playerId, now);
        }
        room.timers.schedule(now);
        return sync(room);
      default: {
        if (!before) throw new CommandError("INVALID_PHASE", "No hay una partida activa");
        // El motor comprueba fase, turno, carta disponible y dueño del prompt antes de aceptar.
        const action = { ...cmd, playerId };
        if (room.timers.spinning(now) && before.phase === "RACE_ACTIVE") {
          throw new CommandError("CHAOS_SPIN", "La ruleta sigue girando");
        }
        const result = transition(before, action, room.rng, now);
        if (cmd.type === "ROLL_ORDER_DICE" && "dice" in before && before.dice) {
          // La última tirada ya se ha trasladado de pendingRolls al resultado de la ronda.
          const completed = result.serverEvents.find(e => e.type === "ORDER_ROLL_RESULT");
          const value = completed?.rolls[playerId] ??
            ("dice" in result.state && result.state.dice?.pendingRolls[playerId]);
          if (typeof value === "number") connection.send({
            type: "ORDER_ROLL_PRIVATE", roundNumber: before.dice.rollRounds.length + 1, value,
          });
        }
        this.interact(room, seat, now);
        this.commit(room, result, action, now);
      }
    }
  }

  private interact(room: Room, seat: Seat, now: number) {
    seat.player.lastInteractionAt = now;
    return room.timers.reset(seat.player.playerId, now);
  }

  private commit(room: Room, result: Transition, action: TournamentAction | null, now: number) {
    const before = room.game;
    room.game = result.state;
    const race = room.game.phase === "RACE_ACTIVE" ? room.game.race : room.game.raceResults.at(-1)?.race;
    if (race && result.animationSteps.length) {
      recordStats(room.stats, race, result.animationSteps);
      if (result.animationSteps.some(s => s.kind === "RUNNER_MOVED" && (s.toTile ?? 0) >= sprintIndex)) {
        room.sprintRace = race.raceNumber;
      }
    }
    room.timers.transition(before, room.game, action, now, result.animationSteps,
      id => room.seats.get(id)?.player.isBot ? room.rng.randomInt(800, 1200) : undefined);
    // El motor valida también expiresAt. La vista privada y la reanudación deben usar el mismo reloj.
    if (room.game.phase === "RACE_ACTIVE" && room.game.race.pendingPrompt && room.timers.deadline) {
      const { race } = room.game;
      const pendingPrompt = { ...room.game.race.pendingPrompt, expiresAt: room.timers.deadline.expiresAt };
      room.game = { ...room.game, race: { ...race, pendingPrompt } };
    }
    for (const player of room.game.players) {
      const seat = room.seats.get(player.playerId)!;
      seat.player.totalPoints = player.totalPoints;
      if (!seat.connection && !seat.player.isBot) room.timers.reserveOfflineSeat(player.playerId, now);
    }
    if (before?.phase !== room.game.phase) room.lastTurnRoll = null;
    for (const event of result.serverEvents) {
      switch (event.type) {
        case "ANIMATION_BATCH":
          broadcast(room, botFeedback(event, room.seats.values(), now, this.socialRng));
          break;
        case "TURN_ROLLED": room.lastTurnRoll = event; break;
        // Los prompts y las cartas se envían tras sincronizar la vista de cada destinatario.
        case "POWER_DECISION_PROMPT": case "REVEAL_CARD_SHOW": case "AUTO_PICK_TIMEOUT": case "TURN_SKIPPED": break;
        default: broadcast(room, event);
      }
    }
    sync(room);
    for (const seat of room.seats.values()) sendPrompt(room, seat);
    room.timers.schedule(now);
  }

  private leave(room: Room, seat: Seat, afk: boolean, now: number) {
    const { playerId, name: playerName, isHost } = seat.player;
    const remaining = [...room.seats.values()].filter(s => s !== seat);
    const humans = remaining.filter(s => !s.player.isBot);
    const host = isHost ? humans.find(s => s.connection) ?? humans[0] : humans.find(s => s.player.isHost);
    const before = room.game;
    const remove = { type: "REMOVE_PLAYER", playerId, hostId: host?.player.playerId ?? "" } as const;
    const result = before && humans.length && remaining.length >= tournamentConfig.minPlayers
      ? transition(before, remove, room.rng, now) : null;

    broadcast(room, { type: afk ? "PLAYER_KICKED_AFK" : "PLAYER_LEFT", playerId, playerName });
    room.seats.delete(playerId);
    room.timers.remove(playerId);
    const connection = seat.connection;
    if (connection) this.connections.delete(connection);
    seat.connection = null;
    if (afk) connection?.disconnect();
    if (!humans.length) {
      room.timers.dispose();
      room.seats.clear();
      room.game = null;
      this.rooms.delete(room.code);
      return;
    }
    if (isHost && host) {
      host.player.isHost = true;
      broadcast(room, { type: "HOST_CHANGED", newHostPlayerId: host.player.playerId });
    }
    if (result) return this.commit(room, result, remove, now);
    if (before) {
      room.game = null;
      room.stats = {};
      room.lastTurnRoll = null;
      room.timers.transition(before, null, null, now);
      for (const other of remaining) {
        if (!other.connection) room.timers.reserveOfflineSeat(other.player.playerId, now);
      }
      if (before.phase !== "TOURNAMENT_PODIUM") {
        room.aborted = true;
        broadcast(room, abortEvent);
      }
    }
    sync(room);
    room.timers.schedule(now);
  }

  private expire(room: Room, now: number) {
    const { warn, kick, release, bots } = room.timers.due(now);
    for (const id of release) {
      const seat = room.seats.get(id);
      if (seat && !seat.connection) this.leave(room, seat, false, now);
    }
    for (const id of warn) {
      const secondsRemaining = room.timers.warning(id, now)!;
      room.seats.get(id)?.connection?.send({ type: "AFK_WARNING", secondsRemaining });
    }
    for (const id of kick) {
      const seat = room.seats.get(id);
      if (seat) this.leave(room, seat, true, now);
    }
    const deadline = room.timers.deadline;
    if (deadline && now >= deadline.expiresAt && room.game) {
      this.commit(room, transition(room.game, deadline.action, room.rng, now), deadline.action, now);
      return true;
    }
    for (const id of bots) {
      const bot = room.seats.get(id)?.player;
      if (!room.game || !bot?.isBot || !room.timers.botDue(id, now)) continue;
      const action = botAction(room.game, bot, room.rng);
      if (action) this.commit(room, transition(room.game, action, room.rng, now), action, now);
    }
    room.timers.schedule(now);
    return false;
  }

  dispose() {
    for (const room of this.rooms.values()) room.timers.dispose();
    this.rooms.clear();
    this.connections.clear();
  }
}

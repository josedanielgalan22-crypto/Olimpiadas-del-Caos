import type {
  ActivePowerPrompt, AthleteId, BoardId, ExtendedGamePhase, LobbyPlayer, RunnerPowerExtension, RaceHistory,
  RunnerState, ServerEvent, Totals, TournamentAward, TournamentStats, MatchSettings, ChaosEvent,
} from "@olimpiadas/shared";

export type EventOf<T extends ServerEvent["type"]> = Extract<ServerEvent, { type: T }>;

interface Round {
  rolls: Record<string, number>;
  autoRolled: string[];
  tiedGroups: string[][];
}

export type Runner = RunnerState & Pick<RunnerPowerExtension, "isEliminated" | "eliminatedOrder" | "attachedToPlayerId"> & {
  athleteId: AthleteId; bonusPoints: number;
};

export interface Race {
  history?: RaceHistory;
  winnerChaosEvent?: ChaosEvent;
  roundNumber?: number; chaosEvent?: ChaosEvent;
  raceNumber: number; boardId: BoardId; runners: Runner[];
  activePlayerId: string; isExtraTurn: boolean;
}

export interface RaceResult {
  raceNumber: number; race: Race; standings: string[]; points: Record<string, number>;
}

interface TournamentView {
  players: { playerId: string; team: AthleteId[]; usedAthleteIds: AthleteId[] }[];
  orderHistory: { order: string[]; rollRounds: Round[] }[];
  raceResults: RaceResult[];
}

type OrderPhase = Extract<ExtendedGamePhase, `${string}_ORDER_ROLL`>;
type PickingPhase = Extract<ExtendedGamePhase, `${string}_PICKING`>;
type RevealPhase = Extract<ExtendedGamePhase, `${string}_REVEAL`>;

// Subconjunto público de playerView. Nunca se reciben las selecciones de rivales ni sus dados pendientes.
type Stage =
  | { phase: "LOBBY" | "MATCH_ABORTED"; game: null }
  | { phase: OrderPhase; game: TournamentView & {
      dice: { groups: string[][]; rollRounds: Round[] }; rolledIds: string[]; ownRoll?: number;
    } }
  | { phase: RevealPhase; game: TournamentView & {
      cardIndex: number; draft: { draftNumber: number; totalCards: number; revealed: AthleteId[] };
    } }
  | { phase: PickingPhase; game: TournamentView & {
      draft: { draftNumber: number; pool: AthleteId[]; remainingPool: AthleteId[]; pickOrder: string[] };
    } }
  | { phase: "RACE_LINEUP_SELECT"; game: TournamentView & {
      selection?: AthleteId; confirmedIds: string[]; turnOrder: string[];
    } }
  | { phase: "RACE_INTRO"; game: TournamentView & {
      raceNumber: number; assignments: Record<string, AthleteId>; turnOrder: string[];
    } }
  | { phase: "RACE_ACTIVE"; game: TournamentView & {
      race: Race & { pendingPrompt: ActivePowerPrompt | null; decidingPlayerId: string | null; mustStandUp: boolean };
    } }
  | { phase: "RACE_RESULTS"; game: TournamentView & {
      dice: { groups: string[][]; rollRounds: Round[] } | null; ownRoll?: number;
    } }
  | { phase: "TOURNAMENT_PODIUM"; game: TournamentView & { podium: string[] } };

export type Room = Stage & {
  tournamentId?: string;
  emotesSent?: number;
  sprintStarted?: boolean;
  settings?: MatchSettings;
  chaosEndsAt?: number;
  roomCode: string;
  players: LobbyPlayer[];
  self: LobbyPlayer;
  deadline: number | null;
  stats: TournamentStats;
  totals?: Record<string, Totals>;
  awards?: TournamentAward[];
  lastTurnRoll: { playerId: string; baseRoll: number; autoRolled: boolean } | null;
};

export type RoomAt<P extends ExtendedGamePhase> = Extract<Room, { phase: P }>;
export type OrderRoom = RoomAt<OrderPhase>;
export type DraftRoom = RoomAt<PickingPhase>;
export type RevealRoom = RoomAt<RevealPhase>;

export function readRoom(event: EventOf<"ROOM_STATE_SYNC">) {
  const { phase, players, roomCode } = event;
  const { selfId, sessionToken, expiresAt, serverTime, game, stats = {}, totals, awards, lastTurnRoll = null,
    chaosEndsAt = 0, settings, tournamentId, emotesSent, sprintStarted } = event.payload as {
    tournamentId?: string; emotesSent?: number; sprintStarted?: boolean;
    settings?: MatchSettings; chaosEndsAt?: number;
    selfId: string; sessionToken?: string; serverTime: number; expiresAt: number | null; game: Stage["game"];
    stats?: TournamentStats; totals?: Room["totals"]; awards?: Room["awards"]; lastTurnRoll?: Room["lastTurnRoll"];
  };
  const self = players.find(p => p.playerId === selfId)!;
  // Convertir el vencimiento del servidor al reloj local sin asumir que ambos relojes coinciden.
  const deadline = expiresAt === null ? null : Date.now() + expiresAt - serverTime;
  const room = { phase, players, roomCode, self, deadline, game, stats, totals, awards, lastTurnRoll, settings,
    tournamentId, emotesSent, sprintStarted,
    chaosEndsAt: chaosEndsAt > serverTime ? Date.now() + chaosEndsAt - serverTime : undefined } as Room;
  return { room, sessionToken };
}

export function playerLabel(player?: Pick<LobbyPlayer, "name" | "teamName">) {
  const team = player?.teamName?.trim();
  return player ? (team ? player.name + " de " + team : player.name) : "";
}

export function isPassive(room: Room) {
  return ["LOBBY", "DRAFT_1_REVEAL", "DRAFT_2_REVEAL", "RACE_INTRO", "RACE_RESULTS", "TOURNAMENT_PODIUM", "MATCH_ABORTED"]
    .includes(room.phase);
}

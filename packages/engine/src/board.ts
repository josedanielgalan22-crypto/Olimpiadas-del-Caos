import {
  boardFor, tournamentConfig, type AthleteId, type BoardId, type RunnerState, type SpecialTile, type ChaosEvent,
  type ActivePowerPrompt, type RunnerPowerExtension, type RaceHistory,
} from "@olimpiadas/shared";
import type { TurnFrame } from "./powerContext.js";

export interface Runner extends RunnerState, RunnerPowerExtension {
  athleteId: AthleteId;
  bonusPoints: number;
}

export interface RaceState {
  boardId: BoardId;
  runners: Runner[]; // Se conserva el orden de salida para rotar los turnos.
  activePlayerId: string;
  moveSequenceCounter: number;
  raceNumber: number;
  turnNumber: number;
  history: RaceHistory;
  roundNumber: number;
  roundPending: string[];
  chaosEnabled: boolean;
  chaosEvent?: ChaosEvent;
  winnerChaosEvent?: ChaosEvent;
  lastGlobalBaseRoll: number | null;
  lastGlobalFinalMove: number | null;
  isExtraTurn: boolean;
  extraTurnQueue: string[];
  regularTurnIndex: number;
  promptSequence: number;
  pendingPrompt: ActivePowerPrompt | null;
  turn: TurnFrame | null;
}

export function createRace(
  boardId: BoardId,
  turnOrder: readonly string[],
  assignments: Record<string, AthleteId>,
  raceNumber = 1,
  chaosEnabled = false,
): RaceState {
  const { minPlayers, maxPlayers } = tournamentConfig;
  if (turnOrder.length < minPlayers || turnOrder.length > maxPlayers ||
      new Set(turnOrder).size !== turnOrder.length) throw new Error("Orden de carrera inválido");
  const runners = turnOrder.map((playerId, lastPositionSeq) => {
    const athleteId = assignments[playerId];
    if (!athleteId || !Object.hasOwn(assignments, playerId)) throw new Error("Falta un atleta para la carrera");
    return {
      playerId, athleteId, position: 0, lastPositionSeq, isTripped: false,
      finished: false, finishRank: null, bonusPoints: 0,
      isEliminated: false, eliminatedOrder: null, attachedToPlayerId: null,
      powerCooldowns: {}, usedOnceFlags: {}, powerMemory: {},
    };
  });
  return {
    boardId, runners, raceNumber, activePlayerId: turnOrder[0]!, moveSequenceCounter: 0,
    turnNumber: 1,
    history: { playerIds: [...turnOrder], frames: [{ turn: 0, round: 0, positions: runners.map(() => 0) }] },
    roundNumber: 1, roundPending: [...turnOrder], chaosEnabled,
    lastGlobalBaseRoll: null, lastGlobalFinalMove: null, isExtraTurn: false,
    extraTurnQueue: [], regularTurnIndex: 0, turn: null, promptSequence: 0, pendingPrompt: null,
  };
}

export function isActive(runner: Runner): boolean {
  return !runner.finished && !runner.isEliminated;
}

export function raceStandings(runners: readonly (RunnerState & Partial<RunnerPowerExtension>)[]): string[] {
  const unranked = runners.length + 1;
  return [...runners].sort((a, b) =>
    Number(!!a.isEliminated) - Number(!!b.isEliminated) ||
    (b.eliminatedOrder ?? 0) - (a.eliminatedOrder ?? 0) ||
    (a.finishRank ?? unranked) - (b.finishRank ?? unranked) ||
    b.position - a.position || a.lastPositionSeq - b.lastPositionSeq
  ).map(runner => runner.playerId);
}

export function raceIsOver(race: RaceState): boolean {
  return race.runners.filter(r => r.finished).length >= tournamentConfig.finishersToEndRace ||
    (race.runners.some(r => r.isEliminated) && race.runners.filter(isActive).length < 2);
}

export interface Movement {
  playerId: string;
  toTile: number;
}

// Los desplazamientos de un mismo efecto se registran en orden. Los cruces
// simultáneos se comparan antes de limitar la posición visible a la meta.
export function moveRunners(race: RaceState, movements: readonly Movement[]): RaceState {
  const copy = { ...race, runners: race.runners.map(r => ({ ...r })) };
  applyMovements(copy, movements);
  return copy;
}

// Solo se utiliza sobre una copia privada de la transición.
export function applyMovements(race: RaceState, movements: readonly Movement[]): void {
  if (raceIsOver(race)) throw new Error("La carrera ya ha terminado");
  if (new Set(movements.map(m => m.playerId)).size !== movements.length) {
    throw new Error("Un desplazamiento simultáneo solo admite un destino por corredor");
  }
  const board = boardFor(race.boardId);
  const { runners } = race;
  let rank = runners.filter(r => r.finished).length;
  const crossings: Runner[] = [];
  for (const { playerId, toTile } of movements) {
    const runner = runners.find(r => r.playerId === playerId);
    if (!runner || !isActive(runner) || !Number.isInteger(toTile)) throw new Error("Movimiento inválido");
    const position = Math.max(board.startIndex, toTile);
    if (runner.position === position) continue;
    runner.position = position;
    runner.lastPositionSeq = ++race.moveSequenceCounter;
    if (position >= board.finishIndex) crossings.push(runner);
  }
  crossings.sort((a, b) => b.position - a.position ||
    Number(b.playerId === race.activePlayerId) - Number(a.playerId === race.activePlayerId));
  for (const runner of crossings) {
    runner.position = board.finishIndex;
    runner.finished = true;
    runner.finishRank = ++rank;
    // La alerta puede caducar antes de que llegue el segundo corredor.
    if (rank === 1 && race.chaosEvent) race.winnerChaosEvent = race.chaosEvent;
  }
}

export interface MoveResult {
  race: RaceState;
  triggeredTile: SpecialTile | null;
  tileTriggersThisTurn: number;
  bonusPoints: number;
}

interface LandingEffects {
  trigger(tile: SpecialTile): void;
  move(to: number, teleport?: "WARP" | "RESET_START"): void;
  swap(other: Runner): void;
  trip(): void;
  award(points: number): void;
}

// Cada llegada usa el mismo despachador. SWAP se reserva para los dos participantes
// antes de moverlos para que el desplazado no deshaga el intercambio.
export function applyLanding(
  race: RaceState, runner: Runner, budget: { tileTriggersThisTurn: number },
  visited: Set<string>, effects: LandingEffects,
) {
  const board = boardFor(race.boardId);
  if (!isActive(runner) || raceIsOver(race) || budget.tileTriggersThisTurn >= board.maxTileTriggersPerTurn) return;
  const tile = board.specialTiles.find(t => t.index === runner.position);
  if (!tile) return;
  const key = JSON.stringify([tile.index, tile.type === "SWAP" ? null : runner.playerId]);
  if (visited.has(key)) return;
  visited.add(key);
  budget.tileTriggersThisTurn++;
  effects.trigger(tile);
  switch (tile.type) {
    case "BOOST":
    case "BACK":
      return effects.move(runner.position + tile.value);
    case "WARP":
    case "RESET_START":
      return effects.move(tile.targetIndex, tile.type);
    case "TRIP":
      return effects.trip();
    case "BONUS_PT": {
      const points = tile.value * (race.chaosEvent === "GOLD" ? 2 : 1);
      runner.bonusPoints += points;
      return effects.award(points);
    }
    case "SWAP": {
      const ahead = race.runners.filter(r => isActive(r) && r.position > runner.position)
        .sort((a, b) => a.position - b.position || a.lastPositionSeq - b.lastPositionSeq)[0];
      if (ahead) effects.swap(ahead);
    }
  }
}

export function resolveMove(race: RaceState, distance: number, tileTriggersThisTurn = 0): MoveResult {
  const playerId = race.activePlayerId;
  const start = race.runners.find(r => r.playerId === playerId)!.position;
  const moved = moveRunners(race, [{ playerId, toTile: start + distance }]);
  const actor = moved.runners.find(r => r.playerId === playerId)!;
  const result: MoveResult = { race: moved, triggeredTile: null, tileTriggersThisTurn, bonusPoints: 0 };
  const visited = new Set<string>();
  function land(runner: Runner) {
    applyLanding(moved, runner, result, visited, {
      trigger(tile) { result.triggeredTile ??= tile; },
      move(toTile) {
        applyMovements(moved, [{ playerId: runner.playerId, toTile }]);
        land(runner);
      },
      swap(other) {
        applyMovements(moved, [
          { playerId: other.playerId, toTile: runner.position },
          { playerId: runner.playerId, toTile: other.position },
        ]);
        land(other);
        land(runner);
      },
      trip() { runner.isTripped = true; },
      award(points) { if (runner === actor) result.bonusPoints += points; },
    });
  }
  if (actor.position !== start) land(actor);
  return result;
}

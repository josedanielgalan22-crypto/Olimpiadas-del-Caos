import {
  boards, tournamentConfig, type AthleteId, type BoardId, type RunnerState, type SpecialTile,
  type ActivePowerPrompt, type RunnerPowerExtension,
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
  const board = boards.find(b => b.boardId === race.boardId)!;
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
  }
}

export interface MoveResult {
  race: RaceState;
  triggeredTile: SpecialTile | null;
  tileTriggersThisTurn: number;
  bonusPoints: number;
}

export function resolveMove(race: RaceState, distance: number, tileTriggersThisTurn = 0): MoveResult {
  const playerId = race.activePlayerId;
  const start = race.runners.find(r => r.playerId === playerId)!;
  const moved = moveRunners(race, [{ playerId, toTile: start.position + Math.max(0, distance) }]);
  return applyLanding(moved, tileTriggersThisTurn);
}

export function applyLanding(moved: RaceState, tileTriggersThisTurn: number): MoveResult {
  const board = boards.find(b => b.boardId === moved.boardId)!;
  const playerId = moved.activePlayerId;
  const runner = moved.runners.find(r => r.playerId === playerId)!;
  const result: MoveResult = { race: moved, triggeredTile: null, tileTriggersThisTurn, bonusPoints: 0 };
  if (runner.finished || tileTriggersThisTurn >= board.maxTileTriggersPerTurn) return result;
  const tile = board.specialTiles.find(t => t.index === runner.position);
  if (!tile) return result;

  // Solo se consulta la casilla de llegada del dado. Los efectos desplazan sin volver a aterrizar.
  result.triggeredTile = tile;
  result.tileTriggersThisTurn++;
  switch (tile.type) {
    case "BOOST":
    case "BACK":
      applyMovements(moved, [{ playerId, toTile: runner.position + tile.value }]);
      break;
    case "WARP":
    case "RESET_START":
      applyMovements(moved, [{ playerId, toTile: tile.targetIndex }]);
      break;
    case "TRIP":
      runner.isTripped = true;
      break;
    case "BONUS_PT":
      runner.bonusPoints += tile.value;
      result.bonusPoints = tile.value;
      break;
    case "SWAP": {
      const ahead = moved.runners.filter(r => isActive(r) && r.position > runner.position)
        .sort((a, b) => a.position - b.position || a.lastPositionSeq - b.lastPositionSeq)[0];
      if (ahead) {
        applyMovements(moved, [
          { playerId: ahead.playerId, toTile: runner.position },
          { playerId, toTile: ahead.position },
        ]);
      }
      break;
    }
  }
  return result;
}

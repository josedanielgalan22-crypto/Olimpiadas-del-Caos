import {
  boards, tournamentConfig, type AthleteId, type BoardId, type RunnerState, type SpecialTile,
} from "@olimpiadas/shared";

export interface Runner extends RunnerState {
  athleteId: AthleteId;
  bonusPoints: number;
}

export interface RaceState {
  boardId: BoardId;
  runners: Runner[]; // Se conserva el orden de salida para rotar los turnos.
  activePlayerId: string;
  moveSequenceCounter: number;
}

export function createRace(
  boardId: BoardId,
  turnOrder: readonly string[],
  assignments: Record<string, AthleteId>,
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
    };
  });
  return { boardId, runners, activePlayerId: turnOrder[0]!, moveSequenceCounter: 0 };
}

export function raceStandings(runners: readonly RunnerState[]): string[] {
  const unranked = runners.length + 1;
  return [...runners].sort((a, b) =>
    (a.finishRank ?? unranked) - (b.finishRank ?? unranked) ||
    b.position - a.position || a.lastPositionSeq - b.lastPositionSeq
  ).map(runner => runner.playerId);
}

export function raceIsOver(race: RaceState): boolean {
  return race.runners.filter(r => r.finished).length >= tournamentConfig.finishersToEndRace;
}

export interface Movement {
  playerId: string;
  toTile: number;
}

// Los desplazamientos de un mismo efecto se registran en orden. Los cruces
// simultáneos se comparan antes de limitar la posición visible a la meta.
export function moveRunners(race: RaceState, movements: readonly Movement[]): RaceState {
  if (raceIsOver(race)) throw new Error("La carrera ya ha terminado");
  if (new Set(movements.map(m => m.playerId)).size !== movements.length) {
    throw new Error("Un desplazamiento simultáneo solo admite un destino por corredor");
  }
  const board = boards.find(b => b.boardId === race.boardId)!;
  const runners = race.runners.map(r => ({ ...r }));
  let moveSequenceCounter = race.moveSequenceCounter;
  let rank = runners.filter(r => r.finished).length;
  const crossings: Runner[] = [];
  for (const { playerId, toTile } of movements) {
    const runner = runners.find(r => r.playerId === playerId);
    if (!runner || runner.finished || !Number.isInteger(toTile)) throw new Error("Movimiento inválido");
    const position = Math.max(board.startIndex, toTile);
    if (runner.position === position) continue;
    runner.position = position;
    runner.lastPositionSeq = ++moveSequenceCounter;
    if (position >= board.finishIndex) crossings.push(runner);
  }
  crossings.sort((a, b) => b.position - a.position ||
    Number(b.playerId === race.activePlayerId) - Number(a.playerId === race.activePlayerId));
  for (const runner of crossings) {
    runner.position = board.finishIndex;
    runner.finished = true;
    runner.finishRank = ++rank;
  }
  return { ...race, runners, moveSequenceCounter };
}

export interface MoveResult {
  race: RaceState;
  triggeredTile: SpecialTile | null;
  tileTriggersThisTurn: number;
  bonusPoints: number;
}

export function resolveMove(race: RaceState, distance: number, tileTriggersThisTurn = 0): MoveResult {
  const board = boards.find(b => b.boardId === race.boardId)!;
  const playerId = race.activePlayerId;
  const start = race.runners.find(r => r.playerId === playerId)!;
  const moved = moveRunners(race, [{ playerId, toTile: start.position + Math.max(0, distance) }]);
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
      result.race = moveRunners(moved, [{ playerId, toTile: runner.position + tile.value }]);
      break;
    case "WARP":
    case "RESET_START":
      result.race = moveRunners(moved, [{ playerId, toTile: tile.targetIndex }]);
      break;
    case "TRIP":
      runner.isTripped = true;
      break;
    case "BONUS_PT":
      runner.bonusPoints += tile.value;
      result.bonusPoints = tile.value;
      break;
    case "SWAP": {
      const ahead = moved.runners.filter(r => !r.finished && r.position > runner.position)
        .sort((a, b) => a.position - b.position || a.lastPositionSeq - b.lastPositionSeq)[0];
      if (ahead) {
        result.race = moveRunners(moved, [
          { playerId: ahead.playerId, toTile: runner.position },
          { playerId, toTile: ahead.position },
        ]);
      }
      break;
    }
  }
  return result;
}

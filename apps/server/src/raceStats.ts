import { boards, type AnimationStep, type BoardId, type TournamentStats } from "@olimpiadas/shared";

// Contamos solo los eventos ya resueltos por el motor. Un escudo puede impedir un tropiezo.
export function recordStats(stats: TournamentStats, race: { raceNumber: number; boardId: BoardId }, steps: AnimationStep[]) {
  const board = boards.find(b => b.boardId === race.boardId)!;
  const current = stats[race.raceNumber] ??= {};
  for (const step of steps) {
    const player = current[step.actorPlayerId] ??= { tilePoints: 0, trips: 0, eliminations: 0 };
    if (step.kind === "RUNNER_TRIPPED") player.trips++;
    if (step.kind === "RUNNER_ELIMINATED") player.eliminations += step.targetPlayerIds?.length ?? 0;
    if (step.kind === "TILE_TRIGGERED") {
      const tile = board.specialTiles.find(t => t.index === step.fromTile);
      if (tile?.type === "BONUS_PT") player.tilePoints += tile.value;
    }
  }
}

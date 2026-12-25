import { athletes, boardFor, type AnimationStep, type BoardId, type RaceStats, type TournamentStats } from "@olimpiadas/shared";

const hostile = new Set<string>(athletes.filter(a => a.archetype === "SABOTAGE" ||
  ["TACTICAL_PULL_RIVAL", "REACTION_STEAL_ONE", "SCORER_ELIMINATE_ON_LAND"].includes(a.effectId)).map(a => a.id));

// Contamos solo los eventos ya resueltos por el motor. Un escudo puede impedir un tropiezo.
export function recordStats(stats: TournamentStats, race: { raceNumber: number; boardId: BoardId }, steps: AnimationStep[]) {
  const board = boardFor(race.boardId);
  const current = stats[race.raceNumber] ??= {};
  const row = (id: string): RaceStats => current[id] ??= { tilePoints: 0, trips: 0, eliminations: 0 };
  for (const step of steps) {
    const player = row(step.actorPlayerId);
    if (step.kind === "DICE_ROLLED") {
      for (const value of step.diceValues ?? []) {
        player.rolls = (player.rolls ?? 0) + 1;
        if (value === 6) player.sixes = (player.sixes ?? 0) + 1;
        if (value === 1) player.ones = (player.ones ?? 0) + 1;
      }
    }
    if (step.kind === "POWER_TRIGGERED") {
      player.powers = (player.powers ?? 0) + 1;
      if (step.athleteId && hostile.has(step.athleteId)) {
        for (const id of new Set(step.targetPlayerIds)) {
          if (id !== step.actorPlayerId) {
            const target = row(id);
            target.sabotages = (target.sabotages ?? 0) + 1;
          }
        }
      }
    }
    if (step.kind === "RUNNER_MOVED") {
      // Solo la primera mitad del intercambio corresponde al rival desplazado.
      if (step.moveStyle === "SWAP") player.sabotages = (player.sabotages ?? 0) + 1;
      if (!step.moveStyle && step.toTile !== undefined && step.fromTile !== undefined) {
        player.distance = (player.distance ?? 0) + Math.max(0, step.toTile - step.fromTile);
      }
    }
    if (step.kind === "RUNNER_TRIPPED") player.trips++;
    if (step.kind === "RUNNER_ELIMINATED") player.eliminations += step.targetPlayerIds?.length ?? 0;
    if (step.kind === "POINTS_AWARDED" && step.tileType === "BONUS_PT") player.tilePoints += step.deltaPoints ?? 0;
    if (step.kind === "TILE_TRIGGERED") {
      const tile = board.specialTiles.find(t => t.index === step.fromTile);
      if (tile?.type === "RESET_START") player.bombs = (player.bombs ?? 0) + 1;
      if (!step.tileType && tile?.type === "BONUS_PT") player.tilePoints += tile.value;
    }
  }
}

import type { AnimationStep } from "@olimpiadas/shared";
import { raceIsOver, resolveMove, type RaceState } from "./board.js";
import { rollDie, type RngProvider } from "./rng.js";

export type TurnStep = Omit<AnimationStep, "stepId">;

export interface TurnResult {
  race: RaceState;
  baseRoll: number | null;
  bonusPoints: number;
  skipped: string[];
  steps: TurnStep[];
}

function advanceTurn(race: RaceState, skipped: string[]): RaceState {
  const { runners } = race;
  let index = runners.findIndex(r => r.playerId === race.activePlayerId);
  // ON_TURN_START se resuelve antes de pedir el dado al siguiente jugador.
  do {
    index = (index + 1) % runners.length;
    const runner = runners[index]!;
    if (runner.finished) continue;
    if (!runner.isTripped) return { ...race, activePlayerId: runner.playerId };
    runner.isTripped = false;
    skipped.push(runner.playerId);
  } while (true);
}

export function resolveTurn(race: RaceState, rng: RngProvider): TurnResult {
  if (raceIsOver(race)) throw new Error("La carrera ya ha terminado");
  const actor = race.runners.find(r => r.playerId === race.activePlayerId);
  if (!actor || actor.finished) throw new Error("Corredor activo inválido");
  const skipped: string[] = [];
  if (actor.isTripped) {
    const runners = race.runners.map(r => ({ ...r, isTripped: r === actor ? false : r.isTripped }));
    skipped.push(actor.playerId);
    return {
      race: advanceTurn({ ...race, runners }, skipped),
      baseRoll: null, bonusPoints: 0, skipped, steps: [],
    };
  }

  // Sin poderes, PRE_ROLL y MODIFY_ROLL conservan el valor del dado.
  const baseRoll = rollDie(rng);
  const move = resolveMove(race, baseRoll);
  const { triggeredTile: tile, bonusPoints } = move;
  const landed = move.race.runners.find(r => r.playerId === actor.playerId)!;
  const steps: TurnStep[] = [];
  const actorPlayerId = actor.playerId;
  function step(kind: TurnStep["kind"], message: string, data: Partial<TurnStep> = {}) {
    steps.push({ kind, actorPlayerId, toastText: message, feedText: message, ...data });
  }

  step("DICE_ROLLED", `Dado: ${baseRoll}`, { diceValues: [baseRoll] });
  step("RUNNER_MOVED", `Avance de ${baseRoll}`, { fromTile: actor.position, toTile: tile?.index ?? landed.position });
  if (tile) {
    step("TILE_TRIGGERED", tile.type, { fromTile: tile.index, toTile: landed.position });
    if (tile.type === "TRIP") step("RUNNER_TRIPPED", "Tropiezo");
    if (bonusPoints) step("POINTS_AWARDED", "+1 punto", { deltaPoints: bonusPoints });
    if (tile.type === "SWAP") {
      const other = move.race.runners.find((r, i) => r.playerId !== actorPlayerId &&
        r.position !== race.runners[i]!.position);
      if (other) step("RUNNER_MOVED", "Intercambio", {
        actorPlayerId: other.playerId, fromTile: landed.position, toTile: other.position,
      });
    }
    if (tile.index !== landed.position) {
      step("RUNNER_MOVED", `Casilla ${landed.position}`, { fromTile: tile.index, toTile: landed.position });
    }
  }

  const next = raceIsOver(move.race) ? move.race : advanceTurn(move.race, skipped);
  return { race: next, baseRoll, bonusPoints, skipped, steps };
}

import { uiTheme } from "./config.js";
import type { AnimationStep } from "./types.js";

export const raceIntroMs = 7_000;
export const powerNoticeMs = 3_000;

// El servidor reserva tiempo para ver la llegada antes de iniciar la siguiente selección.
export function stepDurationMs(step: AnimationStep) {
  const times = uiTheme.animationTimingsMs;
  switch (step.kind) {
    case "DICE_ROLLED": return times.diceRollSpin + times.diceResultHold;
    case "TILE_TRIGGERED": return times.tileEffectPause;
    case "RUNNER_MOVED":
      return Math.max(1, Math.abs((step.toTile ?? 0) - (step.fromTile ?? 0))) * times.stepMovePerTile;
    default: return times.powerFxDuration;
  }
}

export interface RaceStats {
  tilePoints: number;
  trips: number;
  eliminations: number;
}

export type TournamentStats = Record<number, Record<string, RaceStats>>;

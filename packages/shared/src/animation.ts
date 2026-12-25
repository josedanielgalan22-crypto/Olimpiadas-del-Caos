import { uiTheme } from "./config.js";
import type { AnimationStep } from "./types.js";

export const raceIntroMs = 7_000;
export const chaosSpinMs = 2_200;
export const powerNoticeMs = 3_000;
export const maxWalkMs = 2100;

export function moveDistance(step: AnimationStep) {
  return Math.max(1, Math.abs((step.toTile ?? 0) - (step.fromTile ?? 0)));
}

// El servidor reserva tiempo para ver la llegada antes de iniciar la siguiente selección.
export function stepDurationMs(step: AnimationStep) {
  const times = uiTheme.animationTimingsMs;
  switch (step.kind) {
    case "CHAOS_ALERT": return chaosSpinMs;
    case "DICE_ROLLED": return times.diceRollSpin + times.diceResultHold;
    case "TILE_TRIGGERED": return times.tileEffectPause;
    case "RUNNER_MOVED":
      if (step.moveStyle === "SWAP_PARTNER") return 0;
      if (step.moveStyle === "SWAP") return 640;
      if (step.moveStyle === "RESET_START") return 620;
      if (step.moveStyle === "WARP") return 480;
      return Math.min(maxWalkMs, moveDistance(step) * times.stepMovePerTile);
    default: return times.powerFxDuration;
  }
}

export interface RaceStats {
  tilePoints: number;
  trips: number;
  eliminations: number;
  bombs?: number;
  sixes?: number;
  ones?: number;
  powers?: number;
  sabotages?: number;
  rolls?: number;
  distance?: number;
}

export type TournamentStats = Record<number, Record<string, RaceStats>>;
export type Totals = Required<RaceStats> & { points: number };
export type AwardKind = Exclude<keyof Totals, "tilePoints" | "eliminations">;
export interface TournamentAward {
  kind: AwardKind;
  playerId: string;
  count: number;
}

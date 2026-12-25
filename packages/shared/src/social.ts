import type { ExtendedGamePhase } from "./types.js";

export const emotes = ["😂", "💀", "🤡", "🔥", "👏", "🤬"] as const;
export type Emote = typeof emotes[number];
export interface Reaction { playerId: string; emote: Emote }
export const emoteCooldownMs = 3000;
export const bubbleMs = 2200;

export function allowsEmotes(phase: ExtendedGamePhase) {
  return phase === "RACE_INTRO" || phase === "RACE_ACTIVE" || phase === "RACE_RESULTS" || phase === "TOURNAMENT_PODIUM";
}

// Los índices son estables aunque alguien abandone a mitad de carrera.
export interface RaceHistory {
  playerIds: string[];
  frames: {
    turn: number;
    round: number;
    positions: number[];
    event?: { kind: "RESET_START" | "SWAP"; indices: number[] };
  }[];
}

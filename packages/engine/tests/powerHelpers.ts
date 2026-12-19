import type { AthleteId, BoardId } from "@olimpiadas/shared";
import { createRace, resolveTurn, resumePower, type TurnResult } from "../src/index.js";
import { sequence } from "./helpers.js";

export function raceOf(ids: AthleteId[], positions: number[] = [], boardId: BoardId = "board_normal") {
  const order = ids.map((_, i) => String.fromCharCode(97 + i));
  const race = createRace(boardId, order, Object.fromEntries(ids.map((id, i) => [order[i], id])));
  for (const [i, runner] of race.runners.entries()) runner.position = positions[i] ?? 0;
  return race;
}

export function roll(ids: AthleteId[], dice: number[], positions: number[] = [], boardId?: BoardId) {
  return resolveTurn(raceOf(ids, positions, boardId), sequence(...dice));
}

export function answer(paused: TurnResult, decision: unknown, ...dice: number[]) {
  const prompt = paused.pendingPrompt;
  if (!prompt) throw new Error("Se esperaba una decisión");
  return resumePower(paused.race, {
    type: "SUBMIT_POWER_DECISION", playerId: prompt.targetPlayerId, promptId: prompt.promptId, decision,
  }, sequence(...dice));
}

export function timeout(paused: TurnResult, ...dice: number[]) {
  return resumePower(paused.race, {
    type: "POWER_DECISION_TIMEOUT", promptId: paused.pendingPrompt!.promptId,
  }, sequence(...dice));
}

export function positions(result: TurnResult) {
  return result.race.runners.map(r => r.position);
}

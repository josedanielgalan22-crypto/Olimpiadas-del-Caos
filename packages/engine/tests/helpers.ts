import type { BoardId } from "@olimpiadas/shared";
import {
  createRace, createTournament, transition, type RngProvider, type TournamentState,
} from "../src/index.js";

export function sequence(...results: number[]): RngProvider {
  return {
    randomInt() {
      const result = results.shift();
      if (result === undefined) throw new Error("Tirada inesperada");
      return result;
    },
  };
}

export const minimum: RngProvider = { randomInt: min => min };

export function atPhase<P extends TournamentState["phase"]>(
  state: TournamentState, phase: P,
): TournamentState & { phase: P } {
  if (state.phase !== phase) throw new Error(`Se esperaba ${phase} y se obtuvo ${state.phase}`);
  return state as TournamentState & { phase: P };
}

export function twoPlayerLineup() {
  let state = transition(createTournament(["a", "b"]), { type: "START_MATCH", playerId: "a" }, sequence()).state;
  for (let i = 0; i < 2; i++) {
    state = transition(state, { type: "ORDER_ROLL_TIMEOUT" }, sequence(6, 1, 0, 0, 0, 0)).state;
    state = transition(state, { type: "SKIP_DRAFT_REVEAL", playerId: "a" }, sequence()).state;
    for (let pick = 0; pick < 4; pick++) {
      state = transition(state, { type: "DRAFT_PICK_TIMEOUT" }, minimum).state;
    }
  }
  return atPhase(transition(state, { type: "ORDER_ROLL_TIMEOUT" }, sequence(6, 1)).state, "RACE_LINEUP_SELECT");
}

export function track(boardId: BoardId = "board_chaos") {
  return createRace(boardId, ["a", "b", "c", "d"], {
    a: "ath_01", b: "ath_02", c: "ath_03", d: "ath_04",
  });
}

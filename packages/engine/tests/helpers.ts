import { athletes, type AthleteId, type BoardId } from "@olimpiadas/shared";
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

// Elige un reparto reproducible a través del RNG real del draft, sin desactivar poderes.
export function poolDraws(pool: AthleteId[], excluded: AthleteId[] = []) {
  const available = athletes.map(a => a.id).filter(id => !excluded.includes(id));
  return pool.map(id => {
    const index = available.indexOf(id);
    if (index < 0) throw new Error(`Atleta repetido: ${id}`);
    available.splice(index, 1);
    return index;
  });
}

export function twoPlayerLineup() {
  let state = transition(createTournament(["a", "b"]), { type: "START_MATCH", playerId: "a" }, sequence()).state;
  const first: AthleteId[] = ["ath_06", "ath_17", "ath_18", "ath_24"];
  const second: AthleteId[] = ["ath_23", "ath_29", "ath_14", "ath_36"];
  for (const draws of [poolDraws(first), poolDraws(second, first)]) {
    state = transition(state, { type: "ORDER_ROLL_TIMEOUT" }, sequence(6, 1, ...draws)).state;
    for (let i = 0; i < 4; i++) state = transition(state, { type: "SKIP_DRAFT_REVEAL", playerId: "a" }, sequence()).state;
    for (let pick = 0; pick < 4; pick++) {
      state = transition(state, { type: "DRAFT_PICK_TIMEOUT" }, minimum).state;
    }
  }
  return atPhase(transition(state, { type: "ORDER_ROLL_TIMEOUT" }, sequence(6, 1)).state, "RACE_LINEUP_SELECT");
}

export function track(boardId: BoardId = "board_chaos") {
  return createRace(boardId, ["a", "b", "c", "d"], {
    a: "ath_33", b: "ath_29", c: "ath_36", d: "ath_34",
  });
}

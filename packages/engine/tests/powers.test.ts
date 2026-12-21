import { expect, test } from "vitest";
import { athletes, uiTheme } from "@olimpiadas/shared";
import { powerRegistry, resolveTurn, standUp, startRace, type TurnResult } from "../src/index.js";
import { sequence } from "./helpers.js";
import { answer, positions, raceOf, roll } from "./powerHelpers.js";

const cases: string[] = [];
function effectTest(effectId: string, exercise: () => TurnResult) {
  cases.push(effectId);
  test(effectId, () => {
    const result = exercise();
    const athlete = athletes.find(a => a.effectId === effectId)!;
    const owner = result.race.runners.find(r => r.athleteId === athlete.id)!;
    expect(result.steps).toContainEqual(expect.objectContaining({
      kind: "POWER_TRIGGERED", athleteId: athlete.id, fxId: uiTheme.athleteVisuals[athlete.id].primaryFx,
      actorPlayerId: owner.playerId, toastText: expect.stringMatching(/\S/), feedText: expect.stringContaining(athlete.name),
    }));
  });
}

test("cada efecto y cada hook del catálogo tienen registro y prueba propia", () => {
  const ids = athletes.map(a => a.effectId).sort();
  expect(ids).toHaveLength(36);
  expect([...cases].sort()).toEqual(ids);
  expect(Object.keys(powerRegistry).sort()).toEqual(ids);
  for (const { effectId, hooks } of athletes) {
    const expected = [...hooks];
    if (effectId === "REACTION_ADVANCE_ON_WEAK_TURN") expected.push("ON_OTHER_TRIP");
    if (effectId === "SCORER_ELIMINATE_ON_LAND") expected.push("ON_SHARE_TILE");
    expect(Object.keys(powerRegistry[effectId]!).sort()).toEqual(expected.sort());
  }
});

effectTest("SPEED_SLEEP_IF_FIRST", () => {
  expect(positions(roll(["ath_01", "ath_36"], [3]))).toEqual([5, 0]);
  const result = roll(["ath_01", "ath_36"], [], [4, 2]);
  expect(result.skipped).toEqual(["a"]);
  expect(result.baseRoll).toBeNull();
  expect(positions(result)).toEqual([4, 2]);
  return result;
});

effectTest("SPEED_CHOOSE_FIXED_MOVE", () => {
  const result = answer(roll(["ath_02", "ath_36"], []), "FIXED_5");
  expect(result.baseRoll).toBeNull();
  expect(positions(result)).toEqual([5, 0]);
  return result;
});

effectTest("SPEED_DOUBLE_AND_TRIP", () => {
  const paused = roll(["ath_03", "ath_36"], [4]);
  expect(paused.pendingPrompt?.hook).toBe("POST_ROLL");
  const result = answer(paused, true);
  expect(result.race.runners[0]).toMatchObject({ isTripped: true, position: 8 });
  return result;
});

effectTest("SPEED_INVERT_LOW_NITRO", () => {
  const result = roll(["ath_04", "ath_36"], [2]);
  expect(positions(result)[0]).toBe(6);
  expect(positions(roll(["ath_04", "ath_36"], [6]))[0]).toBe(2);
  return result;
});

effectTest("SPEED_REROLL_ON_SIX", () => {
  const result = roll(["ath_05", "ath_36"], [6, 6]);
  expect(result.baseRoll).toBe(6);
  expect(positions(result)[0]).toBe(12);
  expect(result.steps.find(s => s.kind === "DICE_ROLLED")?.diceValues).toEqual([6, 6]);
  return result;
});

effectTest("SPEED_MIN_MOVE_FLOOR", () => {
  const result = roll(["ath_06", "ath_36"], [1]);
  expect(positions(result)[0]).toBe(3);
  return result;
});

effectTest("GAMBLE_EXACT_DOUBLE", () => {
  const paused = roll(["ath_07", "ath_36"], []);
  expect(paused.pendingPrompt?.options.map(o => o.id)).toEqual([1, 2, 3, 4, 5, 6]);
  const result = answer(paused, 4, 4);
  expect(positions(result)[0]).toBe(8);
  expect(positions(answer(paused, 3, 4))[0]).toBe(4);
  return result;
});

effectTest("GAMBLE_PREDICT_RACE_WINNER", () => {
  const race = raceOf(["ath_33", "ath_08"], [29, 29]);
  race.raceNumber = 4;
  const initial = startRace(race, sequence());
  expect(initial.pendingPrompt).toMatchObject({ hook: "ON_RACE_START", targetPlayerId: "b" });
  const first = resolveTurn(answer(initial, "a").race, sequence(1));
  const result = resolveTurn(first.race, sequence(1));
  expect(result.race.runners[1]?.bonusPoints).toBe(3);
  return result;
});

effectTest("GAMBLE_EVEN_DOUBLE_ODD_ZERO", () => {
  const paused = roll(["ath_09", "ath_36"], []);
  const result = answer(paused, true, 6);
  expect(positions(result)[0]).toBe(12);
  expect(positions(answer(paused, true, 5))[0]).toBe(0);
  expect(positions(answer(paused, false, 5))[0]).toBe(5);
  return result;
});

effectTest("GAMBLE_TWO_DICE_DOUBLES_TRIP", () => {
  const result = roll(["ath_10", "ath_36"], [2, 5]);
  expect(result.baseRoll).toBe(5);
  expect(positions(result)[0]).toBe(5);
  expect(roll(["ath_10", "ath_36"], [4, 4]).race.runners[0]).toMatchObject({ position: 0, isTripped: true });
  return result;
});

effectTest("GAMBLE_COIN_FLIP", () => {
  const paused = roll(["ath_11", "ath_36"], []);
  const result = answer(paused, "COIN", 1);
  expect(positions(result)[0]).toBe(7);
  expect(result.baseRoll).toBeNull();
  expect(positions(answer(paused, "COIN", 0))[0]).toBe(1);
  expect(positions(answer(paused, "DICE", 3))[0]).toBe(3);
  return result;
});

effectTest("GAMBLE_HIGH_LOW", () => {
  const paused = roll(["ath_12", "ath_36"], []);
  const result = answer(paused, "HIGH", 4);
  expect(positions(result)[0]).toBe(6);
  expect(positions(answer(paused, "LOW", 3))[0]).toBe(5);
  expect(positions(answer(paused, "HIGH", 1))[0]).toBe(0);
  return result;
});

effectTest("SABOTAGE_GLOBAL_MINUS_ONE", () => {
  const result = roll(["ath_36", "ath_13"], [4]);
  expect(positions(result)[0]).toBe(3);
  expect(positions(roll(["ath_13", "ath_36"], [4]))[0]).toBe(4);
  return result;
});

effectTest("SABOTAGE_TRIP_ON_OVERTAKE", () => {
  const result = roll(["ath_36", "ath_14"], [6], [1, 3]);
  expect(result.race.runners[0]).toMatchObject({ position: 4, isTripped: true });
  expect(roll(["ath_36", "ath_14"], [2], [1, 3]).race.runners[0]?.isTripped).toBe(false);
  return result;
});

effectTest("SABOTAGE_TRIP_ON_SHARE", () => {
  const result = roll(["ath_36", "ath_15"], [4], [0, 4]);
  expect(result.race.runners[0]?.isTripped).toBe(true);
  return result;
});

effectTest("SABOTAGE_KNOCKBACK_ON_LAND", () => {
  const result = roll(["ath_16", "ath_36", "ath_33"], [2], [0, 2, 2]);
  expect(positions(result)).toEqual([2, 0, 0]);
  return result;
});

effectTest("SABOTAGE_PINCH_ON_PASS", () => {
  const result = roll(["ath_17", "ath_36", "ath_33", "ath_24"], [5], [0, 1, 3, 5]);
  expect(positions(result)).toEqual([5, 0, 2, 5]);
  return result;
});

effectTest("SABOTAGE_TRIP_LEADER_ON_LOW", () => {
  const result = roll(["ath_18", "ath_33", "ath_36"], [2], [0, 8, 4]);
  expect(result.race.activePlayerId).toBe("b");
  expect(result.race.runners[1]?.isTripped).toBe(true);
  const lifted = standUp(result.race, sequence());
  expect(lifted.skipped).toEqual(["b"]);
  expect(lifted.race.activePlayerId).toBe("c");
  return result;
});

effectTest("TACTICAL_ATTACH_TO_RIVAL", () => {
  const paused = roll(["ath_19", "ath_36"], [3], [0, 3]);
  const result = answer(paused, true);
  expect(result.race.runners[0]?.attachedToPlayerId).toBe("b");
  const next = resolveTurn(result.race, sequence(4));
  expect(positions(next)).toEqual([7, 7]);
  expect(next.pendingPrompt?.hook).toBe("ON_TURN_START");
  expect(answer(next, true).race.runners[0]?.attachedToPlayerId).toBeNull();
  return result;
});

effectTest("TACTICAL_PULL_RIVAL", () => {
  const paused = roll(["ath_20", "ath_36"], [], [2, 10]);
  const result = answer(paused, "b");
  expect(positions(result)).toEqual([2, 2]);
  expect(result.baseRoll).toBeNull();
  const cooldown = resolveTurn(result.race, sequence(2));
  expect(cooldown.pendingPrompt).toBeNull();
  const normal = resolveTurn(cooldown.race, sequence(2));
  expect(resolveTurn(normal.race, sequence(2)).pendingPrompt?.athleteId).toBe("ath_20");
  return result;
});

effectTest("TACTICAL_COPY_LAST_MOVE", () => {
  const race = raceOf(["ath_21", "ath_13"]);
  race.lastGlobalFinalMove = 8;
  const result = answer(resolveTurn(race, sequence()), "COPY");
  expect(positions(result)[0]).toBe(8);
  expect(result.baseRoll).toBeNull();
  return result;
});

effectTest("TACTICAL_SWAP_LEADER_ONCE", () => {
  const result = answer(roll(["ath_22", "ath_36"], [], [1, 9]), true, 2);
  expect(positions(result)).toEqual([11, 1]);
  expect(result.race.runners.map(r => r.lastPositionSeq)).toEqual([3, 1]);
  expect(result.race.runners[0]?.usedOnceFlags.swap).toBe(true);
  return result;
});

effectTest("TACTICAL_SLIPSTREAM_BONUS", () => {
  const result = roll(["ath_23", "ath_36"], [3], [0, 3]);
  expect(positions(result)[0]).toBe(5);
  expect(positions(roll(["ath_23", "ath_36"], [3], [0, 4]))[0]).toBe(3);
  return result;
});

effectTest("TACTICAL_IMMUNE_NEGATIVE", () => {
  const result = roll(["ath_24", "ath_36"], [3], [20, 0], "board_chaos");
  expect(positions(result)[0]).toBe(23);
  expect(result.steps.some(s => s.kind === "TILE_TRIGGERED")).toBe(false);
  return result;
});

effectTest("REACTION_CUT_TURN_ON_TWO", () => {
  const result = roll(["ath_36", "ath_33", "ath_25"], [2]);
  expect(result.race).toMatchObject({ activePlayerId: "c", isExtraTurn: true });
  return result;
});

effectTest("REACTION_STEAL_ONE", () => {
  const result = roll(["ath_36", "ath_26"], [1]);
  expect(positions(result)).toEqual([0, 1]);
  return result;
});

effectTest("REACTION_ADVANCE_ON_WEAK_TURN", () => {
  const result = roll(["ath_36", "ath_27"], [1]);
  expect(positions(result)).toEqual([1, 2]);
  expect(positions(roll(["ath_36", "ath_27"], [2]))).toEqual([2, 0]);
  return result;
});

effectTest("REACTION_ADVANCE_ON_OTHER_SIX", () => {
  const result = roll(["ath_36", "ath_28"], [6]);
  expect(positions(result)).toEqual([6, 2]);
  return result;
});

effectTest("REACTION_ADVANCE_ON_OTHER_TRIP", () => {
  const result = roll(["ath_36", "ath_15", "ath_29"], [3], [0, 3, 1]);
  expect(positions(result)).toEqual([3, 3, 3]);
  expect(result.race.runners[2]?.isTripped).toBe(true);
  expect(result.steps.filter(s => s.kind === "RUNNER_TRIPPED").map(s => s.actorPlayerId)).toEqual(["a", "c"]);
  return result;
});

effectTest("REACTION_ADVANCE_ON_REPEAT_ROLL", () => {
  const race = raceOf(["ath_36", "ath_30"]);
  race.lastGlobalBaseRoll = 3;
  const result = resolveTurn(race, sequence(3));
  expect(positions(result)).toEqual([3, 3]);
  return result;
});

effectTest("SCORER_ELIMINATE_ON_LAND", () => {
  const result = roll(["ath_31", "ath_36", "ath_33", "ath_34"], [5], [0, 5, 5, 7]);
  expect(result.race.runners.map(r => r.isEliminated)).toEqual([false, true, true, false]);
  expect(result.bonusPoints).toBe(2);
  expect(result.race.activePlayerId).toBe("d");
  return result;
});

effectTest("SCORER_POINT_IF_SOLE_LAST", () => {
  const result = roll(["ath_32", "ath_36"], [2], [1, 2]);
  expect(result.bonusPoints).toBe(1);
  expect(roll(["ath_32", "ath_36"], [2]).bonusPoints).toBe(0);
  return result;
});

effectTest("SCORER_POINT_ON_SIX", () => {
  const result = roll(["ath_33", "ath_36"], [6]);
  expect(result.bonusPoints).toBe(1);
  expect(roll(["ath_33", "ath_36"], [5]).bonusPoints).toBe(0);
  return result;
});

effectTest("SCORER_COMEBACK_BOOST", () => {
  const result = roll(["ath_34", "ath_36"], [3], [1, 9]);
  expect(positions(result)[0]).toBe(7);
  expect(positions(roll(["ath_34", "ath_36"], [3], [1, 8]))[0]).toBe(4);
  return result;
});

effectTest("SCORER_CHECKPOINT_POINTS", () => {
  const first = roll(["ath_35", "ath_36"], [3], [8, 0]);
  expect(first.bonusPoints).toBe(1);
  const again = resolveTurn(first.race, sequence(2));
  const repeat = resolveTurn(again.race, sequence(4));
  expect(repeat.bonusPoints).toBe(0);
  const result = resolveTurn(resolveTurn(repeat.race, sequence(2)).race, sequence(5));
  expect(result.race.runners[0]?.bonusPoints).toBe(2);
  return result;
});

effectTest("SCORER_THIRD_PLACE_BONUS", () => {
  const first = roll(["ath_33", "ath_05", "ath_36", "ath_24"], [1], [29, 29, 20, 18]);
  const result = resolveTurn(first.race, sequence(1));
  expect(result.race.runners[2]?.bonusPoints).toBe(2);
  return result;
});

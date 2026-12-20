import { createRace, createTournament, startDiceOrder, type TournamentState } from "@olimpiadas/engine";
import { uiTheme, type AnimationStep } from "@olimpiadas/shared";
import { expect, it } from "vitest";
import { SessionTimers } from "../src/sessionTimers.js";

it("pausa AFK durante los pasos y protege al dueño del poder sin borrar la inactividad acumulada", () => {
  const timers = new SessionTimers(() => {});
  const ids = ["a", "b"];
  const active: TournamentState = { ...createTournament(ids), phase: "RACE_ACTIVE",
    race: createRace("board_normal", ids, { a: "ath_03", b: "ath_10" }) };
  for (const id of ids) timers.reset(id, 0);
  timers.transition(null, active, null, 0);
  const deciding: TournamentState = { ...active, race: { ...active.race, pendingPrompt: {
    promptId: "1-1", targetPlayerId: "a", athleteId: "ath_03", hook: "POST_ROLL", type: "CONFIRM",
    options: [], promptText: "¿Saltar?", expiresAt: 74_000,
  } } };
  timers.transition(active, deciding, null, 44_000, [
    { stepId: "1", kind: "DICE_ROLLED", actorPlayerId: "a", toastText: "6", feedText: "6" },
  ]);
  expect(timers.due(45_000).warn).toEqual([]);
  expect(timers.due(46_050).warn).toEqual(["b"]);
  timers.reset("b", 46_050);
  expect(timers.due(75_050)).toMatchObject({ warn: [], kick: [] });
  timers.transition(deciding, active, { type: "POWER_DECISION_TIMEOUT", promptId: "1-1" }, 75_050);
  expect(timers.due(76_049).warn).toEqual([]);
  expect(timers.due(76_050).warn).toEqual(["a"]);
  expect(timers.due(91_050).kick).toEqual(["a"]);
  timers.dispose();
});

it("un desempate rápido no recorta la llegada ni los cinco segundos de resultados", () => {
  const timers = new SessionTimers(() => {});
  const tied: TournamentState = {
    ...createTournament(["a", "b"]), phase: "RACE_RESULTS", dice: startDiceOrder([["a", "b"]]),
  };
  const roll: AnimationStep = { stepId: "1", kind: "DICE_ROLLED", actorPlayerId: "a", toastText: "6", feedText: "6" };
  timers.transition(null, tied, null, 1000, [roll, { ...roll, kind: "POINTS_AWARDED", stepId: "2" }]);
  expect(timers.deadline).toMatchObject({ expiresAt: 22600, action: { type: "ORDER_ROLL_TIMEOUT" } });
  const resolved = { ...tied, dice: startDiceOrder([["a"], ["b"]]) };
  timers.transition(tied, resolved, { type: "ROLL_ORDER_DICE", playerId: "b" }, 1400);
  const { diceRollSpin, diceResultHold, toastDuration } = uiTheme.animationTimingsMs;
  expect(timers.deadline).toMatchObject({
    expiresAt: 1000 + diceRollSpin + diceResultHold + toastDuration + 5000, action: { type: "ADVANCE_RESULTS" },
  });
  timers.dispose();
});

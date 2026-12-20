import { createTournament, startDiceOrder, type TournamentState } from "@olimpiadas/engine";
import { uiTheme, type AnimationStep } from "@olimpiadas/shared";
import { expect, it } from "vitest";
import { SessionTimers } from "../src/sessionTimers.js";

it("un desempate rápido no recorta la llegada ni los cinco segundos de resultados", () => {
  const timers = new SessionTimers(() => {});
  const tied: TournamentState = {
    ...createTournament(["a", "b"]), phase: "RACE_RESULTS", dice: startDiceOrder([["a", "b"]]),
  };
  const roll: AnimationStep = { stepId: "1", kind: "DICE_ROLLED", actorPlayerId: "a", toastText: "6", feedText: "6" };
  timers.transition(null, tied, null, 1000, [roll, { ...roll, kind: "POINTS_AWARDED", stepId: "2" }]);
  expect(timers.deadline).toMatchObject({ expiresAt: 11000, action: { type: "ORDER_ROLL_TIMEOUT" } });
  const resolved = { ...tied, dice: startDiceOrder([["a"], ["b"]]) };
  timers.transition(tied, resolved, { type: "ROLL_ORDER_DICE", playerId: "b" }, 1400);
  const { diceRollSpin, toastDuration } = uiTheme.animationTimingsMs;
  expect(timers.deadline).toMatchObject({
    expiresAt: 1000 + diceRollSpin + toastDuration + 5000, action: { type: "ADVANCE_RESULTS" },
  });
  timers.dispose();
});

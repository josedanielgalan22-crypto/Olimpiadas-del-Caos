import { expect, it } from "vitest";
import type { AnimationStep, TournamentStats } from "@olimpiadas/shared";
import { recordStats } from "../src/raceStats.js";

it("registra dados múltiples, bombas y sabotajes reales sin contar dos veces el cambiazo ni asignar la reacción al rival", () => {
  const stats: TournamentStats = {};
  const event = { actorPlayerId: "a", toastText: "", feedText: "" };
  recordStats(stats, { boardId: "board_chaos", raceNumber: 4 }, [
    { ...event, stepId: "1", kind: "DICE_ROLLED", diceValues: [6, 6] },
    { ...event, stepId: "2", kind: "DICE_ROLLED", diceValues: [1, 3] },
    { ...event, stepId: "3", kind: "POWER_TRIGGERED", athleteId: "ath_16", targetPlayerIds: ["b", "c"] },
    { ...event, stepId: "4", kind: "POWER_TRIGGERED", athleteId: "ath_22", targetPlayerIds: ["b"] },
    { ...event, stepId: "5", kind: "RUNNER_MOVED", moveStyle: "SWAP", actorPlayerId: "b" },
    { ...event, stepId: "6", kind: "RUNNER_MOVED", moveStyle: "SWAP_PARTNER" },
    { ...event, stepId: "7", kind: "TILE_TRIGGERED", fromTile: 23, tileType: "RESET_START" },
    { ...event, stepId: "8", kind: "POWER_TRIGGERED", athleteId: "ath_29", actorPlayerId: "c", targetPlayerIds: ["b"] },
    { ...event, stepId: "9", kind: "RUNNER_TRIPPED", actorPlayerId: "b" },
  ]);
  expect(stats[4]).toMatchObject({
    a: { bombs: 1, ones: 1, sixes: 2, rolls: 4, powers: 2 },
    b: { sabotages: 2, trips: 1 }, c: { sabotages: 1, powers: 1 },
  });
});

it("cuenta por carrera puntos de casillas, caídas y bajas acreditadas al atacante sin duplicar los premios", () => {
  const stats: TournamentStats = {};
  const data = { actorPlayerId: "a", toastText: "", feedText: "" };
  const steps: AnimationStep[] = [
    { ...data, stepId: "1", kind: "TILE_TRIGGERED", fromTile: 6 },
    { ...data, stepId: "2", kind: "POINTS_AWARDED", deltaPoints: 1 },
    { ...data, stepId: "3", kind: "RUNNER_ELIMINATED", targetPlayerIds: ["b"] },
    { ...data, stepId: "4", kind: "RUNNER_TRIPPED", actorPlayerId: "c" },
    { ...data, stepId: "5", kind: "TILE_TRIGGERED", fromTile: 11 },
    { ...data, stepId: "6", kind: "POINTS_AWARDED", deltaPoints: 4 },
  ];
  recordStats(stats, { boardId: "board_chaos", raceNumber: 2 }, steps);
  recordStats(stats, { boardId: "board_normal", raceNumber: 3 }, steps.slice(1, 2));
  expect(stats[2]).toEqual({
    a: { tilePoints: 1, eliminations: 1, trips: 0 },
    c: { tilePoints: 0, eliminations: 0, trips: 1 },
  });
  expect(stats[3]?.a?.tilePoints).toBe(0);
});

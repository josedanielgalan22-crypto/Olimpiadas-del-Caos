import { expect, it } from "vitest";
import type { AnimationStep, TournamentStats } from "@olimpiadas/shared";
import { recordStats } from "../src/raceStats.js";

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

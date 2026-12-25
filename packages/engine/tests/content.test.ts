import { describe, expect, it } from "vitest";
import { allBoards, boardFor, circuits, raceBoard, type AthleteId, type ChaosEvent } from "@olimpiadas/shared";
import { createRace, createRngProvider, moveRunners, raceIsOver, resolveTurn, standUp, withdrawRunner } from "../src/index.js";
import { minimum, sequence } from "./helpers.js";

const race = (event?: ChaosEvent, a: AthleteId = "ath_33", b: AthleteId = "ath_36") =>
  ({ ...createRace("board_normal", ["a","b"], { a, b }), chaosEvent: event });

describe("circuitos de torneo", () => {
  it("preserva la rotación inicial, sin desplazamientos hacia bonus en ningún circuito", () => {
    expect([1,2,3,4].map(n => raceBoard(n).boardId)).toEqual(["board_normal","board_chaos","board_normal","board_chaos"]);
    expect(allBoards).toHaveLength(5);
    expect(circuits).toHaveLength(4);
    for (const board of allBoards) for (const t of board.specialTiles) {
      const end = "targetIndex" in t ? t.targetIndex : t.type === "BOOST" || t.type === "BACK" ? t.index + t.value : null;
      if (end === null) continue;
      expect(["BOOST","BACK","WARP","BONUS_PT"]).not.toContain(board.specialTiles.find(s => s.index === end)?.type);
    }
    expect(boardFor("board_turbo").specialTiles.filter(t => t.type === "WARP")).toHaveLength(3);
  });

  it.each(circuits)("termina carreras simuladas con alertas y levantamientos en %s", circuit => {
    let seed = 3921;
    const rng = createRngProvider(() => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2**32));
    for (let n = 1; n <= 4; n++) {
      const board = raceBoard(n, circuit);
      let state = createRace(board.boardId, ["a","b","c"], { a: "ath_33", b: "ath_36", c: "ath_29" }, n, true);
      for (let count = 0; count < 500 && !raceIsOver(state); count++) {
        const result = state.turn?.stage === "STAND_UP" ? standUp(state, rng) : resolveTurn(state, rng);
        expect(result.steps.filter(s => s.kind === "TILE_TRIGGERED").length).toBeLessThanOrEqual(32);
        state = result.race;
      }
      expect(state.runners.filter(r => r.finished)).toHaveLength(2);
    }
  });
});

it("activa en 3 y 6, dura una vuelta y queda desactivada por defecto", () => {
  for (const enabled of [false, true]) {
    let state = createRace("board_normal", ["a","b"], { a: "ath_33", b: "ath_36" }, 1, enabled);
    const alerts: number[] = [];
    for (let i = 1; i <= 12; i++) {
      const result = resolveTurn(state, minimum);
      state = result.race;
      for (const s of result.steps) if (s.kind === "CHAOS_ALERT") alerts.push(i);
      expect(state.roundNumber).toBe(1 + Math.floor(i / 2));
      expect(state.chaosEvent).toBe(enabled && [4,5,10,11].includes(i) ? "INVERTED" : undefined);
    }
    expect(alerts).toEqual(enabled ? [4,10] : []);
  }
});

it("un extra no consume otro puesto, una baja no pierde la ruleta y levantarse sí consume el turno", () => {
  let state = createRace("board_normal", ["a","b","c"], { a:"ath_33", b:"ath_25", c:"ath_36" }, 1, true);
  state.roundNumber = 2;
  state = resolveTurn(state, sequence(2)).race;
  expect(state.isExtraTurn).toBe(true);
  state = resolveTurn(state, sequence(3)).race;
  expect(state).toMatchObject({ activePlayerId: "b", roundNumber: 2, isExtraTurn: false });
  state = resolveTurn(state, sequence(3)).race;
  const left = withdrawRunner(state, "c", sequence(2), 0);
  expect(left.steps[0]?.kind).toBe("CHAOS_ALERT");
  expect(left.race).toMatchObject({ roundNumber: 3, chaosEvent: "WIND" });
  left.race.runners[1]!.isTripped = true;
  const tripped = resolveTurn(left.race, sequence(3)).race;
  expect(tripped.turn?.stage).toBe("STAND_UP");
  expect(standUp(tripped, minimum).race).toMatchObject({ roundNumber: 4 });
  expect(standUp(tripped, minimum).race.chaosEvent).toBeUndefined();
});

it("invierte cada cara antes de los poderes de dado, conserva las caras físicas y el Loro reacciona al seis efectivo", () => {
  for (let face = 1; face <= 6; face++) {
    const result = resolveTurn(race("INVERTED"), sequence(face));
    expect(result.baseRoll).toBe(7 - face);
    expect(result.race.runners[0]?.bonusPoints).toBe(face === 1 ? 1 : 0);
  }
  const twice = resolveTurn(race("INVERTED", "ath_05", "ath_28"), sequence(1,5));
  expect(twice.steps[0]).toMatchObject({ diceValues: [1,5], effectiveDice: [6,2] });
  expect(twice.race.runners[0]?.position).toBe(8);
  expect(twice.race.runners[1]!.position).toBeGreaterThan(0);
  expect(resolveTurn(race("INVERTED","ath_10"), sequence(2,6)).baseRoll).toBe(5);
});

it("moja al corredor tras moverse, respeta inmunidad y no duplica el tropiezo por dobles", () => {
  const wet = resolveTurn(race("WET"), sequence(1));
  expect(wet.steps.map(s => s.kind)).toEqual(["DICE_ROLLED","RUNNER_MOVED","RUNNER_TRIPPED"]);
  expect(resolveTurn(race("WET","ath_24"), sequence(1)).race.runners[0]?.isTripped).toBe(false);
  const doubles = resolveTurn(race("WET","ath_10"), sequence(1,1));
  expect(doubles.steps.filter(s => s.kind === "RUNNER_TRIPPED")).toHaveLength(1);
});

it("el viento añade un paso por avance con dado, no a cada dado ni al avance robado", () => {
  expect(resolveTurn(race("WIND","ath_05"), sequence(6,3)).race.runners[0]?.position).toBe(10);
  expect(resolveTurn(race("WIND","ath_33","ath_26"), sequence(1)).race.runners[0]?.position).toBe(0);
});

it("duplica solo puntos de casillas, incluso por movimiento reactivo", () => {
  const gold = { ...race("GOLD","ath_33","ath_28"), boardId: "board_chaos" as const };
  const advanced = moveRunners(gold, [{ playerId:"b", toTile:4 }]);
  const result = resolveTurn(advanced, sequence(6));
  expect(result.race.runners[0]?.bonusPoints).toBe(3);
  expect(result.race.runners[1]?.bonusPoints).toBe(2);
  expect(result.steps.some(s => s.tileType === "BONUS_PT" && s.deltaPoints === 2)).toBe(true);
});

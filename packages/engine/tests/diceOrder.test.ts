import { expect, test } from "vitest";
import {
  createRngProvider, createTournament, moveRunners, pendingAction, playerView, raceStandings,
  resolveDiceOrder, rollDie, transition,
} from "../src/index.js";
import { atPhase, sequence, track } from "./helpers.js";

test("1d6 admite ambos extremos y rechaza resultados fuera del contrato", () => {
  expect(rollDie(createRngProvider(() => 0))).toBe(1);
  expect(rollDie(createRngProvider(() => 0.999))).toBe(6);
  for (const value of [0, 7, 2.5, NaN]) expect(() => rollDie(sequence(value))).toThrow(RangeError);
});

test("solo repiten los dos empatados sin adelantar a quien ganó la primera tirada", () => {
  const { order, rollRounds } = resolveDiceOrder(["a", "b", "c", "d"], sequence(4, 3, 3, 2, 1, 6));
  expect(order).toEqual(["a", "c", "b", "d"]);
  expect(rollRounds.map(r => r.rolls)).toEqual([{ a: 4, b: 3, c: 3, d: 2 }, { b: 1, c: 6 }]);
  expect(rollRounds.map(r => r.tiedGroups)).toEqual([[["b", "c"]], []]);
});

test("un empate triple se resuelve en dos subrondas recursivas", () => {
  const { order, rollRounds } = resolveDiceOrder(["a", "b", "c"], sequence(2, 2, 2, 3, 5, 3, 2, 6));
  expect(order).toEqual(["b", "c", "a"]);
  expect(rollRounds.map(r => [r.roundNumber, r.eligiblePlayerIds])).toEqual([
    [1, ["a", "b", "c"]], [2, ["a", "b", "c"]], [3, ["a", "c"]],
  ]);
});

test("dos grupos de empate simultáneos nunca se mezclan aunque saquen los mismos dados", () => {
  const { order, rollRounds } = resolveDiceOrder(["a", "b", "c", "d"], sequence(2, 6, 2, 6, 1, 4, 4, 1));
  expect(rollRounds[0]?.tiedGroups).toEqual([["b", "d"], ["a", "c"]]);
  expect(order).toEqual(["d", "b", "a", "c"]);
});

test("la ronda oculta los dados parciales y el timeout de 20 s solo completa los que faltan", () => {
  const lobby = createTournament(["a", "b", "c"]);
  const start = transition(lobby, { type: "START_MATCH", playerId: "a" }, sequence()).state;
  const first = transition(start, { type: "ROLL_ORDER_DICE", playerId: "b" }, sequence(5));
  expect(first.serverEvents).toEqual([]);
  expect(playerView(first.state, "c")).not.toHaveProperty("dice.pendingRolls");
  expect(pendingAction(first.state)).toEqual({
    type: "ORDER_ROLL_TIMEOUT", playerIds: ["a", "c"], timeoutSeconds: 20,
  });
  expect(() => transition(first.state, { type: "ROLL_ORDER_DICE", playerId: "b" }, sequence())).toThrow(/pendiente/);
  const tie = transition(first.state, { type: "ORDER_ROLL_TIMEOUT" }, sequence(3, 5));
  expect(tie.serverEvents).toEqual([{
    type: "ORDER_ROLL_RESULT", rolls: { a: 3, b: 5, c: 5 }, tiedGroups: [["b", "c"]],
  }]);
  const state = atPhase(tie.state, "DRAFT_1_ORDER_ROLL");
  expect(state.dice.rollRounds[0]?.autoRolled).toEqual(["a", "c"]);
  expect(pendingAction(state)?.playerIds).toEqual(["b", "c"]);
  expect(() => transition(state, { type: "ROLL_ORDER_DICE", playerId: "a" }, sequence())).toThrow(/pendiente/);
  const next = transition(state, { type: "ORDER_ROLL_TIMEOUT" }, sequence(2, 6, 0, 0, 0, 0, 0, 0));
  expect(next.state.orderHistory[0]?.order).toEqual(["c", "b", "a"]);
  expect(next.state.orderHistory[0]?.rollRounds).toHaveLength(2);
});

test("a igual posición gana la llegada más antigua, incluso tras volver a la misma casilla", () => {
  const start = track();
  expect(start.moveSequenceCounter).toBe(0);
  expect(start.runners.map(r => r.lastPositionSeq)).toEqual([0, 1, 2, 3]);
  const first = moveRunners(start, [{ playerId: "c", toTile: 10 }, { playerId: "b", toTile: 10 }]);
  expect(raceStandings(first.runners)).toEqual(["c", "b", "a", "d"]);
  const back = moveRunners(first, [{ playerId: "c", toTile: 11 }]);
  const finish = moveRunners(back, [
    { playerId: "c", toTile: 10 }, { playerId: "a", toTile: 31 }, { playerId: "d", toTile: 32 },
  ]);
  expect(raceStandings(finish.runners)).toEqual(["d", "a", "b", "c"]);
  expect(finish.runners.map(r => r.position)).toEqual([30, 10, 10, 30]);
});

test("a igual cruce sin limitar se prioriza al corredor activo", () => {
  const finish = moveRunners(track(), [{ playerId: "d", toTile: 33 }, { playerId: "a", toTile: 33 }]);
  expect(raceStandings(finish.runners)).toEqual(["a", "d", "b", "c"]);
});

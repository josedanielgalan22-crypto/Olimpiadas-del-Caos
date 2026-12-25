import { expect, it } from "vitest";
import { moveRunners, resolveTurn, resumePower, standUp, startRace, withdrawRunner } from "../src/index.js";
import { minimum, sequence, track } from "./helpers.js";

it("conserva origen y caída de la bomba en el mismo turno sin modificar el estado anterior", () => {
  const race = moveRunners(track(), [{ playerId: "a", toTile: 21 }]);
  const { history } = resolveTurn(race, sequence(2)).race;
  expect(race.history.frames).toEqual([{ turn: 0, round: 0, positions: [0,0,0,0] }]);
  expect(history.frames.slice(1)).toEqual([
    { turn: 1, round: 1, positions: [23,0,0,0] },
    { turn: 1, round: 1, positions: [0,0,0,0], event: { kind: "RESET_START", indices: [0] } },
  ]);
});

it("registra SWAP simultáneo para ambos corredores y mantiene índices aunque se retire uno", () => {
  const race = moveRunners(track(), [{ playerId: "a", toTile: 18 }, { playerId: "c", toTile: 26 }]);
  const swap = resolveTurn(race, sequence(2)).race;
  expect(swap.history.frames.at(-1)).toEqual({
    turn: 1, round: 1, positions: [26,0,20,0], event: { kind: "SWAP", indices: [0,2] },
  });
  const next = withdrawRunner(swap, "b", minimum, 0).race;
  const done = resolveTurn(next, sequence(2)).race;
  expect(done.history.frames.at(-1)).toMatchObject({ turn: 3, positions: [26,0,22,0] });
});

it("una decisión pendiente no añade un turno y levantarse sí lo consume", () => {
  const race = track("board_normal");
  race.runners[0]!.athleteId = "ath_03";
  race.runners[1]!.isTripped = true;
  const started = startRace(race, minimum).race;
  const paused = resolveTurn(started, sequence(4)).race;
  expect(paused.history.frames).toHaveLength(1);
  const resumed = resumePower(paused, { type: "SUBMIT_POWER_DECISION", promptId: paused.pendingPrompt!.promptId,
    playerId: "a", decision: false }, minimum).race;
  const done = standUp(resumed, minimum).race;
  expect(done.history.frames.map(f => [f.turn, f.positions[0]])).toEqual([[0,0],[1,4],[2,4]]);
});

it("las rondas avanzan al rotar todos los asientos, cada turno extra tiene su propia muestra", () => {
  let race = track("board_normal");
  race.extraTurnQueue.push("a");
  for (let n = 0; n < 6; n++) race = resolveTurn(race, sequence(4)).race;
  expect(race.history.frames.map(f => f.round)).toEqual([0,1,1,1,1,1,2]);
  expect(race.history.frames.map(f => f.turn)).toEqual([0,1,2,3,4,5,6]);
});

it("registra la llegada a meta, también en el cierre de carrera", () => {
  const race = moveRunners(track("board_normal"), [{ playerId: "a", toTile: 29 }, { playerId: "b", toTile: 29 }]);
  const first = resolveTurn(race, sequence(4)).race;
  const second = resolveTurn(first, sequence(4)).race;
  expect(second.history.frames.map(f => f.positions.slice(0,2))).toEqual([[0,0],[30,29],[30,30]]);
});

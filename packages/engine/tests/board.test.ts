import { expect, test } from "vitest";
import {
  moveRunners, raceIsOver, raceStandings, resolveMove, resolveTurn,
} from "../src/index.js";
import { sequence, track } from "./helpers.js";

test("las 29 casillas interiores del circuito Clásico son normales", () => {
  const race = track("board_normal");
  for (let distance = 1; distance < 30; distance++) {
    const result = resolveMove(race, distance);
    expect(result.triggeredTile).toBeNull();
    expect(result.tileTriggersThisTurn).toBe(0);
    expect(result.race.runners[0]).toMatchObject({ position: distance, lastPositionSeq: 1 });
  }
  expect(race.moveSequenceCounter).toBe(0);
  expect(race.runners[0]?.position).toBe(0);
});

test.each([
  [4, "BOOST", 6], [14, "BOOST", 16], [24, "BOOST", 26],
  [9, "BACK", 7], [17, "BACK", 15], [27, "BACK", 25],
  [12, "WARP", 18], [23, "RESET_START", 0],
] as const)("Caos %i → %s hasta %i solo dispara una casilla", (index, type, target) => {
  const initial = track();
  const result = resolveMove(initial, index);
  expect(result.triggeredTile?.type).toBe(type);
  expect(result.tileTriggersThisTurn).toBe(1);
  expect(result.bonusPoints).toBe(0);
  expect(result.race.runners[0]).toMatchObject({ position: target, lastPositionSeq: 2, bonusPoints: 0 });
  expect(result.race.moveSequenceCounter).toBe(2);
  expect(initial.runners[0]?.position).toBe(0);
});

test("tras WARP, un segundo aterrizaje en el mismo turno no activa RESET_START", () => {
  const warp = resolveMove(track(), 12);
  const second = resolveMove(warp.race, 5, warp.tileTriggersThisTurn);
  expect(second.race.runners[0]).toMatchObject({ position: 23, lastPositionSeq: 3 });
  expect(second.triggeredTile).toBeNull();
  expect(second.tileTriggersThisTurn).toBe(1);
});

test.each([6, 16, 25])("BONUS_PT en %i da un punto en cada visita", index => {
  const first = resolveMove(track(), index);
  expect(first.bonusPoints).toBe(1);
  expect(first.race.moveSequenceCounter).toBe(1);
  const back = moveRunners(first.race, [{ playerId: "a", toTile: index - 1 }]);
  const second = resolveMove(back, 1);
  expect(second.bonusPoints).toBe(1);
  expect(second.race.runners[0]).toMatchObject({ bonusPoints: 2, lastPositionSeq: 3 });
});

test.each([11, 21])("TRIP en %i consume un turno sin tirar y luego se limpia", index => {
  const initial = resolveMove(track(), index).race;
  expect(initial.runners[0]?.isTripped).toBe(true);
  const skipped = resolveTurn(initial, sequence());
  expect(skipped.baseRoll).toBeNull();
  expect(skipped.skipped).toEqual(["a"]);
  expect(skipped.race.activePlayerId).toBe("b");
  expect(skipped.race.runners[0]).toMatchObject({ isTripped: false, lastPositionSeq: 1, position: index });
  expect(initial.runners[0]?.isTripped).toBe(true);
});

test("SWAP elige al más próximo por delante y al más antiguo en caso de empate", () => {
  const initial = moveRunners(track(), [
    { playerId: "c", toTile: 23 }, { playerId: "b", toTile: 23 }, { playerId: "d", toTile: 25 },
    { playerId: "a", toTile: 16 },
  ]);
  const snapshot = structuredClone(initial);
  const { race, tileTriggersThisTurn } = resolveMove(initial, 4);
  const { steps } = resolveTurn(initial, sequence(4));
  expect(initial).toEqual(snapshot);
  expect(tileTriggersThisTurn).toBe(1);
  expect(race.runners.map(r => [r.playerId, r.position, r.lastPositionSeq])).toEqual([
    ["a", 23, 7], ["b", 23, 2], ["c", 20, 6], ["d", 25, 3],
  ]);
  expect(race.moveSequenceCounter).toBe(7);
  expect(raceStandings(race.runners)).toEqual(["d", "b", "a", "c"]);
  expect(steps.filter(s => s.kind === "RUNNER_MOVED").map(s => s.actorPlayerId)).toEqual(["a", "c", "a"]);
});

test("SWAP en cabeza ignora a los finalistas y a los corredores en la misma casilla", () => {
  const start = moveRunners(track(), [{ playerId: "b", toTile: 30 }, { playerId: "c", toTile: 20 }]);
  const result = resolveMove(start, 20);
  expect(result.triggeredTile?.type).toBe("SWAP");
  expect(result.race.runners.map(r => r.position)).toEqual([20, 30, 20, 0]);
  expect(result.race.moveSequenceCounter).toBe(3);
});

test("no hay posiciones negativas ni incrementos de secuencia sin desplazamiento", () => {
  const race = moveRunners(track(), [{ playerId: "b", toTile: -1 }]);
  expect(race.runners[1]?.position).toBe(0);
  expect(race.moveSequenceCounter).toBe(0);
  expect(resolveMove(race, -4).race.moveSequenceCounter).toBe(0);
});

test("el turno salta finalistas y tropezados y la carrera termina en el segundo cruce", () => {
  const race = moveRunners(track(), [
    { playerId: "a", toTile: 28 }, { playerId: "b", toTile: 11 }, { playerId: "c", toTile: 29 },
  ]);
  race.runners[1]!.isTripped = true;
  const first = resolveTurn(race, sequence(2));
  expect(first.skipped).toEqual(["b"]);
  expect(first.race.activePlayerId).toBe("c");
  expect(first.race.runners[0]).toMatchObject({ finished: true, finishRank: 1 });
  expect(raceIsOver(first.race)).toBe(false);
  const second = resolveTurn(first.race, sequence(6));
  expect(raceIsOver(second.race)).toBe(true);
  expect(raceStandings(second.race.runners)).toEqual(["a", "c", "b", "d"]);
  expect(() => resolveTurn(second.race, sequence())).toThrow(/terminado/);
});

import { expect, test } from "vitest";
import { boards } from "@olimpiadas/shared";
import {
  moveRunners, raceIsOver, raceStandings, resolveMove, resolveTurn, standUp, startRace,
} from "../src/index.js";
import { sequence, track } from "./helpers.js";

test("guarda la alerta del primer cruce y no la del segundo", () => {
  const first = moveRunners({ ...track(), chaosEvent: "WIND" }, [{ playerId: "a", toTile: 31 }]);
  const second = moveRunners({ ...first, chaosEvent: undefined }, [{ playerId: "c", toTile: 30 }]);
  expect(second.winnerChaosEvent).toBe("WIND");
  const calm = moveRunners(track(), [{ playerId: "a", toTile: 30 }]);
  expect(moveRunners({ ...calm, chaosEvent: "WET" }, [{ playerId: "b", toTile: 30 }]).winnerChaosEvent).toBeUndefined();
});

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
  [3, "BOOST", 5], [24, "BOOST", 26],
  [9, "BACK", 7], [17, "BACK", 15],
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

test("ningún desplazamiento fijo desemboca en otro bonus", () => {
  for (const board of boards) for (const tile of board.specialTiles) {
    if (!("targetIndex" in tile) && tile.type !== "BOOST" && tile.type !== "BACK") continue;
    const to = "targetIndex" in tile ? tile.targetIndex : tile.index + tile.value;
    const dest = board.specialTiles.find(t => t.index === to);
    expect(["BOOST", "BACK", "WARP", "BONUS_PT"]).not.toContain(dest?.type);
  }
});

test("el límite de seguridad detiene la cadena sin revertir el último movimiento", () => {
  const limit = boards.find(b => b.boardId === "board_chaos")!.maxTileTriggersPerTurn;
  const result = resolveMove(track(), 19, limit - 1);
  expect(result.race.runners[0]).toMatchObject({ position: 21, isTripped: false });
  expect(result.tileTriggersThisTurn).toBe(limit);
});

test("tras WARP, un segundo aterrizaje en el mismo turno activa RESET_START", () => {
  const warp = resolveMove(track(), 12);
  const second = resolveMove(warp.race, 5, warp.tileTriggersThisTurn);
  expect(second.race.runners[0]).toMatchObject({ position: 0, lastPositionSeq: 4 });
  expect(second.triggeredTile?.type).toBe("RESET_START");
  expect(second.tileTriggersThisTurn).toBe(2);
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
  const waiting = startRace(initial, sequence());
  expect(waiting.race.activePlayerId).toBe("a");
  expect(waiting.race.turn?.stage).toBe("STAND_UP");
  expect(waiting.race.runners[0]?.isTripped).toBe(true);
  expect(() => resolveTurn(waiting.race, sequence())).toThrow(/levantarte/);
  const skipped = standUp(waiting.race, sequence());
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
  expect(tileTriggersThisTurn).toBe(2);
  expect(race.runners.map(r => [r.playerId, r.position, r.lastPositionSeq])).toEqual([
    ["a", 0, 8], ["b", 23, 2], ["c", 20, 6], ["d", 25, 3],
  ]);
  expect(race.moveSequenceCounter).toBe(8);
  expect(raceStandings(race.runners)).toEqual(["d", "b", "c", "a"]);
  expect(steps.filter(s => s.kind === "RUNNER_MOVED").map(s => s.actorPlayerId)).toEqual(["a", "c", "a", "a"]);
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

test("tras el primer cruce el tropezado debe levantarse antes del segundo cruce", () => {
  const race = moveRunners(track(), [
    { playerId: "a", toTile: 28 }, { playerId: "b", toTile: 11 }, { playerId: "c", toTile: 29 },
  ]);
  race.runners[1]!.isTripped = true;
  const first = resolveTurn(race, sequence(2));
  expect(first.skipped).toEqual([]);
  expect(first.race.activePlayerId).toBe("b");
  expect(first.race.runners[0]).toMatchObject({ finished: true, finishRank: 1 });
  expect(raceIsOver(first.race)).toBe(false);
  const lifted = standUp(first.race, sequence());
  expect(lifted.skipped).toEqual(["b"]);
  expect(lifted.race.activePlayerId).toBe("c");
  const second = resolveTurn(lifted.race, sequence(6));
  expect(raceIsOver(second.race)).toBe(true);
  expect(raceStandings(second.race.runners)).toEqual(["a", "c", "b", "d"]);
  expect(() => resolveTurn(second.race, sequence())).toThrow(/terminado/);
});

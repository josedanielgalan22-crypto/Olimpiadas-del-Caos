import { expect, test } from "vitest";
import type { Totals, TournamentStats } from "@olimpiadas/shared";
import { createTournament, moveRunners, resolveTurn, selectAwards, tournamentTotals } from "../src/index.js";
import { sequence, track, twoPlayerLineup } from "./helpers.js";

const zero: Totals = { bombs: 0, ones: 0, sixes: 0, rolls: 0, distance: 0, points: 0,
  trips: 0, powers: 0, sabotages: 0, tilePoints: 0, eliminations: 0 };

test("suma todas las carreras y cada dado de orden revelado sin alterar la clasificación", () => {
  const state = twoPlayerLineup();
  const before = structuredClone(state);
  const stats: TournamentStats = {
    1: { a: { tilePoints: 0, trips: 2, eliminations: 0, ones: 1, rolls: 5, powers: 2 } },
    2: { a: { tilePoints: 1, trips: 1, eliminations: 0, sixes: 2, rolls: 6, powers: 1, bombs: 1 } },
  };
  const totals = tournamentTotals(state, stats);
  expect(totals.a).toMatchObject({ trips: 3, sixes: 5, ones: 1, rolls: 14, powers: 3, bombs: 1 });
  expect(totals.b).toMatchObject({ ones: 3, sixes: 0, rolls: 3 });
  expect(selectAwards(["a","b"], totals)).toHaveLength(3);
  expect(state).toEqual(before);
});

test("selecciona tres máximos positivos, desempata por podio y completa un torneo sin incidentes", () => {
  const totals = { a: { ...zero, sixes: 3, ones: 2, powers: 5 }, b: { ...zero, sixes: 3, ones: 1, powers: 1 } };
  expect(selectAwards(["b", "a"], totals)).toEqual([
    { kind: "sixes", playerId: "b", count: 3 },
    { kind: "powers", playerId: "a", count: 5 },
    { kind: "ones", playerId: "a", count: 2 },
  ]);
  const quiet = { a: { ...zero, distance: 90, rolls: 28, points: 8 }, b: { ...zero, distance: 99, rolls: 28, points: 6 } };
  expect(selectAwards(["a", "b"], quiet).map(a => a.kind)).toEqual(["distance", "rolls", "points"]);
  expect(selectAwards(["a", "b"], tournamentTotals(createTournament(["a", "b"]), {}))).toEqual([]);
});

test("la secuencia del intercambio guarda los dos destinos antes de disparar la bomba", () => {
  const race = moveRunners(track(), [{ playerId: "a", toTile: 16 }, { playerId: "c", toTile: 23 }]);
  const { steps } = resolveTurn(race, sequence(4));
  expect(steps.slice(2, 7)).toMatchObject([
    { tileType: "SWAP", fromTile: 20 },
    { moveStyle: "SWAP", actorPlayerId: "c", toTile: 20, lastPositionSeq: 4 },
    { moveStyle: "SWAP_PARTNER", actorPlayerId: "a", toTile: 23, lastPositionSeq: 5 },
    { tileType: "RESET_START", fromTile: 23, toTile: 0 },
    { moveStyle: "RESET_START", toTile: 0, lastPositionSeq: 6 },
  ]);
  const shortcut = resolveTurn(moveRunners(track(), [{ playerId: "a", toTile: 8 }]), sequence(4));
  expect(shortcut.steps).toContainEqual(expect.objectContaining({ tileType: "WARP", fromTile: 12, toTile: 18 }));
  expect(shortcut.steps.at(-1)).toMatchObject({ moveStyle: "WARP", toTile: 18 });
});

import { expect, test } from "vitest";
import {
  createTournament, pendingAction, playerView, raceIsOver, raceStandings, resolveTurn,
  startRace, transition, type RaceState, type TournamentState,
} from "../src/index.js";
import { atPhase, sequence } from "./helpers.js";
import { answer, positions, raceOf, roll, timeout } from "./powerHelpers.js";

function activeState(race: RaceState): TournamentState {
  return { ...createTournament(race.runners.map(r => r.playerId)), phase: "RACE_ACTIVE", race };
}

test("el orden es sustitución, multiplicación, penalización y mínimo, con suelo global de cero", () => {
  expect(positions(roll(["ath_04", "ath_13"], [1]))[0]).toBe(5);
  expect(positions(answer(roll(["ath_03", "ath_13"], [3]), true))[0]).toBe(5);
  const duck = roll(["ath_06", "ath_13"], [3]);
  expect(positions(duck)[0]).toBe(3);
  expect(duck.steps.filter(s => s.kind === "POWER_TRIGGERED").map(s => s.athleteId)).toEqual(["ath_13", "ath_06"]);
  expect(positions(answer(roll(["ath_12", "ath_13"], []), "HIGH", 1))[0]).toBe(0);
});

test("Avestruz ignora el Slime solo si elige cinco fijas, sin lanzar dado ni activar oyentes", () => {
  const prompt = roll(["ath_02", "ath_13", "ath_28"], []);
  const fixed = answer(prompt, "FIXED_5");
  expect(positions(fixed)).toEqual([5, 0, 0]);
  expect(fixed.steps.some(s => s.kind === "DICE_ROLLED" || s.athleteId === "ath_13")).toBe(false);
  expect(positions(answer(prompt, "ROLL", 6))).toEqual([5, 0, 2]);
  expect(positions(timeout(prompt))).toEqual([5, 0, 0]);
});

test("Tiburón no elimina en la salida cuando el Slime deja su avance a cero", () => {
  const result = roll(["ath_31", "ath_13", "ath_29"], [1]);
  expect(positions(result)).toEqual([0, 0, 0]);
  expect(result.race.runners.every(r => !r.isEliminated)).toBe(true);
  expect(result.bonusPoints).toBe(0);
});

test.each([1, 29])("Tiburón puede eliminar en %i y se proclama superviviente si queda solo", index => {
  const result = roll(["ath_31", "ath_36"], [1], [index - 1, index]);
  expect(result.race.runners[1]).toMatchObject({ isEliminated: true, eliminatedOrder: 1 });
  expect(result.race.runners[0]).toMatchObject({ finishRank: 1, bonusPoints: 1, position: index });
  expect(raceIsOver(result.race)).toBe(true);
  expect(result.race.turn).toBeNull();
  expect(() => resolveTurn(result.race, sequence())).toThrow(/terminado/);
});

test("Tiburón suelta a Garrapata si elimina a su huésped y desactiva el aura y los oyentes", () => {
  const race = raceOf(["ath_31", "ath_13", "ath_28", "ath_19", "ath_33"], [0, 3, 3, 2, 0]);
  race.runners[3]!.attachedToPlayerId = "b";
  const first = resolveTurn(race, sequence(4));
  expect(first.race.runners[3]).toMatchObject({ attachedToPlayerId: null, isEliminated: false, position: 2 });
  expect(first.race.activePlayerId).toBe("d");
  expect(first.bonusPoints).toBe(2);
  expect(raceStandings(first.race.runners)).toEqual(["a", "d", "e", "c", "b"]);
  const second = resolveTurn(first.race, sequence(6));
  expect(positions(second)).toEqual([3, 3, 3, 8, 0]);
  expect(second.steps.some(s => ["ath_13", "ath_28"].includes(s.athleteId!))).toBe(false);
});

test("si Garrapata está en la misma casilla muere también y el superviviente ocupa el segundo puesto", () => {
  const race = raceOf(["ath_31", "ath_33", "ath_19", "ath_35"], [3, 5, 5, 30]);
  Object.assign(race.runners[3]!, { finished: true, finishRank: 1 });
  race.runners[2]!.attachedToPlayerId = "b";
  const result = resolveTurn(race, sequence(2));
  expect(raceIsOver(result.race)).toBe(true);
  expect(result.race.runners[0]).toMatchObject({ bonusPoints: 2, finishRank: 2 });
  expect(result.race.runners[2]).toMatchObject({ isEliminated: true, attachedToPlayerId: null });
  expect(raceStandings(result.race.runners)).toEqual(["d", "a", "c", "b"]);
});

test("Urraca y Buitre actualizan la secuencia, sin BONUS_PT, RESET_START ni arrastrar a Garrapata", () => {
  const race = raceOf(["ath_36", "ath_26", "ath_27", "ath_19"], [0, 5, 21, 5], "board_chaos");
  race.runners[3]!.attachedToPlayerId = "b";
  const result = resolveTurn(race, sequence(1));
  expect(positions(result)).toEqual([0, 6, 23, 5]);
  expect(result.race.runners.slice(1, 3).map(r => r.lastPositionSeq)).toEqual([1, 2]);
  expect(result.steps.filter(s => s.kind === "POWER_TRIGGERED").map(s => s.athleteId)).toEqual(["ath_26", "ath_27"]);
  expect(result.steps.some(s => s.kind === "TILE_TRIGGERED" || s.kind === "POINTS_AWARDED")).toBe(false);
});

test("dos cruces reactivos cierran la carrera sin encadenar nuevas reacciones", () => {
  const result = roll(["ath_33", "ath_26", "ath_27"], [1], [10, 29, 28]);
  expect(raceIsOver(result.race)).toBe(true);
  expect(result.race.runners.map(r => r.finishRank)).toEqual([null, 1, 2]);
  expect(positions(result)).toEqual([10, 30, 30]);
});

test("un segundo cruce causado por Loro interrumpe el turno antes de mover al activo", () => {
  const race = raceOf(["ath_36", "ath_28", "ath_33"], [25, 29, 30]);
  Object.assign(race.runners[2]!, { finished: true, finishRank: 1 });
  const result = resolveTurn(race, sequence(6));
  expect(positions(result)).toEqual([25, 30, 30]);
  expect(result.race.runners[0]?.bonusPoints).toBe(2);
  expect(result.race.runners[1]?.finishRank).toBe(2);
});

test("Gato Colado no se concede otro turno con su propio 2 y vuelve al orden normal", () => {
  const first = roll(["ath_36", "ath_33", "ath_25"], [2]);
  const extra = resolveTurn(first.race, sequence(2));
  expect(extra.steps.some(s => s.kind === "EXTRA_TURN_GRANTED")).toBe(false);
  expect(extra.race).toMatchObject({ activePlayerId: "b", isExtraTurn: false, extraTurnQueue: [] });
  const normal = resolveTurn(extra.race, sequence(3));
  expect(normal.race).toMatchObject({ activePlayerId: "c", isExtraTurn: false });
});

test("los turnos extra pendientes conservan el orden y se descartan al eliminar a su dueño", () => {
  const race = raceOf(["ath_31", "ath_25", "ath_33", "ath_36"], [0, 2, 6, 4]);
  const result = resolveTurn(race, sequence(2));
  expect(result.race).toMatchObject({ activePlayerId: "c", isExtraTurn: false, extraTurnQueue: [] });
  expect(result.race.runners[1]?.isEliminated).toBe(true);
});

test.each([9, 11, 17, 21, 23, 27])("Hormiga ignora la casilla negativa %i", index => {
  const result = roll(["ath_24", "ath_36"], [1], [index - 1, 0], "board_chaos");
  expect(result.race.runners[0]).toMatchObject({ position: index, isTripped: false });
  expect(result.steps.map(s => s.kind)).not.toContain("TILE_TRIGGERED");
});

test("Hormiga ignora Mofeta, Erizo y Medusa y evita que Hiena reaccione", () => {
  const skunk = roll(["ath_24", "ath_15", "ath_29"], [4], [0, 4, 0]);
  const hedgehog = roll(["ath_24", "ath_14", "ath_29"], [5], [0, 2, 0]);
  const jelly = roll(["ath_18", "ath_24", "ath_29"], [1], [0, 5, 0]);
  expect(positions(hedgehog)[0]).toBe(5);
  for (const result of [skunk, hedgehog, jelly]) {
    expect(result.race.runners[2]?.position).toBe(0);
    expect(result.steps.map(s => s.kind)).not.toContain("RUNNER_TRIPPED");
    expect(result.steps.some(s => s.fxId === "FX_SHIELD_BLOCK")).toBe(true);
    expect(result.skipped).toEqual([]);
  }
});

test("Garrapata sigue el desplazamiento del huésped incluido WARP y no vuelve a activar la casilla", () => {
  const race = raceOf(["ath_33", "ath_19", "ath_36"], [10, 10, 0], "board_chaos");
  race.runners[1]!.attachedToPlayerId = "a";
  const result = resolveTurn(race, sequence(2));
  expect(positions(result)).toEqual([18, 18, 0]);
  expect(result.race.moveSequenceCounter).toBe(4);
  expect(result.steps.filter(s => s.kind === "TILE_TRIGGERED")).toHaveLength(1);
  expect(result.pendingPrompt?.hook).toBe("ON_TURN_START");
  const stay = timeout(result);
  expect(stay.skipped).toEqual(["b"]);
  expect(stay.race.activePlayerId).toBe("c");
});

test("una decisión de Garrapata fuera de turno pausa antes de la casilla y la reanuda una sola vez", () => {
  const first = roll(["ath_33", "ath_19", "ath_36"], [3], [3, 6, 0], "board_chaos");
  expect(first.pendingPrompt).toMatchObject({ hook: "ON_SHARE_TILE", targetPlayerId: "b" });
  expect(first.race.runners[0]?.bonusPoints).toBe(0);
  const attached = timeout(first);
  expect(attached.race.runners[1]?.attachedToPlayerId).toBe("a");
  expect(attached.race.runners[0]?.bonusPoints).toBe(1);
  expect(attached.steps.filter(s => s.kind === "TILE_TRIGGERED")).toHaveLength(1);
  const detached = answer(attached, true);
  expect(detached.race.runners[0]?.bonusPoints).toBe(1);
  expect(detached.steps.map(s => s.kind)).not.toContain("TILE_TRIGGERED");
});

test("el prompt POST_ROLL sobrevive a serialización sin repetir el dado, puntos ni pasos", () => {
  const before = activeState(raceOf(["ath_03", "ath_28"]));
  const result = transition(before, { type: "ROLL_TURN_DICE", playerId: "a" }, sequence(6), 5000);
  const prompt = result.pendingPrompt!;
  expect(prompt).toMatchObject({ targetPlayerId: "a", hook: "POST_ROLL", expiresAt: 35000 });
  expect(result.serverEvents).toContainEqual({ type: "POWER_DECISION_PROMPT", prompt });
  expect(pendingAction(result.state)).toMatchObject({ type: "POWER_DECISION_TIMEOUT", timeoutSeconds: 30 });
  expect(playerView(result.state, "b")).toHaveProperty("race.pendingPrompt", null);
  expect(playerView(result.state, "b")).not.toHaveProperty("race.turn");
  expect(playerView(result.state, "a")).toHaveProperty("race.pendingPrompt.promptId", prompt.promptId);
  const paused: TournamentState = JSON.parse(JSON.stringify(result.state));
  const action = { type: "SUBMIT_POWER_DECISION", playerId: "a", promptId: prompt.promptId, decision: "YES" } as const;
  expect(() => transition(paused, { type: "TURN_ROLL_TIMEOUT" }, sequence())).toThrow(/pendiente/);
  expect(() => transition(paused, { ...action, playerId: "b" }, sequence())).toThrow(/dueño/);
  expect(() => transition(paused, { ...action, promptId: "antiguo" }, sequence())).toThrow(/pendiente/);
  expect(() => transition(paused, { ...action, decision: "quizá" }, sequence())).toThrow(/inválida/);
  const resumed = transition(paused, action, sequence(), 34999);
  expect(atPhase(resumed.state, "RACE_ACTIVE").race.runners.map(r => r.position)).toEqual([12, 2]);
  expect(resumed.animationSteps.some(s => s.kind === "DICE_ROLLED")).toBe(false);
  expect(resumed.serverEvents.some(s => s.type === "TURN_ROLLED")).toBe(false);
  const steps = [...result.animationSteps, ...resumed.animationSteps];
  expect(steps.map(s => s.stepId)).toEqual(steps.map((_, i) => String(i + 1)));
  expect(() => transition(resumed.state, action, sequence())).toThrow(/pendiente/);
  const expired = transition(paused, action, sequence(), 35000);
  expect(atPhase(expired.state, "RACE_ACTIVE").race.runners[0]?.position).toBe(6);
  expect(paused).toEqual(result.state);
});

test("PRE_ROLL espera la tirada manual, y el timeout de selección usa el default sin adelantar el dado", () => {
  const race = raceOf(["ath_07", "ath_36"]);
  const paused = startRace(race, sequence(), 100);
  expect(paused.pendingPrompt?.expiresAt).toBe(30100);
  const ready = timeout(paused);
  expect(ready.pendingPrompt).toBeNull();
  expect(ready.baseRoll).toBeNull();
  expect(positions(resolveTurn(ready.race, sequence(4)))[0]).toBe(8);
  expect(() => answer(paused, 7)).toThrow(/inválida/);
});

test("el Pulpo elige entre rivales vivos por RNG y el Sapo descarta su poder si vence el plazo", () => {
  const race = raceOf(["ath_20", "ath_08", "ath_36", "ath_33"]);
  race.runners[2]!.isEliminated = true;
  race.runners[2]!.eliminatedOrder = 1;
  const start = startRace(race, sequence());
  expect(start.pendingPrompt?.options.map(o => o.id)).toEqual(["a", "d"]);
  const frog = timeout(start, 1);
  expect(frog.race.runners[1]?.powerMemory.predictedWinnerId).toBe("d");
  expect(frog.pendingPrompt?.options.map(o => o.id)).toEqual(["b", "d", "SKIP_POWER"]);
  expect(() => answer(frog, "c")).toThrow(/inválida/);
  const ready = timeout(frog);
  expect(ready.race.activePlayerId).toBe("a");
  expect(positions(resolveTurn(ready.race, sequence(2)))[0]).toBe(2);
});

test("las bonificaciones de carrera se abonan al dueño y se reflejan una vez en los resultados", () => {
  const race = raceOf(["ath_33", "ath_08", "ath_36"], [24, 29, 1]);
  const initial = startRace(race, sequence());
  const state = activeState(initial.race);
  const prediction = transition(state, {
    type: "SUBMIT_POWER_DECISION", promptId: initial.pendingPrompt!.promptId, playerId: "b", decision: "a",
  }, sequence());
  const first = transition(prediction.state, { type: "TURN_ROLL_TIMEOUT" }, sequence(6));
  expect(first.state.players.map(p => p.totalPoints)).toEqual([1, 0, 0]);
  const final = transition(first.state, { type: "TURN_ROLL_TIMEOUT" }, sequence(1));
  expect(final.state.phase).toBe("RACE_RESULTS");
  expect(final.state.players.map(p => p.totalPoints)).toEqual([4, 2, 2]);
  expect(final.state.raceResults[0]?.points).toEqual({ a: 4, b: 2, c: 2 });
});

test("Koala y Fénix usan las distancias al inicio del turno, antes de que reaccione el Loro", () => {
  expect(positions(roll(["ath_23", "ath_28"], [6], [0, 3]))).toEqual([8, 5]);
  expect(positions(roll(["ath_34", "ath_28"], [6], [0, 6]))).toEqual([6, 8]);
});

test("el dado precede a sus FX y el lote del protocolo respeta los identificadores globales", () => {
  const state = activeState(raceOf(["ath_05", "ath_28"]));
  const result = transition(state, { type: "ROLL_TURN_DICE", playerId: "a" }, sequence(6, 3));
  expect(result.animationSteps[0]).toMatchObject({ kind: "DICE_ROLLED", diceValues: [6, 3], stepId: "1" });
  expect(result.animationSteps.filter(s => s.kind === "POWER_TRIGGERED").map(s => s.fxId))
    .toEqual(["FX_SPEED_BURST", "FX_REACTION_PING"]);
  expect(result.serverEvents).toContainEqual({ type: "ANIMATION_BATCH", steps: result.animationSteps });
});

test("la presentación simultánea de atletas abre ON_RACE_START y vuelve a PRE_ROLL sin tirar", () => {
  const lobby = createTournament(["a", "b"]);
  const state: TournamentState = {
    ...lobby, phase: "RACE_LINEUP_SELECT", turnOrder: ["a", "b"], selections: {},
    players: lobby.players.map(p => ({ ...p, team: p.playerId === "a" ? ["ath_02"] : ["ath_08"] })),
  };
  const reveal = transition(state, { type: "LINEUP_TIMEOUT" }, sequence(0, 0), 500);
  expect(reveal.serverEvents.map(e => e.type)).toEqual(["RACE_LINEUP_REVEALED", "POWER_DECISION_PROMPT"]);
  expect(reveal.pendingPrompt).toMatchObject({ targetPlayerId: "b", hook: "ON_RACE_START", expiresAt: 30500 });
  const chooseMove = transition(reveal.state, {
    type: "POWER_DECISION_TIMEOUT", promptId: reveal.pendingPrompt!.promptId,
  }, sequence(0), 30500);
  expect(chooseMove.pendingPrompt).toMatchObject({ targetPlayerId: "a", hook: "PRE_ROLL", expiresAt: 60500 });
  expect(chooseMove.pendingPrompt?.promptId).not.toBe(reveal.pendingPrompt?.promptId);
  const fixed = transition(chooseMove.state, {
    type: "POWER_DECISION_TIMEOUT", promptId: chooseMove.pendingPrompt!.promptId,
  }, sequence(), 60500);
  expect(atPhase(fixed.state, "RACE_ACTIVE").race.runners[0]?.position).toBe(5);
  expect(pendingAction(fixed.state)).toMatchObject({ type: "TURN_ROLL_TIMEOUT", playerIds: ["b"] });
});

test("si se interrumpe el avance no se ejecutan adelantamientos posteriores ni se vuelve a activar la caída", () => {
  const result = roll(["ath_17", "ath_14", "ath_36", "ath_29"], [6], [7, 10, 12, 0], "board_chaos");
  expect(positions(result)).toEqual([11, 9, 12, 2]);
  expect(result.steps.filter(s => s.kind === "RUNNER_TRIPPED")).toHaveLength(1);
  expect(result.steps.filter(s => s.kind === "TILE_TRIGGERED")).toHaveLength(1);
});

test("al cruzar una meta reactiva se desactiva la adhesión sin hacer reaccionar a la Garrapata", () => {
  const race = raceOf(["ath_33", "ath_19", "ath_28"], [1, 28, 28]);
  race.runners[1]!.attachedToPlayerId = "c";
  const result = resolveTurn(race, sequence(6));
  expect(result.race.runners[2]?.finishRank).toBe(1);
  expect(result.race.runners[1]).toMatchObject({ position: 28, attachedToPlayerId: null });
  expect(result.pendingPrompt).toBeNull();
});

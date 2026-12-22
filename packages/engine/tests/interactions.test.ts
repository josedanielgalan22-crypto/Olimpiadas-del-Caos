import { expect, test } from "vitest";
import {
  createTournament, pendingAction, playerView, raceIsOver, raceStandings, resolveTurn,
  standUp, startRace, transition, type RaceState, type TournamentState,
} from "../src/index.js";
import { atPhase, sequence } from "./helpers.js";
import { answer, positions, raceOf, roll, timeout } from "./powerHelpers.js";

function activeState(race: RaceState): TournamentState {
  return { ...createTournament(race.runners.map(r => r.playerId)), phase: "RACE_ACTIVE", race };
}

test.each(["ath_16", "ath_31"] as const)("%s no vuelve a aterrizar cuando Slime anula el avance", id => {
  const result = roll([id, "ath_13", "ath_36"], [1], [6, 6, 6], "board_chaos");
  expect(positions(result)).toEqual([6, 6, 6]);
  expect(result.race.runners.every(r => !r.isEliminated && !r.bonusPoints)).toBe(true);
  expect(result.steps.filter(s => s.kind === "POWER_TRIGGERED").map(s => s.athleteId)).toEqual(["ath_13"]);
});

test("el uno robado no se convierte en tres por el mínimo del Pato", () => {
  expect(positions(roll(["ath_06", "ath_26"], [1]))).toEqual([0, 1]);
});

test("Tortuga recibe el punto al empezar su turno aunque deba levantarse", () => {
  const race = raceOf(["ath_32", "ath_36"], [1, 5]);
  race.runners[0]!.isTripped = true;
  const result = startRace(race, sequence());
  expect(result.race.turn?.stage).toBe("STAND_UP");
  expect(result.bonusPoints).toBe(1);
  expect(result.steps.map(s => s.kind)).toEqual(["POWER_TRIGGERED", "POINTS_AWARDED"]);
  const lifted = standUp(result.race, sequence());
  expect(lifted.bonusPoints).toBe(0);
  expect(lifted.steps.map(s => s.kind)).toEqual(["RUNNER_STOOD_UP"]);
  expect(lifted.race.runners[0]?.bonusPoints).toBe(1);
});

test.each(["ath_02", "ath_03", "ath_07", "ath_09", "ath_11", "ath_12", "ath_19", "ath_20", "ath_21", "ath_22"] as const)(
  "%s pierde el turno sin poder decidir, lanzar ni moverse", id => {
    const race = raceOf([id, "ath_36"], [3, 10]);
    race.lastGlobalFinalMove = 5;
    race.runners[0]!.isTripped = true;
    if (id === "ath_19") {
      race.runners[0]!.attachedToPlayerId = "b";
      race.runners[1]!.position = 3;
    }
    const waiting = activeState(startRace(race, sequence()).race);
    expect(pendingAction(waiting)).toEqual({ type: "STAND_UP_TIMEOUT", playerIds: ["a"], timeoutSeconds: 20 });
    expect(playerView(waiting, "b")).toMatchObject({ race: { mustStandUp: true, pendingPrompt: null } });
    expect(() => transition(waiting, { type: "ROLL_TURN_DICE", playerId: "a" }, sequence(6))).toThrow(/levantarte/);
    expect(() => transition(waiting, { type: "TURN_ROLL_TIMEOUT" }, sequence(6))).toThrow(/levantarte/);
    expect(() => transition(waiting, { type: "STAND_UP", playerId: "b" }, sequence())).toThrow(/turno/);
    const restored = JSON.parse(JSON.stringify(waiting));
    const lifted = transition(restored, { type: "STAND_UP", playerId: "a" }, sequence());
    expect(lifted.animationSteps).toMatchObject([{ kind: "RUNNER_STOOD_UP", actorPlayerId: "a" }]);
    expect(lifted.serverEvents).toContainEqual({ type: "TURN_SKIPPED", playerId: "a" });
    expect(lifted.serverEvents.some(e => e.type === "TURN_ROLLED")).toBe(false);
    const after = atPhase(lifted.state, "RACE_ACTIVE").race;
    expect(after).toMatchObject({ activePlayerId: "b", lastGlobalBaseRoll: null, lastGlobalFinalMove: 0 });
    expect(after.runners[0]).toMatchObject({ position: 3, isTripped: false });
    expect(() => transition(lifted.state, { type: "STAND_UP", playerId: "b" }, sequence())).toThrow(/tropiezo/);
  },
);

test("la Garrapata tropezada no puede pegarse fuera de turno pero sigue a un huésped previo", () => {
  const free = raceOf(["ath_36", "ath_19"], [0, 3]);
  free.runners[1]!.isTripped = true;
  const result = resolveTurn(free, sequence(3));
  expect(result.pendingPrompt).toBeNull();
  expect(result.race.runners[1]?.attachedToPlayerId).toBeNull();
  const attached = raceOf(["ath_36", "ath_19"], [3, 3]);
  Object.assign(attached.runners[1]!, { isTripped: true, attachedToPlayerId: "a" });
  const followed = resolveTurn(attached, sequence(4));
  expect(followed.race.runners[1]).toMatchObject({ isTripped: true, attachedToPlayerId: "a", position: 7 });
  expect(followed.race.turn?.stage).toBe("STAND_UP");
  expect(followed.pendingPrompt).toBeNull();
});

test("el Loro sigue reaccionando tropezado y dos caídas consecutivas requieren acciones separadas", () => {
  const race = raceOf(["ath_36", "ath_28", "ath_33"]);
  race.runners[1]!.isTripped = race.runners[2]!.isTripped = true;
  const first = resolveTurn(race, sequence(6));
  expect(positions(first)).toEqual([6, 2, 0]);
  expect(first.race.runners[1]?.isTripped).toBe(true);
  const next = standUp(first.race, sequence());
  expect(next.skipped).toEqual(["b"]);
  expect(next.race.activePlayerId).toBe("c");
  expect(next.race.turn?.stage).toBe("STAND_UP");
  const last = standUp(next.race, sequence());
  expect(last.skipped).toEqual(["c"]);
  expect(last.race.activePlayerId).toBe("a");
});

test("Gato conserva su reacción al dos y consume el turno extra en levantarse", () => {
  const race = raceOf(["ath_36", "ath_33", "ath_25"]);
  race.runners[2]!.isTripped = true;
  const extra = resolveTurn(race, sequence(2));
  expect(extra.race).toMatchObject({ isExtraTurn: true, activePlayerId: "c", turn: { stage: "STAND_UP" } });
  const after = standUp(extra.race, sequence());
  expect(after.race).toMatchObject({ isExtraTurn: false, activePlayerId: "b" });
  expect(after.race.runners[2]?.isTripped).toBe(false);
});

test("solo al levantarse se cierra el turno sin avance y reacciona el Buitre", () => {
  const race = raceOf(["ath_36", "ath_27"], [8, 2]);
  race.runners[0]!.isTripped = true;
  const waiting = startRace(race, sequence());
  expect(positions(waiting)).toEqual([8, 2]);
  const result = standUp(waiting.race, sequence());
  expect(positions(result)).toEqual([8, 4]);
  expect(result.steps.map(s => s.kind)).toEqual(["RUNNER_STOOD_UP", "POWER_TRIGGERED", "RUNNER_MOVED"]);
  expect(result.race.lastGlobalFinalMove).toBe(0);
});

test("Buitre y Mimo usan el avance neto tras BACK, no la tirada inicial", () => {
  const result = roll(["ath_36", "ath_21", "ath_27"], [3], [6, 0, 0], "board_chaos");
  expect(positions(result)).toEqual([7, 0, 2]);
  expect(result.race.lastGlobalFinalMove).toBe(1);
  expect(positions(answer(result, "COPY"))[1]).toBe(1);
});

test.each([
  ["ath_25", 2], ["ath_26", 1], ["ath_28", 6], ["ath_30", 5],
] as const)("%s escucha solo el dado base ajeno correcto y emite una activación", (id, value) => {
  for (let die = 1; die <= 6; die++) {
    const race = raceOf(["ath_36", id, "ath_33"]);
    race.lastGlobalBaseRoll = 5;
    const result = transition(activeState(race), { type: "TURN_ROLL_TIMEOUT" }, sequence(die));
    const batch = result.serverEvents.find(e => e.type === "ANIMATION_BATCH")!;
    const triggered = die === value;
    expect(batch.steps.filter(s => s.kind === "POWER_TRIGGERED" && s.athleteId === id))
      .toHaveLength(triggered ? 1 : 0);
    const after = atPhase(result.state, "RACE_ACTIVE").race;
    expect(after.isExtraTurn).toBe(id === "ath_25" && triggered);
    const amount = { ath_25: 0, ath_26: 1, ath_28: 2, ath_30: 3 }[id];
    expect(after.runners[1]?.position).toBe(triggered ? amount : 0);
    expect(after.runners[0]?.position).toBe(id === "ath_26" && triggered ? 0 : die);
  }
});

test("Loro reacciona al máximo de Mapache y no vuelve a reaccionar al segundo seis de Liebre", () => {
  for (const result of [roll(["ath_10", "ath_28"], [2, 6]), roll(["ath_05", "ath_28"], [6, 6])]) {
    expect(positions(result)[1]).toBe(2);
    expect(result.steps.filter(s => s.kind === "POWER_TRIGGERED" && s.athleteId === "ath_28")).toHaveLength(1);
  }
});

test.each([[18, 19, 21], [12, 13, 11]])("desde %i el lote resuelve desplazamiento y trampa en orden", (start, via, to) => {
  const race = raceOf(["ath_36", "ath_33"], [start, 0], "board_chaos");
  const result = transition(activeState(race), { type: "TURN_ROLL_TIMEOUT" }, sequence(1));
  expect(result.animationSteps.map(s => s.kind)).toEqual([
    "DICE_ROLLED", "RUNNER_MOVED", "TILE_TRIGGERED", "RUNNER_MOVED", "TILE_TRIGGERED", "RUNNER_TRIPPED",
  ]);
  expect(result.animationSteps.filter(s => s.kind === "TILE_TRIGGERED").map(s => s.fromTile)).toEqual([via, to]);
  expect(atPhase(result.state, "RACE_ACTIVE").race.runners[0]).toMatchObject({ isTripped: true, position: to });
});

test("Loro activa SWAP, luego la bomba y el desplazado no deshace el intercambio", () => {
  const result = roll(["ath_36", "ath_28", "ath_33"], [6], [0, 18, 23], "board_chaos");
  expect(positions(result)).toEqual([6, 0, 20]);
  expect(result.steps.filter(s => s.kind === "TILE_TRIGGERED").map(s => s.fromTile)).toEqual([20, 23, 6]);
  expect(result.steps.filter(s => s.kind === "RUNNER_MOVED").map(s => s.toTile)).toEqual([20, 20, 23, 0, 6]);
});

test("Toro empuja a la bomba y la inmunidad de Hormiga funciona también con empujes", () => {
  const result = roll(["ath_16", "ath_36", "ath_24"], [1], [25, 26, 26], "board_chaos");
  expect(positions(result)).toEqual([26, 0, 23]);
  expect(result.steps.filter(s => s.kind === "TILE_TRIGGERED")).toMatchObject([{ actorPlayerId: "b", fromTile: 23 }]);
});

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

test("Urraca y Garrapata cobran BONUS_PT por separado y Buitre activa RESET_START", () => {
  const race = raceOf(["ath_36", "ath_26", "ath_27", "ath_19"], [0, 5, 21, 5], "board_chaos");
  race.runners[3]!.attachedToPlayerId = "b";
  const result = resolveTurn(race, sequence(1));
  expect(positions(result)).toEqual([0, 6, 0, 6]);
  expect(result.race.runners.slice(1).map(r => r.lastPositionSeq)).toEqual([1, 4, 2]);
  expect(result.steps.filter(s => s.kind === "POWER_TRIGGERED").map(s => s.athleteId))
    .toEqual(["ath_26", "ath_19", "ath_27"]);
  expect(result.race.runners.map(r => r.bonusPoints)).toEqual([0, 1, 0, 1]);
  expect(result.steps.filter(s => s.kind === "TILE_TRIGGERED").map(s => s.fromTile)).toEqual([6, 6, 23]);
});

test("al salir un 1 el Buitre adelanta al Erizo y tropieza antes de activar WARP", () => {
  const result = roll(["ath_36", "ath_14", "ath_27"], [1], [0, 11, 10], "board_chaos");
  expect(result.race.runners[2]).toMatchObject({ position: 18, isTripped: true });
  expect(result.race.lastGlobalFinalMove).toBe(1);
  expect(result.steps.filter(s => s.kind === "TILE_TRIGGERED")).toMatchObject([{ fromTile: 12 }]);
  expect(result.steps.filter(s => s.kind === "RUNNER_TRIPPED")).toMatchObject([{ actorPlayerId: "c" }]);
});

test("la Urraca adelanta al Erizo que llegó antes a su casilla y el Buitre reacciona una sola vez", () => {
  const result = roll(["ath_36", "ath_14", "ath_26", "ath_27"], [1], [0, 5, 5, 9]);
  expect(positions(result)).toEqual([0, 5, 6, 11]);
  expect(result.race.runners[2]?.isTripped).toBe(true);
  expect(result.race.lastGlobalFinalMove).toBe(0);
  expect(result.steps.map(s => [s.kind, s.actorPlayerId])).toEqual([
    ["DICE_ROLLED", "a"], ["POWER_TRIGGERED", "c"], ["RUNNER_MOVED", "c"],
    ["POWER_TRIGGERED", "b"], ["RUNNER_TRIPPED", "c"],
    ["POWER_TRIGGERED", "d"], ["RUNNER_MOVED", "d"],
  ]);
  expect(result.steps[5]?.targetPlayerIds).toEqual(["c"]);
  expect(result.pendingPrompt).toBeNull();
});

test("Erizo corta el avance de Perro Eco y activa Buitre e Hiena aunque la tirada sea larga", () => {
  const race = raceOf(["ath_36", "ath_14", "ath_30", "ath_27", "ath_29"], [0, 9, 8, 15, 20]);
  race.lastGlobalBaseRoll = 5;
  const result = resolveTurn(race, sequence(5));
  expect(positions(result)).toEqual([5, 9, 10, 17, 22]);
  expect(result.race.runners[2]?.isTripped).toBe(true);
  expect(result.race.lastGlobalFinalMove).toBe(5);
  expect(result.steps.filter(s => s.kind === "RUNNER_MOVED").map(s => s.actorPlayerId))
    .toEqual(["c", "d", "e", "a"]);
});

test("la Hormiga atraída por Sapo cruza al Erizo sin frenar ni tropezar antes de su primer turno", () => {
  const result = answer(roll(["ath_20", "ath_14", "ath_24", "ath_29"], [], [10, 5, 2, 0]), "c");
  expect(positions(result)).toEqual([10, 5, 10, 0]);
  expect(result.race.runners[2]?.isTripped).toBe(false);
  expect(result.steps.some(s => s.fxId === "FX_SHIELD_BLOCK" && s.actorPlayerId === "c")).toBe(true);
  expect(result.steps.map(s => s.kind)).not.toContain("RUNNER_TRIPPED");
});

test("el Tiburón residente elimina solo al rival que llega por reacción y cobra una vez", () => {
  const result = roll(["ath_36", "ath_31", "ath_28", "ath_33"], [6], [0, 8, 6, 8]);
  expect(result.race.runners[2]).toMatchObject({ position: 8, isEliminated: true, eliminatedOrder: 1 });
  expect(result.race.runners[3]?.isEliminated).toBe(false);
  expect(result.race.runners[1]?.bonusPoints).toBe(1);
  expect(result.steps.filter(s => s.kind === "RUNNER_ELIMINATED"))
    .toMatchObject([{ actorPlayerId: "b", targetPlayerIds: ["c"] }]);
  expect(result.race.activePlayerId).toBe("b");
});

test("el Cuervo que se intercambia y cae sobre Tiburón queda eliminado antes de tirar", () => {
  const result = answer(roll(["ath_22", "ath_36", "ath_31", "ath_14"], [], [1, 9, 9, 4]), true);
  expect(result.race.runners[0]).toMatchObject({ isEliminated: true, isTripped: false, position: 9 });
  expect(result.race.activePlayerId).toBe("b");
  expect(result.steps.map(s => s.kind)).not.toContain("DICE_ROLLED");
});

test("el mordisco reactivo puede cerrar la carrera y START sigue a salvo de un empujón", () => {
  const end = roll(["ath_31", "ath_28"], [6], [4, 2]);
  expect(end.race.runners[0]).toMatchObject({ position: 4, finishRank: 1, bonusPoints: 1 });
  expect(end.race.turn).toBeNull();
  const safe = roll(["ath_16", "ath_31", "ath_36"], [2], [0, 0, 2]);
  expect(safe.race.runners[2]).toMatchObject({ position: 0, isEliminated: false });
  expect(safe.race.runners[1]?.bonusPoints).toBe(0);
});

test("un contacto reactivo no abre un segundo prompt ni repite la cadena al reanudar POST_ROLL", () => {
  const paused = roll(["ath_03", "ath_14", "ath_26", "ath_27", "ath_19"], [1], [0, 9, 9, 15, 17]);
  expect(paused.pendingPrompt).toMatchObject({ hook: "POST_ROLL", targetPlayerId: "a" });
  expect(paused.race.promptSequence).toBe(1);
  expect(paused.race.turn?.reactionKeys).toHaveLength(3);
  const resumed = answer(JSON.parse(JSON.stringify(paused)), false);
  // El turno termina con avance cero, pero el Buitre ya cobró por el tropiezo antes de la pausa.
  expect(positions(resumed)).toEqual([0, 9, 10, 17, 17]);
  expect(resumed.race.runners[4]?.attachedToPlayerId).toBeNull();
  expect(resumed.steps).toEqual([]);
  expect(resumed.race.turn?.reactionKeys).toEqual([]);
});

test("la caída en TRIP activa a Hiena una vez y su llegada activa WARP", () => {
  const result = roll(["ath_36", "ath_33", "ath_29"], [1], [10, 0, 10], "board_chaos");
  expect(positions(result)).toEqual([11, 0, 18]);
  expect(result.steps.filter(s => s.kind === "TILE_TRIGGERED").map(s => s.fromTile)).toEqual([11, 12]);
  expect(result.steps.filter(s => s.kind === "RUNNER_MOVED").map(s => s.actorPlayerId)).toEqual(["a", "c", "c"]);
});

test("con seis corredores el octavo efecto se resuelve, se corta el noveno y continúan las otras ramas", () => {
  const race = raceOf(["ath_14", "ath_28", "ath_29", "ath_15", "ath_27", "ath_19"], [10, 10, 8, 10, 9, 10]);
  // El Loro llegó antes que el Erizo, la Garrapata después.
  race.runners[0]!.lastPositionSeq = 4;
  race.runners[4]!.lastPositionSeq = 0;
  race.runners[5]!.attachedToPlayerId = "b";
  race.moveSequenceCounter = 5;
  const result = resolveTurn(race, sequence(6));
  // Loro → Garrapata → Erizo → Hiena → Mofeta → Buitre → Erizo → Hiena.
  const powers = result.steps.filter(s => s.kind === "POWER_TRIGGERED");
  expect(powers.map(s => s.actorPlayerId)).toEqual(["b", "f", "a", "c", "d", "e", "a", "c"]);
  expect(result.race.runners[5]?.isTripped).toBe(true);
  expect(powers.filter(s => s.actorPlayerId === "c").map(s => s.targetPlayerIds)).toEqual([["f"], ["e"]]);
  expect(result.race.runners[2]?.position).toBe(12); // Un noveno efecto del Erizo la frenaría en 11.
  expect(result.race.runners[0]?.position).toBe(16);
  expect(powers.filter(s => s.actorPlayerId === "e")).toHaveLength(1);
  expect(result.pendingPrompt).toBeNull();
  expect(resolveTurn(race, sequence(6))).toEqual(result);
});

test("dos cruces reactivos cierran la carrera inmediatamente", () => {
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

test.each([9, 11, 13, 17, 21, 23])("Hormiga ignora la casilla negativa %i", index => {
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

test("Garrapata y huésped activan WARP una vez cada uno y siguen unidos", () => {
  const race = raceOf(["ath_33", "ath_19", "ath_36"], [10, 10, 0], "board_chaos");
  race.runners[1]!.attachedToPlayerId = "a";
  const result = resolveTurn(race, sequence(2));
  expect(positions(result)).toEqual([18, 18, 0]);
  expect(result.race.moveSequenceCounter).toBe(4);
  expect(result.steps.filter(s => s.kind === "POWER_TRIGGERED" && s.actorPlayerId === "b")).toHaveLength(1);
  expect(result.steps.filter(s => s.kind === "TILE_TRIGGERED")).toHaveLength(2);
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
  const intro = transition(state, { type: "LINEUP_TIMEOUT" }, sequence(0, 0), 500);
  expect(intro.serverEvents.map(e => e.type)).toEqual(["RACE_LINEUP_REVEALED"]);
  expect(intro.pendingPrompt).toBeNull();
  const reveal = transition(intro.state, { type: "END_RACE_INTRO" }, sequence(), 7500);
  expect(reveal.serverEvents.map(e => e.type)).toEqual(["POWER_DECISION_PROMPT"]);
  expect(reveal.pendingPrompt).toMatchObject({ targetPlayerId: "b", hook: "ON_RACE_START", expiresAt: 37500 });
  const chooseMove = transition(reveal.state, {
    type: "POWER_DECISION_TIMEOUT", promptId: reveal.pendingPrompt!.promptId,
  }, sequence(0), 37500);
  expect(chooseMove.pendingPrompt).toMatchObject({ targetPlayerId: "a", hook: "PRE_ROLL", expiresAt: 67500 });
  expect(chooseMove.pendingPrompt?.promptId).not.toBe(reveal.pendingPrompt?.promptId);
  const fixed = transition(chooseMove.state, {
    type: "POWER_DECISION_TIMEOUT", promptId: chooseMove.pendingPrompt!.promptId,
  }, sequence(), 67500);
  expect(atPhase(fixed.state, "RACE_ACTIVE").race.runners[0]?.position).toBe(5);
  expect(pendingAction(fixed.state)).toMatchObject({ type: "TURN_ROLL_TIMEOUT", playerIds: ["b"] });
});

test("si se interrumpe el avance no se ejecutan adelantamientos posteriores ni se vuelve a activar la caída", () => {
  const result = roll(["ath_17", "ath_14", "ath_36", "ath_29"], [6], [7, 10, 12, 0], "board_chaos");
  expect(positions(result)).toEqual([11, 7, 12, 2]);
  expect(result.steps.filter(s => s.kind === "RUNNER_TRIPPED")).toHaveLength(1);
  expect(result.steps.filter(s => s.kind === "TILE_TRIGGERED").map(s => s.fromTile)).toEqual([9, 11]);
});

test("Garrapata sigue al Loro en un cruce reactivo y termina la carrera al conseguir la segunda plaza", () => {
  const race = raceOf(["ath_33", "ath_19", "ath_28"], [1, 28, 28]);
  race.runners[1]!.attachedToPlayerId = "c";
  const result = resolveTurn(race, sequence(6));
  expect(result.race.runners[2]?.finishRank).toBe(1);
  expect(result.race.runners[1]).toMatchObject({ position: 30, finishRank: 2, attachedToPlayerId: null });
  expect(result.race.runners[0]?.position).toBe(1);
  expect(result.race.turn).toBeNull();
  expect(result.pendingPrompt).toBeNull();
});

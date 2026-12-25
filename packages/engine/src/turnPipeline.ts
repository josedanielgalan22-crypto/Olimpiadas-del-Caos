import { chaosEventIds, chaosEvents, type ActivePowerPrompt } from "@olimpiadas/shared";
import { isActive, raceIsOver, type RaceState } from "./board.js";
import type { TurnFrame } from "./powerContext.js";
import { checkpoint, copyRace } from "./history.js";
import { readDecision, type PowerDecision } from "./powerPrompt.js";
import { PowerRuntime, definition, type TurnStep } from "./powerRuntime.js";
import { choose, rollDie, type RngProvider } from "./rng.js";

export type { PowerDecision, TurnStep };

export interface TurnResult {
  race: RaceState;
  baseRoll: number | null;
  bonusPoints: number;
  skipped: string[];
  steps: TurnStep[];
  pendingPrompt: ActivePowerPrompt | null;
}

function frame(race: RaceState, stage: TurnFrame["stage"]): TurnFrame {
  const { activePlayerId, isExtraTurn, raceNumber, lastGlobalBaseRoll, lastGlobalFinalMove } = race;
  const start = race.runners.find(r => r.playerId === activePlayerId)!.position;
  return {
    activePlayerId, isExtraTurn, raceNumber, lastGlobalBaseRoll, lastGlobalFinalMove,
    startPosition: start, startingGaps: race.runners.filter(isActive).map(r => r.position - start),
    stage, calls: [], reactionKeys: [], rollRequested: false, baseRoll: null, calculatedMove: 0,
    isReactiveMove: false, ignoreModifiers: false, skipRoll: false, tileTriggersThisTurn: 0,
    dice: [], stopped: false, stolen: false, ignoreTile: false,
  };
}

function advance(runtime: PowerRuntime) {
  const { race, turn } = runtime;
  race.lastGlobalBaseRoll = turn.baseRoll;
  race.lastGlobalFinalMove = turn.calculatedMove;
  if (!race.isExtraTurn) {
    race.regularTurnIndex = race.runners.indexOf(runtime.actor);
    race.roundPending = race.roundPending.filter(id => id !== race.activePlayerId);
  }
  selectNextRunner(runtime);
  race.turn = frame(race, "ON_TURN_START");
}

function selectNextRunner(runtime: PowerRuntime) {
  const { race } = runtime;
  checkpoint(race);
  race.turnNumber++;
  race.extraTurnQueue = race.extraTurnQueue.filter(id => isActive(runtime.runner(id)));
  const extra = race.extraTurnQueue.shift();
  race.isExtraTurn = extra !== undefined;
  if (extra !== undefined) {
    race.activePlayerId = extra;
  } else {
    do {
      race.regularTurnIndex = (race.regularTurnIndex + 1) % race.runners.length;
    } while (!isActive(race.runners[race.regularTurnIndex]!));
    race.activePlayerId = race.runners[race.regularTurnIndex]!.playerId;
    // Los extras no consumen plazas. Al volver al primer corredor ya atendido
    // comienza una nueva vuelta, incluso si hubo bajas o llegadas a meta.
    if (!race.roundPending.includes(race.activePlayerId)) {
      race.roundNumber++;
      race.roundPending = runtime.active.map(r => r.playerId);
      delete race.chaosEvent;
      if (race.chaosEnabled && race.roundNumber % 3 === 0) {
        race.chaosEvent = choose(chaosEventIds, runtime.rng.chaos ?? runtime.rng);
        runtime.step("CHAOS_ALERT", runtime.actor, chaosEvents[race.chaosEvent].name,
          { chaosEvent: race.chaosEvent, roundNumber: race.roundNumber });
      }
    }
  }
}

function modifyRoll(runtime: PowerRuntime) {
  const { active, turn, actor } = runtime;
  // El robo transfiere el avance completo. El rival ya no dispone de una tirada que modificar.
  if (turn.stolen) return;
  const owners = active.filter(r => {
    const { scope } = definition(r);
    return scope === "ALL" || (r === actor ? scope === "SELF" : scope === "OTHERS");
  });
  // Las sustituciones se resuelven antes de multiplicar, sumar y aplicar mínimos.
  for (const call of runtime.calls("MODIFY_ROLL", owners)) {
    const priority = definition(runtime.runner(call.ownerId)).priority;
    if (turn.ignoreModifiers && (priority === 20 || priority === 30)) continue;
    runtime.invoke(call);
  }
  turn.calculatedMove = Math.max(0, turn.calculatedMove);
  if (runtime.race.chaosEvent === "WIND" && turn.dice.length && turn.calculatedMove > 0) {
    turn.calculatedMove++;
  }
}

function closeRace(runtime: PowerRuntime) {
  const { race, active } = runtime;
  const arrived = race.runners.filter(r => r.finished).length;
  if (arrived < 2 && active.length === 1) {
    active[0]!.finished = true;
    active[0]!.finishRank = arrived + 1;
  }
  runtime.fire("ON_RACE_END", race.runners.filter(r => !r.isEliminated));
  checkpoint(race);
  race.extraTurnQueue = [];
  race.turn = null;
}

type StandUpAction = "STAND_UP" | "STAND_UP_TIMEOUT";

function run(
  previous: RaceState, rng: RngProvider, nowMs: number,
  input: "START" | "ROLL" | "CONTINUE" | StandUpAction | PowerDecision,
): TurnResult {
  if (raceIsOver(previous)) throw new Error("La carrera ya ha terminado");
  const race = copyRace(previous);
  const runtime = new PowerRuntime(race, rng, nowMs);
  if (!isActive(runtime.actor)) throw new Error("Corredor activo inválido");
  const skipped: string[] = [];
  if (typeof input === "object") {
    runtime.decision = readDecision(race, input, rng, nowMs);
    race.pendingPrompt = null;
  } else if (input === "STAND_UP" || input === "STAND_UP_TIMEOUT") {
    if (race.turn?.stage !== "STAND_UP" || !runtime.actor.isTripped || race.pendingPrompt) {
      throw new Error("No hay un tropiezo pendiente de resolver");
    }
    // Consumir la acción una sola vez, aunque el siguiente corredor también deba levantarse.
    runtime.actor.isTripped = false;
    skipped.push(runtime.actor.playerId);
    runtime.step("RUNNER_STOOD_UP", runtime.actor,
      input === "STAND_UP" ? "Se levanta y pierde el turno" : "Se levanta automáticamente y pierde el turno");
    race.turn.stage = "END";
  } else {
    if (race.pendingPrompt) throw new Error("Hay una decisión de poder pendiente");
    if (input === "START" && race.turn) throw new Error("La carrera ya está iniciada");
    if (input === "ROLL" && race.turn?.stage === "STAND_UP") throw new Error("Debes levantarte sin tirar el dado");
    race.turn ??= frame(race, "ON_RACE_START");
    race.turn.rollRequested = input === "ROLL";
  }
  let baseRoll: number | null = null;
  // Cada punto de espera conserva la fase y las invocaciones aún sin resolver.
  pipeline: while (!raceIsOver(race)) {
    const { turn, actor } = runtime;
    if (!isActive(actor)) {
      turn.calls = [];
      turn.stage = "END";
    }
    if (turn.calls.length) {
      runtime.invoke(turn.calls[0]!);
      if (race.pendingPrompt) break;
      turn.calls.shift();
      runtime.decision = undefined;
      delete turn.defaultAction;
      continue;
    }
    const others = runtime.active.filter(r => r !== actor);
    switch (turn.stage) {
      case "ON_RACE_START":
        turn.stage = "ON_TURN_START";
        turn.calls = runtime.calls("ON_RACE_START", runtime.active);
        break;
      case "ON_TURN_START":
        for (const key of Object.keys(actor.powerCooldowns)) {
          actor.powerCooldowns[key] = Math.max(0, actor.powerCooldowns[key]! - 1);
        }
        // Los pasivos de inicio se aplican una vez, antes de esperar la acción del jugador.
        turn.stage = actor.isTripped && !definition(actor).params.immuneToTrip ? "STAND_UP" : "PRE_ROLL";
        turn.calls = runtime.calls("ON_TURN_START", [actor]);
        break;
      case "STAND_UP":
        turn.rollRequested = false;
        break pipeline;
      case "PRE_ROLL":
        if (turn.skipRoll) {
          skipped.push(actor.playerId);
          turn.stage = "END";
          break;
        }
        turn.stage = "ROLL";
        turn.calls = runtime.calls("PRE_ROLL", [actor]);
        break;
      case "ROLL": {
        if (!turn.skipRoll && !turn.rollRequested) break pipeline;
        const rollIndex = runtime.steps.length;
        if (!turn.skipRoll) {
          turn.baseRoll = rollDie(rng, race.chaosEvent === "INVERTED");
          turn.calculatedMove = turn.baseRoll;
          turn.dice.push(turn.baseRoll);
        }
        runtime.fire("ROLL", [actor]);
        if (turn.baseRoll !== null) {
          baseRoll = turn.baseRoll;
          // ROLL puede completar un segundo dado. El resultado precede a sus efectos.
          const inverted = race.chaosEvent === "INVERTED";
          const faces = turn.dice.map(value => inverted ? 7 - value : value);
          const text = "Dado: " + faces.join(", ") + (inverted ? " → " + turn.dice.join(", ") : "");
          runtime.steps.splice(rollIndex, 0, {
            kind: "DICE_ROLLED", actorPlayerId: actor.playerId, athleteId: actor.athleteId,
            diceValues: faces, ...(inverted && { effectiveDice: [...turn.dice] }),
            toastText: text, feedText: `${definition(actor).name} · ${text}`,
          });
          runtime.fire("ON_OTHER_ROLL", others, actor);
          if (turn.stolen) turn.calculatedMove = 0;
        }
        turn.stage = "POST_ROLL";
        break;
      }
      case "POST_ROLL":
        turn.stage = "MODIFY_ROLL";
        turn.calls = runtime.calls("POST_ROLL", [actor]);
        break;
      case "MODIFY_ROLL":
        modifyRoll(runtime);
        turn.stage = "MOVE";
        break;
      case "MOVE":
        runtime.walk();
        turn.stage = isActive(actor) ? "ON_SHARE_TILE" : "END";
        break;
      case "ON_SHARE_TILE":
        turn.stage = "ON_LAND";
        turn.calls = runtime.shareCalls();
        break;
      case "ON_LAND":
        if (turn.calculatedMove > 0) runtime.land();
        else if (definition(actor).scope === "SELF") runtime.fire("ON_LAND", [actor]);
        if (race.chaosEvent === "WET" && turn.dice.includes(1) && !raceIsOver(race)) runtime.trip(actor);
        turn.stage = "END";
        break;
      case "END":
        for (const runner of runtime.active) {
          if (runner.attachedToPlayerId && runner.position !== runtime.runner(runner.attachedToPlayerId).position) {
            runner.attachedToPlayerId = null;
          }
        }
        turn.calculatedMove = Math.max(0, actor.position - turn.startPosition);
        runtime.fire("ON_OTHER_TURN_END", others, actor);
        if (!raceIsOver(race)) advance(runtime);
        break;
    }
  }
  if (raceIsOver(race)) closeRace(runtime);
  const index = previous.runners.findIndex(r => r.playerId === previous.activePlayerId);
  return {
    race, baseRoll, skipped, steps: runtime.steps, pendingPrompt: race.pendingPrompt,
    bonusPoints: race.runners[index]!.bonusPoints - previous.runners[index]!.bonusPoints,
  };
}

export function startRace(race: RaceState, rng: RngProvider, nowMs = 0): TurnResult {
  return run(race, rng, nowMs, "START");
}

export function resolveTurn(race: RaceState, rng: RngProvider, nowMs = 0): TurnResult {
  return run(race, rng, nowMs, "ROLL");
}

export function standUp(race: RaceState, rng: RngProvider, nowMs = 0, action: StandUpAction = "STAND_UP"): TurnResult {
  return run(race, rng, nowMs, action);
}

export function resumePower(race: RaceState, action: PowerDecision, rng: RngProvider, nowMs = 0): TurnResult {
  return run(race, rng, nowMs, action);
}

export function withdrawRunner(previous: RaceState, playerId: string, rng: RngProvider, nowMs: number): TurnResult {
  const race = copyRace(previous);
  const index = race.runners.findIndex(r => r.playerId === playerId);
  if (index < 0) throw new Error("Corredor desconocido");
  race.runners.splice(index, 1);
  race.roundPending = race.roundPending.filter(id => id !== playerId);
  race.extraTurnQueue = race.extraTurnQueue.filter(id => id !== playerId);
  if (index <= race.regularTurnIndex) {
    race.regularTurnIndex = (race.regularTurnIndex + race.runners.length - 1) % race.runners.length;
  }
  const prompt = race.pendingPrompt;
  const detached = race.runners.find(r => r.attachedToPlayerId === playerId);
  if (detached) detached.attachedToPlayerId = null;
  if (prompt?.type === "PICK_RIVAL") prompt.options = prompt.options.filter(o => o.id !== playerId);
  const runtime = new PowerRuntime(race, rng, nowMs);
  if (raceIsOver(race)) {
    race.pendingPrompt = null;
    race.activePlayerId = (runtime.active[0] ?? race.runners[0]!).playerId;
    closeRace(runtime);
  } else if (race.activePlayerId === playerId) {
    // En un turno extra se vuelve al orden normal guardado, no al asiento eliminado.
    if (!race.isExtraTurn) race.regularTurnIndex = (index + race.runners.length - 1) % race.runners.length;
    selectNextRunner(runtime);
    const previousTurn = race.turn;
    race.turn = frame(race, "ON_TURN_START");
    // La predicción de otro jugador al abrir la carrera conserva su plazo y su identificador.
    if (prompt?.hook === "ON_RACE_START" && prompt.targetPlayerId !== playerId && previousTurn) {
      race.turn.calls = previousTurn.calls.filter(c => c.ownerId !== playerId);
      race.turn.defaultAction = previousTurn.defaultAction;
    } else {
      race.pendingPrompt = null;
    }
  } else if (race.turn) {
    const { turn } = race;
    const first = turn.calls[0];
    turn.calls = turn.calls.filter(c => c.ownerId !== playerId && c.targetId !== playerId);
    if (turn.stage === "ROLL") {
      turn.startingGaps = runtime.active.map(r => r.position - runtime.actor.position);
    }
    if (first !== turn.calls[0] || (detached && prompt?.targetPlayerId === detached.playerId)) {
      race.pendingPrompt = null;
    }
  }
  if (race.turn && !race.pendingPrompt) {
    const result = run(race, rng, nowMs, "CONTINUE");
    result.steps.unshift(...runtime.steps);
    return result;
  }
  return { race, pendingPrompt: race.pendingPrompt, steps: runtime.steps, baseRoll: null, skipped: [], bonusPoints: 0 };
}

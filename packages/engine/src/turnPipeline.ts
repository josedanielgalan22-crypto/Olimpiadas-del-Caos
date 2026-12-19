import type { ActivePowerPrompt } from "@olimpiadas/shared";
import { isActive, raceIsOver, type RaceState } from "./board.js";
import type { TurnFrame } from "./powerContext.js";
import { readDecision, type PowerDecision } from "./powerPrompt.js";
import { PowerRuntime, definition, type TurnStep } from "./powerRuntime.js";
import { rollDie, type RngProvider } from "./rng.js";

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
    startingGaps: race.runners.filter(isActive).map(r => r.position - start),
    stage, calls: [], rollRequested: false, baseRoll: null, calculatedMove: 0,
    isReactiveMove: false, ignoreModifiers: false, skipRoll: false, tileTriggersThisTurn: 0,
    dice: [], stopped: false, stolen: false, ignoreTile: false,
  };
}

function advance(runtime: PowerRuntime) {
  const { race, turn } = runtime;
  race.lastGlobalBaseRoll = turn.baseRoll;
  race.lastGlobalFinalMove = turn.calculatedMove;
  if (!race.isExtraTurn) race.regularTurnIndex = race.runners.indexOf(runtime.actor);
  selectNextRunner(runtime);
  race.turn = frame(race, "ON_TURN_START");
}

function selectNextRunner(runtime: PowerRuntime) {
  const { race } = runtime;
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
  }
}

function modifyRoll(runtime: PowerRuntime) {
  const { active, turn, actor } = runtime;
  const owners = active.filter(r => {
    const { scope } = definition(r);
    return scope === "ALL" || (r === actor ? scope === "SELF" : scope === "OTHERS");
  });
  // Las sustituciones se resuelven antes de multiplicar, sumar y aplicar mínimos.
  for (const call of runtime.calls("MODIFY_ROLL", owners)) {
    const priority = definition(runtime.runner(call.ownerId)).priority;
    if (turn.ignoreModifiers && (priority === 20 || priority === 30)) continue;
    if (turn.stolen && priority < 40) continue;
    runtime.invoke(call);
  }
  turn.calculatedMove = Math.max(0, turn.calculatedMove);
}

function move(runtime: PowerRuntime) {
  const { active, actor, turn, race } = runtime;
  const destination = actor.position + turn.calculatedMove;
  const passed = active.filter(r => r.position > actor.position && r.position < destination)
    .sort((a, b) => a.position - b.position || a.lastPositionSeq - b.lastPositionSeq);
  for (const rival of passed) {
    runtime.fire("ON_PASS_PLAYER", [rival, actor], rival);
    if (turn.stopped || raceIsOver(race)) break;
  }
  if (!raceIsOver(race) && turn.calculatedMove > 0) {
    runtime.move([{ playerId: actor.playerId, toTile: actor.position + turn.calculatedMove }]);
  }
}

function shareTile(runtime: PowerRuntime) {
  const { actor, active, turn } = runtime;
  if (actor.position === 0 || !turn.calculatedMove) return;
  const others = active.filter(r => r !== actor && r.position === actor.position)
    .sort((a, b) => a.lastPositionSeq - b.lastPositionSeq);
  if (!others.length) return;
  // La Mofeta afecta a quien aterriza. La Garrapata puede adherirse en ambos sentidos.
  const owners = active.filter(r => others.includes(r) || (r === actor && definition(r).scope === "SELF"));
  turn.calls = runtime.calls("ON_SHARE_TILE", owners)
    .map(call => ({ ...call, targetId: call.ownerId === actor.playerId ? others[0]!.playerId : actor.playerId }));
}

function closeRace(runtime: PowerRuntime) {
  const { race, active } = runtime;
  const arrived = race.runners.filter(r => r.finished).length;
  if (arrived < 2 && active.length === 1) {
    active[0]!.finished = true;
    active[0]!.finishRank = arrived + 1;
  }
  runtime.fire("ON_RACE_END", race.runners.filter(r => !r.isEliminated));
  race.extraTurnQueue = [];
  race.turn = null;
}

function run(
  previous: RaceState, rng: RngProvider, nowMs: number, input: "START" | "ROLL" | "CONTINUE" | PowerDecision,
): TurnResult {
  if (raceIsOver(previous)) throw new Error("La carrera ya ha terminado");
  const race = structuredClone(previous);
  const runtime = new PowerRuntime(race, rng, nowMs);
  if (!isActive(runtime.actor)) throw new Error("Corredor activo inválido");
  if (typeof input === "object") {
    runtime.decision = readDecision(race, input, rng, nowMs);
    race.pendingPrompt = null;
  } else {
    if (race.pendingPrompt) throw new Error("Hay una decisión de poder pendiente");
    if (input === "START" && race.turn) throw new Error("La carrera ya está iniciada");
    race.turn ??= frame(race, "ON_RACE_START");
    race.turn.rollRequested = input === "ROLL";
  }
  const skipped: string[] = [];
  let baseRoll: number | null = null;
  // Cada punto de espera conserva la fase y las invocaciones aún sin resolver.
  pipeline: while (!raceIsOver(race)) {
    const { turn, actor } = runtime;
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
        if (actor.isTripped && !definition(actor).params.immuneToTrip) {
          actor.isTripped = false;
          skipped.push(actor.playerId);
          turn.stage = "END";
        } else {
          turn.stage = "PRE_ROLL";
          turn.calls = runtime.calls("ON_TURN_START", [actor]);
        }
        break;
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
          turn.baseRoll = rollDie(rng);
          turn.calculatedMove = turn.baseRoll;
          turn.dice.push(turn.baseRoll);
        }
        runtime.fire("ROLL", [actor]);
        if (turn.baseRoll !== null) {
          baseRoll = turn.baseRoll;
          // ROLL puede completar un segundo dado. El resultado precede a sus efectos.
          const text = `Dado: ${turn.dice.join(", ")}`;
          runtime.steps.splice(rollIndex, 0, {
            kind: "DICE_ROLLED", actorPlayerId: actor.playerId, athleteId: actor.athleteId,
            diceValues: [...turn.dice], toastText: text, feedText: `${definition(actor).name} · ${text}`,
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
        move(runtime);
        turn.stage = actor.finished ? "END" : "ON_SHARE_TILE";
        break;
      case "ON_SHARE_TILE":
        turn.stage = "ON_LAND";
        shareTile(runtime);
        break;
      case "ON_LAND":
        runtime.fire("ON_LAND", [actor]);
        if (turn.calculatedMove > 0) runtime.land();
        turn.stage = "END";
        break;
      case "END":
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

export function resumePower(race: RaceState, action: PowerDecision, rng: RngProvider, nowMs = 0): TurnResult {
  return run(race, rng, nowMs, action);
}

export function withdrawRunner(previous: RaceState, playerId: string, rng: RngProvider, nowMs: number): TurnResult {
  const race = structuredClone(previous);
  const index = race.runners.findIndex(r => r.playerId === playerId);
  if (index < 0) throw new Error("Corredor desconocido");
  race.runners.splice(index, 1);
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
  if (race.turn && !race.pendingPrompt) return run(race, rng, nowMs, "CONTINUE");
  return { race, pendingPrompt: race.pendingPrompt, steps: runtime.steps, baseRoll: null, skipped: [], bonusPoints: 0 };
}

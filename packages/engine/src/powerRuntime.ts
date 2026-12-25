import { boardFor, uiTheme, type AnimationStep, type PowerHook } from "@olimpiadas/shared";
import { applyLanding, applyMovements, isActive, raceIsOver, type RaceState, type Runner } from "./board.js";
import type { Invocation, PowerContext, TurnFrame } from "./powerContext.js";
import { openPrompt } from "./powerPrompt.js";
import { definitions, powerRegistry } from "./powers/index.js";
import type { RngProvider } from "./rng.js";
import { checkpoint } from "./history.js";

export type TurnStep = Omit<AnimationStep, "stepId">;
export const definition = (runner: Runner) => definitions.get(runner.athleteId)!;
export const maxReactionDepth = 8;
const immuneToTrip = (runner: Runner) => definition(runner).params.immuneToTrip === true;

// Existe solo durante una transición. Toda mutación se limita a su copia de la carrera.
export class PowerRuntime {
  readonly steps: TurnStep[] = [];
  decision?: string | number | boolean;
  private movementTurn?: TurnFrame;
  private reactionDepth = 0;

  constructor(readonly race: RaceState, readonly rng: RngProvider, readonly nowMs: number) {}

  get turn() { return this.movementTurn ?? this.race.turn!; }
  get actor() { return this.runner(this.movementTurn?.activePlayerId ?? this.race.activePlayerId); }
  get active() { return this.race.runners.filter(isActive); }

  runner(id: string) {
    const runner = this.race.runners.find(r => r.playerId === id);
    if (!runner) throw new Error("Corredor desconocido");
    return runner;
  }

  step(kind: TurnStep["kind"], owner: Runner, message: string, extra: Partial<TurnStep> = {}) {
    this.steps.push({
      kind, actorPlayerId: owner.playerId, athleteId: owner.athleteId,
      toastText: message, feedText: `${definition(owner).name} · ${message}`, ...extra,
    });
  }

  private fx(owner: Runner, message: string, ...targets: Runner[]) {
    this.step("POWER_TRIGGERED", owner, message, {
      fxId: uiTheme.athleteVisuals[owner.athleteId].primaryFx,
      targetPlayerIds: targets.map(r => r.playerId),
    });
  }

  calls(hook: PowerHook, owners: Runner[], target?: Runner): Invocation[] {
    return owners.filter(r => powerRegistry[definition(r).effectId]![hook])
      .sort((a, b) => definition(a).priority - definition(b).priority)
      .map(owner => ({ hook, ownerId: owner.playerId, targetId: target?.playerId }));
  }

  fire(hook: PowerHook, owners: Runner[], target?: Runner) {
    for (const call of this.calls(hook, owners, target)) {
      if (raceIsOver(this.race) && hook !== "ON_RACE_END" && hook !== "MOVE") break;
      this.invoke(call);
    }
  }

  invoke({ hook, ownerId, targetId }: Invocation) {
    const { race, turn, actor, active } = this;
    const owner = this.runner(ownerId);
    if (owner.isEliminated || (owner.finished && hook !== "ON_RACE_END" && hook !== "MOVE")) return;
    const { params, effectId, requiresInput } = definition(owner);
    // Los contactos anidados son síncronos. Nunca consumen la respuesta del turno principal.
    if (turn?.isReactiveMove && requiresInput?.hook === hook) return;
    const reaction = hook.startsWith("ON_OTHER_") || hook === "ON_PASS_PLAYER" ||
      hook === "ON_SHARE_TILE" || hook === "ON_LAND" || (hook === "MOVE" && turn.isReactiveMove);
    if (reaction && this.reactionDepth >= maxReactionDepth) return;
    const rivals = active.filter(r => r !== owner);
    const leader = [...active].sort((a, b) => b.position - a.position || a.lastPositionSeq - b.lastPositionSeq)[0];
    const api: PowerContext = {
      owner, actor, race, turn, params, active, rivals, leader, rng: this.rng,
      target: targetId ? this.runner(targetId) : undefined,
      tile: boardFor(race.boardId).specialTiles.find(t => t.index === owner.position),
      num(key) {
        const value = params[key];
        if (typeof value !== "number") throw new Error(`Parámetro inválido ${effectId}.${key}`);
        return value;
      },
      numbers(key) {
        const value = params[key];
        if (!Array.isArray(value) || !value.every(n => typeof n === "number")) throw new Error(`Lista inválida ${key}`);
        return value;
      },
      ask: overrides => {
        // Tampoco se puede activar un poder fuera de turno estando en el suelo (Garrapata).
        if (owner.isTripped || turn.isReactiveMove || race.pendingPrompt) return;
        if (this.decision !== undefined) return this.decision;
        if (!requiresInput) throw new Error(`El poder ${effectId} no admite decisiones`);
        const spec = { ...requiresInput, ...overrides };
        turn.defaultAction = spec.defaultAction;
        race.pendingPrompt = openPrompt(race, owner, rivals, hook, spec, this.nowMs);
      },
      fx: (message, ...targets) => this.fx(owner, message, ...targets),
      points: amount => {
        owner.bonusPoints += amount;
        this.step("POINTS_AWARDED", owner, `+${amount} pts`, { deltaPoints: amount });
      },
      trip: runner => this.trip(runner),
      immuneToTrip,
      stopAt: position => {
        turn.calculatedMove = position - actor.position;
        turn.stopped = true;
        this.place(actor, position);
      },
      claimReaction: target => {
        // Se reserva solo al cumplirse la condición, antes de disparar efectos anidados.
        const key = JSON.stringify(target ? [ownerId, effectId, target.playerId] : [ownerId, effectId]);
        if (turn.reactionKeys.includes(key)) return false;
        turn.reactionKeys.push(key);
        return true;
      },
      move: (runner, toTile) => this.reactiveMove(runner, toTile),
      swap: other => this.swap(owner, other),
      react: distance => this.reactiveMove(owner, owner.position + distance),
      extraTurn: () => {
        if ((turn.isExtraTurn && owner === actor) || race.extraTurnQueue.includes(ownerId)) return;
        race.extraTurnQueue.push(ownerId);
        this.fx(owner, "Turno extra");
        this.step("EXTRA_TURN_GRANTED", owner, "Turno extra");
      },
      eliminate: victims => this.eliminate(owner, victims),
    };
    const context = { ...turn, power: api };
    if (reaction) this.reactionDepth++;
    try {
      powerRegistry[effectId]![hook]!(ownerId, context, params);
    } finally {
      if (reaction) this.reactionDepth--;
    }
  }

  trip(runner: Runner) {
    if (!isActive(runner) || runner.isTripped) return;
    if (immuneToTrip(runner)) {
      this.fx(runner, "Tropiezo bloqueado");
      return;
    }
    runner.isTripped = true;
    this.announceTrip(runner);
  }

  private announceTrip(runner: Runner) {
    this.step("RUNNER_TRIPPED", runner, "Tropiezo");
    this.fire("ON_OTHER_TRIP", this.active.filter(other => other !== runner), runner);
  }

  private eliminate(owner: Runner, victims: Runner[]) {
    const { race } = this;
    let order = Math.max(0, ...race.runners.map(r => r.eliminatedOrder ?? 0));
    for (const victim of victims) {
      if (!isActive(victim) || victim.position === 0 || victim === owner) continue;
      victim.isEliminated = true;
      victim.eliminatedOrder = ++order;
      victim.attachedToPlayerId = null;
      race.extraTurnQueue = race.extraTurnQueue.filter(id => id !== victim.playerId);
      this.step("RUNNER_ELIMINATED", owner, "Eliminación", { targetPlayerIds: [victim.playerId] });
      for (const other of this.active) {
        if (other.attachedToPlayerId === victim.playerId) {
          other.attachedToPlayerId = null;
          this.fx(other, "Se suelta del corredor eliminado");
        }
      }
    }
  }

  walk() {
    const { actor, turn, race } = this;
    const from = actor.position;
    const destination = from + turn.calculatedMove;
    const passed = this.active.filter(r => r.position < destination && (
      r.position > actor.position ||
      (turn.isReactiveMove && actor.position > 0 && r.position === actor.position &&
        r.lastPositionSeq < actor.lastPositionSeq)
    )).sort((a, b) => a.position - b.position || a.lastPositionSeq - b.lastPositionSeq);
    for (const rival of passed) {
      if (!isActive(rival)) continue;
      this.fire("ON_PASS_PLAYER", [rival, actor], rival);
      if (turn.stopped || !isActive(actor) || raceIsOver(race)) break;
    }
    if (!turn.stopped && turn.calculatedMove && isActive(actor) && !raceIsOver(race)) this.place(actor, destination);
    // Los oyentes ven la posición y el tropiezo definitivos tras una interrupción.
    this.notifyMove(actor, from);
  }

  shareCalls(): Invocation[] {
    const { actor, active, turn } = this;
    if (!isActive(actor) || actor.position === 0 || !turn.calculatedMove) return [];
    const others = active.filter(r => r !== actor && r.position === actor.position)
      .sort((a, b) => a.lastPositionSeq - b.lastPositionSeq);
    if (!others.length) return [];
    const owners = active.filter(r => others.includes(r) || (r === actor && definition(r).scope === "SELF"));
    return this.calls("ON_SHARE_TILE", owners)
      .map(call => ({ ...call, targetId: call.ownerId === actor.playerId ? others[0]!.playerId : actor.playerId }));
  }

  private reactiveMove(runner: Runner, toTile: number, teleportFrom?: number) {
    const start = teleportFrom ?? runner.position;
    if (toTile === start || !isActive(runner) || raceIsOver(this.race)) return;
    const parent = this.movementTurn;
    // El desplazado es el actor de los contactos, sin cambiar el titular del turno.
    this.movementTurn = {
      ...this.turn, activePlayerId: runner.playerId, isReactiveMove: true, stopped: false,
      calculatedMove: toTile - start, calls: [], dice: [], userDecision: undefined, ignoreTile: false,
    };
    try {
      if (teleportFrom === undefined) this.walk();
      else this.notifyMove(runner, start);
      if (runner.position === start || !isActive(runner) || raceIsOver(this.race)) return;
      for (const call of this.shareCalls()) {
        if (!isActive(runner) || raceIsOver(this.race)) return;
        this.invoke(call);
      }
      this.land();
    } finally {
      this.movementTurn = parent;
    }
  }

  private place(runner: Runner, toTile: number, style?: TurnStep["moveStyle"]) {
    const from = runner.position;
    if (style === "RESET_START") checkpoint(this.race);
    applyMovements(this.race, [{ playerId: runner.playerId, toTile }]);
    if (style === "RESET_START") checkpoint(this.race, style, [runner.playerId]);
    this.recordMove(runner, from, style);
  }

  private swap(owner: Runner, other: Runner) {
    // Intercambio simultáneo, con contactos en los destinos pero sin recorrer las casillas intermedias.
    const from = owner.position;
    const to = other.position;
    checkpoint(this.race);
    applyMovements(this.race, [{ playerId: other.playerId, toTile: from }, { playerId: owner.playerId, toTile: to }]);
    checkpoint(this.race, "SWAP", [owner.playerId, other.playerId]);
    this.recordMove(other, to, "SWAP");
    this.recordMove(owner, from, "SWAP_PARTNER");
    this.reactiveMove(other, from, to);
    this.reactiveMove(owner, to, from);
  }

  private recordMove(runner: Runner, fromTile: number, moveStyle?: TurnStep["moveStyle"]) {
    if (runner.position === fromTile) return;
    this.step("RUNNER_MOVED", runner, `Casilla ${runner.position}`, {
      fromTile, toTile: runner.position, lastPositionSeq: runner.lastPositionSeq, moveStyle,
    });
  }

  private notifyMove(runner: Runner, fromTile: number) {
    if (runner.position === fromTile || runner.isEliminated) return;
    if (runner.position > fromTile) this.fire("MOVE", [runner]);
    this.fire("ON_OTHER_MOVE", this.active.filter(r => r !== runner), runner);
  }

  private chain?: Set<string>;

  land() {
    const { race, turn, actor } = this;
    if (!isActive(actor) || raceIsOver(race)) return;
    const parent = this.chain;
    const visited = this.chain = parent ?? new Set<string>();
    const arrival = actor.lastPositionSeq;
    try {
      // Los efectos propios de una tirada (dobles, salto) se consumen solo en la llegada inicial.
      const power = definition(actor);
      if (!turn.isReactiveMove || power.scope === "OTHERS" || power.params.immuneToTrip) {
        this.fire("ON_LAND", [actor]);
      }
      if (turn.ignoreTile || actor.lastPositionSeq !== arrival) return;
      applyLanding(race, actor, race.turn!, visited, {
        trigger: tile => this.step("TILE_TRIGGERED", actor, uiTheme.tiles[tile.type].label, {
          tileType: tile.type, fromTile: tile.index, toTile: "targetIndex" in tile ? tile.targetIndex : tile.index,
        }),
        move: (to, teleport) => {
          if (!teleport) return this.reactiveMove(actor, to);
          const from = actor.position;
          this.place(actor, to, teleport);
          this.reactiveMove(actor, to, from);
        },
        swap: other => this.swap(actor, other),
        trip: () => this.trip(actor),
        award: deltaPoints => this.step("POINTS_AWARDED", actor, deltaPoints === 1 ? "+1 punto" : "+2 puntos",
          { deltaPoints, tileType: "BONUS_PT" }),
      });
    } finally {
      this.chain = parent;
    }
  }
}

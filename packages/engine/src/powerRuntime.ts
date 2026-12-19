import { boards, uiTheme, type AnimationStep, type PowerHook } from "@olimpiadas/shared";
import { applyLanding, applyMovements, isActive, raceIsOver, type Movement, type RaceState, type Runner } from "./board.js";
import type { Invocation, PowerContext } from "./powerContext.js";
import { openPrompt } from "./powerPrompt.js";
import { definitions, powerRegistry } from "./powers/index.js";
import type { RngProvider } from "./rng.js";

export type TurnStep = Omit<AnimationStep, "stepId">;
export const definition = (runner: Runner) => definitions.get(runner.athleteId)!;

// Existe solo durante una transición. Toda mutación se limita a su copia de la carrera.
export class PowerRuntime {
  readonly steps: TurnStep[] = [];
  decision?: string | number | boolean;

  constructor(readonly race: RaceState, readonly rng: RngProvider, readonly nowMs: number) {}

  get turn() { return this.race.turn!; }
  get actor() { return this.runner(this.race.activePlayerId); }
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
    const rivals = active.filter(r => r !== owner);
    const leader = [...active].sort((a, b) => b.position - a.position || a.lastPositionSeq - b.lastPositionSeq)[0];
    const api: PowerContext = {
      owner, actor, race, turn, params, active, rivals, leader, rng: this.rng,
      target: targetId ? this.runner(targetId) : undefined,
      tile: boards.find(b => b.boardId === race.boardId)!.specialTiles.find(t => t.index === owner.position),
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
      move: (runner, toTile) => this.move([{ playerId: runner.playerId, toTile }]),
      swap: other => this.move([
        { playerId: other.playerId, toTile: owner.position },
        { playerId: ownerId, toTile: other.position },
      ]),
      react: distance => {
        if (turn.isReactiveMove || raceIsOver(race)) return;
        turn.isReactiveMove = true;
        this.move([{ playerId: ownerId, toTile: owner.position + distance }]);
        turn.isReactiveMove = false;
      },
      extraTurn: () => {
        if ((turn.isExtraTurn && owner === actor) || race.extraTurnQueue.includes(ownerId)) return;
        race.extraTurnQueue.push(ownerId);
        this.fx(owner, "Turno extra");
        this.step("EXTRA_TURN_GRANTED", owner, "Turno extra");
      },
      eliminate: victims => this.eliminate(owner, victims),
    };
    const context = { ...turn, power: api };
    powerRegistry[effectId]![hook]!(ownerId, context, params);
  }

  private trip(runner: Runner) {
    if (!isActive(runner) || runner.isTripped) return;
    if (definition(runner).params.immuneToTrip) {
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

  move(movements: Movement[]) {
    const before = movements.map(m => this.runner(m.playerId).position);
    applyMovements(this.race, movements);
    movements.forEach((m, i) => this.announceMove(this.runner(m.playerId), before[i]!));
  }

  private announceMove(runner: Runner, fromTile: number) {
    if (runner.position === fromTile) return;
    this.step("RUNNER_MOVED", runner, `Casilla ${runner.position}`, { fromTile, toTile: runner.position });
    if (this.turn.isReactiveMove) return;
    if (runner.position > fromTile) this.fire("MOVE", [runner]);
    this.fire("ON_OTHER_MOVE", this.active.filter(r => r !== runner), runner);
  }

  land() {
    const { race, turn, actor } = this;
    if (turn.ignoreTile || turn.isReactiveMove || raceIsOver(race)) return;
    const before = race.runners.map(r => r.position);
    const tripped = actor.isTripped;
    const { triggeredTile: tile, bonusPoints, tileTriggersThisTurn } = applyLanding(race, turn.tileTriggersThisTurn);
    if (!tile) return;
    turn.tileTriggersThisTurn = tileTriggersThisTurn;
    this.step("TILE_TRIGGERED", actor, uiTheme.tiles[tile.type].label, { fromTile: tile.index, toTile: actor.position });
    if (!tripped && actor.isTripped) this.announceTrip(actor);
    if (bonusPoints) this.step("POINTS_AWARDED", actor, "+1 punto", { deltaPoints: bonusPoints });
    // En un intercambio se anima antes al desplazado, igual que al asignar lastPositionSeq.
    const changed = race.runners.filter((r, i) => r.position !== before[i])
      .sort((a, b) => a.lastPositionSeq - b.lastPositionSeq);
    for (const runner of changed) this.announceMove(runner, before[race.runners.indexOf(runner)]!);
  }
}

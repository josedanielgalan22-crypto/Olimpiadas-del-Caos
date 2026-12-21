import { stepDurationMs, uiTheme, type AnimationStep } from "@olimpiadas/shared";
import type { Runner } from "../store/room.js";

export interface Playback {
  step: AnimationStep | null;
  rolling?: boolean;
  runners: Runner[] | null;
  toasts: AnimationStep[];
  feed: AnimationStep[];
  originId?: string;
  scores?: Record<string, number>;
}

export const idlePlayback: Playback = { step: null, runners: null, toasts: [], feed: [] };

interface Batch {
  steps: AnimationStep[];
  before: Runner[];
  after: Runner[];
  originId: string;
  scores: Record<string, number>;
}

// El estado de la sala puede ir varios pasos por delante de la pista. Cada lote conserva
// su propia salida y llegada, incluso si se recibe otro lote mientras se está reproduciendo.
export class AnimationQueue {
  private batches: Batch[] = [];
  private frame = idlePlayback;
  private clock?: ReturnType<typeof setTimeout>;
  private expirations = new Set<ReturnType<typeof setTimeout>>();

  constructor(private publish: (frame: Playback) => void) {}

  enqueue(batch: Batch) {
    if (!batch.steps.length) return;
    this.batches.push(batch);
    if (this.batches.length === 1) this.startBatch();
  }

  clear() {
    clearTimeout(this.clock);
    for (const id of this.expirations) clearTimeout(id);
    this.expirations.clear();
    this.batches = [];
    this.frame = idlePlayback;
    this.publish(this.frame);
  }

  private update(patch: Partial<Playback>) {
    this.frame = { ...this.frame, ...patch };
    this.publish(this.frame);
  }

  private startBatch() {
    const next = this.batches[0];
    if (!next) return this.update({ runners: null, step: null, originId: undefined, scores: undefined });
    this.frame = { ...this.frame, runners: next.before, originId: next.originId, scores: next.scores };
    this.play(next, 0);
  }

  private play(batch: Batch, index: number) {
    const step = batch.steps[index];
    if (!step) {
      this.batches.shift();
      return this.startBatch();
    }
    const { actorPlayerId: actor, kind, fromTile, toTile } = step;
    const duration = stepDurationMs(step);
    const next = () => {
      if (kind === "POINTS_AWARDED" && step.deltaPoints) {
        const scores = this.frame.scores!;
        this.frame = { ...this.frame, scores: { ...scores, [actor]: (scores[actor] ?? 0) + step.deltaPoints } };
      }
      this.play(batch, index + 1);
    };
    if (kind === "DICE_ROLLED") {
      // El toast y la crónica tampoco deben adelantar el resultado durante el giro.
      this.update({ step, rolling: true });
      this.clock = setTimeout(() => {
        this.announce(step);
        this.clock = setTimeout(next, uiTheme.animationTimingsMs.diceResultHold);
      }, uiTheme.animationTimingsMs.diceRollSpin);
      return;
    }
    this.announce(step);
    if (kind === "RUNNER_MOVED" && fromTile !== undefined && toTile !== undefined && fromTile !== toTile) {
      const advance = (position: number) => {
        this.update({ runners: this.frame.runners!.map(r => r.playerId === actor ? {
          ...r, position, lastPositionSeq: batch.after.find(a => a.playerId === actor)?.lastPositionSeq ?? r.lastPositionSeq,
        } : r) });
        this.clock = setTimeout(() => position === toTile ? next() : advance(position + Math.sign(toTile - position)),
          uiTheme.animationTimingsMs.stepMovePerTile);
      };
      advance(fromTile + Math.sign(toTile - fromTile));
      return;
    }
    this.update({ runners: this.frame.runners!.map(r => {
      if (kind === "RUNNER_TRIPPED" && r.playerId === actor) return { ...r, isTripped: true };
      if (kind === "RUNNER_STOOD_UP" && r.playerId === actor) return { ...r, isTripped: false };
      if (kind === "RUNNER_ELIMINATED" && step.targetPlayerIds?.includes(r.playerId)) return { ...r, isEliminated: true };
      return r;
    }) });
    this.clock = setTimeout(next, duration);
  }

  private announce(step: AnimationStep) {
    const expiry = setTimeout(() => {
      this.expirations.delete(expiry);
      this.update({ toasts: this.frame.toasts.filter(t => t !== step) });
    }, uiTheme.animationTimingsMs.toastDuration);
    this.expirations.add(expiry);
    this.update({ step, rolling: false, toasts: [...this.frame.toasts, step], feed: [step, ...this.frame.feed].slice(0, 5) });
  }
}

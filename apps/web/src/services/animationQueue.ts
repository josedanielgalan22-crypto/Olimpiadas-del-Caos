import {
  emoteCooldownMs, moveDistance, powerNoticeMs, stepDurationMs, uiTheme,
  type AnimationStep, type ChaosEvent, type Reaction,
} from "@olimpiadas/shared";
import { Commentator } from "./commentator.js";
import type { SoundCue } from "./audio.js";
import type { Runner } from "../store/room.js";

type PowerActivation = AnimationStep & { actorLabel?: string };

export interface Playback {
  comment?: string;
  chaosEvent?: ChaosEvent;
  roundNumber?: number;
  step: AnimationStep | null;
  powerNotice?: PowerActivation;
  rolling?: boolean;
  swapPartner?: string;
  runners: Runner[] | null;
  toasts: AnimationStep[];
  feed: AnimationStep[];
  originId?: string;
  scores?: Record<string, number>;
}

export const idlePlayback: Playback = { step: null, runners: null, toasts: [], feed: [] };

interface Batch {
  chaosEvent?: ChaosEvent;
  roundNumber?: number;
  steps: AnimationStep[];
  labels?: Record<string, string>;
  before: Runner[];
  after: Runner[];
  originId: string;
  scores: Record<string, number>;
}

// El estado de la sala puede ir varios pasos por delante de la pista. Cada lote conserva
// su propia salida y llegada, incluso si se recibe otro lote mientras se está reproduciendo.
export class AnimationQueue {
  private commentator = new Commentator();
  private botReadyAt = new Map<string, number>();
  private batches: Batch[] = [];
  private frame = idlePlayback;
  private clock?: ReturnType<typeof setTimeout>;
  private expirations = new Set<ReturnType<typeof setTimeout>>();

  private notices: PowerActivation[] = [];
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private afterNotices?: () => void;

  constructor(private publish: (frame: Playback) => void, private onPower?: () => void,
    private sound?: (cue: SoundCue) => void, private react?: (reaction: Reaction) => void) {}

  enqueue(batch: Batch) {
    if (!batch.steps.length) return;
    this.batches.push(batch);
    if (this.batches.length === 1) this.startBatch();
  }

  clear() {
    clearTimeout(this.clock);
    clearTimeout(this.noticeTimer);
    this.afterNotices = undefined;
    this.notices = [];
    for (const id of this.expirations) clearTimeout(id);
    this.expirations.clear();
    this.batches = [];
    this.commentator = new Commentator();
    this.botReadyAt.clear();
    this.frame = idlePlayback;
    this.publish(this.frame);
  }

  private update(patch: Partial<Playback>) {
    this.frame = { ...this.frame, ...patch };
    this.publish(this.frame);
  }

  // Solo cambiar la frase al reproducir su paso. No reservar tiempo en la cola.
  private report(step: AnimationStep) {
    const comment = this.commentator.narrate(step, this.frame.runners!, this.batches[0]?.labels?.[step.actorPlayerId]);
    if (comment) this.frame = { ...this.frame, comment };
    // Dos lotes separados en servidor pueden reproducirse juntos tras una pausa de la pestaña.
    const reaction = step.botReaction;
    if (reaction && Date.now() >= (this.botReadyAt.get(reaction.playerId) ?? 0)) {
      this.botReadyAt.set(reaction.playerId, Date.now() + emoteCooldownMs);
      this.react?.(reaction);
    }
  }

  private startBatch() {
    const next = this.batches[0];
    if (!next) return this.update({ runners: null, step: null, swapPartner: undefined, originId: undefined, scores: undefined });
    this.frame = { ...this.frame, runners: next.before, originId: next.originId, scores: next.scores,
      chaosEvent: next.chaosEvent, roundNumber: next.roundNumber };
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
    const partner = step.moveStyle === "SWAP" && batch.steps[index + 1]?.moveStyle === "SWAP_PARTNER"
      ? batch.steps[index + 1] : undefined;
    this.frame = { ...this.frame, swapPartner: partner?.actorPlayerId };
    const next = () => {
      if (kind === "POINTS_AWARDED" && step.deltaPoints) {
        const scores = this.frame.scores!;
        this.frame = { ...this.frame, scores: { ...scores, [actor]: (scores[actor] ?? 0) + step.deltaPoints } };
      }
      this.play(batch, index + (partner ? 2 : 1));
    };
    if (kind === "DICE_ROLLED") {
      // El toast y la crónica tampoco deben adelantar el resultado durante el giro.
      this.update({ step, rolling: true });
      this.sound?.({ type: "spin", duration: uiTheme.animationTimingsMs.diceRollSpin });
      this.clock = setTimeout(() => {
        this.announce(step);
        this.sound?.({ type: "result", values: step.diceValues ?? [] });
        this.clock = setTimeout(next, uiTheme.animationTimingsMs.diceResultHold);
      }, uiTheme.animationTimingsMs.diceRollSpin);
      return;
    }
    if (kind === "CHAOS_ALERT") {
      // Terminar los avisos ya encolados antes de cubrir la pista con la ruleta.
      if (this.frame.powerNotice) {
        this.afterNotices = () => this.play(batch, index);
        this.update({ step: null });
        return;
      }
      this.sound?.({ type: "chaos" });
      this.update({ step, rolling: false, chaosEvent: step.chaosEvent, roundNumber: step.roundNumber });
      this.clock = setTimeout(() => {
        this.report(step);
        this.update({ feed: [step, ...this.frame.feed].slice(0, 5) });
        next();
      }, duration);
      return;
    }
    this.announce(step, partner);
    if (kind === "TILE_TRIGGERED") {
      if (step.tileType === "RESET_START") this.sound?.({ type: "bomb" });
      if (step.tileType === "BOOST") this.sound?.({ type: "turbo" });
      if (step.tileType === "BONUS_PT") this.sound?.({ type: "coin" });
    }
    if (kind === "RUNNER_TRIPPED") this.sound?.({ type: "trip" });
    if (kind === "RUNNER_MOVED" && fromTile !== undefined && toTile !== undefined && fromTile !== toTile) {
      const place = (position: number) => this.update({ runners: this.frame.runners!.map(r => {
        const move = r.playerId === actor ? step : r.playerId === partner?.actorPlayerId ? partner : undefined;
        if (!move) return r;
        return { ...r, position: move === step ? position : move.toTile!,
          lastPositionSeq: move.lastPositionSeq ?? batch.after.find(a => a.playerId === r.playerId)?.lastPositionSeq ?? r.lastPositionSeq };
      }) });
      if (step.moveStyle === "WARP") {
        this.sound?.({ type: "warp" });
        this.clock = setTimeout(() => {
          place(toTile);
          this.clock = setTimeout(next, duration / 2);
        }, duration / 2);
        return;
      }
      if (step.moveStyle) {
        if (step.moveStyle === "SWAP") this.sound?.({ type: "swap" });
        if (step.moveStyle === "RESET_START") this.sound?.({ type: "return" });
        place(toTile);
        this.clock = setTimeout(next, duration);
        return;
      }
      const direction = Math.sign(toTile - fromTile);
      const distance = moveDistance(step);
      const advance = (i: number) => {
        if (i === distance) this.report(step);
        place(fromTile + direction * i);
        this.clock = setTimeout(() => {
          this.sound?.({ type: "hop", index: i - 1, direction });
          if (i === distance) next();
          else advance(i + 1);
        }, Math.round(i * duration / distance) - Math.round((i - 1) * duration / distance));
      };
      advance(1);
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

  // Los avisos esperan su turno sin detener los movimientos ni acortar los FX de la pista.
  private nextNotice() {
    const powerNotice = this.notices.shift();
    this.update({ powerNotice });
    if (!powerNotice) {
      const resume = this.afterNotices;
      this.afterNotices = undefined;
      resume?.();
      return;
    }
    this.noticeTimer = setTimeout(() => this.nextNotice(), powerNoticeMs);
    this.onPower?.();
  }

  private announce(step: AnimationStep, partner?: AnimationStep) {
    if (step.kind !== "RUNNER_MOVED" || step.moveStyle) this.report(step);
    if (step.kind === "POWER_TRIGGERED") {
      // Si un jugador sale antes de que llegue su aviso, conservar el nombre de la activación.
      const actorLabel = this.batches[0]?.labels?.[step.actorPlayerId];
      this.notices.push(actorLabel ? { ...step, actorLabel } : step);
      if (!this.frame.powerNotice) this.nextNotice();
    }
    const messages = partner ? [step, partner] : [step];
    const expiry = setTimeout(() => {
      this.expirations.delete(expiry);
      this.update({ toasts: this.frame.toasts.filter(t => !messages.includes(t)) });
    }, uiTheme.animationTimingsMs.toastDuration);
    this.expirations.add(expiry);
    this.update({ step, rolling: false, toasts: [...this.frame.toasts, ...messages],
      feed: [...messages.reverse(), ...this.frame.feed].slice(0, 5) });
  }
}

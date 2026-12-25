import { pendingAction, type TournamentAction, type TournamentState } from "@olimpiadas/engine";
import { athletes, powerNoticeMs, stepDurationMs, uiTheme, type AnimationStep } from "@olimpiadas/shared";

const { afkWarning, afkKick } = uiTheme.sessionTimeoutsSeconds;
const resultsMs = 5_000;

export function revealDurationMs(athlete: { name: string; ttsSummary: string }) {
  const textLength = (athlete.name + ". " + athlete.ttsSummary).length;
  return Math.min(8500, Math.max(4200, 1800 + textLength * 80));
}

interface Activity {
  elapsed: number;
  since: number | null;
  warned: boolean;
}

interface Deadline {
  action: TournamentAction;
  expiresAt: number;
}

function interactive(state: TournamentState | null) {
  return !!state && !["LOBBY", "DRAFT_1_REVEAL", "DRAFT_2_REVEAL", "RACE_INTRO", "RACE_RESULTS", "TOURNAMENT_PODIUM"].includes(state.phase);
}

function deadlineFor(state: TournamentState | null, now: number): Deadline | null {
  if (!state) return null;
  if (state.phase === "RACE_INTRO") return { action: { type: "END_RACE_INTRO" }, expiresAt: state.endsAt };
  const pending = pendingAction(state);
  if (pending) return { action: pending, expiresAt: now + pending.timeoutSeconds * 1000 };
  if ("cardIndex" in state) {
    const id = state.draft.pool[state.cardIndex];
    const athlete = athletes.find(a => a.id === id)!;
    return { action: { type: "NEXT_REVEAL_CARD" }, expiresAt: now + revealDurationMs(athlete) };
  }
  if (state.phase === "RACE_RESULTS") return { action: { type: "ADVANCE_RESULTS" }, expiresAt: now + resultsMs };
  return null;
}

// Las respuestas parciales no prolongan el plazo de los demás participantes.
function sameWindow(before: TournamentState, after: TournamentState, action: TournamentAction) {
  if (before.phase !== after.phase) return false;
  if ("dice" in before && "dice" in after) {
    return before.dice?.rollRounds.length === after.dice?.rollRounds.length;
  }
  if (after.phase === "RACE_LINEUP_SELECT") return true;
  if (action.type !== "REMOVE_PLAYER") return false;
  if ("cardIndex" in after) return true;
  const previous = pendingAction(before);
  const next = pendingAction(after);
  return previous?.type === next?.type && previous?.playerIds[0] === next?.playerIds[0];
}

export class SessionTimers {
  deadline: Deadline | null = null;
  chaosEndsAt = 0;
  private chaosStartsAt = 0;
  spinning(now: number) {
    return this.chaosStartsAt <= now && now < this.chaosEndsAt;
  }
  private botTimes = new Map<string, number>();
  private readonly activity = new Map<string, Activity>();
  private readonly reservations = new Map<string, number>();
  private alarm?: ReturnType<typeof setTimeout>;
  private running = false;
  private playbackEndsAt = 0;
  private noticesEndAt = 0;
  private toastEndsAt = 0;
  private decidingPlayerId?: string;

  constructor(private readonly wake: () => void) {}

  reset(playerId: string, now: number) {
    const wasWarned = this.activity.get(playerId)?.warned ?? false;
    this.activity.set(playerId, { elapsed: 0, since: this.activeFrom(playerId, now), warned: false });
    return wasWarned;
  }

  private activeFrom(id: string, now: number) {
    if (!this.running || id === this.decidingPlayerId) return null;
    return Math.max(now, this.playbackEndsAt, this.noticesEndAt);
  }

  remove(playerId: string) {
    this.botTimes.delete(playerId);
    this.activity.delete(playerId);
    this.reservations.delete(playerId);
  }

  // Fuera del torneo no corre el AFK. Una desconexión tampoco debe ocupar el lobby para siempre.
  reserveOfflineSeat(playerId: string, now: number) {
    if (!this.deadline && !this.running && !this.reservations.has(playerId)) {
      this.reservations.set(playerId, now + afkKick * 1000);
    }
  }

  reconnected(playerId: string) {
    this.reservations.delete(playerId);
  }

  transition(before: TournamentState | null, after: TournamentState | null, action: TournamentAction | null,
    now: number, steps: AnimationStep[] = [], botDelay?: (id: string) => number | undefined) {
    // Los lotes se reproducen en serie aunque una decisión o desempate se resuelva de inmediato.
    if (after?.phase !== "RACE_ACTIVE" && after?.phase !== "RACE_RESULTS") {
      this.playbackEndsAt = this.toastEndsAt = this.noticesEndAt = 0;
      this.chaosEndsAt = 0;
    }
    for (const step of steps) {
      const start = Math.max(now, this.playbackEndsAt, step.kind === "CHAOS_ALERT" ? this.noticesEndAt : 0);
      this.playbackEndsAt = start + stepDurationMs(step);
      if (step.kind === "CHAOS_ALERT") {
        this.chaosStartsAt = start;
        this.chaosEndsAt = this.playbackEndsAt;
      }
      // Los avisos se leen en serie mientras siguen avanzando las fichas.
      if (step.kind === "POWER_TRIGGERED") this.noticesEndAt = Math.max(start, this.noticesEndAt) + powerNoticeMs;
      this.toastEndsAt = start + uiTheme.animationTimingsMs.toastDuration;
    }
    const opensAt = Math.max(now, this.playbackEndsAt, this.noticesEndAt);
    const next = deadlineFor(after, opensAt);
    if (next?.action.type === "ADVANCE_RESULTS") {
      next.expiresAt = Math.max(opensAt, this.toastEndsAt) + resultsMs;
    }
    const old = this.deadline;
    if (next?.action.type === "POWER_DECISION_TIMEOUT" && old?.action.type === "POWER_DECISION_TIMEOUT" &&
        next.action.promptId === old.action.promptId) {
      next.expiresAt = old.expiresAt;
    } else if (next && old && before && after && action && old.action.type === next.action.type &&
        next.action.type !== "POWER_DECISION_TIMEOUT" && sameWindow(before, after, action)) {
      next.expiresAt = old.expiresAt;
    }
    this.deadline = next;
    // Las elecciones simultáneas conservan su hora al recibir la respuesta de otro asiento.
    const bots = new Map<string, number>();
    const shared = before && after && action && sameWindow(before, after, action);
    if (after && botDelay) for (const id of pendingAction(after)?.playerIds ?? []) {
      const previous = shared ? this.botTimes.get(id) : undefined;
      if (previous !== undefined) bots.set(id, previous);
      else {
        const delay = botDelay(id);
        if (delay !== undefined) bots.set(id, opensAt + delay);
      }
    }
    this.botTimes = bots;
    if (next) this.reservations.clear();
    // Congelar la inactividad conserva el tiempo acumulado y nunca simula una acción del jugador.
    this.running = interactive(after);
    this.decidingPlayerId = after?.phase === "RACE_ACTIVE" ? after.race.pendingPrompt?.targetPlayerId : undefined;
    for (const [id, clock] of this.activity) {
      clock.elapsed = this.elapsed(clock, now);
      clock.since = this.activeFrom(id, now);
    }
  }

  private elapsed(clock: Activity, now: number) {
    return clock.elapsed + (clock.since === null ? 0 : Math.max(0, now - clock.since));
  }

  warning(playerId: string, now: number) {
    const clock = this.activity.get(playerId);
    if (clock?.warned && clock.since !== null) {
      return Math.ceil((Math.max(0, clock.since - now) + afkKick * 1000 - this.elapsed(clock, now)) / 1000);
    }
  }

  botDue(id: string, now: number) {
    return (this.botTimes.get(id) ?? Infinity) <= now;
  }

  due(now: number) {
    const warn: string[] = [];
    const kick: string[] = [];
    const release: string[] = [];
    for (const [id, until] of this.reservations) if (now >= until) release.push(id);
    if (this.running) {
      for (const [id, clock] of this.activity) {
        if (clock.since === null || clock.since > now) continue;
        const elapsed = this.elapsed(clock, now);
        if (elapsed >= afkKick * 1000) kick.push(id);
        else if (!clock.warned && elapsed >= afkWarning * 1000) {
          clock.warned = true;
          warn.push(id);
        }
      }
    }
    const bots = [...this.botTimes].filter(([, until]) => now >= until).map(([id]) => id);
    return { warn, kick, release, bots };
  }

  // Una sola alarma por sala. Reconectar, consultar el estado o enviar PING no cambia el vencimiento.
  schedule(now: number) {
    clearTimeout(this.alarm);
    let at = Math.min(this.deadline?.expiresAt ?? Infinity, ...this.reservations.values(), ...this.botTimes.values());
    if (this.running) {
      for (const clock of this.activity.values()) {
        if (clock.since === null) continue;
        const threshold = (clock.warned ? afkKick : afkWarning) * 1000;
        at = Math.min(at, Math.max(now, clock.since) + threshold - this.elapsed(clock, now));
      }
    }
    if (Number.isFinite(at)) this.alarm = setTimeout(this.wake, Math.max(0, at - Date.now()));
  }

  dispose() {
    clearTimeout(this.alarm);
    this.botTimes.clear();
    this.activity.clear();
    this.reservations.clear();
    this.deadline = null;
  }
}

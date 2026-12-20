import { pendingAction, type TournamentAction, type TournamentState } from "@olimpiadas/engine";
import { athletes, stepDurationMs, uiTheme, type AnimationStep } from "@olimpiadas/shared";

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
  return !!state && !["LOBBY", "DRAFT_1_REVEAL", "DRAFT_2_REVEAL", "RACE_RESULTS", "TOURNAMENT_PODIUM"].includes(state.phase);
}

function deadlineFor(state: TournamentState | null, now: number): Deadline | null {
  if (!state) return null;
  const pending = pendingAction(state);
  if (pending) {
    const prompt = state.phase === "RACE_ACTIVE" && state.race.pendingPrompt;
    return { action: pending, expiresAt: prompt ? prompt.expiresAt : now + pending.timeoutSeconds * 1000 };
  }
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
  private readonly activity = new Map<string, Activity>();
  private readonly reservations = new Map<string, number>();
  private alarm?: ReturnType<typeof setTimeout>;
  private running = false;
  private playbackEndsAt = 0;
  private toastEndsAt = 0;

  constructor(private readonly wake: () => void) {}

  reset(playerId: string, now: number) {
    this.activity.set(playerId, { elapsed: 0, since: this.running ? now : null, warned: false });
  }

  remove(playerId: string) {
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
    now: number, steps: AnimationStep[] = []) {
    const next = deadlineFor(after, now);
    // Los lotes se reproducen en serie aunque una decisión o desempate se resuelva de inmediato.
    // Solo se aplaza la salida de resultados. El plazo de una acción humana sigue siendo el original.
    if (after?.phase !== "RACE_ACTIVE" && after?.phase !== "RACE_RESULTS") {
      this.playbackEndsAt = this.toastEndsAt = 0;
    }
    for (const step of steps) {
      const start = Math.max(now, this.playbackEndsAt);
      this.playbackEndsAt = start + stepDurationMs(step);
      this.toastEndsAt = start + uiTheme.animationTimingsMs.toastDuration;
    }
    if (next?.action.type === "ADVANCE_RESULTS") {
      next.expiresAt = Math.max(now, this.playbackEndsAt, this.toastEndsAt) + resultsMs;
    }
    const old = this.deadline;
    if (next && old && before && after && action && old.action.type === next.action.type &&
        next.action.type !== "POWER_DECISION_TIMEOUT" && sameWindow(before, after, action)) {
      next.expiresAt = old.expiresAt;
    }
    this.deadline = next;
    if (next) this.reservations.clear();
    const running = interactive(after);
    if (running !== this.running) {
      this.running = running;
      for (const clock of this.activity.values()) {
        if (clock.since !== null) clock.elapsed += now - clock.since;
        clock.since = running ? now : null;
      }
    }
  }

  private elapsed(clock: Activity, now: number) {
    return clock.elapsed + (clock.since === null ? 0 : now - clock.since);
  }

  warning(playerId: string, now: number) {
    const clock = this.activity.get(playerId);
    if (clock?.warned && this.running) return Math.ceil(afkKick - this.elapsed(clock, now) / 1000);
  }

  due(now: number) {
    const warn: string[] = [];
    const kick: string[] = [];
    const release: string[] = [];
    for (const [id, until] of this.reservations) if (now >= until) release.push(id);
    if (this.running) {
      for (const [id, clock] of this.activity) {
        const elapsed = this.elapsed(clock, now);
        if (elapsed >= afkKick * 1000) kick.push(id);
        else if (!clock.warned && elapsed >= afkWarning * 1000) {
          clock.warned = true;
          warn.push(id);
        }
      }
    }
    return { warn, kick, release };
  }

  // Una sola alarma por sala. Reconectar, consultar el estado o enviar PING no cambia el vencimiento.
  schedule(now: number) {
    clearTimeout(this.alarm);
    let at = Math.min(this.deadline?.expiresAt ?? Infinity, ...this.reservations.values());
    if (this.running) {
      for (const clock of this.activity.values()) {
        const threshold = (clock.warned ? afkKick : afkWarning) * 1000;
        at = Math.min(at, now + threshold - this.elapsed(clock, now));
      }
    }
    if (Number.isFinite(at)) this.alarm = setTimeout(this.wake, Math.max(0, at - Date.now()));
  }

  dispose() {
    clearTimeout(this.alarm);
    this.activity.clear();
    this.reservations.clear();
    this.deadline = null;
  }
}

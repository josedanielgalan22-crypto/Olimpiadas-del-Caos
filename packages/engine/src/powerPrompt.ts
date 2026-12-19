import type { ActivePowerPrompt, PowerHook, PowerInputSpec } from "@olimpiadas/shared";
import type { RaceState, Runner } from "./board.js";
import { choose, type RngProvider } from "./rng.js";

export type PowerDecision =
  | { type: "SUBMIT_POWER_DECISION"; playerId: string; promptId: string; decision: unknown }
  | { type: "POWER_DECISION_TIMEOUT"; promptId: string };

export function openPrompt(
  race: RaceState, owner: Runner, rivals: Runner[], hook: PowerHook, spec: PowerInputSpec, nowMs: number,
): ActivePowerPrompt {
  let options: ActivePowerPrompt["options"] = [];
  switch (spec.type) {
    case "CONFIRM":
      options = [{ id: "YES", label: "Sí" }, { id: "NO", label: "No" }];
      break;
    case "PICK_RIVAL":
      options = rivals.map(r => ({ id: r.playerId, label: r.playerId }));
      if (spec.defaultAction === "SKIP_POWER") options.push({ id: "SKIP_POWER", label: "Tirar dado" });
      break;
    default:
      options = (spec.options ?? []).map(o => typeof o === "number" ? { id: o, label: String(o) } : { ...o });
  }
  return {
    promptId: `${race.raceNumber}-${++race.promptSequence}`,
    targetPlayerId: owner.playerId, athleteId: owner.athleteId,
    hook, type: spec.type, promptText: spec.promptText, options,
    expiresAt: nowMs + spec.timeoutSeconds * 1000,
  };
}

export function readDecision(race: RaceState, action: PowerDecision, rng: RngProvider, nowMs: number) {
  const prompt = race.pendingPrompt;
  if (!prompt || prompt.promptId !== action.promptId || !race.turn) {
    throw new Error("La decisión de poder ya no está pendiente");
  }
  if (action.type === "SUBMIT_POWER_DECISION" && action.playerId !== prompt.targetPlayerId) {
    throw new Error("Solo el dueño del poder puede responder");
  }
  if (action.type === "POWER_DECISION_TIMEOUT" || nowMs >= prompt.expiresAt) {
    const fallback = race.turn.defaultAction!;
    return fallback === "RANDOM_RIVAL" ? choose(prompt.options, rng).id : fallback;
  }
  const value = action.decision;
  if (prompt.type === "CONFIRM") {
    if (typeof value === "boolean") return value;
    if (value === "YES" || value === "NO") return value === "YES";
  }
  const option = prompt.options.find(o => o.id === value);
  if (!option) throw new Error("Opción de poder inválida");
  return option.id;
}

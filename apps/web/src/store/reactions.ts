import { bubbleMs, emoteCooldownMs, type Reaction } from "@olimpiadas/shared";
import { create } from "zustand";
import { playCue } from "../services/audio.js";

type Bubble = Reaction & { started: number };

export const useReactions = create<{ bubbles: Bubble[]; readyAt: number }>(() => ({ bubbles: [], readyAt: 0 }));
const expirations = new Map<string, ReturnType<typeof setTimeout>>();
let recharge: ReturnType<typeof setTimeout> | undefined;

// El bloqueo también se comprueba al enviar, sin depender del siguiente render.
export function beginCooldown(ms = emoteCooldownMs) {
  if (useReactions.getState().readyAt > Date.now()) return false;
  clearTimeout(recharge);
  useReactions.setState({ readyAt: Date.now() + ms });
  recharge = setTimeout(() => useReactions.setState({ readyAt: 0 }), ms);
  return true;
}

export function showReaction({ playerId, emote }: Reaction) {
  const started = Date.now();
  clearTimeout(expirations.get(playerId));
  const others = () => useReactions.getState().bubbles.filter(b => b.playerId !== playerId);
  useReactions.setState({ bubbles: [...others(), { playerId, emote, started }] });
  playCue({ type: "emote", emote });
  expirations.set(playerId, setTimeout(() => {
    expirations.delete(playerId);
    useReactions.setState({ bubbles: others() });
  }, bubbleMs));
}

export function resetReactions() {
  clearTimeout(recharge);
  expirations.forEach(clearTimeout);
  expirations.clear();
  useReactions.setState({ readyAt: 0, bubbles: [] });
}

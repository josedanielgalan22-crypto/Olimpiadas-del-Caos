import { athletes, type PowerHook, type PowerRegistry } from "@olimpiadas/shared";
import { isEngineContext, type Effects } from "../powerContext.js";
import { speed } from "./speed.js";
import { gamble } from "./gamble.js";
import { sabotage } from "./sabotage.js";
import { tactical } from "./tactical.js";
import { reaction } from "./reaction.js";
import { scorer } from "./scorer.js";

const effects: Effects = { ...speed, ...gamble, ...sabotage, ...tactical, ...reaction, ...scorer };

export const definitions = new Map(athletes.map(a => [a.id, a]));

// Contactos exclusivos de los desplazamientos reactivos (regla 2.3).
const reactiveContacts: Record<string, PowerHook[]> = {
  REACTION_ADVANCE_ON_WEAK_TURN: ["ON_OTHER_TRIP"],
  SCORER_ELIMINATE_ON_LAND: ["ON_SHARE_TILE"],
};

// Se comprueba cada enlace con el catálogo al cargar el motor.
function createRegistry(): PowerRegistry {
  const registry: PowerRegistry = {};
  for (const { effectId, hooks: baseHooks } of athletes) {
    const hooks = [...baseHooks, ...(reactiveContacts[effectId] ?? [])];
    const handlers = effects[effectId];
    if (!handlers || Object.keys(handlers).length !== hooks.length) {
      throw new Error(`Registro incompleto para ${effectId}`);
    }
    const entry: PowerRegistry[string] = {};
    for (const hook of hooks) {
      const handler = handlers[hook];
      if (!handler) throw new Error(`Falta ${hook} en ${effectId}`);
      entry[hook] = (ownerId, context, params) => {
        if (!isEngineContext(context) || context.power.owner.playerId !== ownerId) {
          throw new Error("Contexto de poder inválido");
        }
        handler({ ...context.power, params });
      };
    }
    registry[effectId] = Object.freeze(entry);
  }
  return Object.freeze(registry);
}

export const powerRegistry = createRegistry();

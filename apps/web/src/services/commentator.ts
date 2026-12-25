import { athletes, chaosEvents, type AnimationStep } from "@olimpiadas/shared";
import type { Runner } from "../store/room.js";

type Line = (who: string, athlete: string) => string;
const lines = {
  six: [
    p => p + " saca un 6. ¡Que revisen ese dado!",
    p => "¡Un 6 para " + p + "! El árbitro mira a otro lado.",
    p => p + " firma un 6. Pura técnica de muñeca.",
  ],
  one: [
    p => "Un 1 para " + p + ". Sin gastar suela.",
    p => p + " saca un 1. ¿Calentando todavía?",
    p => "¡Un 1! " + p + " dosifica el esfuerzo.",
  ],
  bomb: [
    p => "¡Pum! " + p + " vuelve a saludar a la salida.",
    p => p + " prueba el billete de vuelta. ¡Boom!",
    p => "¡Bomba! " + p + " estrena vuelta atrás.",
  ],
  swap: [
    p => "¡Cambio de sitio! " + p + " no guardó el recibo.",
    p => "¡Intercambio! " + p + " busca su casilla.",
    p => "Sillas musicales en pista. Le toca a " + p + ".",
  ],
  warp: [
    p => p + " toma el portal. ¿Eso cuenta como correr?",
    p => "¡Atajo para " + p + "! La física ha dimitido.",
    p => p + " se teletransporta. Cero agujetas.",
  ],
  trip: [
    p => p + " comprueba la dureza del suelo.",
    p => "¡Tropiezo de " + p + "! El césped gana por puntos.",
    p => p + " aterriza sin tren de aterrizaje.",
  ],
  up: [
    p => "¡Arriba, " + p + "! Se acabó la siesta.",
    p => p + " se levanta. El suelo pide la revancha.",
    p => p + " vuelve a la vertical. Ya es algo.",
  ],
  reaction: [
    (p, a) => "¡Reacciona " + a + "! " + p + " se apunta a todo.",
    (p, a) => p + " mete baza con " + a + ". ¡Qué oportunismo!",
    (p, a) => "¡" + a + " al quite! " + p + " no pierde detalle.",
  ],
  chaos: [
    e => "¡" + e + "! Adiós a los planes de la ronda.",
    e => "La ruleta dicta " + e + ". ¡Sálvese quien pueda!",
    e => "¡" + e + "! El comité del caos se ha lucido.",
  ],
  lead: [
    p => "¡" + p + " toma la delantera sin intermitente!",
    p => "¡Cambio de líder! " + p + " pide pista.",
    p => p + " se pone en cabeza. ¿Cuánto le durará?",
  ],
  finish: [
    p => "¡Meta para " + p + "! Que alguien pare el crono.",
    p => p + " cruza la meta y pregunta por la merienda.",
    p => "¡Llegó " + p + "! Ya puede soltar el aire.",
  ],
} satisfies Record<string, Line[]>;

type Moment = keyof typeof lines;

function moment(step: AnimationStep, runners: Runner[]): Moment | undefined {
  switch (step.kind) {
    case "CHAOS_ALERT": return "chaos";
    case "DICE_ROLLED":
      if (step.diceValues?.includes(6)) return "six";
      if (step.diceValues?.includes(1)) return "one";
      break;
    case "RUNNER_TRIPPED": return "trip";
    case "RUNNER_STOOD_UP": return "up";
    case "TILE_TRIGGERED": if (step.tileType === "RESET_START") return "bomb"; break;
    case "POWER_TRIGGERED":
      if (athletes.find(a => a.id === step.athleteId)?.archetype === "REACTION") return "reaction";
      break;
    case "RUNNER_MOVED": {
      if (step.toTile === 30) return "finish";
      if (step.moveStyle === "SWAP") return "swap";
      if (step.moveStyle === "WARP") return "warp";
      if (step.moveStyle || step.fromTile === undefined || step.toTile === undefined) break;
      const lead = Math.max(0, ...runners.filter(r => r.playerId !== step.actorPlayerId &&
        !r.finished && !r.isEliminated && r.position < 30).map(r => r.position));
      if (step.fromTile < lead && step.toTile > lead) return "lead";
    }
  }
}

// Rotación independiente por jugada. Los nombres se interpolan como texto, nunca como patrones.
export class Commentator {
  private cursor = new Map<Moment, number>();

  narrate(step: AnimationStep, runners: Runner[], label?: string) {
    const key = moment(step, runners);
    if (!key) return;
    const variants = lines[key];
    const index = this.cursor.get(key) ?? 0;
    this.cursor.set(key, (index + 1) % variants.length);
    const athlete = athletes.find(a => a.id === step.athleteId)?.name ?? "el atleta";
    const subject = step.chaosEvent ? chaosEvents[step.chaosEvent].name : label || athlete;
    return variants[index]!(subject, athlete);
  }
}

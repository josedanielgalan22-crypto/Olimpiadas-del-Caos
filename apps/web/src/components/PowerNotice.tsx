import { powerNoticeMs, uiTheme, type AnimationStep, type AthleteId } from "@olimpiadas/shared";
import { Artwork, athleteById } from "./AthleteCard.js";

// El catálogo identifica las habilidades por efecto, sin título de presentación.
export const powerNames: Record<AthleteId, string> = {
  ath_01: "Sprint y siesta", ath_02: "Paso de metrónomo", ath_03: "Salto kamikaze",
  ath_04: "Nitro", ath_05: "Segunda tirada", ath_06: "Patinete",
  ath_07: "Predicción del dado", ath_08: "Oráculo", ath_09: "Doble o nada",
  ath_10: "Dado tramposo", ath_11: "Cara o cruz", ath_12: "Alto o bajo",
  ath_13: "Aura pegajosa", ath_14: "Zancadilla", ath_15: "Nube tóxica",
  ath_16: "Embestida", ath_17: "Pinzazo", ath_18: "Mirada somnífera",
  ath_19: "Adhesión", ath_20: "Lengüetazo", ath_21: "Espejo",
  ath_22: "Cambiazo", ath_23: "Rebufo", ath_24: "Escudo fantasma",
  ath_25: "Turno colado", ath_26: "Roba-unos", ath_27: "Vuelo carroñero",
  ath_28: "Envidia del seis", ath_29: "Risa contagiosa", ath_30: "Eco",
  ath_31: "Mordisco", ath_32: "Premio de consolación", ath_33: "Seis de oro",
  ath_34: "Renacer", ath_35: "Colección de hitos", ath_36: "Bronce extra",
};

export function powerType(athlete: ReturnType<typeof athleteById>) {
  return athlete.archetype === "REACTION" ? "REACCIÓN" : athlete.requiresInput ? "ACTIVO" : "PASIVO";
}

export function PowerNotice({ step, actor }: { step: AnimationStep; actor: string }) {
  const athlete = step.athleteId && athleteById(step.athleteId);
  if (!athlete) return null;
  const theme = uiTheme.archetypes[athlete.archetype];
  const type = powerType(athlete);
  return <aside role="status" className="power-notice"
    style={{ animationDuration: powerNoticeMs + "ms", borderColor: theme.color }}>
    <div style={{ backgroundColor: theme.bg }}><Artwork id={athlete.id}/></div>
    <div>
      <small>{theme.icon} {type} · {athlete.name}</small>
      <strong>{actor || athlete.name} usa {powerNames[athlete.id]}</strong>
      <p>{step.toastText}</p>
    </div>
  </aside>;
}

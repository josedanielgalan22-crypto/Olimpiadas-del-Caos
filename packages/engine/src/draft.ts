import { athletes, tournamentConfig, type AthleteId } from "@olimpiadas/shared";
import { choose, randomInt, type RngProvider } from "./rng.js";

export interface DraftState {
  draftNumber: 1 | 2;
  pool: AthleteId[];
  remainingPool: AthleteId[];
  pickOrder: string[];
}

export function createDraft(
  draftNumber: 1 | 2,
  order: readonly string[],
  previousPicks: readonly AthleteId[],
  rng: RngProvider,
): DraftState {
  const { minPlayers, maxPlayers, draftPoolMultiplier } = tournamentConfig;
  if (order.length < minPlayers || order.length > maxPlayers || new Set(order).size !== order.length) {
    throw new Error("Orden de draft inválido");
  }
  const size = order.length * draftPoolMultiplier;
  const excluded = new Set(previousPicks);
  // El primer pool puede ser mayor si la sala ha perdido participantes.
  if (previousPicks.length !== excluded.size || (draftNumber === 1 ? excluded.size !== 0 : excluded.size < size)) {
    throw new Error("Selecciones previas incompletas o duplicadas");
  }
  const available = athletes.map(a => a.id).filter(id => !excluded.has(id));
  const pool: AthleteId[] = [];
  while (pool.length < size) {
    const index = randomInt(rng, 0, available.length - 1);
    pool.push(available.splice(index, 1)[0]!);
  }
  return { draftNumber, pool, remainingPool: [...pool], pickOrder: [...order, ...[...order].reverse()] };
}

export function removeFromDraft(draft: DraftState, playerId: string, picks: AthleteId[]): DraftState {
  const pickOrder = draft.pickOrder.filter(id => id !== playerId);
  const taken = draft.pool.filter(id => !draft.remainingPool.includes(id) && !picks.includes(id));
  const remainingPool = draft.remainingPool.slice(0, pickOrder.length - taken.length);
  const pool = draft.pool.filter(id => taken.includes(id) || remainingPool.includes(id));
  return { ...draft, pickOrder, pool, remainingPool };
}

export function activePicker(draft: DraftState): string | undefined {
  return draft.pickOrder[draft.pool.length - draft.remainingPool.length];
}

export function pickAthlete(
  draft: DraftState,
  playerId: string,
  selection: AthleteId | null,
  rng: RngProvider,
) {
  if (activePicker(draft) !== playerId) throw new Error("No es el turno de selección de este jugador");
  const athleteId = selection ?? choose(draft.remainingPool, rng);
  if (!draft.remainingPool.includes(athleteId)) throw new Error("Atleta no disponible en este draft");
  const remainingPool = draft.remainingPool.filter(id => id !== athleteId);
  return { draft: { ...draft, remainingPool }, playerId, athleteId, autoPicked: selection === null };
}

import type { AwardKind, Totals, TournamentAward, TournamentStats } from "@olimpiadas/shared";
import type { TournamentState } from "./tournament.js";

// Los dados de orden solo se cuentan en rondas públicas completas, incluidos los desempates.
export function tournamentTotals(state: TournamentState, stats: TournamentStats): Record<string, Totals> {
  const orders = state.orderHistory.flatMap(history => history.rollRounds);
  if (state.phase === "TOURNAMENT_PODIUM") orders.push(...state.rollRounds);
  else if ("dice" in state && state.dice) orders.push(...state.dice.rollRounds);
  return Object.fromEntries(state.players.map(({ playerId, totalPoints }) => {
    const total: Totals = {
      bombs: 0, trips: 0, ones: 0, sixes: 0, powers: 0, sabotages: 0,
      rolls: 0, distance: 0, points: totalPoints, tilePoints: 0, eliminations: 0,
    };
    for (const race of Object.values(stats)) {
      const row = race[playerId];
      if (!row) continue;
      for (const key of Object.keys(row) as (keyof typeof row)[]) total[key] += row[key] ?? 0;
    }
    for (const { rolls } of orders) {
      const value = rolls[playerId];
      if (value === undefined) continue;
      total.rolls++;
      if (value === 1) total.ones++;
      if (value === 6) total.sixes++;
    }
    return [playerId, total];
  }));
}

// Una bomba es mucho más rara que activar un poder. El orden de la lista deshace
// empates entre categorías y la clasificación final deshace empates entre jugadores.
const relevance: [AwardKind, number][] = [
  ["bombs", 12], ["trips", 3], ["sabotages", 3], ["sixes", 2], ["ones", 2], ["powers", 1],
];
export function selectAwards(podium: readonly string[], totals: Record<string, Totals>): TournamentAward[] {
  function leader(kind: AwardKind): TournamentAward[] {
    let count = 0, playerId = "";
    for (const id of podium) {
      const value = totals[id]?.[kind] ?? 0;
      if (value > count) { count = value; playerId = id; }
    }
    return count ? [{ kind, playerId, count }] : [];
  }
  const highlights = relevance.flatMap(([kind, weight]) =>
    leader(kind).map(award => ({ award, score: award.count * weight })))
    .sort((a, b) => b.score - a.score).map(item => item.award);
  // Incluso una carrera sin incidentes tiene dados, casillas recorridas y puntos.
  return [...highlights, ...leader("distance"), ...leader("rolls"), ...leader("points")].slice(0, 3);
}

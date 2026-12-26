import {
  achievementTitles, initialTitles, profileSchema, type AchievementId, type AthleteId, type Profile,
} from "@olimpiadas/shared";
import type { Room } from "../store/room.js";

export const medals = {
  debut: ["🏁", "En la parrilla", "Completa tu primera carrera."],
  crown: ["👑", "Primera Corona", "Gana tu primer torneo."],
  lowRoll: ["🎲", "Sin Seises", "Gana una carrera sin sacar ningún 6."],
  survivor: ["🛡️", "Superviviente", "Gana un torneo en el que hayas sufrido al menos 2 bombas."],
  turtle: ["🐢", "A Paso de Tortuga", "Gana una carrera con Tortuga Mártir."],
  bots: ["🤖", "Domador de Bots", "Gana un torneo contra 5 bots."],
  ice: ["❄️", "Rey del Hielo", "Gana una carrera en Pista de Hielo."],
  mine: ["💣", "Artificiero", "Gana una carrera en Campo Minado."],
  turbo: ["⚡", "Velocidad Luz", "Gana una carrera en Estadio Turbo."],
  chaos: ["🌪️", "Hijo del Caos", "Cruza la meta en primer lugar durante una Alerta de Caos."],
  comeback: ["🔥", "Remontada Épica", "Gana una carrera después de caer en una bomba."],
  trips: ["💫", "Abonado al Suelo", "Tropieza 3 veces en la misma carrera."],
  party: ["🎉", "Alma de la Fiesta", "Envía 10 emotes en un torneo."],
  curious: ["🔎", "Curioso del Estadio", "Amplía 5 criaturas distintas en el Bestiario."],
  award: ["🧲", "Imán de Premios", "Recibe un Premio Absurdo en el podio final."],
  hatTrick: ["🎩", "Triplete", "Gana 3 carreras de un mismo torneo."],
  sixes: ["🍀", "Triple Fortuna", "Saca 3 seises en una sola carrera."],
  veteran: ["🎟️", "Abono de Temporada", "Completa 10 carreras."],
  collector: ["🦄", "Selección de Lujo", "Compite con 12 atletas distintos."],
  wins: ["🏆", "Manita de Oro", "Acumula 5 victorias en carrera."],
} satisfies Record<AchievementId, [string, string, string]>;
export const medalIds = Object.keys(medals) as AchievementId[];
export const profileKey = "caos.profile.v1";
const zeros = { races: 0, wins: 0, crowns: 0, bombs: 0, sixes: 0, trips: 0, emotes: 0 };

export function freshProfile(): Profile {
  return { version: 1, stats: { ...zeros }, used: [], viewed: [], earned: {}, title: "", recent: [] };
}

export function canEquip(profile: Profile, title: string) {
  return title === "" || initialTitles.some(t => t === title) ||
    medalIds.some(id => profile.earned[id] && achievementTitles[id] === title);
}

export function loadProfile(): Profile {
  try {
    const saved = profileSchema.parse(JSON.parse(localStorage.getItem(profileKey) ?? "null"));
    if (!canEquip(saved, saved.title)) saved.title = "";
    return saved;
  } catch { return freshProfile(); }
}

function unlock(profile: Profile, id: AchievementId, condition: boolean) {
  if (condition && !profile.earned[id]) profile.earned[id] = new Date().toISOString();
}

export function explore(profile: Profile, id: AthleteId) {
  if (profile.viewed.includes(id)) return profile;
  const next = { ...profile, earned: { ...profile.earned }, viewed: [...profile.viewed, id] };
  unlock(next, "curious", next.viewed.length >= 5);
  return next;
}

// Las instantáneas son acumulativas. Guardar máximos por asiento permite recuperar
// resultados perdidos y hace inocuos tanto los reenvíos como las reconexiones.
export function account(profile: Profile, room: Room): Profile {
  if (!room.game || !room.tournamentId) return profile;
  const self = room.self.playerId;
  const id = room.tournamentId + "/" + self;
  const prev = profile.recent.find(row => row.id === id) ?? { id, ...zeros, podium: false };
  const races = room.game.raceResults;
  const me = races.map(r => r.race.runners.find(a => a.playerId === self));
  const active = room.phase === "RACE_ACTIVE" ? room.game.race.runners.find(r => r.playerId === self) : undefined;
  const used = [...new Set([...profile.used, ...[...me, active].flatMap(r => r ? [r.athleteId] : [])])];
  const podium = room.phase === "TOURNAMENT_PODIUM";
  const won = room.phase === "TOURNAMENT_PODIUM" && room.game.podium[0] === self;
  const current = {
    ...zeros, id, podium: podium || prev.podium, races: races.length,
    wins: races.filter(r => r.standings[0] === self).length,
    crowns: prev.podium ? prev.crowns : Number(won), emotes: room.emotesSent ?? 0,
  };
  for (const race of Object.values(room.stats)) {
    const row = race[self];
    current.bombs += row?.bombs ?? 0;
    current.trips += row?.trips ?? 0;
    current.sixes += row?.sixes ?? 0;
  }
  const stats = { ...profile.stats };
  let changed = current.podium !== prev.podium || used.length !== profile.used.length;
  for (const key of Object.keys(zeros) as (keyof typeof zeros)[]) {
    current[key] = Math.max(prev[key], current[key]);
    stats[key] += current[key] - prev[key];
    if (current[key] !== prev[key]) changed = true;
  }
  if (!changed) return profile;
  const next = {
    ...profile, stats, used, earned: { ...profile.earned },
    recent: [current, ...profile.recent.filter(row => row.id !== id)].slice(0, 8),
  };
  for (const race of Object.values(room.stats)) {
    const row = race[self];
    unlock(next, "trips", (row?.trips ?? 0) >= 3);
    unlock(next, "sixes", (row?.sixes ?? 0) >= 3);
  }
  races.forEach(({ raceNumber, race, standings }, i) => {
    if (i < prev.races) return;
    const row = room.stats[raceNumber]?.[self];
    if (standings[0] !== self) return;
    unlock(next, "lowRoll", !row?.sixes);
    unlock(next, "turtle", me[i]?.athleteId === "ath_32");
    unlock(next, "ice", race.boardId === "board_ice");
    unlock(next, "mine", race.boardId === "board_mine");
    unlock(next, "turbo", race.boardId === "board_turbo");
    unlock(next, "chaos", !!race.winnerChaosEvent);
    unlock(next, "comeback", (row?.bombs ?? 0) > 0);
  });
  unlock(next, "debut", stats.races > 0);
  unlock(next, "veteran", stats.races >= 10);
  unlock(next, "wins", stats.wins >= 5);
  unlock(next, "collector", next.used.length >= 12);
  unlock(next, "hatTrick", current.wins >= 3);
  unlock(next, "party", current.emotes >= 10);
  if (podium && !prev.podium) {
    unlock(next, "crown", won);
    unlock(next, "survivor", won && current.bombs >= 2);
    unlock(next, "bots", won && room.players.filter(p => p.isBot).length === 5);
    unlock(next, "award", !!room.awards?.some(a => a.playerId === self));
  }
  return next;
}

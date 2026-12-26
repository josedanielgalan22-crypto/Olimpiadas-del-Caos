import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import {
  achievementTitles, athletes, initialTitles, playerTitleSchema, profileSchema,
  type AthleteId, type BoardId, type LobbyPlayer,
} from "@olimpiadas/shared";
import { filterMedals, MedalCollection } from "../src/components/Medallero.js";
import { Lobby } from "../src/screens/Lobby.js";
import { RaceIntro } from "../src/screens/RaceIntro.js";
import { TournamentPodium } from "../src/screens/Results.js";
import { account, canEquip, explore, freshProfile, loadProfile, medalIds, medals } from "../src/services/achievements.js";
import { equip, recordView, syncProgress, useProgress } from "../src/store/progress.js";
import { receive, useGame } from "../src/store/gameStore.js";
import type { RaceResult, RoomAt, Runner } from "../src/store/room.js";

const self: LobbyPlayer = {
  playerId: "a", name: "Ada", teamName: "Rayo", playerTitle: "Agitador Oficial", avatarId: "av_star",
  colorId: "col_red", isHost: true, connected: true, totalPoints: 11, lastInteractionAt: 0,
};
const bots = Array.from("bcdef", playerId => ({
  ...self, playerId, playerTitle: undefined, name: "Bot " + playerId, isBot: true, isHost: false,
}));
const players = [self, ...bots];
const base = {
  players, self, roomCode: "AZUL", deadline: null, lastTurnRoll: null, tournamentId: "match-1", emotesSent: 10,
  stats: {
    1: { a: { tilePoints: 1, eliminations: 0, bombs: 1, trips: 3 } },
    2: { a: { tilePoints: 0, eliminations: 0, bombs: 1, trips: 0, sixes: 3 } },
  },
};
function result(raceNumber: number, boardId: BoardId, athleteId: AthleteId): RaceResult {
  const runner: Runner = {
    playerId: "a", athleteId, position: 30, lastPositionSeq: 4, finished: true, finishRank: 1,
    isTripped: false, isEliminated: false, eliminatedOrder: null, attachedToPlayerId: null, bonusPoints: 0,
  };
  return {
    raceNumber, standings: ["a", "b"], points: { a: 3, b: 1 },
    race: { raceNumber, boardId, activePlayerId: "a", runners: [runner], isExtraTurn: false, winnerChaosEvent: "WIND" },
  };
}
const results = [result(1,"board_ice","ath_32"), result(2,"board_ice","ath_03"),
  result(3,"board_ice","ath_05"), result(4,"board_ice","ath_07")];
const podium: RoomAt<"TOURNAMENT_PODIUM"> = {
  ...base, phase: "TOURNAMENT_PODIUM", awards: [{ kind: "bombs", count: 2, playerId: "a" }],
  game: { players: [], orderHistory: [], podium: ["a", "b"], raceResults: results },
};
afterEach(() => {
  useProgress.setState({ profile: freshProfile(), notices: [] });
  useGame.setState(useGame.getInitialState(), true);
  vi.unstubAllGlobals();
});

it("los 20 logros tienen nombres y títulos únicos, alcanzables con los resultados y el Bestiario", () => {
  expect(new Set(Object.values(medals).map(([,name]) => name)).size).toBe(20);
  const titles = [...initialTitles, ...Object.values(achievementTitles)];
  expect(new Set(titles).size).toBe(22);
  for (const title of titles) expect(playerTitleSchema.parse(title)).toBe(title);
  let profile = freshProfile();
  for (const { id } of athletes.slice(0,5)) profile = explore(profile, id);
  profile = account(profile, podium);
  for (const [i, board] of (["board_mine", "board_turbo"] as const).entries()) {
    const raceResults = athletes.slice(10 + i * 4, 14 + i * 4).map((a, n) => result(n + 1, board, a.id));
    profile = account(profile, { ...podium, tournamentId: board, game: { ...podium.game, raceResults } });
  }
  expect(profile.used).toHaveLength(12);
  expect(profile.stats).toEqual({ races: 12, wins: 12, crowns: 3, bombs: 6, sixes: 9, trips: 9, emotes: 30 });
  expect(Object.keys(profile.earned).sort()).toEqual([...medalIds].sort());
  expect(profileSchema.parse(profile)).toEqual(profile);
});

it("un podio reenviado o recuperado del disco no duplica hitos, fechas, estadísticas ni avisos", () => {
  const saved = new Map<string,string>();
  vi.stubGlobal("localStorage", { setItem: saved.set.bind(saved), getItem: saved.get.bind(saved) });
  const first: RoomAt<"RACE_RESULTS"> = { ...base, phase: "RACE_RESULTS", emotesSent: 8,
    stats: { 1: base.stats[1] }, game: { ...podium.game, dice: null, raceResults: results.slice(0,1) } };
  syncProgress(first);
  expect(useProgress.getState().profile.stats).toMatchObject({ races: 1, wins: 1, bombs: 1, crowns: 0 });
  syncProgress(podium);
  const { profile, notices } = useProgress.getState();
  expect(new Set(notices).size).toBe(notices.length);
  expect(profile.stats).toEqual({ races: 4, wins: 4, crowns: 1, bombs: 2, sixes: 3, trips: 3, emotes: 10 });
  useProgress.setState({ profile: loadProfile(), notices: [] });
  syncProgress(structuredClone(podium));
  expect(useProgress.getState()).toEqual({ profile, notices: [] });
  syncProgress({ ...podium, emotesSent: 11 });
  expect(useProgress.getState().profile.stats.emotes).toBe(11);
  expect(useProgress.getState().profile.earned).toEqual(profile.earned);
});

it("registra al corredor y los hitos en vivo sin dar por ganada la carrera antes del resultado", () => {
  const live: RoomAt<"RACE_ACTIVE"> = {
    ...base, emotesSent: 0, stats: { 1: { a: { ...base.stats[1].a, sixes: 3 } } }, phase: "RACE_ACTIVE",
    game: { ...podium.game, raceResults: [], race: { ...results[0]!.race,
      mustStandUp: false, pendingPrompt: null, decidingPlayerId: null } },
  };
  const profile = account(freshProfile(), live);
  expect(profile.used).toEqual(["ath_32"]);
  expect(profile.stats.races).toBe(0);
  expect(Object.keys(profile.earned).sort()).toEqual(["sixes", "trips"]);
  expect(account(profile, structuredClone(live))).toBe(profile);
});

it("solo suma la respuesta del servidor al emote propio y conserva el máximo al sincronizar", () => {
  useGame.setState({ room: { ...podium, emotesSent: 9 } });
  receive({ type: "EMOTE", playerId: "b", emote: "👏" });
  expect(useProgress.getState().profile.stats.emotes).toBe(0);
  receive({ type: "EMOTE", playerId: "a", emote: "🔥" });
  syncProgress(podium);
  expect(useProgress.getState().profile.stats.emotes).toBe(10);
  expect(useProgress.getState().profile.earned.party).toBeTruthy();
});

it("no mezcla torneos, jugadores ni las condiciones de carreras independientes", () => {
  const loser = {
    ...podium, emotesSent: 5, awards: [], stats: { 1: { a: { ...base.stats[1].a, trips: 2, sixes: 2 } } },
    game: { ...podium.game, podium: ["b", "a"], raceResults: [{ ...results[0]!, standings: ["b","a"] }] },
  };
  const lost = account(account(freshProfile(), loser), { ...loser, tournamentId: "otra" });
  expect(Object.keys(lost.earned)).toEqual(["debut"]);
  expect(lost.stats).toMatchObject({ bombs: 2, trips: 4, sixes: 4, emotes: 10 });
  const race = { ...results[0]!.race, winnerChaosEvent: undefined, chaosEvent: "GOLD" as const };
  const single = account(freshProfile(), { ...loser, players: players.slice(0,2),
    game: { ...podium.game, raceResults: [{ ...results[0]!, race }] } });
  expect(Object.keys(single.earned).sort()).toEqual(["comeback","crown","debut","ice","turtle"]);
});

it("descarta JSON corrupto, versiones y tipos inválidos y títulos bloqueados sin romper el juego", () => {
  const empty = freshProfile();
  for (const raw of ["{", "null", ...[
    { ...empty, version: 2 }, { ...empty, stats: { ...empty.stats, races: -1 } },
    { ...empty, viewed: ["ath_55"] }, { ...empty, earned: { crown: "ayer" } },
    { ...empty, title: achievementTitles.crown }, { ...empty, earned: { falseId: new Date().toISOString() } },
  ].map(item => JSON.stringify(item))]) {
    vi.stubGlobal("localStorage", { getItem: () => raw });
    expect(loadProfile()).toEqual(empty);
  }
  vi.stubGlobal("localStorage", undefined);
  expect(loadProfile()).toEqual(empty);
  expect(() => equip(initialTitles[0])).not.toThrow();
});

it("el Medallero filtra, actualiza el progreso y solo equipa títulos disponibles", () => {
  expect(canEquip(freshProfile(), achievementTitles.curious)).toBe(false);
  equip(achievementTitles.curious);
  expect(useProgress.getState().profile.title).toBe("");
  for (const a of athletes.slice(0,4)) recordView(a.id);
  recordView("ath_01");
  expect(useProgress.getState().notices).toEqual([]);
  recordView("ath_05");
  const { profile } = useProgress.getState();
  expect(filterMedals(profile, "Todos")).toHaveLength(20);
  expect(filterMedals(profile, "Desbloqueados")).toEqual(["curious"]);
  expect(filterMedals(profile, "Pendientes")).toHaveLength(19);
  const render = () => renderToStaticMarkup(<MedalCollection profile={useProgress.getState().profile}
    choose={equip} close={() => {}}/>);
  expect(render()).toContain("1 / 20 logros");
  expect(render().match(/Equipar título/g)).toHaveLength(1);
  equip(achievementTitles.curious);
  expect(render()).toContain("✓ Equipado");
  equip("");
  expect(useProgress.getState().profile.title).toBe("");
});

it("la insignia de la sala acompaña al equipo en Lobby, presentación y podio", () => {
  const intro: RoomAt<"RACE_INTRO"> = {
    ...base, phase: "RACE_INTRO", game: { ...podium.game, raceNumber: 1, turnOrder: ["a","b"],
      assignments: { a: "ath_01", b: "ath_02" } },
  };
  for (const view of [<Lobby room={{ ...base, phase: "LOBBY", game: null }}/>, <RaceIntro room={intro}/>,
    <TournamentPodium room={{ ...podium, awards: [] }}/>]) {
    const html = renderToStaticMarkup(view);
    expect(html).toContain("Ada de Rayo");
    expect(html).toContain("✦ Agitador Oficial");
    expect(html).not.toContain("✦ undefined");
  }
});

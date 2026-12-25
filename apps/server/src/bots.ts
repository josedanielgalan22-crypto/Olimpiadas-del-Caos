import { choose, isActive, pendingAction, raceStandings, type RaceState, type RngProvider,
  type TournamentAction, type TournamentState } from "@olimpiadas/engine";
import { athletes, boardFor, raceBoard, uiTheme, type AthleteId, type BotPersonality, type LobbyPlayer } from "@olimpiadas/shared";

const names = [
  ["Paco Pólvora", "Las Mechas"], ["Doña Zancada", "Los Atajos"], ["Tito Turbo", "Rayo Lunar"],
  ["Lola Lío", "Patos Bravos"], ["Don Rebote", "Saltamontes FC"],
] as const;

export function makeBot(players: LobbyPlayer[], playerId: string, personality: BotPersonality, now: number): LobbyPlayer {
  const [name, teamName] = names.find(([name]) => !players.some(p => p.isBot && p.name === name))!;
  const cosmetic = (items: { id: string; unlocked: boolean }[], field: "avatarId" | "colorId") => {
    const pool = items.filter(item => item.unlocked);
    return (pool.find(item => !players.some(p => p[field] === item.id)) ?? pool[players.length % pool.length]!).id;
  };
  return {
    playerId, name, teamName, personality, isBot: true, isHost: false, connected: true,
    lastInteractionAt: now, totalPoints: 0, avatarId: cosmetic(uiTheme.lobbyCosmetics.avatars, "avatarId"),
    colorId: cosmetic(uiTheme.lobbyCosmetics.colors, "colorId"),
  };
}

const priorities: Record<BotPersonality, string[]> = {
  KAMIKAZE: ["GAMBLE", "SABOTAGE", "SPEED", "REACTION", "SCORER", "TACTICAL"],
  SABOTEADOR: ["SABOTAGE", "REACTION", "TACTICAL", "SCORER", "GAMBLE", "SPEED"],
  ESTRATEGA: ["TACTICAL", "SPEED", "SCORER", "REACTION", "SABOTAGE", "GAMBLE"],
};

function pick(ids: AthleteId[], personality: BotPersonality, rng: RngProvider, state?: TournamentState) {
  const board = state && raceBoard(state.raceResults.length + 1, state.settings?.circuit);
  const candidates = athletes.filter(a => ids.includes(a.id)).map(a => {
    let score = 6 - priorities[personality].indexOf(a.archetype);
    if (personality === "KAMIKAZE" && ["ath_31", "ath_03"].includes(a.id)) score += 4;
    if (personality === "SABOTEADOR" && ["ath_20", "ath_22"].includes(a.id)) score += 2;
    if (personality === "ESTRATEGA" && a.id === "ath_24" && board) {
      score += board.specialTiles.length ? 6 : -6;
    }
    return { id: a.id, score };
  });
  const best = Math.max(...candidates.map(c => c.score));
  return choose(candidates.filter(c => c.score === best), rng).id;
}

export function botDecision(race: RaceState, personality: BotPersonality, rng: RngProvider) {
  const prompt = race.pendingPrompt!;
  const owner = race.runners.find(r => r.playerId === prompt.targetPlayerId)!;
  const rivals = race.runners.filter(r => r !== owner && isActive(r));
  const order = raceStandings(rivals);
  const leader = rivals.find(r => r.playerId === order[0]);
  const options = prompt.options.map(o => o.id);
  const strategic = personality === "ESTRATEGA";
  const destination = (distance: number) =>
    boardFor(race.boardId).specialTiles.find(t => t.index === owner.position + distance)?.type;
  const safe = (distance: number) => !["TRIP", "BACK", "RESET_START"].includes(destination(distance) ?? "");
  switch (prompt.type) {
    case "PICK_RIVAL": {
      const targets = order.filter(id => options.includes(id));
      if (options.includes("SKIP_POWER") && strategic && (!leader || leader.position - owner.position < 5)) {
        return "SKIP_POWER";
      }
      return personality === "KAMIKAZE" && targets.length ? choose(targets, rng) : targets[0] ?? options[0]!;
    }
    case "PICK_NUMBER": return choose(options, rng);
    case "CONFIRM": {
      if (!strategic) return true;
      const gap = (leader?.position ?? 0) - owner.position;
      switch (owner.athleteId) {
        case "ath_03": {
          const distance = (race.turn?.baseRoll ?? 0) * 2;
          return owner.position + distance >= 30 || (distance >= 10 && safe(distance));
        }
        case "ath_09": return gap >= 4 || owner.position >= 24;
        case "ath_19": return prompt.hook === "ON_SHARE_TILE" || owner.position >= 24 || gap > 3;
        case "ath_22": return gap >= 5 || (gap > 0 && (leader?.position ?? 0) >= 26);
        default: return false;
      }
    }
    case "CHOOSE_OPTION": {
      const copy = race.lastGlobalFinalMove ?? 0;
      // Evita repetir una ruta fija a la misma bomba (5 → 10 → 15 → 0 en Campo Minado).
      if (options.includes("COPY")) return copy > 0 && destination(copy) !== "RESET_START" &&
        (!strategic || (copy >= 5 && safe(copy))) ? "COPY" : "ROLL";
      if (options.includes("FIXED_5")) return destination(5) !== "RESET_START" &&
        (!strategic || safe(5)) ? "FIXED_5" : "ROLL";
      if (options.includes("COIN")) return !strategic || (safe(7) && owner.position < 27) ? "COIN" : "DICE";
      return choose(options, rng);
    }
  }
}

// Solo se evalúa la decisión pendiente. No miramos tiradas futuras ni alineaciones privadas.
export function botAction(state: TournamentState, bot: LobbyPlayer, rng: RngProvider): TournamentAction | undefined {
  const { playerId, personality } = bot;
  if (!bot.isBot || !personality || !pendingAction(state)?.playerIds.includes(playerId)) return;
  if ("dice" in state && state.dice) return { type: "ROLL_ORDER_DICE", playerId };
  if ("draft" in state) return { type: "CONFIRM_DRAFT_PICK", playerId,
    athleteId: pick(state.draft.remainingPool, personality, rng) };
  if (state.phase === "RACE_LINEUP_SELECT") {
    const player = state.players.find(p => p.playerId === playerId)!;
    return { type: "SELECT_RACE_ATHLETE", playerId,
      athleteId: pick(player.team.filter(id => !player.usedAthleteIds.includes(id)), personality, rng, state) };
  }
  if (state.phase === "RACE_ACTIVE") {
    const { pendingPrompt, turn } = state.race;
    if (pendingPrompt) return { type: "SUBMIT_POWER_DECISION", playerId, promptId: pendingPrompt.promptId,
      decision: botDecision(state.race, personality, rng) };
    return { type: turn?.stage === "STAND_UP" ? "STAND_UP" : "ROLL_TURN_DICE", playerId };
  }
}

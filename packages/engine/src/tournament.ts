import {
  raceBoard, raceIntroMs, tournamentConfig, uiTheme, type MatchSettings, type ActivePowerPrompt, type AnimationStep, type AthleteId, type GamePhase, type ServerEvent,
} from "@olimpiadas/shared";
import { createRace, raceIsOver, raceStandings, type RaceState } from "./board.js";
import { pendingRollers, removeFromOrder, rollOrder, startDiceOrder, type DiceOrderState, type RollRound } from "./diceOrder.js";
import { activePicker, createDraft, pickAthlete, removeFromDraft, type DraftState } from "./draft.js";
import { choose, type RngProvider } from "./rng.js";
import {
  resolveTurn, resumePower, standUp, startRace, withdrawRunner, type PowerDecision, type TurnResult, type TurnStep,
} from "./turnPipeline.js";

export interface TournamentPlayer {
  playerId: string;
  team: AthleteId[];
  usedAthleteIds: AthleteId[];
  totalPoints: number;
  firstPlaces: number;
  secondPlaces: number;
}

export interface RaceResult {
  raceNumber: number;
  race: RaceState;
  standings: string[];
  // Incluye los bonus ya abonados durante la carrera.
  points: Record<string, number>;
}

type OrderPhase = Extract<GamePhase, `${string}_ORDER_ROLL`>;
type RevealPhase = Extract<GamePhase, `${string}_REVEAL`>;
type PickingPhase = Extract<GamePhase, `${string}_PICKING`>;

interface TournamentData {
  settings?: MatchSettings;
  hostId: string;
  players: TournamentPlayer[];
  orderHistory: { phase: OrderPhase; order: string[]; rollRounds: RollRound[] }[];
  raceResults: RaceResult[];
  stepSequence: number;
  firstDraftPool?: AthleteId[];
}

type Stage =
  | { phase: "LOBBY" }
  | { phase: OrderPhase; dice: DiceOrderState }
  | { phase: RevealPhase; draft: DraftState; cardIndex: number }
  | { phase: PickingPhase; draft: DraftState }
  | { phase: "RACE_LINEUP_SELECT"; turnOrder: string[]; selections: Record<string, AthleteId> }
  | { phase: "RACE_INTRO"; raceNumber: number; turnOrder: string[]; assignments: Record<string, AthleteId>; endsAt: number }
  | { phase: "RACE_ACTIVE"; race: RaceState }
  | { phase: "RACE_RESULTS"; dice: DiceOrderState | null }
  | { phase: "TOURNAMENT_PODIUM"; podium: string[]; rollRounds: RollRound[] };

export type TournamentState = TournamentData & Stage;

export type TournamentAction =
  | { type: "REMOVE_PLAYER"; playerId: string; hostId: string }
  | PowerDecision
  | { type: "START_MATCH" | "ROLL_ORDER_DICE" | "SKIP_DRAFT_REVEAL" | "ROLL_TURN_DICE" | "STAND_UP"; playerId: string }
  | { type: "CONFIRM_DRAFT_PICK" | "SELECT_RACE_ATHLETE"; playerId: string; athleteId: AthleteId }
  | { type: "ORDER_ROLL_TIMEOUT" | "NEXT_REVEAL_CARD" | "DRAFT_PICK_TIMEOUT" | "LINEUP_TIMEOUT"
      | "END_RACE_INTRO" | "TURN_ROLL_TIMEOUT" | "STAND_UP_TIMEOUT" | "ADVANCE_RESULTS" };

export type EngineEvent = ServerEvent
  | { type: "AUTO_PICK_TIMEOUT"; playerId: string; athleteId: AthleteId }
  | { type: "TURN_SKIPPED"; playerId: string }
  | { type: "TURN_ROLLED"; playerId: string; baseRoll: number; autoRolled: boolean };

export interface Transition {
  state: TournamentState;
  serverEvents: EngineEvent[];
  animationSteps: AnimationStep[];
  pendingPrompt: ActivePowerPrompt | null;
}

export function createTournament(playerIds: readonly string[], hostId = playerIds[0], settings?: MatchSettings): TournamentState {
  const { minPlayers, maxPlayers } = tournamentConfig;
  if (playerIds.length < minPlayers || playerIds.length > maxPlayers || playerIds.some(id => !id.trim())
      || new Set(playerIds).size !== playerIds.length || !hostId || !playerIds.includes(hostId)) {
    throw new Error("Se necesitan de 2 a 6 jugadores distintos y un anfitrión de la partida");
  }
  return {
    phase: "LOBBY", hostId, orderHistory: [], raceResults: [], stepSequence: 0, settings,
    players: playerIds.map(playerId => ({
      playerId, team: [], usedAthleteIds: [], totalPoints: 0, firstPlaces: 0, secondPlaces: 0,
    })),
  };
}

// Las selecciones privadas y los dados de una ronda incompleta nunca salen en la vista pública.
export function playerView(state: TournamentState, playerId: string) {
  if (state.phase === "RACE_ACTIVE") {
    const { turn, pendingPrompt, runners, history, ...race } = state.race;
    return { ...state, race: {
      ...race, runners: runners.map(({ powerMemory, ...runner }) => runner),
      pendingPrompt: pendingPrompt?.targetPlayerId === playerId ? pendingPrompt : null,
      decidingPlayerId: pendingPrompt?.targetPlayerId ?? null,
      mustStandUp: turn?.stage === "STAND_UP",
    } };
  }
  if (state.phase === "RACE_LINEUP_SELECT") {
    const { selections, ...visible } = state;
    const selection = Object.hasOwn(selections, playerId) ? selections[playerId] : undefined;
    return { ...visible, selection, confirmedIds: Object.keys(selections) };
  }
  if ("dice" in state && state.dice) {
    const { pendingRolls, ...dice } = state.dice;
    return { ...state, dice, rolledIds: Object.keys(pendingRolls) };
  }
  return state;
}

// El servidor decide cuándo vence el plazo y envía la acción correspondiente.
export function pendingAction(state: TournamentState) {
  const timeouts = uiTheme.sessionTimeoutsSeconds;
  if ("dice" in state && state.dice) {
    const playerIds = pendingRollers(state.dice);
    return playerIds.length
      ? { type: "ORDER_ROLL_TIMEOUT", playerIds, timeoutSeconds: timeouts.diceRoll } as const
      : null;
  }
  if (state.phase === "DRAFT_1_PICKING" || state.phase === "DRAFT_2_PICKING") {
    return {
      type: "DRAFT_PICK_TIMEOUT", playerIds: [activePicker(state.draft)!],
      timeoutSeconds: tournamentConfig.draftUI.pickTimeoutSeconds,
    } as const;
  }
  if (state.phase === "RACE_LINEUP_SELECT") {
    const playerIds = state.turnOrder.filter(id => !Object.hasOwn(state.selections, id));
    return { type: "LINEUP_TIMEOUT", playerIds, timeoutSeconds: timeouts.lineupSelect } as const;
  }
  if (state.phase === "RACE_ACTIVE") {
    const prompt = state.race.pendingPrompt;
    if (prompt) return {
      type: "POWER_DECISION_TIMEOUT", promptId: prompt.promptId,
      playerIds: [prompt.targetPlayerId], timeoutSeconds: timeouts.powerDecision,
    } as const;
    return {
      type: state.race.turn?.stage === "STAND_UP" ? "STAND_UP_TIMEOUT" : "TURN_ROLL_TIMEOUT",
      playerIds: [state.race.activePlayerId], timeoutSeconds: timeouts.diceRoll,
    } as const;
  }
  return null;
}

export function podiumGroups(players: readonly TournamentPlayer[]): string[][] {
  const compare = (a: TournamentPlayer, b: TournamentPlayer) =>
    b.totalPoints - a.totalPoints || b.firstPlaces - a.firstPlaces || b.secondPlaces - a.secondPlaces;
  const sorted = [...players].sort(compare);
  const groups: string[][] = [];
  sorted.forEach((player, index) => {
    if (!index || compare(player, sorted[index - 1]!) !== 0) groups.push([]);
    groups.at(-1)!.push(player.playerId);
  });
  return groups;
}

function revealCard(draft: DraftState, cardIndex: number): ServerEvent {
  return {
    type: "REVEAL_CARD_SHOW", draftNumber: draft.draftNumber, cardIndex,
    totalCards: draft.pool.length, athleteId: draft.pool[cardIndex]!,
  };
}

function remainingAthletes(player: TournamentPlayer) {
  return player.team.filter(id => !player.usedAthleteIds.includes(id));
}

function finishRace(data: TournamentData, race: RaceState, steps: TurnStep[]): Stage {
  const config = tournamentConfig.races[data.raceResults.length]!;
  const standings = raceStandings(race.runners);
  const points: Record<string, number> = Object.fromEntries(race.runners.map(r => [r.playerId, r.bonusPoints]));
  const awards = [config.points.first, config.points.second];
  for (const [index, deltaPoints] of awards.entries()) {
    const actorPlayerId = standings[index]!;
    points[actorPlayerId] = points[actorPlayerId]! + deltaPoints;
    const text = `${index + 1}.º puesto (+${deltaPoints})`;
    steps.push({ kind: "POINTS_AWARDED", actorPlayerId, deltaPoints, toastText: text, feedText: text });
  }
  data.players = data.players.map(p => {
    const index = standings.indexOf(p.playerId);
    return {
      ...p, totalPoints: p.totalPoints + (awards[index] ?? 0),
      firstPlaces: p.firstPlaces + Number(index === 0),
      secondPlaces: p.secondPlaces + Number(index === 1),
    };
  });
  data.raceResults = [...data.raceResults, { raceNumber: config.raceNumber, race, standings, points }];
  const final = data.raceResults.length === tournamentConfig.races.length;
  return { phase: "RACE_RESULTS", dice: final ? startDiceOrder(podiumGroups(data.players)) : null };
}

export function transition(state: TournamentState, action: TournamentAction, rng: RngProvider, nowMs = 0): Transition {
  const { hostId, players, orderHistory, raceResults, stepSequence } = state;
  const data: TournamentData = { hostId, players, orderHistory, raceResults, stepSequence,
    firstDraftPool: state.firstDraftPool, settings: state.settings };
  const serverEvents: EngineEvent[] = [];
  const steps: TurnStep[] = [];
  const playerIds = players.map(p => p.playerId);
  function done(next: Stage): Transition {
    const animationSteps = steps.map(step => ({ ...step, stepId: String(++data.stepSequence) }));
    const pendingPrompt = next.phase === "RACE_ACTIVE" ? next.race.pendingPrompt : null;
    if (animationSteps.length) serverEvents.push({ type: "ANIMATION_BATCH", steps: animationSteps });
    if (pendingPrompt) serverEvents.push({ type: "POWER_DECISION_PROMPT", prompt: pendingPrompt });
    return { state: { ...data, ...next }, serverEvents, animationSteps, pendingPrompt };
  }

  function applyTurn(before: RaceState, result: TurnResult): Transition {
    const { race, baseRoll, skipped } = result;
    if (baseRoll !== null) {
      serverEvents.push({
        type: "TURN_ROLLED", playerId: before.activePlayerId, baseRoll, autoRolled: action.type === "TURN_ROLL_TIMEOUT",
      });
    }
    for (const playerId of skipped) serverEvents.push({ type: "TURN_SKIPPED", playerId });
    steps.push(...result.steps);
    // Los poderes también pueden puntuar fuera de turno o en mitad de una decisión.
    data.players = data.players.map(p => {
      const current = race.runners.find(r => r.playerId === p.playerId)!;
      const delta = current.bonusPoints - before.runners.find(r => r.playerId === p.playerId)!.bonusPoints;
      return delta ? { ...p, totalPoints: p.totalPoints + delta } : p;
    });
    if (raceIsOver(race)) return done(finishRace(data, race, steps));
    return done({ phase: "RACE_ACTIVE", race });
  }

  function applyOrder(phase: OrderPhase | "RACE_RESULTS", previous: DiceOrderState, dice: DiceOrderState) {
    const resolved = !pendingRollers(dice).length;
    const order = dice.groups.flat();
    if (dice.rollRounds.length !== previous.rollRounds.length) {
      const { rolls, tiedGroups } = dice.rollRounds.at(-1)!;
      serverEvents.push({ type: "ORDER_ROLL_RESULT", rolls, tiedGroups, ...(resolved && { resolvedOrder: order }) });
    }
    if (!resolved || phase === "RACE_RESULTS") return done({ phase, dice });
    data.orderHistory = [...orderHistory, { phase, order, rollRounds: dice.rollRounds }];
    if (phase === "RACE_1_ORDER_ROLL") {
      return done({ phase: "RACE_LINEUP_SELECT", turnOrder: order, selections: {} });
    }
    const number = phase === "DRAFT_1_ORDER_ROLL" ? 1 : 2;
    const draft = createDraft(number, order, data.firstDraftPool ?? [], rng);
    if (number === 1) data.firstDraftPool = draft.pool;
    serverEvents.push(revealCard(draft, 0));
    return done({ phase: `DRAFT_${number}_REVEAL`, draft, cardIndex: 0 });
  }

  switch (action.type) {
    case "REMOVE_PLAYER": {
      const leaving = players.find(p => p.playerId === action.playerId);
      data.players = players.filter(p => p !== leaving);
      if (!leaving || data.players.length < tournamentConfig.minPlayers ||
          !data.players.some(p => p.playerId === action.hostId)) throw new Error("Baja inválida");
      data.hostId = action.hostId;
      const keep = (id: string) => id !== action.playerId;
      if ("dice" in state && state.dice) {
        return applyOrder(state.phase, state.dice, removeFromOrder(state.dice, action.playerId));
      }
      if ("draft" in state) {
        const draft = removeFromDraft(state.draft, action.playerId, leaving.team);
        if (!draft.remainingPool.length) {
          const phase = draft.draftNumber === 1 ? "DRAFT_2_ORDER_ROLL" : "RACE_1_ORDER_ROLL";
          return done({ phase, dice: startDiceOrder([playerIds.filter(keep)]) });
        }
        if ("cardIndex" in state && state.cardIndex < draft.pool.length) {
          return done({ phase: state.phase, draft, cardIndex: state.cardIndex });
        }
        return done({ phase: `DRAFT_${draft.draftNumber}_PICKING`, draft });
      }
      if (state.phase === "RACE_LINEUP_SELECT") {
        const selections = { ...state.selections };
        delete selections[action.playerId];
        const next = done({ phase: state.phase, selections, turnOrder: state.turnOrder.filter(keep) });
        return Object.keys(selections).length === data.players.length
          ? transition(next.state, { type: "LINEUP_TIMEOUT" }, rng, nowMs) : next;
      }
      if (state.phase === "RACE_INTRO") {
        const assignments = { ...state.assignments };
        delete assignments[action.playerId];
        return done({ phase: state.phase, turnOrder: state.turnOrder.filter(keep), assignments,
          raceNumber: state.raceNumber, endsAt: state.endsAt });
      }
      if (state.phase === "RACE_ACTIVE") {
        return applyTurn(state.race, withdrawRunner(state.race, action.playerId, rng, nowMs));
      }
      if (state.phase === "RACE_RESULTS") return done({ phase: state.phase, dice: null });
      if (state.phase === "TOURNAMENT_PODIUM") {
        return done({ phase: state.phase, podium: state.podium.filter(keep), rollRounds: state.rollRounds });
      }
      return done({ phase: "LOBBY" });
    }
    case "START_MATCH":
      if (state.phase !== "LOBBY") break;
      if (action.playerId !== hostId) throw new Error("Solo el anfitrión puede iniciar la partida");
      return done({ phase: "DRAFT_1_ORDER_ROLL", dice: startDiceOrder([playerIds]) });

    case "ROLL_ORDER_DICE":
    case "ORDER_ROLL_TIMEOUT": {
      if (!("dice" in state) || !state.dice) break;
      const dice = rollOrder(state.dice, action.type === "ROLL_ORDER_DICE" ? action.playerId : null, rng);
      return applyOrder(state.phase, state.dice, dice);
    }

    case "NEXT_REVEAL_CARD":
    case "SKIP_DRAFT_REVEAL": {
      if (state.phase !== "DRAFT_1_REVEAL" && state.phase !== "DRAFT_2_REVEAL") break;
      const { draft } = state;
      const cardIndex = state.cardIndex + 1;
      if (action.type === "SKIP_DRAFT_REVEAL" && action.playerId !== hostId) {
        throw new Error("Solo el anfitrión puede avanzar la presentación");
      }
      if (cardIndex < draft.pool.length) {
        serverEvents.push(revealCard(draft, cardIndex));
        return done({ phase: state.phase, draft, cardIndex });
      }
      if (action.type === "SKIP_DRAFT_REVEAL") {
        serverEvents.push({ type: "REVEAL_SKIPPED", draftNumber: draft.draftNumber });
      }
      return done({ phase: `DRAFT_${draft.draftNumber}_PICKING`, draft });
    }

    case "CONFIRM_DRAFT_PICK":
    case "DRAFT_PICK_TIMEOUT": {
      if (state.phase !== "DRAFT_1_PICKING" && state.phase !== "DRAFT_2_PICKING") break;
      const pick = action.type === "CONFIRM_DRAFT_PICK"
        ? pickAthlete(state.draft, action.playerId, action.athleteId, rng)
        : pickAthlete(state.draft, activePicker(state.draft)!, null, rng);
      const { draft, playerId, athleteId, autoPicked } = pick;
      data.players = players.map(p => p.playerId === playerId ? { ...p, team: [...p.team, athleteId] } : p);
      if (autoPicked) serverEvents.push({ type: "AUTO_PICK_TIMEOUT", playerId, athleteId });
      serverEvents.push({ type: "DRAFT_PICK_CONFIRMED", playerId, athleteId, autoPicked });
      if (draft.remainingPool.length) return done({ phase: state.phase, draft });
      const phase = draft.draftNumber === 1 ? "DRAFT_2_ORDER_ROLL" : "RACE_1_ORDER_ROLL";
      return done({ phase, dice: startDiceOrder([playerIds]) });
    }

    case "SELECT_RACE_ATHLETE":
    case "LINEUP_TIMEOUT": {
      if (state.phase !== "RACE_LINEUP_SELECT") break;
      let selections = state.selections;
      if (action.type === "SELECT_RACE_ATHLETE") {
        const player = players.find(p => p.playerId === action.playerId);
        if (!player || Object.hasOwn(selections, action.playerId) ||
            !remainingAthletes(player).includes(action.athleteId)) {
          throw new Error("Selección ya confirmada o atleta no disponible para esta carrera");
        }
        selections = { ...selections, [action.playerId]: action.athleteId };
      } else {
        for (const player of players) {
          if (!Object.hasOwn(selections, player.playerId)) {
            selections = { ...selections, [player.playerId]: choose(remainingAthletes(player), rng) };
          }
        }
      }
      if (Object.keys(selections).length < players.length) {
        return done({ phase: state.phase, turnOrder: state.turnOrder, selections });
      }
      const { raceNumber } = tournamentConfig.races[raceResults.length]!;
      data.players = players.map(p => ({ ...p, usedAthleteIds: [...p.usedAthleteIds, selections[p.playerId]!] }));
      serverEvents.push({ type: "RACE_LINEUP_REVEALED", raceNumber, assignments: selections });
      return done({ phase: "RACE_INTRO", raceNumber, turnOrder: state.turnOrder,
        assignments: selections, endsAt: nowMs + raceIntroMs });
    }

    case "END_RACE_INTRO": {
      if (state.phase !== "RACE_INTRO" || nowMs < state.endsAt) break;
      const { boardId } = raceBoard(state.raceNumber, state.settings?.circuit);
      const race = createRace(boardId, state.turnOrder, state.assignments, state.raceNumber, state.settings?.chaosEnabled);
      return applyTurn(race, startRace(race, rng, nowMs));
    }

    case "SUBMIT_POWER_DECISION":
    case "POWER_DECISION_TIMEOUT":
      if (state.phase !== "RACE_ACTIVE") break;
      return applyTurn(state.race, resumePower(state.race, action, rng, nowMs));

    case "STAND_UP":
    case "STAND_UP_TIMEOUT":
    case "ROLL_TURN_DICE":
    case "TURN_ROLL_TIMEOUT": {
      if (state.phase !== "RACE_ACTIVE") break;
      const playerId = state.race.activePlayerId;
      if ("playerId" in action && action.playerId !== playerId) {
        throw new Error("No es el turno de este jugador");
      }
      if (action.type === "STAND_UP" || action.type === "STAND_UP_TIMEOUT") {
        return applyTurn(state.race, standUp(state.race, rng, nowMs, action.type));
      }
      return applyTurn(state.race, resolveTurn(state.race, rng, nowMs));
    }

    case "ADVANCE_RESULTS": {
      if (state.phase !== "RACE_RESULTS") break;
      if (state.dice) {
        if (pendingRollers(state.dice).length) throw new Error("Queda un desempate del podio pendiente");
        return done({ phase: "TOURNAMENT_PODIUM", podium: state.dice.groups.flat(), rollRounds: state.dice.rollRounds });
      }
      const turnOrder = raceResults.at(-1)!.standings.filter(id => playerIds.includes(id)).reverse();
      return done({ phase: "RACE_LINEUP_SELECT", turnOrder, selections: {} });
    }
  }
  throw new Error(`Acción ${action.type} no válida durante ${state.phase}`);
}

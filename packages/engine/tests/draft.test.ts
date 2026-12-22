import { expect, test } from "vitest";
import type { AthleteId } from "@olimpiadas/shared";
import {
  activePicker, createDraft, createTournament, pendingAction, pickAthlete, playerView, podiumGroups,
  transition, type TournamentPlayer, type TournamentState,
} from "../src/index.js";
import { atPhase, minimum, poolDraws, sequence, twoPlayerLineup } from "./helpers.js";

test.each([[], ["a"], ["a", "a"], ["a", "b", "c", "d", "e", "f", "g"]].map(ids => ({ ids })))(
  "rechaza una lista inválida de participantes $ids", ({ ids }) => {
    expect(() => createTournament(ids)).toThrow();
  },
);

test.each([2, 3, 4, 5, 6])("doble draft con %i jugadores, N×2 por pool y cuatro elecciones por persona", n => {
  const players = Array.from({ length: n }, (_, i) => String(i));
  const first = createDraft(1, players, [], minimum);
  const reverse = [...players].reverse();
  const second = createDraft(2, reverse, first.pool, minimum);
  expect(first.pickOrder).toEqual([...players, ...reverse]);
  expect(second.pickOrder).toEqual([...reverse, ...players]);
  expect(new Set([...first.pool, ...second.pool]).size).toBe(4 * n);
  for (const draft of [first, second]) {
    expect(draft.pool).toHaveLength(n * 2);
    let current = draft;
    for (const playerId of draft.pickOrder) {
      expect(activePicker(current)).toBe(playerId);
      current = pickAthlete(current, playerId, current.remainingPool[0]!, sequence()).draft;
    }
    expect(activePicker(current)).toBeUndefined();
    expect(current.remainingPool).toEqual([]);
    expect(draft.remainingPool).toHaveLength(n * 2);
  }
});

test("solo el anfitrión inicia y avanza la presentación de una en una", () => {
  const lobby = createTournament(["a", "b"], "b");
  expect(() => transition(lobby, { type: "START_MATCH", playerId: "a" }, sequence())).toThrow(/anfitrión/);
  const start = transition(lobby, { type: "START_MATCH", playerId: "b" }, sequence()).state;
  const reveal = transition(start, { type: "ORDER_ROLL_TIMEOUT" }, sequence(6, 1, 0, 0, 0, 0));
  const state = atPhase(reveal.state, "DRAFT_1_REVEAL");
  expect(reveal.serverEvents).toMatchObject([
    { type: "ORDER_ROLL_RESULT", resolvedOrder: ["a", "b"] },
    { type: "REVEAL_CARD_SHOW", cardIndex: 0, athleteId: state.draft.pool[0] },
  ]);
  expect(() => transition(state, { type: "SKIP_DRAFT_REVEAL", playerId: "a" }, sequence())).toThrow(/anfitrión/);
  const skip = transition(state, { type: "SKIP_DRAFT_REVEAL", playerId: "b" }, sequence());
  expect(skip.serverEvents).toMatchObject([{ type: "REVEAL_CARD_SHOW", cardIndex: 1 }]);
  let current: TournamentState = state;
  for (let cardIndex = 1; cardIndex < 4; cardIndex++) {
    const next = transition(current, { type: "NEXT_REVEAL_CARD" }, sequence());
    expect(next.serverEvents).toEqual([{
      type: "REVEAL_CARD_SHOW", draftNumber: 1, cardIndex, totalCards: 4, athleteId: state.draft.pool[cardIndex],
    }]);
    current = next.state;
  }
  const end = transition(current, { type: "SKIP_DRAFT_REVEAL", playerId: "b" }, sequence());
  expect(end.serverEvents).toEqual([{ type: "REVEAL_SKIPPED", draftNumber: 1 }]);
  expect(transition(current, { type: "NEXT_REVEAL_CARD" }, sequence()).state).toEqual(end.state);
});

test("el draft respeta el turno, el bloqueo de carta y el auto-pick a los 25 segundos", () => {
  const start = transition(createTournament(["a", "b"]), { type: "START_MATCH", playerId: "a" }, sequence());
  const reveal = transition(start.state, { type: "ORDER_ROLL_TIMEOUT" }, sequence(1, 4, 3, 2, 1, 0));
  let current = reveal.state;
  for (let i = 0; i < 4; i++) current = transition(current, { type: "SKIP_DRAFT_REVEAL", playerId: "a" }, sequence()).state;
  const state = atPhase(current, "DRAFT_1_PICKING");
  expect(pendingAction(state)).toEqual({ type: "DRAFT_PICK_TIMEOUT", playerIds: ["b"], timeoutSeconds: 25 });
  const athleteId = state.draft.pool[2]!;
  const wrong = { type: "CONFIRM_DRAFT_PICK", playerId: "a", athleteId } as const;
  expect(() => transition(state, wrong, sequence())).toThrow(/turno/);
  const picked = transition(state, { type: "DRAFT_PICK_TIMEOUT" }, sequence(2));
  expect(picked.serverEvents).toEqual([
    { type: "AUTO_PICK_TIMEOUT", playerId: "b", athleteId },
    { type: "DRAFT_PICK_CONFIRMED", playerId: "b", athleteId, autoPicked: true },
  ]);
  expect(() => transition(picked.state, wrong, sequence())).toThrow(/no disponible/);
  const manual = transition(picked.state, { ...wrong, athleteId: state.draft.pool[0]! }, sequence());
  expect(manual.serverEvents[0]).toMatchObject({ type: "DRAFT_PICK_CONFIRMED", autoPicked: false });
  expect(pendingAction(manual.state)?.playerIds).toEqual(["a"]);
  expect(state.players[1]?.team).toEqual([]);
});

test("blind pick privado hasta la revelación, el timeout de 20 s conserva las elecciones hechas", () => {
  const state = twoPlayerLineup();
  const athleteId = state.players[0]!.team[2]!;
  const action = { type: "SELECT_RACE_ATHLETE", playerId: "a", athleteId } as const;
  expect(() => transition(state, { ...action, playerId: "b" }, sequence())).toThrow(/no disponible/);
  const first = transition(state, action, sequence());
  expect(first.serverEvents).toEqual([]);
  expect(playerView(first.state, "a")).toHaveProperty("selection", athleteId);
  expect(playerView(first.state, "b")).not.toHaveProperty("selections");
  expect(playerView(first.state, "b")).toHaveProperty("selection", undefined);
  expect(first.state.players[0]?.usedAthleteIds).toEqual([]);
  expect(() => transition(first.state, action, sequence())).toThrow(/confirmada/);
  expect(pendingAction(first.state)).toEqual({ type: "LINEUP_TIMEOUT", playerIds: ["b"], timeoutSeconds: 20 });
  const reveal = transition(first.state, { type: "LINEUP_TIMEOUT" }, sequence(1));
  expect(reveal.serverEvents).toEqual([{
    type: "RACE_LINEUP_REVEALED", raceNumber: 1, assignments: { a: athleteId, b: state.players[1]!.team[1] },
  }]);
  expect(reveal.state).toMatchObject({ phase: "RACE_INTRO", endsAt: 7000 });
  expect(pendingAction(reveal.state)).toBeNull();
  expect(() => transition(reveal.state, { type: "ROLL_TURN_DICE", playerId: "a" }, sequence(), 6999)).toThrow();
  expect(() => transition(reveal.state, { type: "END_RACE_INTRO" }, sequence(), 6999)).toThrow();
  const active = transition(reveal.state, { type: "END_RACE_INTRO" }, sequence(), 7000);
  expect(pendingAction(active.state)).toEqual({ type: "TURN_ROLL_TIMEOUT", playerIds: ["a"], timeoutSeconds: 20 });
  expect(() => transition(active.state, { type: "ROLL_TURN_DICE", playerId: "b" }, sequence())).toThrow(/turno/);
  const auto = transition(active.state, { type: "TURN_ROLL_TIMEOUT" }, sequence(3));
  expect(auto.serverEvents).toContainEqual({ type: "TURN_ROLLED", playerId: "a", baseRoll: 3, autoRolled: true });
});

test("torneo completo con órdenes independientes, cuatro alineaciones, inversión y puntos progresivos", () => {
  const ids = ["a", "b", "c", "d"];
  let state = transition(createTournament(ids), { type: "START_MATCH", playerId: "a" }, sequence()).state;
  const first: AthleteId[] = ["ath_15", "ath_06", "ath_05", "ath_16", "ath_18", "ath_17", "ath_14", "ath_31"];
  const second: AthleteId[] = ["ath_24", "ath_25", "ath_26", "ath_27", "ath_28", "ath_29", "ath_33", "ath_34"];
  for (const rolls of [[1, 2, 3, 4, ...poolDraws(first)], [2, 4, 1, 3, ...poolDraws(second, first)]]) {
    state = transition(state, { type: "ORDER_ROLL_TIMEOUT" }, sequence(...rolls)).state;
    for (let i = 0; i < 8; i++) state = transition(state, { type: "SKIP_DRAFT_REVEAL", playerId: "a" }, sequence()).state;
    for (let pick = 0; pick < 8; pick++) state = transition(state, { type: "DRAFT_PICK_TIMEOUT" }, minimum).state;
  }
  state = transition(state, { type: "ORDER_ROLL_TIMEOUT" }, sequence(6, 5, 4, 3)).state;
  expect(state.orderHistory.map(order => order.order)).toEqual([["d", "c", "b", "a"], ["b", "d", "a", "c"], ids]);
  expect(state.players.map(p => p.team.length)).toEqual([4, 4, 4, 4]);
  expect(new Set(state.players.flatMap(p => p.team)).size).toBe(16);
  let stepId = 0;
  for (const [i, points] of [[3, 1], [4, 2], [4, 2], [5, 3]].entries()) {
    const order = i % 2 === 0 ? ids : [...ids].reverse();
    const lineup = atPhase(state, "RACE_LINEUP_SELECT");
    expect(lineup.turnOrder).toEqual(order);
    for (const { playerId, team } of lineup.players) {
      if (i > 0) {
        expect(() => transition(state, {
          type: "SELECT_RACE_ATHLETE", playerId, athleteId: team[i - 1]!,
        }, sequence())).toThrow(/no disponible/);
      }
      state = transition(state, { type: "SELECT_RACE_ATHLETE", playerId, athleteId: team[i]! }, sequence()).state;
    }
    expect(atPhase(state, "RACE_INTRO").raceNumber).toBe(i + 1);
    state = transition(state, { type: "END_RACE_INTRO" }, sequence(), 7000).state;
    const race = atPhase(state, "RACE_ACTIVE").race;
    expect(race.boardId).toBe(i % 2 === 0 ? "board_normal" : "board_chaos");
    expect(race.runners.map(r => r.playerId)).toEqual(order);
    expect(race.moveSequenceCounter).toBe(0);
    // Mismo recorrido para todos sin casillas especiales. El tercero y cuarto empatan en 26.
    for (const [round, roll] of [5, 5, 5, 3, 4, 4, 4].entries()) {
      for (const playerId of round === 6 ? order.slice(0, 2) : order) {
        const turn = transition(state, { type: "ROLL_TURN_DICE", playerId }, sequence(roll));
        for (const step of turn.animationSteps) expect(step.stepId).toBe(String(++stepId));
        expect(turn.pendingPrompt).toBeNull();
        state = turn.state;
      }
    }
    const results = atPhase(state, "RACE_RESULTS");
    expect(results.raceResults[i]?.standings).toEqual(order);
    expect(order.map(id => results.raceResults[i]?.points[id])).toEqual([...points, 0, 0]);
    state = transition(results, { type: "ADVANCE_RESULTS" }, sequence()).state;
  }
  const final = atPhase(state, "TOURNAMENT_PODIUM");
  expect(final.players.map(p => p.totalPoints)).toEqual([7, 3, 5, 9]);
  expect(final.players.every(p => new Set(p.usedAthleteIds).size === 4)).toBe(true);
  expect(final.podium).toEqual(["d", "a", "c", "b"]);
  expect(final.rollRounds).toEqual([]);
  expect(() => transition(final, { type: "ADVANCE_RESULTS" }, sequence())).toThrow(/no válida/);
});

test("el podio compara puntos, victorias y segundos puestos antes de pedir dados", () => {
  const score = (playerId: string, totalPoints: number, firstPlaces: number, secondPlaces: number): TournamentPlayer =>
    ({ playerId, totalPoints, firstPlaces, secondPlaces, team: [], usedAthleteIds: [] });
  expect(podiumGroups([
    score("a", 9, 0, 2), score("b", 9, 1, 0), score("c", 10, 0, 0),
    score("d", 9, 0, 3), score("e", 9, 0, 2),
  ])).toEqual([["c"], ["b"], ["d"], ["a", "e"]]);
});

test("los bonus se abonan al instante una sola vez y el empate final admite varias tiradas", () => {
  let state: TournamentState = twoPlayerLineup();
  for (let number = 1; number <= 4; number++) {
    state = transition(state, { type: "LINEUP_TIMEOUT" }, minimum).state;
    state = transition(state, { type: "END_RACE_INTRO" }, minimum, 7000).state;
    const chaos = number % 2 === 0;
    for (const roll of chaos ? [6, 6, 6, 4] : [6, 6, 6, 6, 6]) {
      for (let turn = 0; turn < 2; turn++) {
        const { activePlayerId, runners } = atPhase(state, "RACE_ACTIVE").race;
        const pos = runners.find(r => r.playerId === activePlayerId)!.position;
        const before = state.players.find(p => p.playerId === activePlayerId)!.totalPoints;
        state = transition(state, { type: "TURN_ROLL_TIMEOUT" }, sequence(roll)).state;
        if (chaos && pos === 0) {
          expect(state.players.find(p => p.playerId === activePlayerId)?.totalPoints).toBe(before + 1);
        }
      }
    }
    if (number < 4) state = transition(state, { type: "ADVANCE_RESULTS" }, sequence()).state;
  }
  expect(state.raceResults[1]?.points).toEqual({ a: 3, b: 5 });
  expect(state.players.map(p => [p.totalPoints, p.firstPlaces, p.secondPlaces])).toEqual([[14, 2, 2], [14, 2, 2]]);
  expect(() => transition(state, { type: "ADVANCE_RESULTS" }, sequence())).toThrow(/desempate/);
  state = transition(state, { type: "ORDER_ROLL_TIMEOUT" }, sequence(4, 4)).state;
  state = transition(state, { type: "ROLL_ORDER_DICE", playerId: "a" }, sequence(2)).state;
  state = transition(state, { type: "ROLL_ORDER_DICE", playerId: "b" }, sequence(6)).state;
  const final = atPhase(transition(state, { type: "ADVANCE_RESULTS" }, sequence()).state, "TOURNAMENT_PODIUM");
  expect(final.podium).toEqual(["b", "a"]);
  expect(final.rollRounds.map(r => r.rolls)).toEqual([{ a: 4, b: 4 }, { a: 2, b: 6 }]);
});

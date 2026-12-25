import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { athletes, uiTheme, type AnimationFxId, type AnimationStep, type LobbyPlayer } from "@olimpiadas/shared";
import { BoardTrackS } from "../src/components/BoardTrackS.js";
import { DiceRoller } from "../src/components/DiceRoller.js";
import { places } from "../src/components/trackLayout.js";
import { FxLayer } from "../src/components/FxLayer.js";
import { PowerPromptModal } from "../src/components/PowerPromptModal.js";
import { scoreParts, TournamentPodium } from "../src/screens/Results.js";
import { Stadium } from "../src/screens/Stadium.js";
import { idlePlayback } from "../src/services/animationQueue.js";
import type { Race, RoomAt, Runner } from "../src/store/room.js";

const self: LobbyPlayer = {
  playerId: "a", name: "Ada", avatarId: "av_star", colorId: "col_red",
  isHost: true, connected: true, totalPoints: 7, lastInteractionAt: 0,
};
const other = { ...self, playerId: "b", name: "Bea", isHost: false };
const owner: Runner = {
  playerId: "a", athleteId: "ath_31", position: 4, lastPositionSeq: 2, finished: false, finishRank: null,
  isTripped: false, isEliminated: false, eliminatedOrder: null, attachedToPlayerId: null, bonusPoints: 3,
};
const rival: Runner = { ...owner, playerId: "b", athleteId: "ath_19", position: 12, bonusPoints: 0 };
const race: Race = { raceNumber: 2, boardId: "board_chaos", activePlayerId: "a", isExtraTurn: true, runners: [owner, rival] };
const players = [self, other];
const room = { players, self, roomCode: "AZUL", deadline: Date.now() + 30_000, lastTurnRoll: null, stats: {} };
const game = { players: [], orderHistory: [], raceResults: [] };

it("genera las 31 casillas con el tema y el conector en Caos, sin especiales en Clásico", () => {
  const view = (r: Race) => renderToStaticMarkup(<BoardTrackS race={r} players={players} playback={idlePlayback}/>);
  const html = view(race);
  expect(html.match(/aria-label="Casilla /g)).toHaveLength(31);
  for (const tile of Object.values(uiTheme.tiles)) {
    expect(html).toContain(tile.tooltip);
    expect(html).toContain(tile.bgColor);
    expect(html).toContain(tile.borderColor);
  }
  expect(html).toContain("warp-line");
  expect(html).toContain("Turno extra");
  expect(view({ ...race, boardId: "board_normal" })).not.toContain("warp-line");
  expect(view({ ...race, runners: [{ ...owner, isTripped: true }, { ...rival, attachedToPlayerId: "a" }] }))
    .toMatch(/Tropezado.*Garrapata pegada a Ada/);
  expect(view({ ...race, runners: [owner, { ...rival, isEliminated: true }] })).toContain("Eliminados");
});

it("comparte el arte con fallback entre fichas normales, Garrapata y la bandeja", () => {
  for (const second of [rival, { ...rival, attachedToPlayerId: "a" }, { ...rival, isEliminated: true }]) {
    const html = renderToStaticMarkup(<BoardTrackS race={{ ...race, runners: [owner, second] }}
      players={players} playback={idlePlayback}/>);
    for (const r of [owner, rival]) {
      expect(html).toContain("/assets/athletes/" + r.athleteId + ".png");
      expect(html).toContain(uiTheme.athleteVisuals[r.athleteId].emoji);
    }
  }
});

it("presenta uno o dos dados y solo publica sus valores al terminar el giro", () => {
  for (const values of [[3], [6, 4]]) {
    const rolling = renderToStaticMarkup(<DiceRoller values={values} rolling/>);
    expect(rolling.match(/class="dice-unit"/g)).toHaveLength(values.length);
    expect(rolling).not.toContain("dice-value");
    const final = renderToStaticMarkup(<DiceRoller values={values} rolling={false}/>);
    expect(final.match(/class="dice-value"/g)).toHaveLength(values.length);
    for (const n of values) expect(final).toContain('class="dice-value">' + n);
  }
});

describe("efectos en pista", () => {
  const ids = [...new Set(Object.values(uiTheme.athleteVisuals).map(v => v.primaryFx))];
  it("cubre el catálogo completo", () => expect(ids).toHaveLength(10));
  it.each(ids)("dibuja %s en el paso de poder", (fxId: AnimationFxId) => {
    const step: AnimationStep = { stepId: "1", kind: "POWER_TRIGGERED", actorPlayerId: "a",
      targetPlayerIds: ["b"], fxId, toastText: "Acierto", feedText: "Acierto" };
    const html = renderToStaticMarkup(<FxLayer step={step} tokens={places(race.runners)}/>);
    expect(html).toContain(fxId);
    expect(html).toMatch(/<(circle|ellipse|path|text) /);
  });
});

it("resuelve los identificadores de rivales y no muestra el panel al espectador", () => {
  const active: RoomAt<"RACE_ACTIVE"> = { ...room, phase: "RACE_ACTIVE", game: { ...game, race:
    { ...race, decidingPlayerId: "a", pendingPrompt: null, mustStandUp: false } } };
  const interactive = athletes.filter(a => a.requiresInput);
  expect(interactive).toHaveLength(11);
  for (const athlete of interactive) {
    const spec = athlete.requiresInput!;
    const options = spec.type === "PICK_RIVAL" ? [{ id: "b", label: "b" }] :
      spec.type === "CONFIRM" ? [{ id: "YES", label: "Sí" }, { id: "NO", label: "No" }] :
        spec.options!.map(o => typeof o === "number" ? { id: o, label: String(o) } : o);
    const prompt = { ...spec, promptId: "123", targetPlayerId: "a", athleteId: athlete.id, options, expiresAt: room.deadline };
    const html = renderToStaticMarkup(<PowerPromptModal room={active} prompt={prompt}/>);
    expect(html).toContain(spec.promptText);
    expect(html).toContain("Ver tablero");
    expect(spec.timeoutSeconds).toBe(30);
    for (const option of options) expect(html).toContain(spec.type === "PICK_RIVAL" ? "Bea" : option.label);
    expect(renderToStaticMarkup(<PowerPromptModal room={{ ...active, self: other }} prompt={prompt}/>)).toBe("");
  }
});

it("solo el jugador que debe levantarse ve el botón y nadie puede tirar en ese turno", () => {
  const active: RoomAt<"RACE_ACTIVE"> = { ...room, phase: "RACE_ACTIVE", game: { ...game, race: {
    ...race, runners: [{ ...owner, isTripped: true }, rival], decidingPlayerId: null, pendingPrompt: null,
    mustStandUp: true,
  } } };
  const mine = renderToStaticMarkup(<Stadium room={active}/>);
  const theirs = renderToStaticMarkup(<Stadium room={{ ...active, self: other }}/>);
  expect(mine).toContain("Levantarse");
  expect(mine).toContain("Levantarte consume este turno");
  expect(mine).toContain("20 s");
  expect(theirs).toContain("Ada debe levantarse");
  expect(theirs).not.toContain("Levantarse");
  expect(mine + theirs).not.toMatch(/Tirar dado|Decide tu poder|<dialog/);
  active.game.race.mustStandUp = false;
  active.game.race.runners[0]!.isTripped = false;
  expect(renderToStaticMarkup(<Stadium room={active}/>)).toContain("Tirar dado");
});

it("separa puesto, casillas y poderes y reserva la revancha al anfitrión", () => {
  const stats = { 2: { a: { tilePoints: 1, eliminations: 2, trips: 0 } } };
  const result = { raceNumber: 2, points: { a: 7, b: 2 }, race, standings: ["a", "b"] };
  expect(scoreParts(result, stats, "a")).toEqual({ placement: 4, tiles: 1, powers: 2, total: 7 });
  const podium: RoomAt<"TOURNAMENT_PODIUM"> = { ...room, stats, phase: "TOURNAMENT_PODIUM",
    game: { ...game, raceResults: [result], podium: ["a", "b"] } };
  const html = renderToStaticMarkup(<TournamentPodium room={podium}/>);
  expect(html).toContain("Revancha");
  expect(html).toContain("Ada · 2");
  expect(html).toContain("Ada · 3");
  expect(renderToStaticMarkup(<TournamentPodium room={{ ...podium, self: other }}/>)).not.toContain("Revancha");
});

it("los tres premios identifican al equipo y al último atleta con cantidades reales", () => {
  const result = { raceNumber: 4, points: { a: 7, b: 2 }, race, standings: ["a", "b"] };
  const podium: RoomAt<"TOURNAMENT_PODIUM"> = { ...room, phase: "TOURNAMENT_PODIUM",
    players: [{ ...self, teamName: "Las Rayas" }, other],
    game: { ...game, raceResults: [{ ...result, raceNumber: 1, race: { ...race, runners: [] } }, result], podium: ["a","b"] },
    awards: [
      { kind: "bombs", count: 3, playerId: "a" }, { kind: "sixes", count: 1, playerId: "b" },
      { kind: "powers", count: 8, playerId: "b" },
    ],
  };
  const html = renderToStaticMarkup(<TournamentPodium room={podium}/>);
  expect(html.match(/<article>/g)).toHaveLength(3);
  expect(html).toContain("Ada de Las Rayas");
  expect(html).not.toContain("Bea de ");
  expect(html).toContain("Explotó 3 veces");
  expect(html).toContain("Sacó un 6 una vez");
  expect(html).toContain("Activó su poder 8 veces");
  expect(html).toContain("/assets/athletes/ath_31.png");
  expect(html).toContain("/assets/athletes/ath_19.png");
});

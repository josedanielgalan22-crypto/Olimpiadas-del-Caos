import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { CardZoomModal } from "../src/components/AthleteCard.js";
import { Draft, Reveal } from "../src/screens/Draft.js";
import { Order } from "../src/screens/Order.js";
import { Lineup } from "../src/screens/Race.js";
import { Stadium } from "../src/screens/Stadium.js";
import { RaceIntro } from "../src/screens/RaceIntro.js";
import { AnimationQueue, idlePlayback } from "../src/services/animationQueue.js";
import { athletes } from "@olimpiadas/shared";
import { useGame } from "../src/store/gameStore.js";
import type { DraftRoom, OrderRoom, RevealRoom, RoomAt } from "../src/store/room.js";

// El render estático de Zustand usa por defecto la instantánea inicial, previa a recibir la sala.
vi.mock("../src/store/gameStore.js", async importOriginal => {
  const mod = await importOriginal<typeof import("../src/store/gameStore.js")>();
  const read = mod.useGame.getState;
  const snapshot = (select = (state: ReturnType<typeof read>) => state) => select(read());
  return {
    ...mod,
    useGame: Object.assign(snapshot, mod.useGame),
    useReady: () => read().status === "ready" && !read().pending,
  };
});

const a = {
  playerId: "a", name: "Ada", avatarId: "av_star", colorId: "col_red",
  isHost: true, connected: true, totalPoints: 0, lastInteractionAt: 0,
};
const b = { ...a, playerId: "b", name: "Bea", isHost: false };
const base = { roomCode: "AZUL", self: a, players: [a, b], deadline: Date.now() + 20_000, stats: {}, lastTurnRoll: null };
const game = { raceResults: [], orderHistory: [], players: [a, b].map(({ playerId }) =>
  ({ playerId, team: [], usedAthleteIds: [] })) };

afterEach(() => { useGame.setState(useGame.getInitialState(), true); });

it.each([2, 3, 4, 5, 6])("presenta las %i elecciones con equipo opcional y tiempo restante", count => {
  const players = Array.from({ length: count }, (_, i) =>
    i === 0 ? { ...a, teamName: "Rayo" } : { ...b, playerId: String(i), teamName: "" });
  const selected = athletes.slice(0, count);
  const turnOrder = players.map(p => p.playerId);
  const assignments = Object.fromEntries(turnOrder.map((id, i) => [id, selected[i]!.id]));
  const room: RoomAt<"RACE_INTRO"> = {
    ...base, players, phase: "RACE_INTRO", deadline: Date.now() + 2350,
    game: { ...game, raceNumber: 3, turnOrder, assignments },
  };
  const html = renderToStaticMarkup(<RaceIntro room={room}/>);
  expect(html).toContain("Ada de Rayo</b> ha elegido a:");
  expect(html).toContain("Bea</b> ha elegido a:");
  expect(html).toContain("3 s");
  expect(html).not.toContain("Tirar dado");
  for (const athlete of selected) {
    expect(html).toContain("/assets/athletes/" + athlete.id + ".png");
    expect(html).toContain(athlete.name);
    expect(html).toContain(athlete.ttsSummary);
  }
});

it("Stadium muestra una activación a la vez hasta agotar los 3 s de cada una", () => {
  vi.useFakeTimers();
  const room: RoomAt<"RACE_ACTIVE"> = {
    ...base, phase: "RACE_ACTIVE", players: [{ ...a, teamName: "Rayo" }, b],
    game: { ...game, race: {
      boardId: "board_normal", raceNumber: 1, activePlayerId: "a", runners: [], isExtraTurn: false,
      decidingPlayerId: null, pendingPrompt: null, mustStandUp: false,
    } },
  };
  const powers = [
    ["ath_02", "ACTIVO", "Ada de Rayo usa Paso de metrónomo"],
    ["ath_04", "PASIVO", "Bea usa Nitro"],
    ["ath_28", "REACCIÓN", "Ada de Rayo usa Envidia del seis"],
  ] as const;
  const queue = new AnimationQueue(playback => useGame.setState({ playback }));
  const render = () => renderToStaticMarkup(<Stadium room={room}/>);
  try {
    queue.enqueue({ before: [], after: [], originId: "a", scores: {}, steps: powers.map(([athleteId], i) => ({
      stepId: String(i), kind: "POWER_TRIGGERED", actorPlayerId: i === 1 ? "b" : "a",
      athleteId, toastText: "Efecto " + i, feedText: "Crónica",
    })) });
    for (const [i, [id, kind, message]] of powers.entries()) {
      vi.advanceTimersByTime(2999);
      const html = render();
      expect(html.match(/class="power-notice"/g)).toHaveLength(1);
      expect(html).toContain(kind);
      expect(html).toContain(message);
      expect(html).toContain("Efecto " + i);
      expect(html).toContain("/assets/athletes/" + id + ".png");
      expect(html).not.toContain("Tirar dado");
      vi.advanceTimersByTime(1);
    }
    expect(render()).not.toContain("power-notice");
    expect(render()).toContain("Tirar dado");
  } finally {
    queue.clear();
    vi.useRealTimers();
  }
});

it("espera al fin de la cola para tirar, levantarse o decidir incluso si quedan menos de 3 segundos", () => {
  const active: RoomAt<"RACE_ACTIVE"> = {
    ...base, deadline: Date.now() + 2500, phase: "RACE_ACTIVE", game: { ...game, race: {
      boardId: "board_normal", raceNumber: 1, activePlayerId: "a", runners: [], isExtraTurn: false,
      decidingPlayerId: null, pendingPrompt: null, mustStandUp: false,
    } },
  };
  const power: RoomAt<"RACE_ACTIVE"> = { ...active, game: { ...active.game, race: {
    ...active.game.race, decidingPlayerId: "a", pendingPrompt: {
      promptId: "1-2", targetPlayerId: "a", athleteId: "ath_03", hook: "POST_ROLL", type: "CONFIRM",
      options: [{ id: "YES", label: "Sí" }], expiresAt: active.deadline!, promptText: "¿Saltar?",
    },
  } } };
  useGame.setState({ status: "ready", playback: { ...idlePlayback, step: {
    stepId: "1", kind: "RUNNER_MOVED", actorPlayerId: "b", toastText: "Avance", feedText: "Avance",
  } } });
  const fallen: RoomAt<"RACE_ACTIVE"> = { ...active, game: { ...active.game, race: {
    ...active.game.race, mustStandUp: true,
  } } };
  for (const room of [active, power, fallen]) {
    expect(renderToStaticMarkup(<Stadium room={room}/>)).not.toMatch(/Tirar dado|Decisión de poder|Levantarse/);
  }
  useGame.setState({ playback: idlePlayback });
  expect(renderToStaticMarkup(<Stadium room={active}/>)).toContain("Tirar dado");
  expect(renderToStaticMarkup(<Stadium room={power}/>)).toContain("Decisión de poder");
  expect(renderToStaticMarkup(<Stadium room={fallen}/>)).toContain("Levantarse");
});

it("habilita el dado solo a los empatados que tienen una tirada pendiente", () => {
  const c = { ...b, playerId: "c", name: "Cris" };
  const room: OrderRoom = {
    ...base, players: [a, b, c], phase: "DRAFT_2_ORDER_ROLL",
    game: { ...game, rolledIds: [], dice: {
      groups: [["c"], ["a", "b"]],
      rollRounds: [{ rolls: { c: 6, a: 3, b: 3 }, tiedGroups: [["a", "b"]], autoRolled: [] }],
    } },
  };
  useGame.setState({ status: "ready", order: {
    type: "ORDER_ROLL_PROMPT", eligiblePlayerIds: ["a", "b"], roundNumber: 2, expiresAt: base.deadline,
  } });
  const html = renderToStaticMarkup(<Order room={room}/>);
  expect(html).toContain("¡Desempate!");
  expect(html).toContain("Tirar dado");
  expect(html.match(/roller tie/g)).toHaveLength(2);
  expect(renderToStaticMarkup(<Order room={{ ...room, self: c }}/>)).not.toContain("Tirar dado");
});

it("reserva la omisión al anfitrión y usa la ruta de arte del catálogo", () => {
  const room: RevealRoom = { ...base, phase: "DRAFT_1_REVEAL", game: { ...game, cardIndex: 0,
    draft: { draftNumber: 1, totalCards: 4, revealed: ["ath_01"] } } };
  const html = renderToStaticMarkup(<Reveal room={room}/>);
  expect(html).toContain("Siguiente carta");
  const last = { ...room, game: { ...room.game, cardIndex: 3,
    draft: { ...room.game.draft, revealed: [...room.game.draft.revealed, "ath_02", "ath_03", "ath_04"] } } } satisfies RevealRoom;
  expect(renderToStaticMarkup(<Reveal room={last}/>)).toContain("Finalizar presentación");
  expect(renderToStaticMarkup(<Reveal room={{ ...last, self: b }}/>)).not.toContain("Finalizar presentación");
  expect(html).toContain("/assets/athletes/ath_01.png");
  expect(html).toContain("1 / 4");
  expect(renderToStaticMarkup(<Reveal room={{ ...room, self: b }}/>)).not.toContain("Siguiente carta");
});

it("conserva el pool completo, la tarjeta de equipo y los banners de turno", () => {
  const room: DraftRoom = {
    ...base, phase: "DRAFT_1_PICKING",
    game: {
      ...game, players: [{ playerId: "a", team: ["ath_01"], usedAthleteIds: [] }, game.players[1]!],
      draft: { draftNumber: 1, pickOrder: ["a", "b", "b", "a"], pool: ["ath_01", "ath_02", "ath_03", "ath_04"],
        remainingPool: ["ath_02", "ath_03", "ath_04"] },
    },
  };
  useGame.setState({ status: "ready", turn: { type: "DRAFT_TURN_CHANGED", activePickerId: "b",
    remainingPool: room.game.draft.remainingPool, expiresAt: base.deadline } });
  const html = renderToStaticMarkup(<Draft room={room}/>);
  expect(html).toContain("Bea está eligiendo");
  expect(html).toContain("1/4");
  expect(html.match(/<button/g)).toHaveLength(4);
  expect(html.match(/disabled=/g)).toHaveLength(1);
  expect(renderToStaticMarkup(<Draft room={{ ...room, self: b }}/>)).toContain("Elige a tu atleta");
});

it("ofrece el mismo detalle de zoom y separa los controles de confirmación y lectura", () => {
  function modal(active: boolean) {
    return renderToStaticMarkup(<CardZoomModal id="ath_03" deadline={base.deadline} disabled={false}
      active={active} confirm={() => {}} close={() => {}}/>);
  }
  const viewer = modal(false);
  const picker = modal(true);
  for (const html of [viewer, picker]) {
    expect(html).toContain("Canguro Kamikaze");
    expect(html).toContain("quedas tropezado");
  }
  expect(viewer).toContain("Cerrar");
  expect(viewer).not.toMatch(/Confirmar|Cancelar/);
  expect(picker).toContain("Confirmar");
  expect(picker).toContain("Cancelar");
});

it("indica tablero, puntuación y sello USADO en la selección de la segunda carrera", () => {
  const room: RoomAt<"RACE_LINEUP_SELECT"> = {
    ...base, phase: "RACE_LINEUP_SELECT", game: {
      ...game, raceResults: [{ raceNumber: 1, standings: [], points: {}, race: {
        raceNumber: 1, boardId: "board_normal", runners: [], activePlayerId: "a", isExtraTurn: false,
      } }], turnOrder: ["b", "a"], confirmedIds: ["b"],
      players: [{ playerId: "a", team: ["ath_01", "ath_02", "ath_03", "ath_04"], usedAthleteIds: ["ath_02"] }],
    },
  };
  const html = renderToStaticMarkup(<Lineup room={room}/>);
  expect(html).toContain("Tablero Caos");
  expect(html).toContain("4 pts");
  expect(html).toContain("2 pts");
  expect(html.match(/USADO/g)).toHaveLength(1);
  expect(html).toMatch(/<button disabled=""[^>]+aria-label="Avestruz Metronómica"/);
});

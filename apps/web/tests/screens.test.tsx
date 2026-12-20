import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { CardZoomModal } from "../src/components/AthleteCard.js";
import { Draft, Reveal } from "../src/screens/Draft.js";
import { Order } from "../src/screens/Order.js";
import { Lineup } from "../src/screens/Race.js";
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
const base = { roomCode: "AZUL", self: a, players: [a, b], deadline: Date.now() + 10_000, stats: {}, lastTurnRoll: null };
const game = { raceResults: [], orderHistory: [], players: [a, b].map(({ playerId }) =>
  ({ playerId, team: [], usedAthleteIds: [] })) };

afterEach(() => { useGame.setState(useGame.getInitialState(), true); });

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

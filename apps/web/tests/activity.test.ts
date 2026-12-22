import type { ServerEvent } from "@olimpiadas/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { scrollForGame } from "../src/services/activity.js";
import { connect, receive, useGame } from "../src/store/gameStore.js";

const socket = vi.hoisted(() => ({
  connected: true, emit: vi.fn(), on: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), removeAllListeners: vi.fn(),
}));
vi.mock("socket.io-client", () => ({ io: () => socket }));

const player = {
  playerId: "a", name: "Ada", avatarId: "av_star", colorId: "col_red",
  isHost: true, connected: true, lastInteractionAt: 0, totalPoints: 0,
};
const sync: ServerEvent = {
  type: "ROOM_STATE_SYNC", phase: "RACE_ACTIVE", roomCode: "AZUL", players: [player, { ...player, playerId: "b" }],
  payload: { selfId: "a", serverTime: 0, expiresAt: 20_000, game: { race: { activePlayerId: "b", runners: [] } } },
};
const warning = { type: "AFK_WARNING", secondsRemaining: 15 } as const;
const state = useGame.getState;
const listeners = new Map<string, EventListener>();
let dispose: () => void;

function gesture(type: string, target: EventTarget = document, isTrusted = true) {
  listeners.get(type)?.({ type, target, isTrusted } as Event);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance", "setTimeout", "clearTimeout"] });
  const events = {
    addEventListener(type: string, callback: EventListener) { listeners.set(type, callback); },
    removeEventListener(type: string) { listeners.delete(type); },
  };
  vi.stubGlobal("window", { ...events, scrollTo: vi.fn() });
  vi.stubGlobal("document", { ...events, visibilityState: "visible" });
  socket.connected = true;
  useGame.setState(useGame.getInitialState(), true);
  dispose = connect();
});

afterEach(() => {
  dispose();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("agrupa los gestos del tablero mientras otro juega y no envía pulsos sin interacción", () => {
  gesture("pointermove");
  expect(socket.emit).not.toHaveBeenCalled();
  receive(sync);
  const deadline = state().room!.deadline;
  const board = new EventTarget();
  gesture("scroll", board);
  expect(socket.emit).toHaveBeenCalledWith("command", { type: "PLAYER_ACTIVITY" });
  for (let i = 0; i < 50; i++) {
    for (const type of ["pointermove", "wheel", "touchmove", "gesturechange"]) gesture(type, board);
    vi.advanceTimersByTime(99);
  }
  expect(socket.emit).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(50);
  expect(socket.emit).toHaveBeenCalledTimes(2);
  expect(state().pending).toBeNull();
  expect(state().room?.deadline).toBe(deadline);
  vi.advanceTimersByTime(60_000);
  expect(socket.emit).toHaveBeenCalledTimes(2);
});

it.each(["pointerdown", "pointermove", "touchstart", "touchmove", "keydown", "click", "wheel", "scroll", "gesturechange"])(
  "%s quita el aviso inmediatamente, incluso con un comando en curso o un ping reciente", type => {
    receive(sync);
    useGame.setState({ pending: "ROLL_TURN_DICE" });
    receive(warning);
    gesture(type);
    expect(state().warning).toBeNull();
    expect(state().pending).toBe("ROLL_TURN_DICE");
    expect(socket.emit).toHaveBeenCalledTimes(1);
    receive(warning);
    gesture(type);
    expect(state().warning).toBeNull();
    expect(socket.emit).toHaveBeenCalledTimes(1);
    receive(warning);
    receive({ type: "AFK_CLEARED" });
    expect(state().warning).toBeNull();
  },
);

it("ignora eventos sintéticos y scroll automático al cambiar de fase o seguir una ficha", () => {
  receive(sync);
  const board = { scrollTo: vi.fn() } as unknown as HTMLElement;
  scrollForGame(board, { left: 350, behavior: "smooth" });
  scrollForGame(window, { top: 0 });
  gesture("scroll", board);
  gesture("scroll");
  gesture("pointermove", board, false);
  vi.advanceTimersByTime(600);
  gesture("scroll", board);
  expect(socket.emit).not.toHaveBeenCalled();
  gesture("touchmove", board);
  expect(socket.emit).toHaveBeenCalledTimes(1);
});

it("cancela el envío diferido al ocultarse y cuenta el regreso visible sin repetirlo en segundo plano", () => {
  receive({ ...sync, phase: "RACE_INTRO" });
  gesture("touchstart");
  gesture("pointermove");
  Object.assign(document, { visibilityState: "hidden" });
  gesture("visibilitychange");
  gesture("click");
  vi.advanceTimersByTime(50_000);
  expect(socket.emit).toHaveBeenCalledTimes(1);
  Object.assign(document, { visibilityState: "visible" });
  gesture("visibilitychange");
  expect(socket.emit).toHaveBeenCalledTimes(2);
  gesture("wheel");
  dispose();
  vi.advanceTimersByTime(5000);
  expect(socket.emit).toHaveBeenCalledTimes(2);
  expect(listeners.size).toBe(0);
});

it("recupera un gesto reciente al reconectar el mismo asiento y descarta gestos antiguos", () => {
  const deliver = socket.on.mock.calls.find(([key]) => key === "event")![1] as typeof receive;
  deliver(sync);
  for (const elapsed of [1000, 15_000]) {
    socket.connected = false;
    useGame.setState({ status: "offline" });
    gesture("visibilitychange");
    vi.advanceTimersByTime(elapsed);
    socket.connected = true;
    deliver(sync);
    expect(socket.emit).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(6000);
  }
});

it("no arrastra gestos aplazados de un jugador al siguiente", () => {
  receive({ ...sync, phase: "LOBBY" });
  gesture("keydown");
  gesture("touchstart");
  receive({ type: "PLAYER_LEFT", playerId: "a", playerName: "Ada" });
  receive({ ...sync, payload: { ...sync.payload as object, selfId: "b" } });
  vi.advanceTimersByTime(5000);
  expect(socket.emit).toHaveBeenCalledTimes(1);
  gesture("click");
  expect(socket.emit).toHaveBeenCalledTimes(2);
});

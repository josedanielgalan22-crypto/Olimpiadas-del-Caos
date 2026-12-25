import { athletes, type LobbyPlayer, type ServerEvent } from "@olimpiadas/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { receive, toggleMute, useGame, zoom } from "../src/store/gameStore.js";
import { readSession } from "../src/store/session.js";
import { beginCooldown, resetReactions, useReactions } from "../src/store/reactions.js";
import { unlockAudio } from "../src/services/tts.js";
import * as audio from "../src/services/audio.js";

const self: LobbyPlayer = {
  playerId: "a", name: "Ada", avatarId: "av_star", colorId: "col_red",
  isHost: true, connected: true, totalPoints: 0, lastInteractionAt: 123,
};
const other = { ...self, playerId: "b", name: "Bea", isHost: false };
const state = useGame.getState;
type Sync = Extract<ServerEvent, { type: "ROOM_STATE_SYNC" }>;
function sync(phase: Sync["phase"], extra = {}) {
  receive({
    type: "ROOM_STATE_SYNC", phase, players: [self, other], roomCode: "AZUL",
    payload: {
      selfId: "a", game: null, serverTime: 800, expiresAt: 20_800, ...extra,
    },
  });
}

const localVoice = { lang: "es-ES", localService: true };
const synth = {
  resume: vi.fn(), speak: vi.fn(), cancel: vi.fn(),
  getVoices: () => [{ lang: "es-ES", localService: false }, localVoice],
};
class Voice {
  constructor(public text: string) {}
}
const card = { type: "REVEAL_CARD_SHOW", draftNumber: 1, totalCards: 4, cardIndex: 0, athleteId: "ath_01" } as const;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(100_000);
  useGame.setState(useGame.getInitialState(), true);
  const items = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: (key: string, value: string) => items.set(key, value),
    getItem: (key: string) => items.get(key),
    removeItem: (key: string) => items.delete(key),
  });
});

afterEach(() => {
  resetReactions();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("bloquea todos los emotes durante 3000 ms y retira cada burbuja a los 2200 ms", () => {
  sync("RACE_INTRO");
  expect(beginCooldown()).toBe(true);
  receive({ type: "EMOTE", playerId: "a", emote: "👏" });
  vi.advanceTimersByTime(900);
  receive({ type: "EMOTE", playerId: "b", emote: "💀" });
  vi.advanceTimersByTime(1299);
  expect(useReactions.getState().bubbles).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(useReactions.getState().bubbles.map(b => b.playerId)).toEqual(["b"]);
  vi.advanceTimersByTime(799);
  expect(beginCooldown()).toBe(false);
  vi.advanceTimersByTime(1);
  expect(beginCooldown()).toBe(true);
  vi.advanceTimersByTime(100);
  expect(useReactions.getState().bubbles).toHaveLength(0);
});

it("al recuperar sesión solo restaura la recarga, sin comentarios, burbujas ni reacciones de bots pendientes", () => {
  const game = { race: { activePlayerId: "a", runners: [] } };
  sync("RACE_ACTIVE", { game });
  const step = { stepId: "1", actorPlayerId: "a", toastText: "", feedText: "" };
  receive({ type: "ANIMATION_BATCH", steps: [
    { ...step, kind: "RUNNER_TRIPPED" },
    { ...step, stepId: "2", kind: "TILE_TRIGGERED", tileType: "RESET_START", botReaction: { playerId: "b", emote: "😂" } },
  ] });
  sync("RACE_ACTIVE", { game });
  receive({ type: "EMOTE", playerId: "a", emote: "🔥" });
  expect(state().playback.comment).toContain("Ada");
  sync("RACE_ACTIVE", { game, sessionToken: "restaurada", emoteWaitMs: 1200 });
  expect(state().playback.comment).toBeUndefined();
  expect(useReactions.getState().bubbles).toHaveLength(0);
  vi.advanceTimersByTime(1199);
  expect(beginCooldown()).toBe(false);
  vi.advanceTimersByTime(1);
  expect(beginCooldown()).toBe(true);
  vi.runAllTimers();
  expect(useReactions.getState().bubbles).toHaveLength(0);
  expect(state().playback.comment).toBeUndefined();
});

it("la sincronización no repite los sonidos ni avisos y el silencio se aplica incluso a los poderes en espera", () => {
  const intro = vi.spyOn(audio, "playIntro");
  const power = vi.spyOn(audio, "playPower");
  const game = { race: { activePlayerId: "a", runners: [] } };
  try {
    sync("RACE_LINEUP_SELECT");
    receive({ type: "RACE_LINEUP_REVEALED", raceNumber: 1, assignments: { a: "ath_02", b: "ath_28" } });
    sync("RACE_INTRO", { serverTime: 4500, expiresAt: 7000 });
    expect(state().room?.deadline).toBe(102500);
    expect(intro).toHaveBeenCalledTimes(1);
    sync("RACE_ACTIVE", { game });
    receive({ type: "ANIMATION_BATCH", steps: ["ath_02", "ath_28"].map((athleteId, i) => ({
      stepId: String(i), kind: "POWER_TRIGGERED", actorPlayerId: "a", athleteId, toastText: "Efecto", feedText: "FX",
    })) });
    sync("RACE_ACTIVE", { game });
    expect(power).toHaveBeenCalledTimes(1);
    toggleMute();
    vi.advanceTimersByTime(3000);
    expect(state().playback.powerNotice?.athleteId).toBe("ath_28");
    expect(power).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3000);
    toggleMute();
    sync("RACE_ACTIVE", { game, sessionToken: "recuperada" });
    expect(state().playback.powerNotice).toBeUndefined();
    expect(power).toHaveBeenCalledTimes(1);
    expect(intro).toHaveBeenCalledTimes(1);
  } finally {
    sync("LOBBY");
    vi.restoreAllMocks();
  }
});

it("reconectar corta el giro pendiente y la celebración solo se reproduce al entrar al podio en directo", () => {
  const sound = vi.spyOn(audio, "playCue");
  const race = { activePlayerId: "a", runners: [] };
  const game = { race, raceResults: [{ race, raceNumber: 4 }], podium: ["a", "b"] };
  try {
    sync("RACE_ACTIVE", { game });
    receive({ type: "ANIMATION_BATCH", steps: [
      { kind: "DICE_ROLLED", actorPlayerId: "a", stepId: "d", diceValues: [6], feedText: "6", toastText: "6" },
      { kind: "RUNNER_MOVED", actorPlayerId: "a", stepId: "m", fromTile: 0, toTile: 6, feedText: "+6", toastText: "+6" },
    ] });
    sync("RACE_ACTIVE", { game });
    expect(state().playback.rolling).toBe(true);
    vi.advanceTimersByTime(200);
    sync("RACE_ACTIVE", { game, sessionToken: "restaurada" });
    vi.advanceTimersByTime(5000);
    expect(state().playback.step).toBeNull();
    expect(state().playback.feed).toEqual([]);
    expect(sound).not.toHaveBeenCalledWith(expect.objectContaining({ type: "result" }));
    sync("RACE_RESULTS", { game });
    sync("TOURNAMENT_PODIUM", { game });
    expect(state().celebrating).toBe(true);
    sync("TOURNAMENT_PODIUM", { game });
    sync("TOURNAMENT_PODIUM", { game, sessionToken: "restaurada" });
    expect(state().celebrating).toBe(false);
    expect(sound.mock.calls.filter(([cue]) => cue.type === "victory")).toHaveLength(1);
  } finally {
    sync("LOBBY");
    sound.mockRestore();
  }
});

it("conserva el token privado entre sincronizaciones y ajusta la hora del servidor al reloj local", () => {
  sync("LOBBY", { sessionToken: "privado", expiresAt: null });
  sync("DRAFT_1_ORDER_ROLL");
  expect(readSession()).toEqual({ roomCode: "AZUL", sessionToken: "privado" });
  expect(state().room?.deadline).toBe(120_000);
  expect(state().room).not.toHaveProperty("sessionToken");
  receive({ type: "PLAYER_LEFT", playerId: "b", playerName: "Bea" });
  expect(readSession()).toBeDefined();
  receive({ type: "PLAYER_LEFT", playerId: "a", playerName: "Ada" });
  expect(readSession()).toBeUndefined();
  expect(state().room).toBeNull();
});

it("muestra la tirada propia y olvida su valor al pasar al desempate", () => {
  const game = { rolledIds: [], dice: { groups: [["a", "b"]], rollRounds: [] } };
  sync("DRAFT_1_ORDER_ROLL", { game });
  receive({ type: "ORDER_ROLL_PRIVATE", roundNumber: 1, value: 4 });
  expect(state().room?.game).toHaveProperty("ownRoll", 4);
  const result = { rolls: { a: 4, b: 4 }, tiedGroups: [["a", "b"]] };
  receive({ type: "ORDER_ROLL_RESULT", ...result });
  sync("DRAFT_1_ORDER_ROLL", { game: { ...game, dice: { ...game.dice, rollRounds: [result] } } });
  expect(state().room?.game).not.toHaveProperty("ownRoll");
  receive({ type: "ORDER_ROLL_PRIVATE", roundNumber: 1, value: 5 });
  expect(state().room?.game).not.toHaveProperty("ownRoll");
});

it("anima el dado de desempate final en privado y después la ronda pública sin repetirla al volver", () => {
  const sound = vi.spyOn(audio, "playCue");
  const dice = { groups: [["a", "b"]], rollRounds: [] };
  const game = { raceResults: [{ race: { runners: [] } }], dice };
  const round = { rolls: { a: 6, b: 1 }, tiedGroups: [] };
  const done = { ...game, dice: { ...dice, rollRounds: [round] } };
  try {
    sync("RACE_RESULTS", { game });
    receive({ type: "ORDER_ROLL_PRIVATE", roundNumber: 1, value: 6 });
    expect(state().liveRolls).toEqual(["a"]);
    vi.advanceTimersByTime(700);
    expect(sound).toHaveBeenLastCalledWith({ type: "result", values: [6] });
    vi.advanceTimersByTime(350);
    receive({ type: "ORDER_ROLL_RESULT", ...round });
    sync("RACE_RESULTS", { game: done });
    expect(state().liveRolls).toEqual(["a", "b"]);
    vi.advanceTimersByTime(700);
    expect(sound).toHaveBeenLastCalledWith({ type: "result", values: [6, 1] });
    sync("RACE_RESULTS", { game: done, sessionToken: "restaurada" });
    expect(state().liveRolls).toEqual([]);
    vi.runAllTimers();
    expect(sound).toHaveBeenCalledTimes(4);
  } finally {
    sync("LOBBY");
    sound.mockRestore();
  }
});

it("descarta credenciales rechazadas sin volver a crear una sala", () => {
  sync("LOBBY", { sessionToken: "privado" });
  receive({ type: "ERROR_NOTICE", code: "INVALID_SESSION", message: "Inválida" });
  expect(readSession()).toBeUndefined();
  expect(state().room).toBeNull();
  expect(state().notice?.text).toContain("asiento");
});

it("cierra el zoom solo si se elige la carta inspeccionada y muestra quién la eligió", () => {
  sync("DRAFT_1_PICKING", { game: { draft: { remainingPool: ["ath_01", "ath_02"] } } });
  zoom("ath_01");
  const pick = { type: "DRAFT_PICK_CONFIRMED", playerId: "b", autoPicked: false } as const;
  receive({ ...pick, athleteId: "ath_02" });
  expect(state().zoom).toBe("ath_01");
  receive({ ...pick, athleteId: "ath_01" });
  expect(state().zoom).toBeNull();
  expect(state().notice?.text).toBe("Elegido por Bea");
});

it("pausa el aviso local en la presentación y lo retira al registrar una interacción real", () => {
  sync("DRAFT_1_ORDER_ROLL");
  receive({ type: "AFK_WARNING", secondsRemaining: 15 });
  vi.advanceTimersByTime(2000);
  sync("DRAFT_1_REVEAL");
  expect(state().warning?.pausedAt).toBe(Date.now());
  vi.advanceTimersByTime(32_700);
  const draft = { draft: { remainingPool: [] } };
  sync("DRAFT_1_PICKING", { game: draft });
  expect(state().warning?.until).toBe(Date.now() + 13_000);
  receive({ type: "ROOM_STATE_SYNC", phase: "DRAFT_1_PICKING", players: [{ ...self, lastInteractionAt: 999 }],
    roomCode: "AZUL", payload: { selfId: "a", serverTime: 999, expiresAt: 1000, game: draft } });
  expect(state().warning).toBeNull();
});

it("cancela antes de narrar la nueva carta y respeta silencio y finalización", () => {
  vi.stubGlobal("window", { speechSynthesis: synth, SpeechSynthesisUtterance: Voice });
  vi.stubGlobal("SpeechSynthesisUtterance", Voice);
  unlockAudio();
  expect(synth.resume).toHaveBeenCalledOnce();
  synth.speak.mockClear();
  receive(card);
  receive(card);
  expect(synth.speak).toHaveBeenCalledOnce();
  expect(synth.speak.mock.calls[0]![0]).toMatchObject({
    text: athletes[0]!.name + ". " + athletes[0]!.ttsSummary, lang: "es-ES", rate: 1.25, voice: localVoice,
  });
  const next = { ...card, cardIndex: 1, athleteId: "ath_02" };
  receive(next);
  expect(synth.speak).toHaveBeenCalledTimes(2);
  expect(synth.cancel).toHaveBeenCalledOnce();
  expect(synth.cancel.mock.invocationCallOrder[0]).toBeLessThan(synth.speak.mock.invocationCallOrder[1]!);
  expect(synth.speak.mock.calls[1]![0].text).toBe(athletes[1]!.name + ". " + athletes[1]!.ttsSummary);
  synth.cancel.mockClear();
  toggleMute();
  expect(synth.cancel).toHaveBeenCalledOnce();
  receive({ ...card, cardIndex: 2, athleteId: "ath_03" });
  expect(synth.speak).toHaveBeenCalledTimes(2);
  toggleMute();
  expect(synth.speak).toHaveBeenCalledTimes(3);
  synth.cancel.mockClear();
  receive({ type: "REVEAL_SKIPPED", draftNumber: 1 });
  expect(synth.cancel).toHaveBeenCalledOnce();
  expect(state().card).toBeNull();
});

it("cancela la última locución al abrir la selección de draft por tiempo", () => {
  vi.stubGlobal("window", { speechSynthesis: synth, SpeechSynthesisUtterance: Voice });
  vi.stubGlobal("SpeechSynthesisUtterance", Voice);
  sync("DRAFT_2_REVEAL");
  receive({ ...card, draftNumber: 2, cardIndex: 3 });
  vi.advanceTimersByTime(8500);
  sync("DRAFT_2_PICKING", { game: { draft: { remainingPool: [] } } });
  expect(synth.cancel).toHaveBeenCalledOnce();
  expect(state().card).toBeNull();
  toggleMute();
  expect(synth.cancel).toHaveBeenCalledOnce();
});

it("une cada lote con su vista privada, reproduce desde la posición previa y limpia la pista si se cancela", () => {
  const game = (position: number) => ({ race: { activePlayerId: "a", runners: [{ playerId: "a", position }] } });
  sync("RACE_ACTIVE", { game: game(0) });
  receive({ type: "ANIMATION_BATCH", steps: [
    { stepId: "1", kind: "DICE_ROLLED", actorPlayerId: "a", diceValues: [4], toastText: "4", feedText: "4" },
    { stepId: "2", kind: "RUNNER_MOVED", actorPlayerId: "a", fromTile: 0, toTile: 4, toastText: "+4", feedText: "+4" },
  ] });
  sync("RACE_ACTIVE", { game: game(4) });
  expect(state().playback.runners?.[0]?.position).toBe(0);
  vi.advanceTimersByTime(700);
  expect(state().playback.runners?.[0]?.position).toBe(0);
  vi.advanceTimersByTime(350);
  expect(state().playback.runners?.[0]?.position).toBe(1);
  sync("RACE_ACTIVE", { game: game(4) });
  expect(state().playback.runners?.[0]?.position).toBe(1);
  receive({ type: "MATCH_ABORTED", reason: "NOT_ENOUGH_PLAYERS", message: "Partida cancelada" });
  sync("MATCH_ABORTED");
  expect(vi.getTimerCount()).toBe(0);
  expect(state().playback.feed).toEqual([]);
});

it("la presentación sigue el evento del servidor sin requerir síntesis disponible", () => {
  receive(card);
  vi.advanceTimersByTime(10_000);
  expect(state().card).toBe(card);
  receive({ type: "MATCH_ABORTED", reason: "NOT_ENOUGH_PLAYERS", message: "Partida cancelada" });
  sync("MATCH_ABORTED");
  expect(state().card).toBeNull();
  expect(state().abortMessage).toBe("Partida cancelada");
});

it("omite locuciones que ya reproduce otra pestaña de la sala y libera la voz al saltar", async () => {
  const finished = vi.fn();
  const locks = {
    request: vi.fn(async (key: string, _options: unknown, run: (lock: unknown) => Promise<void> | void) => {
      await run(key.endsWith("ath_01") ? null : {});
      finished(key);
    }),
  };
  vi.stubGlobal("window", { navigator: { locks }, speechSynthesis: synth, SpeechSynthesisUtterance: Voice });
  vi.stubGlobal("SpeechSynthesisUtterance", Voice);
  sync("DRAFT_1_REVEAL");
  receive(card);
  expect(synth.speak).not.toHaveBeenCalled();
  receive({ ...card, cardIndex: 1, athleteId: "ath_02" });
  expect(synth.speak).toHaveBeenCalledOnce();
  expect(synth.cancel).not.toHaveBeenCalled();
  receive({ type: "REVEAL_SKIPPED", draftNumber: 1 });
  await Promise.resolve();
  expect(synth.cancel).toHaveBeenCalledOnce();
  expect(finished).toHaveBeenCalledWith("caos.tts.AZUL.1.1.ath_02");
});

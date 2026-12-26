import {
  allowsEmotes, athletes, tournamentConfig, uiTheme, type AthleteId, type ClientCommand, type Emote, type ServerEvent,
} from "@olimpiadas/shared";
import { io, type Socket } from "socket.io-client";
import { create } from "zustand";
import { AnimationQueue, idlePlayback, type Playback } from "../services/animationQueue.js";
import { announceAthlete, cancelSpeech, unlockAudio } from "../services/tts.js";
import { playCue, playIntro, playPower, setSoundMuted, silenceSounds } from "../services/audio.js";
import { observeActivity } from "../services/activity.js";
import { music, readMute, saveMute } from "../services/music.js";
import { isPassive, playerLabel, readRoom, type EventOf, type Room } from "./room.js";
import { readSession, saveSession } from "./session.js";
import { syncProgress } from "./progress.js";
import { beginCooldown, resetReactions, showReaction } from "./reactions.js";

type Receipt = { ok: true } | { ok: false; code: string };
type CommandArgs = [command: ClientCommand, ack: (reply: Receipt) => void]
  | [activity: Extract<ClientCommand, { type: "PLAYER_ACTIVITY" | "SEND_EMOTE" }>];
type Client = Socket<{ event: (event: ServerEvent) => void },
  { command: (...args: CommandArgs) => void }>;

interface State {
  status: "connecting" | "ready" | "offline";
  pending: ClientCommand["type"] | null;
  muted: boolean;
  musicMuted: boolean;
  sprint: boolean;
  notice: { text: string } | null;
  room: Room | null;
  order: EventOf<"ORDER_ROLL_PROMPT"> | null;
  turn: EventOf<"DRAFT_TURN_CHANGED"> | null;
  card: EventOf<"REVEAL_CARD_SHOW"> | null;
  zoom: AthleteId | null;
  playback: Playback;
  liveRolls: string[];
  celebrating: boolean;
  warning: { until: number; pausedAt?: number } | null;
  abortMessage: string;
}

const empty = {
  room: null, order: null, turn: null, card: null, zoom: null,
  warning: null, pending: null, abortMessage: "", playback: idlePlayback, liveRolls: [], celebrating: false,
};

export const useGame = create<State>(() => ({
  ...empty, status: "connecting", muted: readMute("effects", !tournamentConfig.revealConfig.ttsEnabledByDefault),
  musicMuted: readMute("music"), sprint: false, notice: null,
}));

const { getState: get, setState: set } = useGame;
setSoundMuted(get().muted);
music.setMuted(get().musicMuted);
useGame.subscribe((now, before) => {
  if (now.muted !== before.muted) {
    setSoundMuted(now.muted);
    saveMute("effects", now.muted);
  }
  if (now.musicMuted !== before.musicMuted) {
    music.setMuted(now.musicMuted);
    saveMute("music", now.musicMuted);
  }
});
const animations = new AnimationQueue(playback => set({ playback }), () => {
  if (!get().muted) playPower();
}, playCue, showReaction);
let rollTimer: ReturnType<typeof setTimeout> | undefined;
function orderFeedback(rolls: Record<string, number>) {
  const { diceRollSpin, diceResultHold } = uiTheme.animationTimingsMs;
  // Una ronda simultánea suena una sola vez, aunque incluya seis dados.
  if (!get().liveRolls.length) playCue({ type: "spin", duration: diceRollSpin });
  clearTimeout(rollTimer);
  set({ liveRolls: Object.keys(rolls) });
  rollTimer = setTimeout(() => {
    playCue({ type: "result", values: Object.values(rolls) });
    rollTimer = setTimeout(() => set({ liveRolls: [] }), diceResultHold);
  }, diceRollSpin);
}

function stopFeedback() {
  resetReactions();
  clearTimeout(rollTimer);
  silenceSounds();
  set({ liveRolls: [], celebrating: false });
  clearPlayback();
}
let stagedSteps: EventOf<"ANIMATION_BATCH">["steps"] = [];
function clearPlayback() {
  stagedSteps = [];
  animations.clear();
}
let socket: Client;
let auth = readSession();

export function notify(text: string) {
  set({ notice: { text } });
}

export function zoom(id: AthleteId | null) {
  set({ zoom: id });
}

function narrateCard() {
  const { room, card, muted } = get();
  if (!card || muted) return;
  const athlete = athletes.find(a => a.id === card.athleteId);
  if (athlete) announceAthlete(athlete, [room?.roomCode, card.draftNumber, card.cardIndex, card.athleteId].join("."));
}

export function toggleMusic() {
  set({ musicMuted: !get().musicMuted });
}

export function toggleMute() {
  const muted = !get().muted;
  set({ muted });
  if (muted) {
    cancelSpeech();
  }
  else {
    unlockAudio();
    narrateCard();
  }
}

function resetSession(message?: string) {
  stopFeedback();
  auth = undefined;
  saveSession();
  cancelSpeech();
  set({ ...empty, notice: message ? { text: message } : null });
}

function sync(event: EventOf<"ROOM_STATE_SYNC">) {
  const { room, sessionToken } = readRoom(event);
  syncProgress(room);
  if (sessionToken) {
    stopFeedback();
    const { emoteWaitMs } = event.payload as { emoteWaitMs?: number };
    if (emoteWaitMs) beginCooldown(emoteWaitMs);
    auth = { roomCode: room.roomCode, sessionToken };
    saveSession(auth);
  }
  const prev = get();
  const changed = prev.room?.phase !== room.phase;
  const celebrating = room.phase === "TOURNAMENT_PODIUM" && !sessionToken &&
    (prev.celebrating || prev.room?.phase === "RACE_RESULTS");
  if (celebrating && !prev.celebrating) playCue({ type: "victory" });
  if (changed && prev.card) cancelSpeech();
  if (room.phase === "RACE_ACTIVE" || room.phase === "RACE_RESULTS") {
    const race = room.phase === "RACE_ACTIVE" ? room.game.race : room.game.raceResults.at(-1)!.race;
    const before = prev.room?.phase === "RACE_ACTIVE" ? prev.room.game.race : race;
    if (stagedSteps.length) animations.enqueue({
      steps: stagedSteps, before: before.runners, after: race.runners, originId: before.activePlayerId,
      chaosEvent: before.chaosEvent, roundNumber: before.roundNumber,
      labels: Object.fromEntries((prev.room?.players ?? room.players).map(p => [p.playerId, playerLabel(p)])),
      scores: Object.fromEntries((prev.room?.players ?? room.players).map(p => [p.playerId, p.totalPoints])),
    });
    stagedSteps = [];
  } else if (changed) clearPlayback();
  let warning = prev.warning;
  if (room.phase === "MATCH_ABORTED" || room.phase === "LOBBY" ||
      prev.room?.self.lastInteractionAt !== room.self.lastInteractionAt) warning = null;
  if (warning && changed) {
    if (isPassive(room)) warning = { ...warning, pausedAt: warning.pausedAt ?? Date.now() };
    else if (warning.pausedAt !== undefined) warning = { until: warning.until + Date.now() - warning.pausedAt };
  }
  // El servidor puede pausar una alerta ya emitida durante una decisión o una animación.
  const { afkSecondsRemaining } = event.payload as { afkSecondsRemaining?: number | null };
  if (afkSecondsRemaining !== undefined) {
    warning = afkSecondsRemaining ? { until: Date.now() + afkSecondsRemaining * 1000 } : null;
  }
  const available = room.phase === "DRAFT_1_PICKING" || room.phase === "DRAFT_2_PICKING"
    ? room.game.draft.remainingPool : [];
  set({
    room, status: "ready", warning, celebrating,
    zoom: prev.zoom && available.includes(prev.zoom) ? prev.zoom : null,
    ...(changed && { card: null, order: null, turn: null }),
  });
}

// El orden de los mensajes importa. Las confirmaciones y la revelación preceden a la nueva vista.
export function receive(event: ServerEvent) {
  const { room, card, zoom } = get();
  switch (event.type) {
    case "ROOM_STATE_SYNC": return sync(event);
    case "EMOTE":
      if (room && allowsEmotes(room.phase) && room.players.some(p => p.playerId === event.playerId)) {
        showReaction(event);
        if (room.self.playerId === event.playerId) {
          const updated = { ...room, emotesSent: (room.emotesSent ?? 0) + 1 };
          syncProgress(updated);
          set({ room: updated });
        }
      }
      break;
    case "ANIMATION_BATCH":
      // El siguiente sync incluye el destino de todos los pasos y el plazo para la acción siguiente.
      stagedSteps.push(...event.steps);
      break;
    case "ORDER_ROLL_PROMPT": return set({ order: event });
    case "ORDER_ROLL_PRIVATE":
      if (room?.phase === "RACE_RESULTS" && room.game.dice &&
          room.game.dice.rollRounds.length + 1 === event.roundNumber) {
        orderFeedback({ [room.self.playerId]: event.value });
        set({ room: { ...room, game: { ...room.game, ownRoll: event.value } } });
      } else if (room && (room.phase === "DRAFT_1_ORDER_ROLL" || room.phase === "DRAFT_2_ORDER_ROLL" ||
          room.phase === "RACE_1_ORDER_ROLL") && room.game.dice.rollRounds.length + 1 === event.roundNumber) {
        orderFeedback({ [room.self.playerId]: event.value });
        set({ room: { ...room, game: { ...room.game, ownRoll: event.value } } });
      }
      break;
    case "ORDER_ROLL_RESULT":
      orderFeedback(event.rolls);
      return set({ order: null });
    case "REVEAL_CARD_SHOW": {
      if (card?.draftNumber === event.draftNumber && card.cardIndex === event.cardIndex &&
          card.athleteId === event.athleteId) return;
      set({ card: event });
      narrateCard();
      break;
    }
    case "REVEAL_SKIPPED":
      cancelSpeech();
      return set({ card: null });
    case "DRAFT_TURN_CHANGED": return set({ turn: event });
    case "DRAFT_PICK_CONFIRMED": {
      const owner = room?.players.find(p => p.playerId === event.playerId);
      if (zoom === event.athleteId) {
        set({ zoom: null });
        if (owner && owner.playerId !== room?.self.playerId) notify("Elegido por " + owner.name);
      }
      if (event.autoPicked && owner?.playerId === room?.self.playerId) notify("Tiempo agotado · Atleta asignado");
      break;
    }
    case "RACE_LINEUP_REVEALED":
      if (!get().muted) playIntro();
      return set({ zoom: null });
    case "AFK_WARNING": return set({ warning: { until: Date.now() + event.secondsRemaining * 1000 } });
    case "AFK_CLEARED": return set({ warning: null });
    case "HOST_CHANGED": {
      const host = room?.players.find(p => p.playerId === event.newHostPlayerId);
      if (host) notify(host.playerId === room?.self.playerId ? "Ahora eres el anfitrión" : host.name + " dirige la sala");
      break;
    }
    case "PLAYER_KICKED_AFK":
    case "PLAYER_LEFT": {
      const kicked = event.type === "PLAYER_KICKED_AFK";
      if (room?.self.playerId === event.playerId) {
        resetSession(kicked ? "Has salido de la sala por inactividad" : undefined);
      } else notify(event.playerName + (kicked ? " salió por inactividad" : " salió de la sala"));
      break;
    }
    case "MATCH_ABORTED":
      stopFeedback();
      cancelSpeech();
      return set({ abortMessage: event.message, zoom: null, warning: null, notice: null });
    case "ERROR_NOTICE":
      if (event.code === "INVALID_SESSION" || event.code === "NO_SESSION") {
        resetSession("No se pudo recuperar el asiento. Vuelve a entrar en una sala.");
      } else notify(event.message);
      break;
  }
}

export function connect() {
  socket = io({ autoConnect: false, auth: callback => callback(auth ?? {}) });
  const activity = observeActivity({
    playerId: () => {
      const { room } = get();
      return room?.phase === "MATCH_ABORTED" ? undefined : room?.self.playerId;
    },
    dismiss: () => { if (get().warning) set({ warning: null }); },
    ping: () => {
      if (!socket.connected || get().status !== "ready") return false;
      // La presencia no ocupa el canal de confirmación de una acción de juego.
      socket.emit("command", { type: "PLAYER_ACTIVITY" });
      return true;
    },
  });
  socket.on("event", event => {
    receive(event);
    if (event.type === "ROOM_STATE_SYNC") activity.flush();
  });
  socket.on("connect", () => {
    // Con token esperamos la vista privada antes de habilitar los controles.
    if (!auth) set({ status: "ready" });
  });
  socket.on("connect_error", () => set({ status: "offline" }));
  socket.on("disconnect", reason => {
    stopFeedback();
    cancelSpeech();
    set({ status: "offline", pending: null, card: null, order: null, turn: null });
    if (reason === "io server disconnect" && !auth) socket.connect();
  });
  const close = () => socket.disconnect();
  const resume = () => socket.connect();
  window.addEventListener("pagehide", close);
  window.addEventListener("pageshow", resume);
  socket.connect();
  return () => {
    activity.dispose();
    window.removeEventListener("pagehide", close);
    window.removeEventListener("pageshow", resume);
    socket.removeAllListeners();
    socket.disconnect();
    stopFeedback();
    cancelSpeech();
  };
}

export function sendEmote(emote: Emote) {
  const { status, room } = get();
  if (!socket?.connected || status !== "ready" || !room || !allowsEmotes(room.phase) || !beginCooldown()) return;
  socket.emit("command", { type: "SEND_EMOTE", emote });
  set({ warning: null });
}

export function send(command: ClientCommand) {
  if (command.type === "SEND_EMOTE") return sendEmote(command.emote);
  if (!socket?.connected || get().status !== "ready" || get().pending) return;
  set({ pending: command.type });
  // Ninguna acción de una ventana anterior debe enviarse al recuperar la red.
  socket.timeout(6000).emit("command", command, (error, receipt) => {
    if (get().pending !== command.type) return;
    set({ pending: null });
    if (error) {
      if (socket.connected) notify("Sin respuesta del servidor. Inténtalo de nuevo.");
      return;
    }
    if (receipt.ok && command.type === "PING_ALIVE") set({ warning: null });
  });
}

export function useReady() {
  return useGame(s => s.status === "ready" && !s.pending);
}

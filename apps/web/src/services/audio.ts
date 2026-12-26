import type { Emote } from "@olimpiadas/shared";
import { music } from "./music.js";

// Un único contexto para toda la sala. Solo se crea durante un gesto del usuario.
let context: AudioContext | undefined;
let muted = false;
const voices = new Set<AudioScheduledSourceNode>();

export function setSoundMuted(value: boolean) {
  muted = value;
  if (value) silenceSounds();
}

export function unlockSounds() {
  if (typeof window === "undefined") return;
  const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Audio) return;
  try {
    context ??= new Audio();
    music.attach(context);
    if (context.state !== "running") void context.resume().catch(() => {});
  } catch { /* La partida también funciona con el audio bloqueado. */ }
}

export function silenceSounds() {
  for (const voice of voices) voice.stop();
  voices.clear();
}

function envelopeFor(ctx: AudioContext, voice: AudioScheduledSourceNode, start: number, duration: number, volume: number) {
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(volume, start + .006);
  envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
  voice.connect(envelope);
  envelope.connect(ctx.destination);
  voices.add(voice);
  voice.onended = () => {
    voices.delete(voice);
    voice.disconnect();
    envelope.disconnect();
  };
  voice.start(start);
  voice.stop(start + duration);
}

function tone(hz: number, volume: number, duration: number, delay = 0, endHz = hz, type: OscillatorType = "sine") {
  if (muted || context?.state !== "running") return;
  const start = context.currentTime + delay;
  const voice = context.createOscillator();
  voice.type = type;
  voice.frequency.setValueAtTime(hz, start);
  if (endHz !== hz) voice.frequency.exponentialRampToValueAtTime(endHz, start + duration);
  envelopeFor(context, voice, start, duration, volume);
}

let noise: AudioBuffer | undefined;
function noiseBurst(duration: number, volume: number, delay = 0) {
  if (muted || context?.state !== "running") return;
  if (!noise) {
    noise = context.createBuffer(1, Math.ceil(context.sampleRate * .4), context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const source = context.createBufferSource();
  source.buffer = noise;
  envelopeFor(context, source, context.currentTime + delay, duration, volume);
}

const reactionSounds: Record<Emote, () => void> = {
  "😂": () => [0, .085, .17].forEach((t, i) => tone(480 + i * 85, .045, .078, t, 270)),
  "💀": () => tone(194, .064, .32, 0, 48, "triangle"),
  "🤡": () => { tone(387, .028, .13, 0, 411, "square"); tone(303, .032, .17, .11, 258, "triangle"); },
  "🔥": () => { noiseBurst(.09, .039); tone(610, .038, .18, 0, 1510, "triangle"); },
  "👏": () => [0, .12].forEach(t => { noiseBurst(.065, .075, t); tone(820, .032, .05, t, 240); }),
  "🤬": () => [0, .08, .16].forEach(t => tone(128, .028, .105, t, 83, "sawtooth")),
};

export type SoundCue =
  | { type: "sprint" | "achievement" }
  | { type: "emote"; emote: Emote }
  | { type: "spin"; duration: number }
  | { type: "result"; values: number[] }
  | { type: "hop"; index: number; direction: number }
  | { type: "chaos" | "bomb" | "return" | "swap" | "warp" | "trip" | "coin" | "turbo" | "victory" };

// Los retardos se programan en el reloj de audio. Silenciar detiene también las notas futuras.
export function playCue(cue: SoundCue) {
  if (muted || context?.state !== "running") return;
  switch (cue.type) {
    case "sprint":
      music.duck(.32);
      tone(740, .048, .11, 0, 932, "triangle");
      tone(1109, .044, .24, .12, 1245, "triangle");
      break;
    case "achievement":
      music.duck(.5);
      [554, 831, 1047, 1397].forEach((hz, i) => tone(hz, .047, .32, i * .074));
      break;
    case "emote": reactionSounds[cue.emote](); break;
    case "chaos":
      for (let i = 0; i < 3; i++) {
        tone(305, .042, .22, i * .42, 565, "triangle");
        tone(565, .038, .2, i * .42 + .21, 305);
      }
      tone(760, .052, .38, 1.28, 1024);
      break;
    case "spin":
      for (let i = 0; i < 8; i++) tone(1050 + (i % 3) * 145, .043, .033, i * cue.duration / 8000, 280, "triangle");
      break;
    case "result":
      tone(280, .06, .09, 0, 110);
      if (cue.values.includes(6)) {
        music.duck(.34);
        [659, 831, 988, 1319].forEach((hz, i) => tone(hz, .06, .18, i * .055, hz * 1.01, "triangle"));
      }
      if (cue.values.includes(1)) {
        tone(305, .048, .145, 0, 262, "sawtooth");
        tone(244, .041, .21, .13, 118, "sawtooth");
      }
      break;
    case "hop": {
      const pitch = 420 * 2 ** (cue.direction * Math.min(cue.index, 14) / 18);
      tone(pitch, .048, .073, 0, pitch * 1.65);
      break;
    }
    case "bomb": music.duck(.55); noiseBurst(.4, .11); tone(155, .16, .43, 0, 36, "triangle"); break;
    case "return": tone(1470, .057, .61, 0, 94); break;
    case "swap":
      tone(135, .055, .39, 0, 1800, "triangle");
      tone(1850, .049, .36, .21, 145, "triangle");
      break;
    case "warp":
      for (let i = 0; i < 4; i++) tone(280 + i * 120, .043, .32, i * .065, 1960 - i * 90);
      break;
    case "trip":
      tone(530, .05, .13, 0, 1230);
      tone(1230, .055, .19, .12, 144);
      tone(138, .09, .16, .27, 47, "triangle");
      break;
    case "coin":
      tone(988, .054, .16);
      tone(1480, .05, .34, .075);
      break;
    case "turbo":
      tone(144, .055, .35, 0, 1120, "triangle");
      tone(225, .03, .31, .06, 1700);
      break;
    case "victory":
      music.duck(1.3);
      [392, 587, 784, 988, 1175, 1568].forEach((hz, i) => {
        tone(hz, .069, i < 4 ? .225 : .75, i * .116, hz, "triangle");
        tone(hz / 2, .039, .4, i * .116);
      });
      break;
  }
}

export function playIntro() {
  tone(523.25, .055, .32);
  tone(659.25, .045, .34, .085);
  tone(784, .05, .46, .17);
}

export function playPower() {
  if (!muted && context?.state === "running") music.duck(.42);
  tone(320, .05, .035);
  tone(880, .075, .52);
  tone(1760, .018, .27, .008);
}

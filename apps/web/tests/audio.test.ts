import { afterEach, expect, it, vi } from "vitest";
import { emotes } from "@olimpiadas/shared";
import { playCue, playIntro, playPower, silenceSounds, unlockSounds, type SoundCue } from "../src/services/audio.js";
import { toggleMute, useGame } from "../src/store/gameStore.js";

const param = () => ({
  setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(),
});
const node = () => ({
  connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), frequency: param(),
});
const voices: ReturnType<typeof node>[] = [];
class FakeContext {
  state = "running";
  currentTime = 10;
  sampleRate = 48000;
  createOscillator() {
    const source = node();
    voices.push(source);
    return source;
  }
  createBufferSource() { return this.createOscillator(); }
  createBuffer(_: number, size: number) { return { getChannelData: () => new Float32Array(size) }; }
  createGain() { return { ...node(), gain: param() }; }
}

afterEach(() => {
  silenceSounds();
  useGame.setState({ muted: false });
  vi.unstubAllGlobals();
  voices.length = 0;
});

it("🔇 corta las voces programadas e impide crear nuevos sonidos de dado, pasos, casillas y podio", () => {
  vi.stubGlobal("window", { AudioContext: FakeContext });
  useGame.setState({ muted: false });
  unlockSounds();
  const cues: SoundCue[] = [
    { type: "spin", duration: 700 }, { type: "result", values: [1,6] },
    { type: "hop", index: 0, direction: 1 }, { type: "bomb" }, { type: "return" }, { type: "swap" },
    { type: "warp" }, { type: "trip" }, { type: "coin" }, { type: "turbo" }, { type: "victory" },
  ];
  for (const cue of cues) {
    const before = voices.length;
    playCue(cue);
    expect(voices.length, cue.type).toBeGreaterThan(before);
  }
  expect(voices.some(v => v.start.mock.calls[0]![0] > 10)).toBe(true);
  toggleMute();
  for (const voice of voices) expect(voice.stop).toHaveBeenLastCalledWith();
  const count = voices.length;
  cues.forEach(playCue);
  playIntro();
  playPower();
  expect(voices).toHaveLength(count);
  toggleMute();
  playCue({ type: "victory" });
  expect(voices.length).toBeGreaterThan(count);
});

it("los seis sonidos de reacción se distinguen, se cortan y respetan el silencio global", () => {
  vi.stubGlobal("window", { AudioContext: FakeContext });
  useGame.setState({ muted: false });
  unlockSounds();
  const signatures = emotes.map(emote => {
    const from = voices.length;
    playCue({ type: "emote", emote });
    expect(voices.length).toBeGreaterThan(from);
    return JSON.stringify(voices.slice(from).map(v => v.frequency.setValueAtTime.mock.calls));
  });
  expect(new Set(signatures).size).toBe(6);
  toggleMute();
  const count = voices.length;
  for (const voice of voices) expect(voice.stop).toHaveBeenLastCalledWith();
  for (const emote of emotes) playCue({ type: "emote", emote });
  expect(voices).toHaveLength(count);
});

it("los pasos suben de tono al avanzar y bajan al retroceder", () => {
  vi.stubGlobal("window", { AudioContext: FakeContext });
  unlockSounds();
  const pitch = (index: number, direction: number) => {
    playCue({ type: "hop", index, direction });
    return voices.at(-1)!.frequency.setValueAtTime.mock.calls[0]![0];
  };
  expect(pitch(2, 1)).toBeGreaterThan(pitch(1, 1));
  expect(pitch(2, -1)).toBeLessThan(pitch(1, -1));
});

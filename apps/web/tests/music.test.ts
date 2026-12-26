import { afterEach, expect, it, vi } from "vitest";
import { ArcadeMusic, readMute, tempos } from "../src/services/music.js";
import { playCue, setSoundMuted, unlockSounds } from "../src/services/audio.js";
import { themeFor } from "../src/services/soundtrack.js";
import { idlePlayback } from "../src/services/animationQueue.js";
import { toggleMusic, toggleMute, useGame } from "../src/store/gameStore.js";
import type { RoomAt, Runner } from "../src/store/room.js";

function fakeAudio() {
  const starts: number[] = [];
  const gain = {
    setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn(),
  };
  const ctx = {
    state: "running", currentTime: 0,
    createGain: () => ({ connect: vi.fn(), disconnect: vi.fn(), gain }),
    createOscillator: () => ({
      connect: vi.fn(), disconnect: vi.fn(), frequency: gain,
      start: (at: number) => starts.push(at), stop: vi.fn(),
    }),
  };
  return { ctx, starts, gain };
}

afterEach(() => {
  useGame.setState(useGame.getInitialState(), true);
  setSoundMuted(false);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("sigue el salto del rival en la pista, mantiene el sprint al retroceder y para al primer cruce", () => {
  const rival = { playerId: "b", position: 26 } as Runner;
  const room = { phase: "RACE_ACTIVE", sprintStarted: true, game: { race: { runners: [rival] } } } as RoomAt<"RACE_ACTIVE">;
  const frame = { status: "ready", room, playback: idlePlayback, sprint: false } as const;
  const at = (position: number, sprint = false) => themeFor({
    ...frame, playback: { ...idlePlayback, runners: [{ ...rival, position }] }, sprint,
  });
  expect(themeFor({ ...frame, room: null })).toBe("lobby");
  expect(at(0)).toBe("race");
  expect(at(23)).toBe("race");
  expect(at(24)).toBe("sprint");
  expect(at(0, true)).toBe("sprint");
  expect(at(30, true)).toBe("silent");
  expect(themeFor(frame)).toBe("sprint");
  expect(themeFor({ ...frame, status: "offline" })).toBe("silent");
  expect(themeFor({ ...frame, room: { phase: "TOURNAMENT_PODIUM" } as RoomAt<"TOURNAMENT_PODIUM"> })).toBe("celebration");
  expect(tempos.lobby).toBe(108);
  expect(tempos.sprint).toBe(tempos.race * 1.25);
});

it("programa sobre el reloj de audio sin acumular retraso, atenúa y libera el intervalo único", () => {
  vi.useFakeTimers();
  const { ctx, starts, gain } = fakeAudio();
  const music = new ArcadeMusic();
  music.setTheme("race");
  music.attach(ctx as unknown as AudioContext);
  music.setTheme("race");
  expect(vi.getTimerCount()).toBe(1);
  expect(starts[0]).toBeCloseTo(.035);
  ctx.currentTime = .2;
  vi.advanceTimersByTime(40);
  expect(starts.at(-1)).toBeCloseTo(.035 + 30 / 128);
  const count = starts.length;
  ctx.currentTime = 600;
  vi.advanceTimersByTime(40);
  expect(starts.length - count).toBeLessThanOrEqual(3);
  expect(starts.slice(count).every(t => t >= 600 && t <= 600.13)).toBe(true);
  music.setTheme("sprint");
  expect(vi.getTimerCount()).toBe(1);
  music.duck(.5);
  expect(gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 600.5, expect.any(Number));
  music.setTheme("celebration");
  const before = starts.length;
  ctx.currentTime += 1;
  vi.advanceTimersByTime(40);
  expect(starts).toHaveLength(before);
  music.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

it("visibilitychange pausa el secuenciador y reanuda únicamente si hay música", () => {
  vi.useFakeTimers();
  const page = Object.assign(new EventTarget(), { hidden: false });
  const visibility = (hidden: boolean) => {
    page.hidden = hidden;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  const music = new ArcadeMusic();
  const cleanup = music.observeVisibility(page as unknown as Document);
  music.attach(fakeAudio().ctx as unknown as AudioContext);
  music.setTheme("lobby");
  expect(vi.getTimerCount()).toBe(1);
  visibility(true);
  expect(vi.getTimerCount()).toBe(0);
  visibility(false);
  expect(vi.getTimerCount()).toBe(1);
  music.setMuted(true);
  visibility(true);
  visibility(false);
  expect(vi.getTimerCount()).toBe(0);
  cleanup();
  music.dispose();
});

it("persiste cada canal por separado y tolera la ausencia de Web Audio y preferencias corruptas", () => {
  const db = new Map<string, string>();
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: db.get.bind(db), setItem: db.set.bind(db) });
  expect(unlockSounds).not.toThrow();
  useGame.setState({ muted: false, musicMuted: false });
  toggleMusic();
  expect(readMute("music")).toBe(true);
  expect(readMute("effects")).toBe(false);
  toggleMute();
  toggleMusic();
  expect(readMute("music")).toBe(false);
  expect(readMute("effects")).toBe(true);
  db.set("caos.muted.effects", "corrupto");
  expect(readMute("effects")).toBe(false);
});

it("los avisos de sprint y de logro solo dependen del silencio de efectos", () => {
  const { ctx, starts } = fakeAudio();
  vi.stubGlobal("window", { AudioContext: class { constructor() { return ctx; } } });
  unlockSounds();
  toggleMusic();
  for (const type of ["sprint", "achievement"] as const) {
    setSoundMuted(true);
    const count = starts.length;
    playCue({ type });
    expect(starts).toHaveLength(count);
    setSoundMuted(false);
    playCue({ type });
    expect(starts.length).toBeGreaterThan(count);
  }
});

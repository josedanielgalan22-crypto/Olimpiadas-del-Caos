import { uiTheme, type AnimationStep } from "@olimpiadas/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AnimationQueue, idlePlayback, type Playback } from "../src/services/animationQueue.js";
import type { Runner } from "../src/store/room.js";
import { places, tilePoint } from "../src/components/trackLayout.js";

const runner: Runner = {
  playerId: "a", athleteId: "ath_01", position: 0, lastPositionSeq: 0, finished: false, finishRank: null,
  isTripped: false, isEliminated: false, eliminatedOrder: null, attachedToPlayerId: null, bonusPoints: 0,
};
const step = (stepId: string, kind: AnimationStep["kind"]): AnimationStep =>
  ({ stepId, kind, actorPlayerId: "a", toastText: stepId, feedText: stepId });
const end = { ...runner, position: 2, lastPositionSeq: 1 };
const batch = { before: [runner], after: [end], originId: "a", scores: { a: 2 } };
const times = uiTheme.animationTimingsMs;
let frame: Playback;
let queue: AnimationQueue;

beforeEach(() => {
  vi.useFakeTimers();
  frame = idlePlayback;
  queue = new AnimationQueue(f => { frame = f; });
});
afterEach(() => { queue.clear(); vi.useRealTimers(); });

it("serializa dos lotes, conserva el origen y respeta cada intervalo del tema sin mutar el servidor", () => {
  queue.enqueue({ ...batch, steps: [step("1", "DICE_ROLLED"), { ...step("2", "RUNNER_MOVED"), fromTile: 0, toTile: 2 }] });
  queue.enqueue({ ...batch, before: [end], steps: [step("3", "TILE_TRIGGERED"), step("4", "POWER_TRIGGERED")] });
  vi.advanceTimersByTime(times.diceRollSpin - 1);
  expect(frame.step?.stepId).toBe("1");
  expect(frame.rolling).toBe(true);
  expect(frame.feed).toEqual([]);
  expect(frame.toasts).toEqual([]);
  expect(frame.runners?.[0]?.position).toBe(0);
  vi.advanceTimersByTime(1);
  expect(frame.rolling).toBe(false);
  expect(frame.feed[0]?.stepId).toBe("1");
  vi.advanceTimersByTime(times.diceResultHold - 1);
  expect(frame.runners?.[0]?.position).toBe(0);
  vi.advanceTimersByTime(1);
  expect(frame.runners?.[0]?.position).toBe(1);
  vi.advanceTimersByTime(times.stepMovePerTile);
  expect(frame.runners?.[0]?.position).toBe(2);
  expect(frame.step?.stepId).toBe("2");
  vi.advanceTimersByTime(times.stepMovePerTile);
  expect(frame.step?.stepId).toBe("3");
  vi.advanceTimersByTime(times.tileEffectPause);
  expect(frame.step?.stepId).toBe("4");
  vi.advanceTimersByTime(times.powerFxDuration);
  expect(frame.step).toBeNull();
  expect(frame.runners).toBeNull();
  expect(runner.position).toBe(0);
});

it("encola avisos de 3 segundos entre lotes y solo emite un sonido al entrar cada uno", () => {
  const sound = vi.fn();
  queue = new AnimationQueue(f => { frame = f; }, sound);
  const powers = ["ath_02", "ath_04", "ath_28"].map(athleteId => ({
    ...step(athleteId, "POWER_TRIGGERED"), athleteId,
  }));
  queue.enqueue({ ...batch, steps: [step("0", "DICE_ROLLED"), ...powers.slice(0, 2)] });
  queue.enqueue({ ...batch, steps: [powers[2]!] });
  vi.advanceTimersByTime(1049);
  expect(frame.powerNotice).toBeUndefined();
  expect(sound).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  for (const [i, power] of powers.entries()) {
    expect(sound).toHaveBeenCalledTimes(i + 1);
    expect(frame.powerNotice).toBe(power);
    vi.advanceTimersByTime(2999);
    expect(frame.powerNotice).toBe(power);
    vi.advanceTimersByTime(1);
  }
  expect(frame.powerNotice).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  queue.enqueue({ ...batch, steps: powers });
  vi.advanceTimersByTime(1900);
  queue.clear();
  vi.runAllTimers();
  expect(sound).toHaveBeenCalledTimes(4);
  expect(frame).toEqual(idlePlayback);
});

it("retira cada toast tras 1800 ms, mantiene cinco entradas y cancela el trabajo pendiente al salir", () => {
  queue.enqueue({ ...batch, steps: Array.from("1234567", n => step(n, "POWER_TRIGGERED")) });
  vi.advanceTimersByTime(1799);
  expect(frame.toasts[0]?.stepId).toBe("1");
  vi.advanceTimersByTime(1);
  expect(frame.toasts[0]?.stepId).toBe("2");
  vi.advanceTimersByTime(times.powerFxDuration * 5 - 1800);
  expect(frame.feed.map(s => s.stepId)).toEqual(["6", "5", "4", "3", "2"]);
  queue.clear();
  expect(vi.getTimerCount()).toBe(0);
  expect(frame).toEqual(idlePlayback);
});

it("mantiene las estrellas hasta el paso de levantarse y registra la recuperación en la crónica", () => {
  queue.enqueue({ ...batch, steps: [step("1", "RUNNER_TRIPPED"), step("2", "RUNNER_STOOD_UP")] });
  vi.advanceTimersByTime(times.powerFxDuration - 1);
  expect(frame.runners?.[0]?.isTripped).toBe(true);
  vi.advanceTimersByTime(1);
  expect(frame.runners?.[0]?.isTripped).toBe(false);
  expect(frame.feed.map(s => s.kind)).toEqual(["RUNNER_STOOD_UP", "RUNNER_TRIPPED"]);
});

it("actualiza el marcador cuando llega la estrella y respeta el orden de eliminación", () => {
  queue.enqueue({ ...batch, steps: [
    { ...step("1", "POINTS_AWARDED"), deltaPoints: 3 },
    { ...step("2", "RUNNER_ELIMINATED"), targetPlayerIds: ["a"] },
  ] });
  expect(frame.scores?.a).toBe(2);
  expect(frame.runners?.[0]?.isEliminated).toBe(false);
  vi.advanceTimersByTime(times.powerFxDuration);
  expect(frame.scores?.a).toBe(5);
  expect(frame.runners?.[0]?.isEliminated).toBe(true);
  expect(batch.scores.a).toBe(2);
});

it("respeta el sentido de las tres rectas y da la delantera a la menor secuencia", () => {
  for (const [first, last] of [[0, 10], [11, 20], [21, 30]] as const) {
    const sign = first === 11 ? -1 : 1;
    expect(Math.sign(tilePoint(last).x - tilePoint(first).x)).toBe(sign);
    const a = { ...runner, position: first };
    const tokens = places([{ ...a, playerId: "b", lastPositionSeq: 4 }, a,
      { ...a, playerId: "c", attachedToPlayerId: "a" }, { ...a, playerId: "d", isEliminated: true }]);
    expect(tokens).toHaveLength(2);
    expect(tokens[0]?.runner.playerId).toBe("a");
    expect(tokens[0]?.attached?.playerId).toBe("c");
    expect(Math.sign(tokens[0]!.x - tokens[1]!.x)).toBe(sign);
  }
});

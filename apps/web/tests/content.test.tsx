import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { athletes, chaosEventIds, chaosEvents, chaosSpinMs, circuits, uiTheme, type AnimationStep } from "@olimpiadas/shared";
import { Bestiary, searchAthletes } from "../src/components/Bestiary.js";
import { powerNames, powerType } from "../src/components/PowerNotice.js";
import { MatchOptions } from "../src/components/MatchOptions.js";
import { ChaosWheel } from "../src/components/ChaosWheel.js";
import { AnimationQueue, idlePlayback, type Playback } from "../src/services/animationQueue.js";
import { playCue, setSoundMuted, unlockSounds } from "../src/services/audio.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setSoundMuted(false);
});

it("el álbum monta los 36 cromos con imágenes diferidas, numeración y fichas de poder", () => {
  const html = renderToStaticMarkup(<Bestiary close={() => {}}/>);
  expect(html.match(/<article /g)).toHaveLength(36);
  expect(html.match(/loading="lazy"/g)).toHaveLength(36);
  for (const a of athletes) {
    expect(html).toContain("/assets/athletes/" + a.id + ".png");
    expect(html).toContain("#" + a.id.slice(-2));
    expect(html).toContain(a.name);
    expect(html).toContain(a.fullDescription);
    expect(html).toContain(uiTheme.archetypes[a.archetype].label);
    expect(html).toContain(powerType(a));
    expect(html).toContain(powerNames[a.id]);
  }
});

it("filtra las seis categorías y combina búsqueda de atleta, título o efecto sin distinguir acentos", () => {
  expect(searchAthletes(" ")).toHaveLength(36);
  for (const a of new Set(athletes.map(a => a.archetype))) {
    const matches = searchAthletes("", a);
    expect(matches).toHaveLength(6);
    expect(matches.every(m => m.archetype === a)).toBe(true);
  }
  expect(searchAthletes("  metrONOMica ")[0]?.id).toBe("ath_02");
  expect(searchAthletes("Paso de metronomo", "SPEED")[0]?.id).toBe("ath_02");
  expect(searchAthletes("zancadilla", "SABOTAGE")[0]?.id).toBe("ath_14");
  expect(searchAthletes("interrumpe su avance", "SABOTAGE").some(a => a.id === "ath_14")).toBe(true);
  expect(searchAthletes("zancadilla", "REACTION")).toHaveLength(0);
});

it("los invitados reciben el circuito y el interruptor de la sala sin poder cambiarlos", () => {
  const html = renderToStaticMarkup(<MatchOptions host={false} settings={{ circuit: "board_mine", chaosEnabled: false }}/>);
  for (const id of circuits) expect(html).toContain('data-circuit="' + id + '"');
  expect(html).toContain('data-circuit="board_mine" aria-pressed="true"');
  expect(html).toContain('aria-checked="false"');
  expect(html.match(/disabled=""/g)).toHaveLength(5);
});

it("la ruleta ocupa 2200 ms entre movimientos y decisiones sin repetir su sonido al vaciar la cola", () => {
  vi.useFakeTimers();
  let frame: Playback = idlePlayback;
  const sound = vi.fn();
  const queue = new AnimationQueue(value => { frame = value; }, undefined, sound);
  const event = { actorPlayerId: "a", feedText: "alerta", toastText: "alerta" };
  const alert: AnimationStep = { ...event, stepId:"2", kind:"CHAOS_ALERT", roundNumber:3, chaosEvent:"GOLD" };
  queue.enqueue({ before:[], after:[], originId:"a", scores:{}, roundNumber:2, steps:[
    { ...event, stepId:"1", kind:"RUNNER_MOVED", fromTile:0, toTile:1 }, alert,
    { ...event, stepId:"3", kind:"DICE_ROLLED", diceValues:[6] },
  ] });
  expect(frame.roundNumber).toBe(2);
  vi.advanceTimersByTime(140);
  expect(frame.step).toBe(alert);
  expect(frame.chaosEvent).toBe("GOLD");
  expect(sound).toHaveBeenLastCalledWith({type:"chaos"});
  vi.advanceTimersByTime(chaosSpinMs - 1);
  expect(frame.step).toBe(alert);
  vi.advanceTimersByTime(1);
  expect(frame.step?.kind).toBe("DICE_ROLLED");
  queue.clear();
  vi.runAllTimers();
  expect(sound.mock.calls.filter(([s]) => s.type === "chaos")).toHaveLength(1);
  expect(frame).toEqual(idlePlayback);
});

it("la ruleta espera los avisos pendientes sin superponerlos ni repetirlos al salir", () => {
  vi.useFakeTimers();
  const sound = vi.fn();
  const queue = new AnimationQueue(() => {}, undefined, sound);
  const event = { actorPlayerId: "a", feedText: "aviso", toastText: "aviso" };
  queue.enqueue({ before:[], after:[], originId:"a", scores:{}, steps:[
    { ...event, stepId:"1", kind:"POWER_TRIGGERED" },
    { ...event, stepId:"2", kind:"POWER_TRIGGERED" },
    { ...event, stepId:"3", kind:"CHAOS_ALERT", roundNumber:3, chaosEvent:"GOLD" },
  ] });
  vi.advanceTimersByTime(5999);
  expect(sound).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(sound).toHaveBeenCalledWith({type:"chaos"});
  queue.clear();
  expect(vi.getTimerCount()).toBe(0);
});

it("representa los cuatro resultados posibles y respeta el silencio de la sirena", () => {
  for (const id of chaosEventIds) {
    const html = renderToStaticMarkup(<ChaosWheel round={3} event={id}/>);
    expect(html).toContain(chaosEvents[id].name);
    expect(html).toContain(chaosEvents[id].description);
  }
  const createOscillator = vi.fn();
  vi.stubGlobal("window", { AudioContext: class { state = "running"; createOscillator = createOscillator; } });
  unlockSounds();
  setSoundMuted(true);
  playCue({ type:"chaos" });
  expect(createOscillator).not.toHaveBeenCalled();
});

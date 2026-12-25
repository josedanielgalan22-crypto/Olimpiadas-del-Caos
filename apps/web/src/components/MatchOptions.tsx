import { useState } from "react";
import { Bot, Check, Flag, Zap } from "lucide-react";
import { circuits, boardFor, personalities, type BotPersonality, type CircuitId, type MatchSettings } from "@olimpiadas/shared";
import { send, useReady } from "../store/gameStore.js";

const circuitsUI: Record<CircuitId, [string, string]> = {
  board_chaos: ["🎲", "Alterna pista normal y Caos"],
  board_ice: ["❄️", "Hielo, resbalones y tropiezos"],
  board_mine: ["💣", "Bombas e intercambios"],
  board_turbo: ["⚡", "Impulsos, portales y puntos"],
};

export function AddBot() {
  const [personality, select] = useState<BotPersonality>("KAMIKAZE");
  const ready = useReady();
  return <div className="add-bot">
    <select aria-label="Personalidad del bot" value={personality} onChange={e => select(e.target.value as BotPersonality)}>
      {personalities.map(p => <option key={p} value={p}>{p.charAt(0) + p.slice(1).toLowerCase()}</option>)}
    </select>
    <button type="button" disabled={!ready} onClick={() => send({ type: "ADD_BOT", personality })}>
      <Bot size={19}/> Añadir bot
    </button>
  </div>;
}

export function MatchOptions({ host, settings = { circuit: "board_chaos", chaosEnabled: true } }: {
  host: boolean; settings?: MatchSettings;
}) {
  const ready = useReady();
  const { chaosEnabled, circuit } = settings;
  return <section className="match-options">
    <h2 className="subtitle"><Flag size={21}/>Circuito del torneo</h2>
    <div className="circuit-picker">
      {circuits.map(id => {
        const [icon, description] = circuitsUI[id];
        return <button key={id} data-circuit={id} aria-pressed={circuit === id} disabled={!host || !ready}
          onClick={() => send({ type: "SET_MATCH_SETTINGS", circuit: id, chaosEnabled })}>
          <span>{icon}</span>
          <strong>{id === "board_chaos" ? "Caos Clásico" : boardFor(id).name}</strong>
          <small>{description}</small>
          {circuit === id && <Check size={17} strokeWidth={4}/>}
        </button>;
      })}
    </div>
    <button className="chaos-toggle" role="switch" aria-checked={chaosEnabled} disabled={!host || !ready}
      onClick={() => send({ type: "SET_MATCH_SETTINGS", circuit, chaosEnabled: !chaosEnabled })}>
      <Zap size={24} fill="currentColor"/><span><b>Alerta de Caos</b>
        <small>Un efecto global cada 3 rondas, durante una ronda.</small></span><i/>
    </button>
  </section>;
}

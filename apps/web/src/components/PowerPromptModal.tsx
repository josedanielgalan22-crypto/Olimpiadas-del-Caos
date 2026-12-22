import { useState } from "react";
import { Map, Maximize2 } from "lucide-react";
import { uiTheme, type ActivePowerPrompt } from "@olimpiadas/shared";
import { playerLabel, type RoomAt } from "../store/room.js";
import { send, useReady } from "../store/gameStore.js";
import { athleteById } from "./AthleteCard.js";
import { Modal, Timer, useTimeLeft } from "./ui.js";

const hooks: Record<string, string> = {
  ON_RACE_START: "Salida", ON_TURN_START: "Inicio del turno", PRE_ROLL: "Antes de tirar",
  POST_ROLL: "Después de tirar", ON_SHARE_TILE: "Casilla compartida",
};

export function PowerPromptModal({ room, prompt }: {
  room: RoomAt<"RACE_ACTIVE">; prompt: ActivePowerPrompt;
}) {
  const ready = useReady();
  const [minimized, setMinimized] = useState(false);
  const left = useTimeLeft(room.deadline);
  if (prompt.targetPlayerId !== room.self.playerId) return null;
  const athlete = athleteById(prompt.athleteId);
  function toggle() {
    setMinimized(value => !value);
    send({ type: "PING_ALIVE" });
  }
  if (minimized) return <aside className="power-dock" aria-label="Decisión pendiente">
    <div><strong>{uiTheme.athleteVisuals[athlete.id].emoji} {athlete.name}</strong>
      <Timer deadline={room.deadline} total={uiTheme.sessionTimeoutsSeconds.powerDecision}/>
    </div>
    <button className="button gold" onClick={toggle}><Maximize2 size={17}/>Volver a decidir</button>
  </aside>;
  return <Modal title="Decisión de poder">
    <div className="power-title">{uiTheme.athleteVisuals[athlete.id].emoji} {athlete.name}</div>
    <div className="power-hook">{hooks[prompt.hook]}
      {prompt.hook === "POST_ROLL" && room.lastTurnRoll && " · Dado " + room.lastTurnRoll.baseRoll}
    </div>
    <Timer deadline={room.deadline} total={uiTheme.sessionTimeoutsSeconds.powerDecision}/>
    <h2>{prompt.promptText}</h2>
    <div className={"power-options " + (prompt.type === "PICK_NUMBER" ? "numbers" : "")}>
      {prompt.options.map(({ id, label }) => {
        const rival = room.players.find(p => p.playerId === id);
        return <button className={"button " + (id === "NO" || id === "SKIP_POWER" ? "light" : "purple")}
          key={id} disabled={!ready || !left}
          onClick={() => send({ type: "SUBMIT_POWER_DECISION", promptId: prompt.promptId, decision: id })}>
          {rival ? playerLabel(rival) : label}
        </button>;
      })}
    </div>
    <button className="text-button view-track" onClick={toggle}><Map size={19}/>Ver tablero</button>
  </Modal>;
}

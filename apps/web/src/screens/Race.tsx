import { useState } from "react";
import { Check, Flag, LockKeyhole } from "lucide-react";
import { raceBoard, tournamentConfig, uiTheme, type AthleteId } from "@olimpiadas/shared";
import { AthleteCard, athleteById } from "../components/AthleteCard.js";
import { Banner, Timer } from "../components/ui.js";
import { send, useGame, useReady } from "../store/gameStore.js";
import type { RoomAt } from "../store/room.js";
import { OrderResult } from "./Order.js";

export function Lineup({ room }: { room: RoomAt<"RACE_LINEUP_SELECT"> }) {
  const { players, raceResults, selection, confirmedIds } = room.game;
  const me = players.find(p => p.playerId === room.self.playerId)!;
  const [picked, setPicked] = useState<AthleteId>();
  const ready = useReady();
  const race = tournamentConfig.races[raceResults.length]!;
  const { boardId, name } = raceBoard(race.raceNumber, room.settings?.circuit);
  const board = boardId === "board_normal" ? "Clásico" : boardId === "board_chaos" ? "Caos" : name;
  const current = selection ?? picked;
  return <main className="stage">
    <Banner tag={"Carrera " + race.raceNumber + " · Tablero " + board}
      title={selection ? "Elección confirmada" : "Selección secreta"}>
      <p>1.º · {race.points.first} pts　 2.º · {race.points.second} {race.points.second === 1 ? "pt" : "pts"}</p>
      <Timer deadline={room.deadline} total={uiTheme.sessionTimeoutsSeconds.lineupSelect}/>
    </Banner>
    {race.raceNumber === 1 && <OrderResult room={room}/>}
    <div className="card-grid pool-4">
      {me.team.map(id => {
        const used = me.usedAthleteIds.includes(id);
        return <button key={id} disabled={used || !!selection} aria-pressed={id === current}
          onClick={() => setPicked(id)} aria-label={athleteById(id).name}>
          <AthleteCard id={id} selected={id === current} used={used}/>
        </button>;
      })}
    </div>
    <div className="lineup-info flex flex-col items-center gap-3 text-center">
      {selection ? <p><Check className="inline"/> Esperando al resto · {confirmedIds.length}/{players.length}</p> : <>
        <p>{current ? athleteById(current).fullDescription : "Elige un atleta. Todos se revelarán a la vez."}</p>
        <button className="button green" disabled={!current || !ready}
          onClick={() => current && send({ type: "SELECT_RACE_ATHLETE", athleteId: current })}>
          <LockKeyhole/>Confirmar elección
        </button>
      </>}
    </div>
  </main>;
}

export function Aborted() {
  const message = useGame(s => s.abortMessage);
  const ready = useReady();
  return <main className="stage">
    <div className="panel dialog-body">
      <Flag className="mx-auto" size={40}/>
      <h1>Partida cancelada</h1>
      <p>{message.replace(/^Partida cancelada: s/, "S") || "Se necesitan al menos 2 jugadores para continuar."}</p>
      <button className="button gold" disabled={!ready} onClick={() => send({ type: "LEAVE_MATCH" })}>Volver al menú</button>
    </div>
  </main>;
}

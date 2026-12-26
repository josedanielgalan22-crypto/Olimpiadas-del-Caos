import { useState, type CSSProperties } from "react";
import { raceIntroMs, tournamentConfig, uiTheme } from "@olimpiadas/shared";
import { Artwork, athleteById } from "../components/AthleteCard.js";
import { PlayerTitle, Timer } from "../components/ui.js";
import { Bubble, EmoteBar } from "../components/Reactions.js";
import { playerLabel, type RoomAt } from "../store/room.js";

export function RaceIntro({ room }: { room: RoomAt<"RACE_INTRO"> }) {
  const { turnOrder, assignments, raceNumber } = room.game;
  // Una reconexión a mitad de la presentación muestra todas las cartas de inmediato.
  const [enter] = useState(() => (room.deadline ?? 0) - Date.now() > raceIntroMs - 300);
  return <main className="stage race-intro">
    <header>
      <div className="eyebrow">Carrera {raceNumber} / {tournamentConfig.races.length}</div>
      <h1 className="heading">Presentación de atletas...</h1>
      <Timer deadline={room.deadline} total={raceIntroMs / 1000}/>
    </header>
    <ol className="intro-grid" data-count={turnOrder.length}>
      {turnOrder.map((id, index) => {
        const athlete = athleteById(assignments[id]!);
        const theme = uiTheme.archetypes[athlete.archetype];
        const player = room.players.find(p => p.playerId === id);
        return <li key={id} className={enter ? "intro-card entering" : "intro-card"}
          style={{ "--accent": theme.color, "--tint": theme.bg, animationDelay: index * 85 + "ms" } as CSSProperties}>
          <div className="intro-owner"><b>{playerLabel(player)}</b> ha elegido a:<PlayerTitle player={player}/></div>
          <Artwork id={athlete.id}/>
          {player && <Bubble player={player}/>}
          <div className="intro-details">
            <h2>{athlete.name}</h2>
            <span>{theme.icon} {theme.label}</span>
            <p>{athlete.ttsSummary}</p>
          </div>
        </li>;
      })}
    </ol>
    <EmoteBar/>
  </main>;
}

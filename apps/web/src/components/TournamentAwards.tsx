import type { CSSProperties } from "react";
import type { AwardKind } from "@olimpiadas/shared";
import { playerLabel, type RoomAt } from "../store/room.js";
import { Artwork } from "./AthleteCard.js";

const times = (n: number) => n === 1 ? "una vez" : n + " veces";
const titles: Record<AwardKind, [string, string, (n: number) => string]> = {
  bombs: ["💣", "Imán de Bombas", n => "Explotó " + times(n)],
  trips: ["💫", "Abonado al Suelo", n => "Tropezó " + times(n)],
  sixes: ["🎲", "Hijo del 6", n => "Sacó un 6 " + times(n)],
  ones: ["🎭", "Maldito por el Dado", n => "Sacó un 1 " + times(n)],
  sabotages: ["🌀", "El Karma Existe", n => "Sufrió sabotajes o intercambios " + times(n)],
  powers: ["⚡", "Rey del Caos", n => "Activó su poder " + times(n)],
  distance: ["👟", "Suela de Titanio", n => "Avanzó " + n + (n === 1 ? " casilla" : " casillas")],
  rolls: ["🎰", "Muñeca de Oro", n => "Lanzó " + n + (n === 1 ? " dado" : " dados")],
  points: ["⭐", "Cazador de Estrellas", n => "Sumó " + n + (n === 1 ? " punto" : " puntos")],
};

export function TournamentAwards({ room }: { room: RoomAt<"TOURNAMENT_PODIUM"> }) {
  if (!room.awards?.length) return null;
  const last = room.game.raceResults.at(-1)?.race.runners;
  return <section className="honors" aria-label="Premios Absurdos">
    <h2>Premios Absurdos</h2>
    <div>{room.awards.map(({ kind, playerId, count }) => {
      const [icon, title, fact] = titles[kind];
      const athlete = last?.find(r => r.playerId === playerId);
      const player = room.players.find(p => p.playerId === playerId);
      return <article key={kind}>
        <div className="honor-portrait">
          {athlete && <Artwork id={athlete.athleteId}/>}
          <span aria-hidden>{icon}</span>
        </div>
        <div>
          <h3>{title}</h3>
          <strong>{playerLabel(player)}</strong>
          <p>{fact(count)}</p>
        </div>
      </article>;
    })}</div>
  </section>;
}

export function Confetti() {
  return <div className="confetti" aria-hidden>
    {Array.from({ length: 44 }, (_, i) => <i key={i} style={{
      left: (i * 37 % 100) + "%", animationDelay: (i * 157 % 1450) + "ms",
      animationDuration: (2200 + (i * 97 % 1300)) + "ms", "--sway": (i * 73 % 164 - 82) + "px",
    } as CSSProperties}/>)}
  </div>;
}

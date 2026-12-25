import { useEffect, useRef, useState } from "react";
import { boardFor, type LobbyPlayer, type RaceHistory } from "@olimpiadas/shared";
import { playerLabel, type RaceResult } from "../store/room.js";
import { Artwork, athleteById } from "./AthleteCard.js";
import { playerColor } from "./BoardTrackS.js";

// Los saltos tienen una muestra de origen y otra de destino dentro del mismo turno.
// Así todos los turnos ocupan el mismo ancho, con independencia de sus poderes.
export function turnCoordinates(frames: RaceHistory["frames"]) {
  const turns: number[] = [];
  for (let i = 0; i < frames.length;) {
    const turn = frames[i]!.turn;
    let end = i + 1;
    while (frames[end]?.turn === turn) end++;
    const count = end - i;
    for (let n = 1; n <= count; n++) turns.push(turn - 1 + n / count);
    i = end;
  }
  return turns;
}

interface Props { result: RaceResult; players: LobbyPlayer[] }

export function RaceChart({ result, players }: Props) {
  const [picked, select] = useState<string>();
  const [hovered, hover] = useState<string>();
  const focus = hovered ?? picked;
  const container = useRef<HTMLElement>(null);
  const [width, resize] = useState(340);
  useEffect(() => {
    if (!container.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry?.contentRect.width) resize(Math.round(entry.contentRect.width));
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const { history, runners, boardId } = result.race;
  if (!history || history.frames.length < 2) return null;
  const { frames, playerIds } = history;
  const turns = turnCoordinates(frames);
  const max = turns.at(-1)!;
  const finish = boardFor(boardId).finishIndex;
  const height = width < 500 ? 184 : 224;
  const x = (turn: number) => 26 + turn / max * (width - 43);
  const y = (position: number) => height - 31 - position / finish * (height - 50);
  const count = Math.min(max, width < 500 ? 4 : 8);
  const ticks = Array.from({ length: count + 1 }, (_, i) => Math.round(i * max / count));
  const series = playerIds.flatMap((id, index) => {
    const player = players.find(p => p.playerId === id);
    const runner = runners.find(r => r.playerId === id);
    if (!runner || !player) return [];
    const color = playerColor(player);
    const duplicate = playerIds.slice(0, index).some(other => playerColor(players.find(p => p.playerId === other)) === color);
    const points = frames.map((f, i) => x(turns[i]!).toFixed(1) + "," + y(f.positions[index]!).toFixed(1)).join(" ");
    return [{ id, index, color, points, player, athlete: athleteById(runner.athleteId), duplicate }];
  });
  const marked = frames.filter(f => f.event);
  return <figure className="race-chart" ref={container}>
    <figcaption><strong>Carrera {result.raceNumber} · Casillas por turno</strong>
      <span>{max} {max === 1 ? "turno" : "turnos"}</span></figcaption>
    <svg viewBox={"0 0 " + width + " " + height} role="img" aria-label="Evolución de posiciones por turno">
      {[0, 5, 10, 15, 20, 25, finish].map(n => <g key={n}>
        <line x1={x(0)} y1={y(n)} x2={x(max)} y2={y(n)} stroke={n === finish ? "#ffdc58" : "#c3b4ff44"}
          strokeDasharray={n === finish ? "5 4" : undefined}/>
        <text x="17" y={y(n) + 4} textAnchor="end">{n}</text>
      </g>)}
      {ticks.map(n => <text key={n} x={x(n)} y={height - 7} textAnchor="middle">{n}</text>)}
      {series.slice().sort((a,b) => Number(a.id === focus) - Number(b.id === focus)).map(s =>
        <g key={s.id} opacity={!focus || s.id === focus ? 1 : .15}>
          <title>{playerLabel(s.player)}</title>
          <polyline stroke={s.color} fill="none" strokeWidth={s.id === focus ? 4 : 2.5}
            strokeLinejoin="round" strokeDasharray={s.duplicate ? (3 + s.index) + " 3" : undefined} points={s.points}/>
          {frames.map((f,i) => {
            if (!f.event?.indices.includes(s.index)) return null;
            const bomb = f.event.kind === "RESET_START";
            return <text key={i} x={x(turns[i]!)} y={y(f.positions[s.index]!) + 4}
              className="chart-mark" textAnchor="middle" fill={s.color}>
              <title>{playerLabel(s.player)} · Turno {f.turn} · {bomb ? "Bomba" : "Intercambio"}</title>
              {bomb ? "💥" : "⇄"}
            </text>;
          })}
        </g>)}
    </svg>
    <div className="chart-key">Toca un nombre para aislar su línea
      {marked.some(f => f.event?.kind === "RESET_START") && " · 💥 Bomba"}
      {marked.some(f => f.event?.kind === "SWAP") && " · ⇄ Intercambio"}</div>
    <div className="chart-legend">
      {series.map(s => <button key={s.id} aria-pressed={picked === s.id} title={s.athlete.name}
        style={{ borderLeftColor: s.color }}
        onPointerEnter={e => { if (e.pointerType === "mouse") hover(s.id); }}
        onPointerLeave={() => hover(undefined)}
        onClick={() => { hover(undefined); select(picked === s.id ? undefined : s.id); }}>
        <Artwork id={s.athlete.id}/><span>{playerLabel(s.player)}</span>
      </button>)}
    </div>
  </figure>;
}

export function ChartArchive({ results, players }: { results: RaceResult[]; players: LobbyPlayer[] }) {
  const [number, choose] = useState(results.length);
  const [open, toggle] = useState(false);
  const result = results[number - 1];
  if (!result?.race.history) return null;
  return <details className="chart-archive" onToggle={e => toggle(e.currentTarget.open)}>
    <summary>Gráficas de las carreras</summary>
    {open && <>
      <nav aria-label="Seleccionar carrera">
        {results.map(r => <button key={r.raceNumber} aria-pressed={number === r.raceNumber}
          onClick={() => choose(r.raceNumber)}>C{r.raceNumber}</button>)}
      </nav>
      <RaceChart key={number} result={result} players={players}/>
    </>}
  </details>;
}

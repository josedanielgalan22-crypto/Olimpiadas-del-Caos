import { motion } from "framer-motion";
import { Dices, RotateCcw, Trophy } from "lucide-react";
import { tournamentConfig, uiTheme, type LobbyPlayer, type TournamentStats } from "@olimpiadas/shared";
import { Avatar, Banner, PlayerTitle, Timer } from "../components/ui.js";
import { AchievementBanner } from "../components/AchievementBanner.js";
import { Confetti, TournamentAwards } from "../components/TournamentAwards.js";
import { DiceRoller } from "../components/DiceRoller.js";
import { EmoteBar } from "../components/Reactions.js";
import { RaceChart, ChartArchive } from "../components/RaceChart.js";
import { send, useGame, useReady } from "../store/gameStore.js";
import { playerLabel, type RaceResult, type RoomAt } from "../store/room.js";

export function scoreParts(result: RaceResult, stats: TournamentStats, id: string) {
  const total = result.points[id] ?? 0;
  const bonus = result.race.runners.find(r => r.playerId === id)?.bonusPoints ?? 0;
  const tiles = stats[result.raceNumber]?.[id]?.tilePoints ?? 0;
  return { placement: total - bonus, tiles, powers: bonus - tiles, total };
}

const medals = ["🥇", "🥈", "🥉"];

function Winners({ order, players, result }: { order: string[]; players: LobbyPlayer[]; result?: RaceResult }) {
  const celebrating = useGame(s => s.celebrating);
  return <ol className="winners" data-celebrating={celebrating} aria-label="Podio">
    {order.slice(0, 3).map((id, rank) => {
      const player = players.find(p => p.playerId === id);
      if (!player) return null;
      const score = result ? result.points[id] : player.totalPoints;
      return <li key={id} style={{ animationDelay: .12 * (2 - rank) + "s" }}>
        <Avatar player={player}/>
        <strong title={playerLabel(player)}>{playerLabel(player)}</strong>
        {!result && <PlayerTitle player={player}/>}
        <div><span>{medals[rank]}</span>{score} {score === 1 ? "pt" : "pts"}</div>
      </li>;
    })}
  </ol>;
}

export function TieBreak({ room }: { room: RoomAt<"RACE_RESULTS"> }) {
  const order = useGame(s => s.order);
  const live = useGame(s => s.liveRolls);
  const ready = useReady();
  const { dice, ownRoll } = room.game;
  const latest = dice?.rollRounds.at(-1);
  if (!order && !latest) return null;
  const rolls = ownRoll !== undefined ? { [room.self.playerId]: ownRoll } : latest?.rolls ?? {};
  return <div className="tiebreak">
    {Object.keys(rolls).length > 0 && <ol className="order-result text-white" aria-label="Dados de desempate">
      {room.players.map(p => {
        const value = rolls[p.playerId];
        if (value === undefined) return null;
        return <li key={p.playerId}>
          <span className="truncate">{playerLabel(p)}</span>
          <DiceRoller key={dice?.rollRounds.length + "-" + (ownRoll !== undefined)}
            values={[value]} live={live.includes(p.playerId)}/>
        </li>;
      })}
    </ol>}
    {order && <>
    <strong>Desempate del podio · Ronda {order.roundNumber}</strong>
    <Timer deadline={room.deadline} total={uiTheme.sessionTimeoutsSeconds.diceRoll}/>
    {ownRoll === undefined && order.eligiblePlayerIds.includes(room.self.playerId) ?
      <button className="button gold" disabled={!ready} onClick={() => send({ type: "ROLL_ORDER_DICE" })}>
        <Dices/>Tirar dado</button> : <span>Esperando las tiradas</span>}
    </>}
  </div>;
}

export function RaceResults({ room }: { room: RoomAt<"RACE_RESULTS"> }) {
  const result = room.game.raceResults.at(-1)!;
  const next = result.raceNumber < tournamentConfig.races.length;
  const order = result.standings.filter(id => room.players.some(p => p.playerId === id));
  const name = (id: string) => playerLabel(room.players.find(p => p.playerId === id));
  const tie = useGame(s => s.order);
  return <main className="stage results">
    <Banner tag={"Carrera " + result.raceNumber + " de 4"} title="Resultados de carrera"/>
    <Winners order={order} players={room.players} result={result}/>
    <EmoteBar players={room.players}/>
    <AchievementBanner/>
    <div className="panel results-panel">
      <table>
        <thead><tr><th>Atleta</th><th>Puesto</th><th>⭐ Casillas</th><th>Poderes</th><th>Total</th></tr></thead>
        <tbody>{order.map((id, i) => {
          const points = scoreParts(result, room.stats, id);
          const athlete = result.race.runners.find(r => r.playerId === id)!;
          return <motion.tr key={id} initial={{ opacity: 0, x: -18 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * .12 }}>
            <th>{uiTheme.athleteVisuals[athlete.athleteId].emoji} {name(id)}</th>
            <td>{points.placement}</td><td>{points.tiles}</td><td>{points.powers}</td><td>+{points.total}</td>
          </motion.tr>;
        })}</tbody>
      </table>
      {next ? <p><b>Orden inverso en la carrera {result.raceNumber + 1}</b><br/>{[...order].reverse().map(name).join(" → ")}</p> :
        <p>{tie ? "Último desempate" : "¡Vamos al podio final!"}</p>}
      <TieBreak room={room}/>
      {!tie && <Timer deadline={room.deadline} total={5}/>}
    </div>
    <RaceChart result={result} players={room.players}/>
  </main>;
}

export function TournamentPodium({ room }: { room: RoomAt<"TOURNAMENT_PODIUM"> }) {
  const celebrating = useGame(s => s.celebrating);
  const { podium, raceResults } = room.game;
  const ready = useReady();
  const ranking = podium.flatMap(id => room.players.find(p => p.playerId === id) ?? []);
  const records = [
    { label: "💫 Más tropiezos", key: "trips" },
    { label: "⭐ Más puntos bonus", key: "bonus" },
    { label: "🦈 Más eliminaciones", key: "eliminations" },
  ] as const;
  return <main className="stage tournament">
    {celebrating && <Confetti/>}
    <Banner tag="Olimpiadas del Caos" title="Podio final"/>
    <Winners order={podium} players={room.players}/>
    <EmoteBar players={room.players}/>
    <AchievementBanner/>
    <TournamentAwards room={room}/>
    <div className="panel results-panel">
      <table>
        <thead><tr><th>Clasificación</th>{raceResults.map(r => <th key={r.raceNumber}>C{r.raceNumber}</th>)}<th>Total</th></tr></thead>
        <tbody>{ranking.map((p, i) => <tr key={p.playerId}>
          <th>{medals[i] ?? (i + 1) + "º"} {playerLabel(p)}<PlayerTitle player={p}/></th>
          {raceResults.map(r => <td key={r.raceNumber}>{r.points[p.playerId]}</td>)}
          <td>{p.totalPoints}</td>
        </tr>)}</tbody>
      </table>
      <details className="tournament-records">
        <summary>Estadísticas del torneo</summary>
        <div className="awards">
        {records.map(({ label, key }) => {
          const totals = ranking.map(p => raceResults.reduce((sum, r) => sum + (key === "bonus" ?
            r.race.runners.find(a => a.playerId === p.playerId)?.bonusPoints ?? 0 :
            room.stats[r.raceNumber]?.[p.playerId]?.[key] ?? 0), 0));
          const max = Math.max(...totals);
          if (!max) return null;
          const leaders = ranking.filter((_, i) => totals[i] === max).map(playerLabel);
          return <div key={key}><b>{label}</b>
            <span>{leaders.join(" y ")} · {max}</span>
          </div>;
        })}
        </div>
      </details>
    </div>
    <ChartArchive results={raceResults} players={room.players}/>
    {room.self.isHost ? <button className="button gold" disabled={!ready} onClick={() => send({ type: "REQUEST_REMATCH" })}>
      <RotateCcw/>Revancha en la sala
    </button> : <p className="preview"><Trophy size={18}/>El anfitrión puede pedir la revancha</p>}
  </main>;
}

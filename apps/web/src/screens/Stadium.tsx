import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ChevronDown, Dices, PersonStanding, Radio, ScrollText, Zap } from "lucide-react";
import { boards, tournamentConfig, uiTheme, type AnimationStep } from "@olimpiadas/shared";
import { BoardTrackS, playerColor } from "../components/BoardTrackS.js";
import { DiceRoller } from "../components/DiceRoller.js";
import { Artwork, athleteById } from "../components/AthleteCard.js";
import { PowerPromptModal } from "../components/PowerPromptModal.js";
import { Timer, useTimeLeft } from "../components/ui.js";
import { send, useGame, useReady } from "../store/gameStore.js";
import type { RoomAt } from "../store/room.js";
import { RaceResults, TieBreak } from "./Results.js";

function Feed({ steps }: { steps: AnimationStep[] }) {
  const [open, toggle] = useState(false);
  return <section className="race-feed">
    <button aria-expanded={open} onClick={() => toggle(!open)}>
      <ScrollText size={18}/><b>Crónica</b>
      <span className="truncate">{steps[0]?.feedText ?? "¡Atletas en la línea de salida!"}</span>
      <ChevronDown size={18}/>
    </button>
    {open && <ol>{steps.map(s => <li key={s.stepId}>{s.feedText}</li>)}</ol>}
  </section>;
}

function TurnBar({ room }: { room: RoomAt<"RACE_ACTIVE"> }) {
  const { activePlayerId, decidingPlayerId, isExtraTurn, pendingPrompt, mustStandUp } = room.game.race;
  const ready = useReady();
  const left = useTimeLeft(room.deadline);
  const turn = decidingPlayerId ?? activePlayerId;
  const mine = turn === room.self.playerId;
  const name = room.players.find(p => p.playerId === turn)?.name;
  const canAct = mine && !decidingPlayerId;
  const message = mustStandUp ? mine ? "Has tropezado" : name + " debe levantarse" :
    decidingPlayerId ? mine ? "Decide tu poder" : name + " está decidiendo" :
    mine ? "Tu turno" : "Turno de " + name;
  return <div className="turn-bar">
    <div className="turn-status">
      <strong>{isExtraTurn && <Zap fill="currentColor" aria-label="Turno extra"/>}{message}</strong>
      {mustStandUp && mine && <p>Levantarte consume este turno.</p>}
      <Timer deadline={room.deadline} total={decidingPlayerId ? uiTheme.sessionTimeoutsSeconds.powerDecision :
        uiTheme.sessionTimeoutsSeconds.diceRoll}/>
    </div>
    {!mustStandUp && <div className="last-roll">
      {room.lastTurnRoll ? <><Dices/>{room.lastTurnRoll.baseRoll}{room.lastTurnRoll.autoRolled && <small>Auto</small>}</> :
          <Dices/>}
    </div>}
    {canAct ? <button className="button gold" disabled={!ready || left <= 0}
      onClick={() => send({ type: mustStandUp ? "STAND_UP" : "ROLL_TURN_DICE" })}>
      {mustStandUp ? <><PersonStanding/>Levantarse</> : <><Dices/>Tirar dado</>}
    </button> :
      <span className="turn-wait">{mustStandUp ? "💫 Tropiezo" : decidingPlayerId ? "Poder activo" : "Esperando tirada"}</span>}
    {pendingPrompt && <PowerPromptModal key={pendingPrompt.promptId} room={room} prompt={pendingPrompt}/>}
  </div>;
}

export function Stadium({ room }: { room: RoomAt<"RACE_ACTIVE"> | RoomAt<"RACE_RESULTS"> }) {
  const playback = useGame(s => s.playback);
  const lineup = useGame(s => s.lineup);
  const [intro, setIntro] = useState(!!lineup);
  useEffect(() => {
    if (!intro) return;
    const id = setTimeout(() => setIntro(false), 1500);
    return () => clearTimeout(id);
  }, [intro]);
  if (room.phase === "RACE_RESULTS" && !playback.step && !playback.toasts.length) return <RaceResults room={room}/>;
  const race = room.phase === "RACE_ACTIVE" ? room.game.race : room.game.raceResults.at(-1)!.race;
  const board = boards.find(b => b.boardId === race.boardId)!;
  const config = tournamentConfig.races[race.raceNumber - 1]!;
  const runners = playback.runners ?? race.runners;
  const { step, rolling } = playback;
  const actor = room.players.find(p => p.playerId === step?.actorPlayerId);
  return <main className="stage stadium">
    <header className="live-heading">
      <div><Radio size={16}/> Carrera {race.raceNumber} / {tournamentConfig.races.length}</div>
      <h1 className="heading">{board.name}</h1>
      <small>🥇 {config.points.first} pts　🥈 {config.points.second} {config.points.second === 1 ? "pt" : "pts"}</small>
    </header>
    <ol className="scoreboard" aria-label="Turnos y puntos del torneo">
      {runners.map(r => {
        const p = room.players.find(p => p.playerId === r.playerId);
        if (!p) return null;
        const athlete = athleteById(r.athleteId);
        const score = playback.scores?.[p.playerId] ?? p.totalPoints;
        const active = r.playerId === (playback.step?.actorPlayerId ?? race.activePlayerId);
        return <motion.li key={r.playerId} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
          aria-current={active} title={athlete.name + " · " + athlete.fullDescription}
          className={r.isEliminated ? "eliminated" : ""}>
          <div className="portrait" style={{ backgroundColor: playerColor(p) }}><Artwork id={r.athleteId}/></div>
          <div className="runner-label"><strong>{p.name}{p.playerId === room.self.playerId && " (tú)"}</strong>
            <small>{r.isEliminated ? "Eliminado" : r.finished ? "Meta · " + r.finishRank + "º" :
              (r.isTripped ? "💫 " : r.attachedToPlayerId ? "🔗 " : "") + athlete.name}</small>
          </div>
          <b id={"score-" + p.playerId}>{score}<small>{score === 1 ? " pt" : " pts"}</small></b>
        </motion.li>;
      })}
    </ol>
    <BoardTrackS race={race} players={room.players} playback={playback}/>
    {step ? <div className="turn-bar watching">
      <strong className="truncate">{actor?.name}</strong>
      {step.kind === "DICE_ROLLED" && step.diceValues?.length ?
        <DiceRoller key={step.stepId} values={step.diceValues} rolling={rolling}/> :
        <span>{step.toastText}</span>}
    </div> : room.phase === "RACE_ACTIVE" ? <TurnBar room={room}/> :
      <div className="finish-banner">¡Meta!<TieBreak room={room}/></div>}
    <Feed steps={playback.feed}/>
    {intro && !playback.step && <motion.div className="lineup-flash" initial={{ scale: .75 }} animate={{ scale: 1 }}>
      ¡Atletas revelados!
    </motion.div>}
  </main>;
}

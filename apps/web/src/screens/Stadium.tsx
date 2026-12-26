import { useState } from "react";
import { motion } from "framer-motion";
import { ChevronDown, Dices, PersonStanding, Radio, ScrollText, Zap } from "lucide-react";
import { boardFor, chaosEvents, tournamentConfig, uiTheme, type AnimationStep } from "@olimpiadas/shared";
import { AchievementBanner } from "../components/AchievementBanner.js";
import { ChaosWheel } from "../components/ChaosWheel.js";
import { BoardTrackS, playerColor } from "../components/BoardTrackS.js";
import { DiceRoller } from "../components/DiceRoller.js";
import { Artwork, athleteById } from "../components/AthleteCard.js";
import { PowerPromptModal } from "../components/PowerPromptModal.js";
import { PowerNotice } from "../components/PowerNotice.js";
import { Bubble, EmoteBar } from "../components/Reactions.js";
import { Timer, useTimeLeft } from "../components/ui.js";
import { send, useGame, useReady } from "../store/gameStore.js";
import { playerLabel, type RoomAt } from "../store/room.js";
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
  if (room.chaosEndsAt && Date.now() < room.chaosEndsAt) {
    return <div className="turn-bar watching">Alerta de Caos · Preparando la ronda…</div>;
  }
  const turn = decidingPlayerId ?? activePlayerId;
  const mine = turn === room.self.playerId;
  const name = playerLabel(room.players.find(p => p.playerId === turn));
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
  const sprint = useGame(s => s.sprint);
  const { powerNotice, rolling } = playback;
  const step = playback.step ?? powerNotice;
  if (room.phase === "RACE_RESULTS" && !step && !playback.toasts.length) return <RaceResults room={room}/>;
  const race = room.phase === "RACE_ACTIVE" ? room.game.race : room.game.raceResults.at(-1)!.race;
  const board = boardFor(race.boardId);
  const round = (playback.runners ? playback.roundNumber : race.roundNumber) ?? 1;
  const event = playback.runners ? playback.chaosEvent : race.chaosEvent;
  const spinning = step?.kind === "CHAOS_ALERT";
  const config = tournamentConfig.races[race.raceNumber - 1]!;
  const runners = playback.runners ?? race.runners;
  const actor = room.players.find(p => p.playerId === step?.actorPlayerId);
  return <main className="stage stadium" data-circuit={race.boardId}>
    <header className="live-heading">
      <div><Radio size={16}/> Carrera {race.raceNumber} / {tournamentConfig.races.length}</div>
      <h1 className={sprint ? "heading sprint" : "heading"} aria-live="polite">
        {sprint ? "¡RECTA FINAL!" : board.name}
      </h1>
      <small>🥇 {config.points.first} pts　🥈 {config.points.second} {config.points.second === 1 ? "pt" : "pts"}</small>
    </header>
    <div className="broadcast">
      <aside className="commentary">
        <b>🎙️ EN VIVO</b>
        <span aria-live="polite">{playback.comment ?? "¡Pista abierta! Aquí nadie viene a empatar."}</span>
      </aside>
      {event && !spinning && <div className="chaos-chip">
        <strong>{chaosEvents[event].icon} R{round} · {chaosEvents[event].name}</strong>
        <span>{chaosEvents[event].description}</span>
      </div>}
    </div>
    <div className="score-zone">
      <ol className="scoreboard" aria-label="Turnos y puntos del torneo">
        {runners.map(r => {
          const p = room.players.find(p => p.playerId === r.playerId);
          if (!p) return null;
          const athlete = athleteById(r.athleteId);
          const score = playback.scores?.[p.playerId] ?? p.totalPoints;
          const active = r.playerId === (playback.step?.actorPlayerId ?? race.activePlayerId);
          return <motion.li key={r.playerId} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
            aria-current={active} title={playerLabel(p) + " · " + athlete.name + " · " + athlete.fullDescription}
            className={r.isEliminated ? "eliminated" : ""}>
            <div className="portrait" style={{ backgroundColor: playerColor(p) }}><Artwork id={r.athleteId}/></div>
            <div className="runner-label"><strong>{playerLabel(p)}{p.playerId === room.self.playerId && " (tú)"}</strong>
              <small>{r.isEliminated ? "Eliminado" : r.finished ? "Meta · " + r.finishRank + "º" :
                (r.isTripped ? "💫 " : r.attachedToPlayerId ? "🔗 " : "") + athlete.name}</small>
            </div>
            <b id={"score-" + p.playerId}>{score}<small>{score === 1 ? " pt" : " pts"}</small></b>
            <Bubble player={p}/>
          </motion.li>;
        })}
      </ol>
      {room.phase === "RACE_ACTIVE" && <AchievementBanner/>}
      {powerNotice && <PowerNotice key={powerNotice.stepId} step={powerNotice}
        actor={powerNotice.actorLabel ?? playerLabel(room.players.find(p => p.playerId === powerNotice.actorPlayerId))}/>}
    </div>
    <BoardTrackS race={race} players={room.players} playback={playback}/>
    {step ? <div className="turn-bar watching">
      <strong className="truncate">{playerLabel(actor)}</strong>
      {step.kind === "DICE_ROLLED" && step.diceValues?.length ?
        <><DiceRoller key={step.stepId} values={step.diceValues} rolling={rolling}/>
          {!rolling && step.effectiveDice && <b>→ {step.effectiveDice.join(", ")}</b>}</> :
        <span>{spinning ? "Alerta de Caos" : step.toastText}</span>}
    </div> : room.phase === "RACE_ACTIVE" ? <TurnBar room={room}/> :
      <div className="finish-banner">¡Meta!<TieBreak room={room}/></div>}
    <EmoteBar/>
    <Feed steps={playback.feed}/>
    {spinning && event && <ChaosWheel event={event} round={round}/>}
  </main>;
}

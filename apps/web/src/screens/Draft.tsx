import { motion } from "framer-motion";
import { FastForward, Plus } from "lucide-react";
import { tournamentConfig, uiTheme } from "@olimpiadas/shared";
import { Artwork, AthleteCard, CardZoomModal, athleteById } from "../components/AthleteCard.js";
import { Banner, Timer } from "../components/ui.js";
import { send, useGame, useReady, zoom } from "../store/gameStore.js";
import type { DraftRoom, RevealRoom } from "../store/room.js";
import { OrderResult } from "./Order.js";

export function Reveal({ room }: { room: RevealRoom }) {
  const card = useGame(s => s.card);
  const ready = useReady();
  const { draft, cardIndex } = room.game;
  const id = draft.revealed[cardIndex]!;
  return <main className="stage reveal">
    <Banner tag={"Draft " + draft.draftNumber} title="Conoce a los atletas"/>
    <div className="flex items-center justify-center flex-wrap gap-3">
      <div className="counter">{cardIndex + 1} / {draft.totalCards}</div>
      <OrderResult room={room}/>
    </div>
    <motion.div className="spotlight" key={id}
      initial={{ opacity: 0, scale: .8, rotate: -7 }} animate={{ opacity: 1, scale: 1, rotate: 0 }}
      transition={{ duration: .28, ease: "easeOut" }}>
      <AthleteCard id={id} large summary/>
    </motion.div>
    {room.self.isHost && <button className="button light" disabled={!ready || card?.cardIndex !== cardIndex}
      onClick={() => send({ type: "SKIP_DRAFT_REVEAL" })}><FastForward/>
      {cardIndex + 1 === draft.totalCards ? "Finalizar presentación" : "Siguiente carta"}
    </button>}
  </main>;
}

export function Draft({ room }: { room: DraftRoom }) {
  const { draft, players } = room.game;
  const { draftUI, athletesPerPlayer } = tournamentConfig;
  const { turn, zoom: inspected } = useGame();
  const ready = useReady();
  const picker = room.players.find(p => p.playerId === turn?.activePickerId);
  const active = picker?.playerId === room.self.playerId;
  const me = players.find(p => p.playerId === room.self.playerId)!;
  const title = active ? draftUI.activePickerBanner :
    picker ? draftUI.waitingBannerTemplate.replace("{playerName}", () => picker.name) : "Preparando el turno…";
  return <main className="stage draft-stage">
    <Banner tag={"Draft " + draft.draftNumber + " de 2"} title={title}>
      <Timer deadline={room.deadline} total={uiTheme.sessionTimeoutsSeconds.draftPick}/>
    </Banner>
    <div className={"card-grid pool-" + draft.pool.length}>
      {draft.pool.map(id => {
        const ownerId = players.find(p => p.team.includes(id))?.playerId;
        const owner = room.players.find(p => p.playerId === ownerId);
        return <button key={id} disabled={!turn?.remainingPool.includes(id)}
          aria-label={athleteById(id).name} onClick={() => zoom(id)}>
          <AthleteCard id={id} owner={owner}/>
        </button>;
      })}
    </div>
    <div className="team-bar">
      <span>Tu equipo <strong>{me.team.length}/{athletesPerPlayer}</strong></span>
      {Array.from({ length: athletesPerPlayer }, (_, i) => {
        const id = me.team[i];
        return <div key={i} className="slot" title={id && athleteById(id).name}>
          {id ? <Artwork id={id}/> : <Plus size={20}/>}
        </div>;
      })}
    </div>
    {inspected && <CardZoomModal id={inspected} active={active} deadline={room.deadline} disabled={!ready}
      close={() => zoom(null)} confirm={() => send({ type: "CONFIRM_DRAFT_PICK", athleteId: inspected })}/>}
  </main>;
}

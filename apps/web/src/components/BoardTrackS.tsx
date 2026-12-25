import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowLeftRight, Skull, X } from "lucide-react";
import { boardFor, moveDistance, stepDurationMs, uiTheme, type LobbyPlayer } from "@olimpiadas/shared";
import { playerLabel, type Race } from "../store/room.js";
import type { Playback } from "../services/animationQueue.js";
import { scrollForGame } from "../services/activity.js";
import { Artwork, athleteById } from "./AthleteCard.js";
import { asPercent, places, tilePoint, viewBox } from "./trackLayout.js";
import { FxLayer } from "./FxLayer.js";
import { TrackReactions } from "./Reactions.js";

export function playerColor(player?: LobbyPlayer) {
  return uiTheme.lobbyCosmetics.colors.find(c => c.id === player?.colorId)?.hex ?? "#7258cf";
}

export function BoardTrackS({ race, players, playback }: {
  race: Race; players: LobbyPlayer[]; playback: Playback;
}) {
  const board = boardFor(race.boardId);
  const { step, toasts, originId } = playback;
  const runners = playback.runners ?? race.runners;
  const tokens = places(runners);
  const out = runners.filter(r => r.isEliminated);
  const [detail, show] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const current = step?.actorPlayerId ?? race.activePlayerId;
  const focus = tokens.find(p => p.runner.playerId === current || p.attached?.playerId === current)?.runner.position;
  const player = (id: string) => players.find(p => p.playerId === id);
  const tile = (n: number) => {
    const special = board.specialTiles.find(t => t.index === n);
    if (special?.type === "WARP") return { ...uiTheme.tiles.WARP, label: "→ " + special.targetIndex,
      tooltip: "Atajo portal: teletransporte directo desde la casilla " + n + " hasta la " + special.targetIndex + "." };
    if (special?.type === "BONUS_PT" && (playback.runners ? playback.chaosEvent : race.chaosEvent) === "GOLD") {
      return { ...uiTheme.tiles.BONUS_PT, label: "+2 PT", tooltip: "Fiebre del Oro · Sumas 2 puntos." };
    }
    return uiTheme.tiles[n === board.startIndex ? "START" : n === board.finishIndex ? "FINISH" : special?.type ?? "NORMAL"];
  };
  const portals = board.specialTiles.filter(t => t.type === "WARP");
  const movement = step?.kind === "RUNNER_MOVED" ? step : null;
  const moveMs = movement ? stepDurationMs(movement) / (movement.moveStyle ? 1 : moveDistance(movement))
    : uiTheme.animationTimingsMs.stepMovePerTile;
  useEffect(() => {
    const el = viewport.current;
    if (el && focus !== undefined && el.scrollWidth > el.clientWidth) {
      const center = tilePoint(focus).x / 1100 * el.scrollWidth;
      scrollForGame(el, { left: center - el.clientWidth / 2,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    }
  }, [focus]);
  useEffect(() => { show(null); }, [race.activePlayerId]);

  return <section className="track-shell" data-tile={step?.tileType} aria-label={board.name}>
    <div className="track-viewport" ref={viewport}>
      <div className="track" style={{ "--move-time": moveMs + "ms",
        "--toast-time": uiTheme.animationTimingsMs.toastDuration + "ms" } as CSSProperties}>
        <svg className="track-lines" viewBox={viewBox} preserveAspectRatio="none" aria-hidden>
          <path d="M60 82H1024C1110 82 1110 222 1024 222H76C-10 222 -10 362 76 362H1040"
            fill="none" stroke="#8466ec" strokeWidth="17"/>
          <path d="M60 82H1024C1110 82 1110 222 1024 222H76C-10 222 -10 362 76 362H1040"
            fill="none" stroke="#e9e3ff" strokeWidth="3" strokeDasharray="9 8"/>
          <path d="M1075 144l13 16 11 -16 M2 284l11 16 13 -16" stroke="#ffda40" strokeWidth="6" fill="none"/>
          {portals.map(({ index, targetIndex }) => {
            const a = tilePoint(index), b = tilePoint(targetIndex);
            const direction = b.x > a.x ? 1 : -1;
            return <g key={index} className="warp-line" stroke="#dfb3ff" strokeWidth="5" fill="none" strokeLinecap="round">
              <path strokeDasharray="1 12" d={`M${a.x} ${a.y - 28} Q${(a.x + b.x)/2} ${a.y - 121} ${b.x} ${b.y - 28}`}/>
              <path transform={`translate(${b.x - direction * 49} ${b.y - 42}) scale(${direction} 1)`}
                d="M-12 -15L0 0L-21 -3"/>
            </g>;
          })}
        </svg>
        {Array.from({ length: board.finishIndex + 1 }, (_, n) => {
          const t = tile(n);
          return <button key={n} className={"track-tile" + (t.icon ? " special" : "")}
            aria-label={"Casilla " + n + " " + t.label} title={t.tooltip} aria-pressed={detail === n}
            onClick={() => show(detail === n ? null : n)}
            style={{ ...asPercent(tilePoint(n)), backgroundColor: t.bgColor, borderColor: t.borderColor, color: t.textColor }}>
            <b>{n}</b>{t.icon && <><span>{t.icon}</span><small>{t.label}</small></>}
          </button>;
        })}
        {tokens.map(({ runner: r, index, crowded, attached, x, y }) => {
          const owner = player(r.playerId);
          const active = r.playerId === current;
          const motion = movement && active ? movement.moveStyle ?? "hop"
            : playback.swapPartner === r.playerId ? "SWAP_PARTNER" : undefined;
          const shake = step?.fxId === "FX_PUSH_BACK" && step.targetPlayerIds?.includes(r.playerId);
          const theme = uiTheme.archetypes[athleteById(r.athleteId).archetype];
          return <div key={r.playerId} id={"runner-" + r.playerId} className={["token", crowded && "small", active && "active",
            r.isTripped && "tripped", shake && "shaken"].filter(Boolean).join(" ")}
            data-motion={motion} data-parity={r.position % 2}
            aria-label={playerLabel(owner) + " · " + athleteById(r.athleteId).name + " · " + r.position}
            style={{ ...asPercent({ x, y }), zIndex: 8 - index, borderColor: playerColor(owner), backgroundColor: theme.bg }}>
            <Artwork id={r.athleteId}/>
            {motion === "hop" && <span key={r.position} className="landing-dust" aria-hidden/>}
            {r.isTripped && <span className="dizzy-stars" aria-label="Tropezado"><i>★</i><i>★</i><i>★</i></span>}
            {attached && <span id={"runner-" + attached.playerId} className="attached" aria-label={"Garrapata pegada a " + playerLabel(owner)}>
              <Artwork id={attached.athleteId}/>
            </span>}
            {r.finished && <span className="token-state">{r.finishRank}º</span>}
            {!step && race.isExtraTurn && active && <span className="token-state" aria-label="Turno extra">⚡</span>}
          </div>;
        })}
        {step && <FxLayer key={step.stepId} step={step} tokens={tokens} originId={originId}/>}
        <TrackReactions players={players} tokens={tokens} toasts={toasts}/>
        {tokens.map(({ runner, attached, x, y }) => {
          // La crónica conserva los dos destinos del intercambio. En pista destaca el último efecto.
          const messages = toasts.filter(t => (t.actorPlayerId === runner.playerId || t.actorPlayerId === attached?.playerId)
            && !t.moveStyle).slice(-1);
          if (!messages.length) return null;
          const below = y < 115;
          return <div key={runner.playerId} className={"toast-stack" + (below ? " below" : "")}
            style={{ top: y / 4.2 + "%", left: "clamp(103px, " + x / 11 + "%, 100% - 103px)" }}>
            {messages.map(t => <span key={t.stepId} className="track-toast">{t.toastText}</span>)}
          </div>;
        })}
      </div>
    </div>
    {out.length > 0 && <aside className="retired">
      <strong><Skull size={17}/>Eliminados</strong>
      {out.map(r => <div key={r.playerId}><Artwork id={r.athleteId}/>{playerLabel(player(r.playerId))}</div>)}
    </aside>}
    {detail !== null ? <div className="tile-detail" role="status">
      <b>{detail} {tile(detail).icon}</b>
      <span>{tile(detail).tooltip} {runners.filter(r => r.position === detail && !r.isEliminated)
        .sort((a, b) => a.lastPositionSeq - b.lastPositionSeq).map(r => playerLabel(player(r.playerId))).join(" · ")}</span>
      <button onClick={() => show(null)} aria-label="Cerrar detalle"><X size={19}/></button>
    </div> : <div className="scroll-hint"><ArrowLeftRight size={16}/>Desliza la pista · Toca una casilla para ver su efecto</div>}
  </section>;
}

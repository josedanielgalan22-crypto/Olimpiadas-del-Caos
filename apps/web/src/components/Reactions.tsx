import { useState } from "react";
import { bubbleMs, emoteCooldownMs, emotes, type AnimationStep, type LobbyPlayer } from "@olimpiadas/shared";
import { sendEmote, useGame } from "../store/gameStore.js";
import { useReactions } from "../store/reactions.js";
import { Avatar } from "./ui.js";
import type { Place } from "./trackLayout.js";

const labels = ["Risa", "Me muero", "Payaso", "Fuego", "Aplausos", "Enfado"];

export function Bubble({ player, avatar }: { player: LobbyPlayer; avatar?: boolean }) {
  const reaction = useReactions(s => s.bubbles.find(b => b.playerId === player.playerId));
  if (!reaction) return null;
  return <LiveBubble key={reaction.started} {...reaction} player={player} avatar={avatar}/>;
}

function LiveBubble({ player, avatar, started, emote }: {
  player: LobbyPlayer; avatar?: boolean; started: number; emote: string;
}) {
  const [offset] = useState(() => Math.min(0, started - Date.now()));
  return <span role="status" className="reaction-bubble"
    style={{ animationDuration: bubbleMs + "ms", animationDelay: offset + "ms" }}>
    {avatar && <Avatar player={player}/>}<span>{emote}</span><small>{player.name}</small>
  </span>;
}

export function TrackReactions({ players, tokens, toasts }: {
  players: LobbyPlayer[]; tokens: Place[]; toasts: AnimationStep[];
}) {
  const bubbles = useReactions(s => s.bubbles);
  if (!bubbles.length) return null;
  const occupied = tokens.flatMap(t => {
    const toast = toasts.filter(s => !s.moveStyle &&
      (s.actorPlayerId === t.runner.playerId || s.actorPlayerId === t.attached?.playerId)).at(-1);
    if (!toast) return [];
    // Los avisos de la primera fila se dibujan por debajo de la ficha.
    return [{ x: Math.max(144, Math.min(956, t.x)), y: t.y < 115 ? t.y + 140 : t.y,
      gap: toast.toastText.length <= 10 ? 150 : 220 }];
  });
  return bubbles.map(({ playerId }) => {
    const player = players.find(p => p.playerId === playerId);
    const token = tokens.find(t => t.runner.playerId === playerId || t.attached?.playerId === playerId);
    if (!player || !token) return null;
    const { x, y } = token;
    // Ancho mínimo del tablero 790 px. Separar las burbujas de fichas vecinas.
    const spot = [0,150,-150,220,-220,300,-300,450,-450,600,-600,750,-750]
      .map(dx => Math.max(75, Math.min(1025, x + dx)))
      .find(left => !occupied.some(p => Math.abs(p.x - left) < p.gap && Math.abs(p.y - y) < 90)) ?? x;
    occupied.push({ x: spot, y, gap: 149 });
    return <div key={playerId} className="track-reaction"
      style={{ left: spot / 11 + "%", top: "max(1px, " + y / 4.2 + "% - var(--rise))" }}>
      <Bubble player={player}/>
    </div>;
  });
}

export function EmoteBar({ players }: { players?: LobbyPlayer[] }) {
  const readyAt = useReactions(s => s.readyAt);
  const online = useGame(s => s.status === "ready");
  return <div role="group" aria-label="Reacciones rápidas" className="emote-bar">
    {players && <div className="reaction-list">{players.map(p => <Bubble key={p.playerId} player={p} avatar/>)}</div>}
    {emotes.map((emote, i) => <button key={emote} aria-label={labels[i]} title={labels[i]}
      disabled={!online || !!readyAt} onClick={() => sendEmote(emote)}>{emote}</button>)}
    {readyAt > 0 && <Recharge key={readyAt} readyAt={readyAt}/>}
  </div>;
}

function Recharge({ readyAt }: { readyAt: number }) {
  const [offset] = useState(() => Math.min(0, readyAt - Date.now() - emoteCooldownMs));
  return <span className="recharge" aria-label="Recargando"
    style={{ animationDuration: emoteCooldownMs + "ms", animationDelay: offset + "ms" }}/>;
}

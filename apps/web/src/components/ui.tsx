import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Check, Clock3, Copy, Music, Shield, Volume2, VolumeX } from "lucide-react";
import { teamNameLimit, uiTheme, type LobbyPlayer } from "@olimpiadas/shared";
import { notify, toggleMusic, toggleMute, useGame } from "../store/gameStore.js";

export function TeamField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return <label className="field">
    <div>Nombre del equipo <small className="muted">(opcional)</small></div>
    <span><Shield/><input value={value} onChange={e => onChange(e.target.value)}
      maxLength={teamNameLimit} autoComplete="off" placeholder="Rayo Vallecano"/></span>
  </label>;
}

export function AudioButton() {
  const muted = useGame(s => s.muted);
  const musicMuted = useGame(s => s.musicMuted);
  const effects = muted ? "Activar efectos" : "Silenciar efectos";
  const music = musicMuted ? "Activar música" : "Silenciar música";
  return <>
    <button className="round-button music-button" onClick={toggleMusic} title={music} aria-label={music} aria-pressed={!musicMuted}>
      <Music/>
    </button>
    <button className="round-button" onClick={toggleMute} title={effects} aria-label={effects} aria-pressed={!muted}>
      {muted ? <VolumeX/> : <Volume2/>}
    </button>
  </>;
}

export function Modal({ title, children, close, zoom = false }: {
  title: string; children: ReactNode; close?: () => void; zoom?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} aria-label={title}
    onCancel={e => { e.preventDefault(); close?.(); }}
    onClick={e => { if (e.target === e.currentTarget) close?.(); }}>
    <motion.div className={zoom ? "zoom-content" : "panel dialog-body"}
      initial={{ opacity: 0, scale: zoom ? .62 : .9, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: uiTheme.animationTimingsMs.cardZoomOpen / 1000, ease: "easeOut" }}>
      {children}
    </motion.div>
    <div className="dialog-audio"><AudioButton/></div>
  </dialog>;
}

export function PlayerTitle({ player }: { player?: LobbyPlayer }) {
  return player?.playerTitle ? <span className="player-title">✦ {player.playerTitle}</span> : null;
}

export function Avatar({ player }: { player: Pick<LobbyPlayer, "avatarId" | "colorId"> }) {
  const { avatars, colors } = uiTheme.lobbyCosmetics;
  return <span aria-hidden className="avatar" style={{ backgroundColor: colors.find(c => c.id === player.colorId)?.hex }}>
    {avatars.find(a => a.id === player.avatarId)?.icon}
  </span>;
}

export function RoomCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      notify("Código copiado");
    } catch { notify("Código de sala · " + code); }
  }
  return <button className="room-code" onClick={copy} aria-label={"Copiar código de sala " + code}>
    <span>Sala</span><strong>{code}</strong>{copied ? <Check size={18}/> : <Copy size={18}/>}
  </button>;
}

export function useTimeLeft(deadline: number | null) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!deadline) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [deadline]);
  return Math.max(0, (deadline ?? now) - now);
}

export function Timer({ deadline, total }: { deadline: number | null; total: number }) {
  const left = useTimeLeft(deadline);
  const seconds = Math.ceil(left / 1000);
  return <div className={"clock " + (seconds <= 5 ? "urgent" : "")} role="timer">
    <div className="meter"><div style={{ width: Math.min(100, left / (total * 10)) + "%" }}/></div>
    <span><Clock3 size={18}/>{Math.min(total, seconds)} s</span>
  </div>;
}

export function Banner({ tag, title, children }: { tag: string; title: string; children?: ReactNode }) {
  return <header className="banner text-center">
    <div className="eyebrow">{tag}</div>
    <h1 className="heading">{title}</h1>
    {children}
  </header>;
}

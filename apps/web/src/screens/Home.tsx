import { useState, type FormEvent } from "react";
import { ArrowLeft, CirclePlus, Flag, LogIn, UserRound, UsersRound } from "lucide-react";
import { uiTheme } from "@olimpiadas/shared";
import { motion } from "framer-motion";
import { Logo } from "../components/Logo.js";
import { CollectionButtons } from "../components/Medallero.js";
import { useProgress } from "../store/progress.js";
import { TeamField } from "../components/ui.js";
import { send, useGame, useReady } from "../store/gameStore.js";
import { unlockAudio } from "../services/tts.js";

export function Home() {
  // El navegador puede indicar conexión incluso cuando el estadio es inaccesible.
  const offline = useGame(s => s.status === "offline");
  const [name, setName] = useState("");
  const [teamName, setTeamName] = useState("");
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");
  const ready = useReady();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    unlockAudio();
    const { avatars, colors } = uiTheme.lobbyCosmetics;
    const profile = {
      playerTitle: useProgress.getState().profile.title || undefined,
      playerName: name.trim(), teamName: teamName.trim() || undefined, avatarId: avatars.find(a => a.unlocked)!.id,
      colorId: colors.find(c => c.unlocked)!.id,
    };
    send(joining ? { type: "JOIN_ROOM", roomCode: code, ...profile } : { type: "CREATE_ROOM", ...profile });
  }
  return <main className="home">
    <motion.h1 className="hero-logo" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }}>
      <Logo/>
    </motion.h1>
    <div className="home-center">
      {offline ? <section role="status" className="panel home-panel offline">
        <p>Sin conexión — vuelve a conectarte para entrar al estadio</p>
        <button className="button gold" onClick={() => window.location.reload()}>Reintentar</button>
      </section> : <form className="panel home-panel" onSubmit={submit}>
        <label className="field">
          Tu nombre
          <span><UserRound/><input value={name} onChange={e => setName(e.target.value)}
            required pattern=".*\S.*" maxLength={40} autoComplete="nickname" placeholder="Escribe tu nombre" /></span>
        </label>
        <TeamField value={teamName} onChange={setTeamName}/>
        {joining ? <>
          <label className="field">
            Código de sala
            <span><Flag/><input className="code-input" autoFocus autoComplete="off" placeholder="ABCD"
              value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
              required pattern="[A-Z]{4}" maxLength={4} title="Introduce las cuatro letras de la sala"/></span>
          </label>
          <button className="button gold" disabled={!ready}><LogIn/>Entrar a la sala</button>
          <button type="button" className="text-button" onClick={() => setJoining(false)}><ArrowLeft size={18}/>Volver</button>
        </> : <>
          <button className="button gold" disabled={!ready}><CirclePlus/>Crear Sala</button>
          <div className="divider">o</div>
          <button className="button purple" type="button" onClick={() => setJoining(true)}><LogIn/>Unirse a Sala</button>
        </>}
      </form>}
      <CollectionButtons/>
      <div className="game-info">
        <UsersRound size={20}/>2–6 jugadores<i/><Flag size={19}/>4 carreras
      </div>
    </div>
  </main>;
}

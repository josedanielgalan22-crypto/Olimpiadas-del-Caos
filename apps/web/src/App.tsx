import { useEffect, useState } from "react";
import { CircleHelp, LogOut, Menu, TimerReset, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { AudioButton, Modal, RoomCode, useTimeLeft } from "./components/ui.js";
import { Home } from "./screens/Home.js";
import { InstallApp } from "./components/InstallApp.js";
import { AchievementBanner } from "./components/AchievementBanner.js";
import { useInstall } from "./services/pwa.js";
import { Lobby } from "./screens/Lobby.js";
import { Order } from "./screens/Order.js";
import { Draft, Reveal } from "./screens/Draft.js";
import { Aborted, Lineup } from "./screens/Race.js";
import { Stadium } from "./screens/Stadium.js";
import { RaceIntro } from "./screens/RaceIntro.js";
import { unlockSounds } from "./services/audio.js";
import { scrollForGame } from "./services/activity.js";
import { TournamentPodium } from "./screens/Results.js";
import { send, useGame, useReady } from "./store/gameStore.js";
import { unlockAudio } from "./services/tts.js";
import type { Room } from "./store/room.js";

function Screen({ room }: { room: Room | null }) {
  if (!room) return <Home/>;
  switch (room.phase) {
    case "LOBBY": return <Lobby room={room}/>;
    case "DRAFT_1_ORDER_ROLL":
    case "DRAFT_2_ORDER_ROLL":
    case "RACE_1_ORDER_ROLL": return <Order room={room}/>;
    case "DRAFT_1_REVEAL":
    case "DRAFT_2_REVEAL": return <Reveal room={room}/>;
    case "DRAFT_1_PICKING":
    case "DRAFT_2_PICKING": return <Draft room={room}/>;
    case "RACE_LINEUP_SELECT": return <Lineup room={room}/>;
    case "RACE_INTRO": return <RaceIntro room={room}/>;
    case "MATCH_ABORTED": return <Aborted/>;
    case "RACE_ACTIVE":
    case "RACE_RESULTS": return <Stadium room={room}/>;
    case "TOURNAMENT_PODIUM": return <TournamentPodium room={room}/>;
  }
}

function Help({ close }: { close: () => void }) {
  return <Modal title="Cómo jugar" close={close}>
    <h2>Cómo jugar</h2>
    <ol className="instructions">
      <li><b>Reúne a tus amigos.</b> Crea una sala y comparte el código de cuatro letras. Pueden jugar de 2 a 6 personas.</li>
      <li><b>Forma tu equipo.</b> Tira el dado para decidir el orden y elige dos atletas en cada draft. En la segunda vuelta se invierte el orden.</li>
      <li><b>Compite en 4 carreras.</b> Elige en secreto un atleta distinto para cada carrera. Gana quien acumule más puntos.</li>
    </ol>
    <button className="button purple" onClick={close}>Entendido</button>
  </Modal>;
}

function Warning({ until }: { until: number }) {
  const ms = useTimeLeft(until);
  const ready = useReady();
  return <Modal title="¿Sigues ahí?">
    <TimerReset size={42} className="mx-auto"/>
    <h2>¿Sigues ahí?</h2>
    <p>Serás expulsado en {Math.ceil(ms / 1000)} s por inactividad.</p>
    <button className="button green" disabled={!ready} onClick={() => send({ type: "PING_ALIVE" })}>Sigo aquí</button>
  </Modal>;
}

function Toolbar({ room }: { room: Room | null }) {
  const [dialog, show] = useState<"menu" | "confirm" | "help" | null>(null);
  const status = useGame(s => s.status);
  const installMode = useInstall(s => s.mode);
  const ready = useReady();
  const close = () => show(null);
  const canLeave = room && room.phase !== "MATCH_ABORTED";
  const online = status === "ready";
  return <>
    <header className="topbar">
      {room && online ? <RoomCode code={room.roomCode}/> :
        <span className={"connection " + (online ? "online" : "")}>
          <i/>{online ? "En línea" : status === "offline" ? "Reconectando…" : "Conectando…"}
        </span>}
      {!room && <InstallApp mode={installMode}/>}
      <nav className="flex items-center gap-3">
        <AudioButton/>
        {canLeave ?
          <button className="round-button" onClick={() => show("menu")} aria-label="Menú de partida"><Menu/></button> :
          <button className="round-button" onClick={() => show("help")} aria-label="Cómo jugar"><CircleHelp/></button>}
      </nav>
    </header>
    {dialog === "help" && <Help close={close}/>}
    {canLeave && dialog === "menu" && <Modal title="Menú de partida" close={close}>
      <h2>Menú de partida</h2>
      <button className="button purple" onClick={() => show("help")}><CircleHelp/>Cómo jugar</button>
      <button className="button light" onClick={() => show("confirm")}><LogOut/>Abandonar partida</button>
      <button className="text-button" onClick={close}><X size={18}/>Cerrar</button>
    </Modal>}
    {canLeave && dialog === "confirm" && <Modal title="Abandonar partida" close={close}>
      <h2>¿Seguro que quieres abandonar?</h2>
      <p>No recibirás ninguna penalización.</p>
      <button className="button danger" disabled={!ready} onClick={() => { send({ type: "LEAVE_MATCH" }); close(); }}>
        Abandonar partida
      </button>
      <button className="text-button" onClick={close}>Cancelar</button>
    </Modal>}
  </>;
}

function Toast() {
  const notice = useGame(s => s.notice);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => useGame.setState({ notice: null }), 3200);
    return () => clearTimeout(timer);
  }, [notice]);
  return <AnimatePresence>{notice && <motion.div key={notice.text} role="status" className="toast"
    initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
    {notice.text}
  </motion.div>}</AnimatePresence>;
}

export function App() {
  const room = useGame(s => s.room);
  const warning = useGame(s => s.warning);
  const phase = room?.phase;
  useEffect(() => { scrollForGame(window, { top: 0, left: 0 }); }, [phase]);
  const unlock = phase === "LOBBY" ? unlockAudio : unlockSounds;
  return <div className={room ? "app playing" : "app"} onPointerDownCapture={unlock}
    onClickCapture={unlock} onKeyDownCapture={unlock}>
    <div className="scene" aria-hidden/>
    <Toolbar key={room?.roomCode} room={room}/>
    <Screen key={phase === "RACE_RESULTS" ? "RACE_ACTIVE" : phase} room={room}/>
    <Toast/>
    {(!phase || phase === "LOBBY" || phase === "MATCH_ABORTED") && <AchievementBanner/>}
    {warning && warning.pausedAt === undefined && <Warning until={warning.until}/>}
  </div>;
}

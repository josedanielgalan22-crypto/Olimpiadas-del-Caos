import { useEffect, useRef, useState } from "react";
import { Award, Check, LockKeyhole, X } from "lucide-react";
import { achievementTitles, initialTitles, type PlayerTitle, type Profile } from "@olimpiadas/shared";
import { medalIds, medals } from "../services/achievements.js";
import { send, useGame, useReady } from "../store/gameStore.js";
import { equip, useProgress } from "../store/progress.js";
import { BestiaryButton } from "./Bestiary.js";

const filters = ["Todos", "Desbloqueados", "Pendientes"] as const;
type Filter = typeof filters[number];
export function filterMedals(profile: Profile, filter: Filter) {
  return medalIds.filter(id => filter === "Todos" || !!profile.earned[id] === (filter === "Desbloqueados"));
}

interface Props {
  profile: Profile;
  choose: (title: PlayerTitle) => void;
  disabled?: boolean;
  close: () => void;
}

export function MedalCollection({ profile, choose, disabled, close }: Props) {
  const [filter, setFilter] = useState<Filter>("Todos");
  const count = Object.keys(profile.earned).length;
  const { stats, title } = profile;
  const rows = filterMedals(profile, filter);
  const records = [
    ["Carreras", stats.races], ["Victorias", stats.wins], ["Coronas", stats.crowns],
    ["Atletas", profile.used.length], ["Bombas", stats.bombs], ["Seises", stats.sixes],
    ["Tropiezos", stats.trips], ["Emotes", stats.emotes],
  ] as const;
  return <>
    <header className="medal-header">
      <h2>Medallero y Títulos</h2>
      <button onClick={close} aria-label="Cerrar medallero"><X/></button>
      <div><progress max={medalIds.length} value={count} aria-label="Logros desbloqueados"/>
        <b>{count} / {medalIds.length} logros</b></div>
    </header>
    <div className="medal-content">
      <dl className="career-stats">{records.map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <section className="title-selection">
        <h3>Tu título · <span>{title || "Sin título"}</span></h3>
        <div>{(["", ...initialTitles] as const).map(t =>
          <button key={t} aria-pressed={t === title} disabled={disabled} onClick={() => choose(t)}>
            {t === title && <Check size={14}/>} {t || "Sin título"}
          </button>)}</div>
      </section>
      <nav aria-label="Filtrar logros">{filters.map(f =>
        <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}>{f}</button>)}</nav>
      <ul className="medal-list">
        {rows.map(id => {
          const [icon, name, description] = medals[id];
          const prize = achievementTitles[id];
          const date = profile.earned[id];
          return <li key={id} className={date ? "earned" : "locked"}>
            <span aria-hidden>{icon}</span>
            <div>
              <h3>{name}</h3>
              <p>{description}</p>
              <strong>{date ? "✦" : <LockKeyhole size={13}/>} {prize}</strong>
              {date && <footer>
                <time dateTime={date}>{new Date(date).toLocaleDateString("es-ES")}</time>
                <button disabled={disabled || prize === title} onClick={() => choose(prize)}
                  aria-pressed={prize === title}>
                  {prize === title ? "✓ Equipado" : "Equipar título"}
                </button>
              </footer>}
            </div>
          </li>;
        })}
      </ul>
      {!rows.length && <p className="medal-empty">{count ? "¡Colección completa!" : "Amplía cinco cromos distintos para conseguir tu primera insignia."}</p>}
    </div>
  </>;
}

function Medallero({ close }: Pick<Props, "close">) {
  const dialog = useRef<HTMLDialogElement>(null);
  const profile = useProgress(s => s.profile);
  const ready = useReady();
  const lobby = useGame(s => s.room?.phase === "LOBBY");
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog className="album medallero" ref={dialog} aria-label="Medallero y Títulos"
    onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <MedalCollection profile={profile} close={close} disabled={lobby && !ready}
      choose={title => lobby ? send({ type: "UPDATE_PLAYER_TITLE", playerTitle: title }) : equip(title)}/>
  </dialog>;
}

export function CollectionButtons() {
  const [open, show] = useState(false);
  return <div className="collections">
    <BestiaryButton/>
    <button className="album-button" type="button" onClick={() => show(true)}>
      <Award size={20}/>Medallero
    </button>
    {open && <Medallero close={() => show(false)}/>}
  </div>;
}

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { BookOpen, Search, X, ZoomIn } from "lucide-react";
import { athletes, uiTheme, type AthleteId } from "@olimpiadas/shared";
import { Artwork, athleteById } from "./AthleteCard.js";
import { Modal } from "./ui.js";
import { recordView } from "../store/progress.js";
import { powerNames, powerType } from "./PowerNotice.js";

type Category = keyof typeof uiTheme.archetypes;
const categories = Object.keys(uiTheme.archetypes) as Category[];
const clean = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function searchAthletes(query: string, category?: Category) {
  const needle = clean(query);
  return athletes.filter(a => (!category || category === a.archetype) && clean([
    a.id, a.name, powerNames[a.id], a.fullDescription, a.ttsSummary, a.effectId, powerType(a),
  ].join(" ")).includes(needle));
}

function Sticker({ id, large }: { id: AthleteId; large?: boolean }) {
  const athlete = athleteById(id);
  const theme = uiTheme.archetypes[athlete.archetype];
  return <article className={"sticker" + (large ? " enlarged" : "")}
    style={{ "--accent": theme.color, "--tint": theme.bg } as CSSProperties}>
    <header><span>{theme.icon} {theme.label}</span><b>#{id.slice(-2)}</b></header>
    <div className="sticker-art"><Artwork id={id} lazy/>{!large && <ZoomIn size={18}/>}</div>
    <div className="sticker-text">
      <h3>{athlete.name}</h3>
      <small>{powerType(athlete)}</small>
      <strong>{powerNames[id]}</strong>
      <p>{athlete.fullDescription}</p>
    </div>
  </article>;
}

export function Bestiary({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [category, filter] = useState<Category>();
  const [query, search] = useState("");
  const [selected, select] = useState<AthleteId>();
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const results = searchAthletes(query, category);
  return <dialog className="album" ref={dialog} aria-label="Bestiario" onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="album-bar">
      <header><h2>Bestiario <small>{results.length} / {athletes.length}</small></h2>
        <button onClick={close} aria-label="Cerrar bestiario"><X/></button></header>
      <label><Search size={18}/><input type="search" value={query} placeholder="Buscar por nombre o efecto"
        aria-label="Buscar por nombre o efecto" onChange={e => { search(e.target.value); dialog.current!.scrollTop = 0; }}/></label>
      <nav aria-label="Filtrar por categoría">
        {[undefined, ...categories].map(key => <button key={key ?? "all"} aria-pressed={category === key}
          onClick={() => { filter(key); dialog.current!.scrollTop = 0; }}>
          {key ? uiTheme.archetypes[key].icon + " " + uiTheme.archetypes[key].label : "Todas"}
        </button>)}
      </nav>
    </div>
    <div className="album-grid">
      {results.map(a => <button className="sticker-button" aria-label={"Ampliar " + a.name}
        key={a.id} onClick={() => { select(a.id); recordView(a.id); }}><Sticker id={a.id}/></button>)}
      {!results.length && <p role="status">No hay criaturas con esos filtros.</p>}
    </div>
    {selected && <Modal title={athleteById(selected).name} zoom close={() => select(undefined)}>
      <Sticker id={selected} large/>
      <button className="button light mt-3" onClick={() => select(undefined)}>Volver al álbum</button>
    </Modal>}
  </dialog>;
}

export function BestiaryButton() {
  const [open, show] = useState(false);
  return <>
    <button className="album-button" type="button" onClick={() => show(true)}>
      <BookOpen size={19}/> Bestiario ({athletes.length})
    </button>
    {open && <Bestiary close={() => show(false)}/>}
  </>;
}

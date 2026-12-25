import { useState, type CSSProperties } from "react";
import { athletes, uiTheme, type AthleteId, type LobbyPlayer } from "@olimpiadas/shared";
import { Avatar, Modal, Timer } from "./ui.js";

export function athleteById(id: string) {
  return athletes.find(a => a.id === id)!;
}

export function Artwork({ id, lazy }: { id: AthleteId; lazy?: boolean }) {
  const visual = uiTheme.athleteVisuals[id];
  const [failed, setFailed] = useState<AthleteId>();
  const [loaded, setLoaded] = useState<AthleteId>();
  return <div className="artwork" aria-hidden>
    <span style={{ visibility: loaded === id && failed !== id ? "hidden" : "visible" }}>{visual.emoji}</span>
    {failed !== id && <img key={id} src={visual.assetPath} alt="" decoding="async" loading={lazy ? "lazy" : undefined}
      onLoad={() => setLoaded(id)} onError={() => setFailed(id)}/>}
  </div>;
}

interface Props {
  id: AthleteId;
  owner?: LobbyPlayer;
  used?: boolean;
  large?: boolean;
  selected?: boolean;
  summary?: boolean;
}

export function AthleteCard({ id, owner, used, large, selected, summary }: Props) {
  const athlete = athleteById(id);
  const theme = uiTheme.archetypes[athlete.archetype];
  const style = { "--accent": theme.color, "--tint": theme.bg } as CSSProperties;
  return <div style={style}
    className={["athlete", large && "large", (owner || used) && "assigned", selected && "chosen"].filter(Boolean).join(" ")}>
    <span className="badge">{theme.icon} {theme.label}</span>
    <Artwork id={id}/>
    <strong>{athlete.name}</strong>
    {large && <p>{summary ? athlete.ttsSummary : athlete.fullDescription}</p>}
    {owner && <span className="stamp"><Avatar player={owner}/><span className="truncate">{owner.name}</span></span>}
    {used && <span className="stamp">USADO</span>}
    {selected && <span className="stamp">Tu elección</span>}
  </div>;
}

export function CardZoomModal({ id, active, deadline, confirm, close, disabled }: {
  id: AthleteId; active: boolean; deadline: number | null; confirm: () => void; close: () => void; disabled: boolean;
}) {
  return <Modal title={athleteById(id).name} zoom close={close}>
    <Timer deadline={deadline} total={uiTheme.sessionTimeoutsSeconds.draftPick}/>
    <AthleteCard id={id} large/>
    <div className="dialog-actions">
      {active && <button className="button green" disabled={disabled} onClick={confirm}>Confirmar</button>}
      <button className="button light" onClick={close}>{active ? "Cancelar" : "Cerrar"}</button>
    </div>
  </Modal>;
}

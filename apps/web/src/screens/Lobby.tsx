import { useState } from "react";
import { Check, Crown, Play, UsersRound, X } from "lucide-react";
import { AddBot, MatchOptions } from "../components/MatchOptions.js";
import { CollectionButtons } from "../components/Medallero.js";
import { uiTheme } from "@olimpiadas/shared";
import { Avatar, Banner, PlayerTitle, TeamField } from "../components/ui.js";
import { send, useReady } from "../store/gameStore.js";
import { playerLabel, type Room } from "../store/room.js";

export function Lobby({ room: { self, players, settings } }: { room: Room }) {
  const { avatars, colors } = uiTheme.lobbyCosmetics;
  const connected = players.filter(p => p.connected).length;
  const ready = useReady();
  const [edit, setEdit] = useState<string>();
  const team = self.teamName ?? "";
  const changed = edit !== undefined && edit.trim() !== team;
  function update(avatarId: string, colorId: string) {
    send({ type: "UPDATE_COSMETICS", avatarId, colorId });
  }
  return <main className="stage narrow">
    <Banner tag="Antes de competir" title="Sala de espera"><CollectionButtons/></Banner>
    <section className="panel lobby-panel">
      <div className="lobby-columns">
        <div>
          <h2 className="subtitle"><UsersRound/>Jugadores <small>{players.length}/6</small></h2>
          <ul className="grid gap-2">
            {players.map(p => <li key={p.playerId} className="player-row">
              <Avatar player={p}/>
              <div className="min-w-0 flex-1">
                <strong className="block break-words">{playerLabel(p)}</strong>
                <PlayerTitle player={p}/>
                <small>{p.isBot ? "🤖 " + p.personality : p.connected ? (p.playerId === self.playerId ? "Tú" : "En línea") : "Desconectado"}</small>
              </div>
              {p.isHost && <Crown aria-label="Anfitrión" color="#91540c" fill="#ffcf24"/>}
              {self.isHost && p.isBot && <button className="remove-bot" disabled={!ready} aria-label={"Quitar a " + p.name}
                onClick={() => send({ type: "REMOVE_BOT", botId: p.playerId })}><X size={18}/></button>}
            </li>)}
          </ul>
          {self.isHost && players.length < 6 && <AddBot/>}
          {players.length < 6 && <p className="muted mt-4">Comparte el código de la sala para invitar a tus amigos.</p>}
        </div>
        <div className="cosmetics">
          <form className="team-edit" onSubmit={e => {
            e.preventDefault();
            if (ready && changed) {
              send({ type: "UPDATE_TEAM_NAME", teamName: edit.trim() });
              setEdit(undefined);
            }
          }}>
            <TeamField value={edit ?? team} onChange={setEdit}/>
            {changed && <button className="button purple" disabled={!ready}><Check/>Guardar equipo</button>}
          </form>
          <h2 className="subtitle">Tu avatar</h2>
          <div className="options">
            {avatars.filter(a => a.unlocked).map(a => <button key={a.id} aria-label={a.label} title={a.label}
              disabled={!ready} aria-pressed={a.id === self.avatarId}
              onClick={() => update(a.id, self.colorId)}>{a.icon}</button>)}
          </div>
          <h2 className="subtitle mt-5">Tu color</h2>
          <div className="options colors">
            {colors.filter(c => c.unlocked).map(c => <button key={c.id} aria-label={c.label} title={c.label}
              disabled={!ready} aria-pressed={c.id === self.colorId} style={{ backgroundColor: c.hex }}
              onClick={() => update(self.avatarId, c.id)}>{c.id === self.colorId && <Check color="white"/>}</button>)}
          </div>
        </div>
      </div>
      <MatchOptions host={self.isHost} settings={settings}/>
      {self.isHost && <button className="button gold mx-auto mt-6" disabled={!ready || connected < 2 || changed}
        onClick={() => send({ type: "START_MATCH" })}><Play fill="currentColor"/>Iniciar Partida</button>}
      {(!self.isHost || connected < 2) && <p className="mt-4 text-center muted">
        {connected < 2 ? "Se necesitan al menos 2 jugadores conectados." : "Esperando a que el anfitrión inicie la partida…"}
      </p>}
    </section>
  </main>;
}

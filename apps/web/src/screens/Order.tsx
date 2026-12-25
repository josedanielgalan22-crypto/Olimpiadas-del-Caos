import { Dices } from "lucide-react";
import { uiTheme } from "@olimpiadas/shared";
import { DiceRoller } from "../components/DiceRoller.js";
import { Avatar, Banner, Timer } from "../components/ui.js";
import { send, useGame, useReady } from "../store/gameStore.js";
import { playerLabel, type OrderRoom, type RevealRoom, type RoomAt } from "../store/room.js";

// Al resolver el último dado el servidor cambia de fase en el mismo envío.
export function OrderResult({ room }: { room: RevealRoom | RoomAt<"RACE_LINEUP_SELECT"> }) {
  const live = useGame(s => s.liveRolls);
  const history = room.game.orderHistory.at(-1);
  if (!history) return null;
  return <ol className="order-result" aria-label="Orden de salida">
    {history.order.map(id => {
      const player = room.players.find(p => p.playerId === id);
      if (!player) return null;
      const values = history.rollRounds.flatMap(round => round.rolls[id] ?? []);
      return <li key={id}>
        <span className="truncate" title={playerLabel(player)}>{playerLabel(player)}</span>
        <span title={"Tiradas " + values.join(", ")}>
          {values.length > 0 && <DiceRoller values={[values.at(-1)!]} live={live.includes(id)}/>}
        </span>
      </li>;
    })}
  </ol>;
}

export function Order({ room }: { room: OrderRoom }) {
  const live = useGame(s => s.liveRolls);
  const prompt = useGame(s => s.order);
  const ready = useReady();
  const { dice, rolledIds, ownRoll } = room.game;
  const round = dice.rollRounds.length + 1;
  const tied = round > 1;
  const canRoll = ownRoll === undefined && prompt?.roundNumber === round && prompt.eligiblePlayerIds.includes(room.self.playerId);
  const label = room.phase === "RACE_1_ORDER_ROLL" ? "Carrera 1" : room.phase === "DRAFT_1_ORDER_ROLL" ? "Draft 1" : "Draft 2";
  return <main className="stage narrow">
    <Banner tag={label + " · Ronda " + round} title={tied ? "¡Desempate!" : "Tirada de orden"}>
      <p>{tied ? "Solo vuelven a tirar los jugadores empatados." : "El dado más alto sale primero."}</p>
    </Banner>
    <section className="panel order-panel">
      <Timer deadline={room.deadline} total={uiTheme.sessionTimeoutsSeconds.diceRoll}/>
      <div className="rollers">
        {dice.groups.map(group => group.map(id => {
          const player = room.players.find(p => p.playerId === id)!;
          const previous = [...dice.rollRounds].reverse().find(r => r.rolls[id] !== undefined);
          const resolved = group.length === 1;
          const mine = id === room.self.playerId;
          const privateValue = mine ? ownRoll : undefined;
          const rolled = rolledIds.includes(id) || privateValue !== undefined;
          const value = privateValue ?? (rolled ? undefined : previous?.rolls[id]);
          return <div key={id} className={"roller " + (resolved ? "resolved" : tied ? "tie" : "")}>
            <Avatar player={player}/>
            <strong className="truncate w-full" title={playerLabel(player)}>{playerLabel(player)}</strong>
            {value === undefined ? <div className="die">?</div> :
              <DiceRoller key={round + "-" + rolled} values={[value]} live={live.includes(id)}
                rolling={!rolled && previous !== dice.rollRounds.at(-1) ? false : undefined}/>}
            <span>{resolved ? "Clasificado" : rolled ? mine ? "Tu tirada" : "Dado lanzado" :
              tied ? "Empate" : mine ? "Tu dado" : "Esperando"}</span>
          </div>;
        }))}
      </div>
      {canRoll ? <button className="button gold mx-auto" disabled={!ready} onClick={() => send({ type: "ROLL_ORDER_DICE" })}>
        <Dices/>Tirar dado</button> : <p className="text-center muted">Esperando las demás tiradas…</p>}
    </section>
  </main>;
}

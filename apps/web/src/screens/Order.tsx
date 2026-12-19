import { Dices } from "lucide-react";
import { motion } from "framer-motion";
import { uiTheme } from "@olimpiadas/shared";
import { Avatar, Banner, Timer } from "../components/ui.js";
import { send, useGame, useReady } from "../store/gameStore.js";
import type { OrderRoom, RevealRoom, RoomAt } from "../store/room.js";

// Al resolver el último dado el servidor cambia de fase en el mismo envío.
export function OrderResult({ room }: { room: RevealRoom | RoomAt<"RACE_LINEUP_SELECT"> }) {
  const history = room.game.orderHistory.at(-1);
  if (!history) return null;
  return <ol className="order-result" aria-label="Orden de salida">
    {history.order.map(id => {
      const player = room.players.find(p => p.playerId === id);
      if (!player) return null;
      const values = history.rollRounds.flatMap(round => round.rolls[id] ?? []);
      return <li key={id}>
        <span className="truncate">{player.name}</span>
        <b title={"Tiradas " + values.join(", ")}>{values.length > 2 ? "… " : ""}{values.slice(-2).join(" › ")}</b>
      </li>;
    })}
  </ol>;
}

export function Order({ room }: { room: OrderRoom }) {
  const prompt = useGame(s => s.order);
  const ready = useReady();
  const { dice, rolledIds } = room.game;
  const round = dice.rollRounds.length + 1;
  const tied = round > 1;
  const canRoll = prompt?.roundNumber === round && prompt.eligiblePlayerIds.includes(room.self.playerId);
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
          const rolled = rolledIds.includes(id);
          return <div key={id} className={"roller " + (resolved ? "resolved" : tied ? "tie" : "")}>
            <Avatar player={player}/>
            <strong className="truncate w-full">{player.name}</strong>
            <motion.div className="die" key={round + "-" + rolled}
              animate={{ rotate: rolled ? 360 : 0 }} transition={{ duration: uiTheme.animationTimingsMs.diceRollSpin / 1000 }}>
              {previous?.rolls[id] ?? "?"}
            </motion.div>
            <span>{resolved ? "Clasificado" : rolled ? "Dado lanzado" : tied ? "Empate" : id === room.self.playerId ? "Tu dado" : "Esperando"}</span>
          </div>;
        }))}
      </div>
      {canRoll ? <button className="button gold mx-auto" disabled={!ready} onClick={() => send({ type: "ROLL_ORDER_DICE" })}>
        <Dices/>Tirar dado</button> : <p className="text-center muted">Esperando las demás tiradas…</p>}
    </section>
  </main>;
}

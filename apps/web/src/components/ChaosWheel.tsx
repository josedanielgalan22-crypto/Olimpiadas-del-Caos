import type { CSSProperties } from "react";
import { chaosEvents, chaosEventIds, chaosSpinMs, type ChaosEvent } from "@olimpiadas/shared";

export function ChaosWheel({ event, round }: { event: ChaosEvent; round: number }) {
  const winner = chaosEvents[event];
  const index = chaosEventIds.indexOf(event);
  return <aside className="chaos-wheel" role="status" aria-label="Alerta de Caos"
    style={{ "--reel": 1440 - index * 90 + "deg", "--spin-ms": chaosSpinMs + "ms" } as CSSProperties}>
    <div>
      <small>Ronda {round}</small>
      <h2>¡Alerta de Caos!</h2>
      <div className="wheel-pointer" aria-hidden/>
      <div className="wheel-disc" aria-hidden>
        {chaosEventIds.map((id, i) => <span key={id} style={{ transform: "rotate(" + 90 * i + "deg)" }}>
          {chaosEvents[id].icon}
        </span>)}
      </div>
      <section><strong>{winner.name}</strong><p>{winner.description}</p></section>
    </div>
  </aside>;
}

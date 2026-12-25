import { useEffect, useState } from "react";
import { uiTheme } from "@olimpiadas/shared";

const spinMs = uiTheme.animationTimingsMs.diceRollSpin;
// Índices de las manchas en una cuadrícula de 3 × 3.
const pips = [[], [4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

function Face({ value }: { value: number }) {
  return <span className="dice-face" aria-hidden>
    {pips[value]?.map(i => <i key={i} style={{ gridRow: 1 + Math.floor(i / 3), gridColumn: 1 + i % 3 }}/>)}
  </span>;
}

// En carrera la cola controla las dos fases. En las rondas de orden el giro es local.
export function DiceRoller({ values, rolling, live = true }: { values: number[]; rolling?: boolean; live?: boolean }) {
  const [spinning, setSpinning] = useState(true);
  useEffect(() => {
    if (!live || rolling !== undefined) return;
    const id = setTimeout(() => setSpinning(false), spinMs);
    return () => clearTimeout(id);
  }, [rolling, live]);
  const moving = live && (rolling ?? spinning);
  const dice = values.slice(0, 2);
  return <span className="dice-roller" data-rolling={moving} role="img"
    aria-label={moving ? "Lanzando dados" : "Resultado del dado " + dice.join(" y ")}>
    {dice.map((value, i) => <span className="dice-unit" key={i} data-result={!moving && live ? value : undefined}>
      <span className="dice-cube" style={moving ? { animationDuration: spinMs + "ms" } : undefined}>
        {moving ? <span className="dice-reel" style={{ animationDuration: spinMs + "ms" }}>
          {[2, 6, 1, 5, 3, 4, 6, 2].map((face, index) => <Face key={index} value={face}/>)}
        </span> : <Face value={value}/>}
      </span>
      {!moving && live && value === 6 && <span className="six-sparks" aria-hidden/>}
      {!moving && <span className="dice-value">{value}</span>}
    </span>)}
  </span>;
}

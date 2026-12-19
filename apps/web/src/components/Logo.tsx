import { useId } from "react";

export function Logo() {
  const id = useId();
  return <svg viewBox="0 0 640 263" className="logo" role="img" aria-label="Olimpiadas del Caos">
    <defs>
      <linearGradient id={id + "ice"} x2="0" y2="1">
        <stop offset=".55" stopColor="#fff"/><stop offset="1" stopColor="#c1d9ff"/>
      </linearGradient>
      <linearGradient id={id + "gold"} x2="0" y2="1">
        <stop stopColor="#fff894"/><stop offset=".42" stopColor="#ffde32"/><stop offset="1" stopColor="#ff9400"/>
      </linearGradient>
      <g id={id + "type"} textAnchor="middle" strokeLinejoin="round" paintOrder="stroke">
        <text x="320" y="106" fontSize="102" textLength="568" lengthAdjust="spacingAndGlyphs"
          fill={`url(#${id}ice)`}>OLIMPIADAS</text>
        <text x="152" y="193" fontSize="63" textLength="112" lengthAdjust="spacingAndGlyphs" fill="white">DEL</text>
        <text x="379" y="220" fontSize="148" textLength="335" lengthAdjust="spacingAndGlyphs"
          fill={`url(#${id}gold)`}>CAOS</text>
      </g>
    </defs>
    <g transform="translate(22 0) skewX(-10)">
      <g fill="#ffdb24" stroke="#1b1048" strokeWidth="9" strokeLinejoin="round">
        <path d="M75 132 19 119 42 152 17 157 83 196 60 162 95 161Z"/>
        <path d="M567 134 629 112 604 147 630 150 554 202 578 161 548 162Z"/>
      </g>
      <use href={"#" + id + "type"} y="10" stroke="#1b1048" strokeWidth="21"/>
      <use href={"#" + id + "type"} y="5" stroke="#6431bd" strokeWidth="16"/>
      <use href={"#" + id + "type"} stroke="#1b1048" strokeWidth="15"/>
    </g>
  </svg>;
}

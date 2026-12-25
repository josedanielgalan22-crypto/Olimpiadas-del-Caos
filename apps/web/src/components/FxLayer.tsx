import { useEffect, useRef, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { stepDurationMs, type AnimationFxId, type AnimationStep } from "@olimpiadas/shared";
import { tilePoint, viewBox, type Place } from "./trackLayout.js";

type Point = { x: number; y: number };

function effect(fx: AnimationFxId, failed: boolean) {
  switch (fx) {
    case "FX_SPEED_BURST": return <g className="burst" strokeLinecap="round">
      <path d="M-112 -16h96 M-145 0H0 M-98 16h82" stroke="#27c6ff" strokeWidth="11"/>
      <path d="M-95 0H0" stroke="white" strokeWidth="5"/>
      <path fill="white" d="M0 -47L9 -10L48 0L9 10L0 47L-9 10L-48 0L-9 -10Z"/>
    </g>;
    case "FX_GAMBLE_SPARK": return failed ? <g className="dust" fill="#9ca3af">
      <circle r="25"/><circle cx="-24" cy="8" r="20"/><circle cx="24" cy="9" r="18"/><text y="12">×</text>
    </g> : <g className="roulette"><circle r="38" stroke="#ffbf18" strokeWidth="10" strokeDasharray="11 4" fill="#fff3aa88"/>
      <text y="11">⭐</text></g>;
    case "FX_AURA_DEBUFF": return <g><circle className="shock" r="52" stroke="#a855f7" fill="#74f6a944" strokeWidth="9"/>
      <circle className="shock" r="35" stroke="#4ade80" fill="none" strokeWidth="6"/><text y="9">−1</text></g>;
    case "FX_TRIP_STARS": return <g className="orbit">
      {[0, 120, 240].map(a => <text key={a} transform={"rotate(" + a + ") translate(0 -25)"}>⭐</text>)}
    </g>;
    case "FX_PUSH_BACK": return <g className="dust" fill="#ffddab" stroke="#9e5427" strokeWidth="2">
      <circle cx="24" cy="10" r="20"/><circle cx="0" cy="20" r="14"/><circle cx="49" cy="3" r="11"/>
      <text x="-8" y="5">💥</text></g>;
    case "FX_TETHER_PULL": return <g className="shock" fill="none" stroke="#ff80ba" strokeWidth="6">
      <ellipse rx="36" ry="27"/><ellipse rx="30" ry="21"/></g>;
    case "FX_SWAP_TELEPORT": return <g className="roulette" fill="none" strokeWidth="8">
      <ellipse rx="23" ry="44" stroke="#22f5ff"/><ellipse rx="44" ry="23" stroke="#fbb4ff"/></g>;
    case "FX_SHIELD_BLOCK": return <path className="block" stroke="white" strokeWidth="5" fill="#35fc9999"
      d="M0 -43L35 -29V-6Q35 26 0 44Q-35 26 -35 -6V-29Z M-18 0L-4 14L21 -13" />;
    case "FX_REACTION_PING": return <g>
      <circle className="shock" r="44" fill="none" stroke="#ff8a15" strokeWidth="9"/>
      <text y="5" className="ping">!</text></g>;
    case "FX_CHOMP_AND_SCORE": return <g fill="white" stroke="#dc345d" strokeWidth="4">
      <path className="bite" d="M-40 -25Q0 -53 40 -25L24 0L12 -17L0 0L-12 -17L-24 0Z"/>
      <path d="M-40 24Q0 51 40 24L24 2L12 17L0 2L-12 17L-24 2Z"/>
      <text className="score-star" y="-8">⭐</text>
    </g>;
  }
}

function link(fx: AnimationFxId, a: Point, b: Point) {
  const curve = (height: number) => "M" + a.x + " " + a.y + " Q" + ((a.x + b.x) / 2) + " " +
    ((a.y + b.y) / 2 + height) + " " + b.x + " " + b.y;
  if (fx === "FX_SWAP_TELEPORT") return <>
    <path d={curve(-90)} stroke="#21ffff"/><path d={curve(90)} stroke="#ffabff"/>
  </>;
  if (fx === "FX_TETHER_PULL") return <path d={curve(65)} stroke="#ff76a7" strokeWidth="10"/>;
  if (fx === "FX_REACTION_PING") return <path d={curve(-50)} stroke="#ff9a20" strokeDasharray="9 8"/>;
  if (fx === "FX_AURA_DEBUFF") return <path d={curve(45)} stroke="#62fdb8" strokeDasharray="16 6"/>;
}

function ScoreFlight({ step }: { step: AnimationStep }) {
  const star = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const source = document.getElementById("runner-" + step.actorPlayerId)?.getBoundingClientRect();
    const score = document.getElementById("score-" + step.actorPlayerId)?.getBoundingClientRect();
    if (!source || !score || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const translate = (rect: DOMRect) => "translate(" + (rect.left + rect.width / 2) + "px," +
      (rect.top + rect.height / 2) + "px)";
    const animation = star.current?.animate([
      { transform: translate(source) + " scale(.8)", opacity: 1 },
      { transform: translate(score) + " scale(1.3)", opacity: 1 },
    ], { duration: stepDurationMs(step), easing: "ease-in-out" });
    return () => animation?.cancel();
  }, [step]);
  return createPortal(<span ref={star} className="score-flight" aria-hidden>⭐ +{step.deltaPoints}</span>, document.body);
}

function TileFx({ step }: { step: AnimationStep }) {
  const kind = step.tileType ?? step.moveStyle;
  const start = tilePoint(step.fromTile!);
  const end = tilePoint(step.toTile ?? step.fromTile!);
  const middleRow = step.fromTile! >= 11 && step.fromTile! <= 20;
  const direction = (middleRow ? -1 : 1) * (kind === "BACK" ? -1 : 1);
  const at = (p: Point) => "translate(" + p.x + " " + (p.y - 20) + ")";
  return <svg className="fx-layer tile-fx" viewBox={viewBox} preserveAspectRatio="none" aria-hidden
    data-fx={kind} style={{ "--fx-time": stepDurationMs(step) + "ms" } as CSSProperties}>
    {kind === "RESET_START" && <g transform={at(start)}>
      <circle className="shock" r="52" stroke="#ff551e" strokeWidth="12" fill="#ffb01c"/>
      {Array.from({ length: 14 }, (_, i) => <g key={i} transform={"rotate(" + i * 360 / 14 + ")"}>
        <path className="ember" d="M-5 0 L0 -28 L6 -4 Z" fill={["#ff4c11","#ffcc24","#fff6ad"][i % 3]}
          style={{ "--reach": -(55 + i % 4 * 13) + "px" } as CSSProperties}/>
      </g>)}
      <path className="shock" d="M-45 0 -12 -10 -24 -34 0 -14 28 -40 16 -7 48 0 15 11 19 39 -5 16 -33 32 -17 8Z" fill="#fff9ce"/>
    </g>}
    {kind === "SWAP" && <g className="swap-link" fill="none" strokeWidth="6" strokeLinecap="round">
      {link("FX_SWAP_TELEPORT", { ...start, y: start.y - 25 }, { ...end, y: end.y - 25 })}
    </g>}
    {kind === "WARP" && [start, end].map((p, i) => <g key={i} transform={at(p)}>
      <g className="portal" fill="none" strokeWidth="6" strokeLinecap="round">
        <circle r="42" stroke={i ? "#ff8ff8" : "#6bfcff"} strokeDasharray="49 17"/>
        <circle r="32" stroke="#fff" strokeWidth="3" strokeDasharray="12 13"/>
        <path d="M-20 1Q-15 -25 6 -19T19 8T-6 14T-1 -3" stroke="#b285ff"/>
      </g>
    </g>)}
    {kind === "BONUS_PT" && <g transform={at(start)}>
      <circle className="shock" r="48" stroke="#ffcc0e" strokeWidth="7" fill="#fff58555"/>
      <g className="coin"><circle r="26" fill="#ffb211" stroke="#fff48d" strokeWidth="5"/>
        <path d="M0 -18 5 -5 19 -5 8 4 12 17 0 10 -12 17 -8 4 -19 -5 -5 -5Z" fill="#fffbd0"/></g>
    </g>}
    {(kind === "BOOST" || kind === "BACK") && <g transform={at(start) + " scale(" + direction + " 1)"}>
      <g className="burst" stroke={kind === "BOOST" ? "#fff885" : "#ff746d"} strokeWidth="9" strokeLinecap="round" fill="none">
        <path d="M-40 20 L-17 0 -40 -20 M-10 20 L13 0 -10 -20 M20 20 L43 0 20 -20"/>
      </g>
    </g>}
  </svg>;
}

export function FxLayer({ step, tokens, originId }: { step: AnimationStep; tokens: Place[]; originId?: string }) {
  if (step.kind === "POINTS_AWARDED" && typeof document !== "undefined") return <ScoreFlight step={step}/>;
  if (step.fromTile !== undefined && (step.moveStyle === "SWAP" || step.moveStyle === "WARP" ||
      (step.tileType && step.tileType !== "TRIP" && step.tileType !== "SWAP"))) return <TileFx step={step}/>;
  const fx = step.fxId ?? (step.kind === "RUNNER_TRIPPED" ? "FX_TRIP_STARS" : undefined);
  const find = (id?: string) => tokens.find(t => t.runner.playerId === id || (id && t.attached?.playerId === id));
  const actor = find(step.actorPlayerId);
  if (!fx || !actor) return null;
  const targets: Point[] = (step.targetPlayerIds ?? []).flatMap(id => find(id) ?? []);
  const source = find(originId);
  if (!targets.length && fx === "FX_REACTION_PING" && source) targets.push(source);
  const atTarget = ["FX_AURA_DEBUFF", "FX_PUSH_BACK", "FX_TRIP_STARS", "FX_CHOMP_AND_SCORE"].includes(fx);
  const anchors = atTarget && targets.length ? targets : fx === "FX_SWAP_TELEPORT" ? [actor, ...targets] : [actor];
  const failed = /fall|sin avance|cruz/i.test(step.toastText);
  return <svg className="fx-layer" viewBox={viewBox} preserveAspectRatio="none" aria-hidden data-fx={fx}
    style={{ "--fx-time": stepDurationMs(step) + "ms" } as CSSProperties}>
    {targets.map((target, i) => <g key={i} className="fx-link" fill="none" strokeWidth="5">
      {link(fx, actor, target)}
    </g>)}
    {anchors.map((p, i) => <g key={i} transform={"translate(" + p.x + " " + p.y + ")"}>
      {effect(fx, failed)}
    </g>)}
  </svg>;
}

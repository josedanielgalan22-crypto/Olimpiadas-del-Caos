import type { RaceState } from "./board.js";

// Los fotogramas publicados son inmutables. Al reanudar una decisión solo copiamos
// el índice, sin volver a clonar todas las posiciones de los turnos anteriores.
export function copyRace({ history, ...race }: RaceState): RaceState {
  return { ...structuredClone(race), history: { ...history, frames: history.frames.slice() } };
}

// Una muestra por turno, incluso si se pierde al levantarse. Solo desdoblamos
// un turno cuando el punto de origen o destino de un salto quedaría oculto.
export function checkpoint(race: RaceState, kind?: "RESET_START" | "SWAP", affected: string[] = []) {
  const { history: { frames, playerIds }, turnNumber: turn, roundNumber: round } = race;
  const last = frames.at(-1)!;
  const positions = playerIds.map((id, i) => race.runners.find(r => r.playerId === id)?.position ?? last.positions[i]!);
  if (!kind && last.turn === turn && positions.every((p, i) => last.positions[i] === p)) return;
  const event = kind && { kind, indices: affected.map(id => playerIds.indexOf(id)) };
  frames.push({ turn, round, positions, ...(event && { event }) });
}

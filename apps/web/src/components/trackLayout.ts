import type { Runner } from "../store/room.js";

export const viewBox = "0 0 1100 420";

export function tilePoint(index: number) {
  if (index <= 10) return { x: 60 + 98 * index, y: 82 };
  if (index <= 20) return { x: 1040 - (index - 11) * 980 / 9, y: 222 };
  return { x: 60 + (index - 21) * 980 / 9, y: 362 };
}

export function asPercent({ x, y }: { x: number; y: number }) {
  return { left: x / 11 + "%", top: y / 4.2 + "%" };
}

export function places(runners: Runner[]) {
  const track = runners.filter(r => !r.isEliminated && !r.attachedToPlayerId)
    .sort((a, b) => a.lastPositionSeq - b.lastPositionSeq);
  return track.map(runner => {
    const group = track.filter(r => r.position === runner.position);
    const index = group.indexOf(runner);
    const direction = runner.position >= 11 && runner.position <= 20 ? -1 : 1;
    const columns = Math.min(3, group.length);
    const { x, y } = tilePoint(runner.position);
    return {
      runner, index, crowded: group.length > 2,
      x: x + direction * ((columns - 1) / 2 - index % columns) * (columns === 2 ? 40 : 30),
      y: y - 25 + Math.floor(index / 3) * 30,
      attached: runners.find(r => !r.isEliminated && r.attachedToPlayerId === runner.playerId),
    };
  });
}
export type Place = ReturnType<typeof places>[number];

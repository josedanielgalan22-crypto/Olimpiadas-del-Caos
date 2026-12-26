import { finishIndex, sprintIndex } from "@olimpiadas/shared";
import { useGame } from "../store/gameStore.js";
import { playCue } from "./audio.js";
import { music, type Theme } from "./music.js";

type Frame = Pick<ReturnType<typeof useGame.getState>, "room" | "playback" | "status" | "sprint">;

export function themeFor({ room, playback, status, sprint }: Frame): Theme {
  if (room && status !== "ready") return "silent";
  if (room?.phase === "TOURNAMENT_PODIUM") return "celebration";
  if (room?.phase === "DRAFT_1_REVEAL" || room?.phase === "DRAFT_2_REVEAL") return "silent";
  if (room?.phase !== "RACE_ACTIVE" && room?.phase !== "RACE_RESULTS") return "lobby";
  const runners = playback.runners ?? (room.phase === "RACE_ACTIVE" ? room.game.race.runners : null);
  if (!runners || runners.some(r => r.finished || r.position >= finishIndex)) return "silent";
  // El servidor puede ir varias animaciones por delante de la ficha visible.
  if (sprint || (!playback.runners && room.sprintStarted) ||
      runners.some(r => !r.isEliminated && r.position >= sprintIndex)) return "sprint";
  return "race";
}

export function startSoundtrack() {
  const removeVisibility = music.observeVisibility(document);
  function update(frame: Frame) {
    const theme = themeFor(frame);
    music.setTheme(theme);
    const sprint = theme === "sprint";
    if (sprint === frame.sprint) return;
    // Una instantánea restaurada recupera el tempo sin volver a dar el aviso.
    if (sprint && frame.playback.runners && !document.hidden) playCue({ type: "sprint" });
    useGame.setState({ sprint });
  }
  update(useGame.getState());
  const unsubscribe = useGame.subscribe(update);
  return () => {
    unsubscribe();
    removeVisibility();
    music.setTheme("silent");
    music.dispose();
  };
}

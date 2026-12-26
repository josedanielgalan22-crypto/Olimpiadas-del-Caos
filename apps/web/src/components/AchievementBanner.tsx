import { useEffect, useState } from "react";
import { achievementTitles, type AchievementId } from "@olimpiadas/shared";
import { playCue } from "../services/audio.js";
import { medals } from "../services/achievements.js";
import { useGame } from "../store/gameStore.js";
import { useProgress } from "../store/progress.js";

export function AchievementBanner() {
  const first = useProgress(s => s.notices[0]);
  const celebrating = useGame(s => s.celebrating);
  const [fanfare, wait] = useState(celebrating);
  useEffect(() => {
    if (!fanfare) return;
    const timer = setTimeout(() => wait(false), 1450);
    return () => clearTimeout(timer);
  }, [fanfare]);
  const blocked = useGame(s => !!(s.playback.step || s.playback.powerNotice || s.playback.toasts.length ||
    s.notice || s.order));
  const [visible, show] = useState<AchievementId>();
  useEffect(() => {
    if (!first || blocked || fanfare) return;
    let timer: ReturnType<typeof setTimeout>;
    // No consumir el aviso debajo del zoom del Bestiario, una decisión o la pausa AFK.
    function check() {
      if (!first || document.hidden || document.querySelector("dialog[open]")) {
        clearTimeout(timer);
        show(undefined);
        return;
      }
      clearTimeout(timer);
      show(first);
      if (first !== useProgress.getState().announced) {
        useProgress.setState({ announced: first });
        playCue({ type: "achievement" });
      }
      timer = setTimeout(() => {
        useProgress.setState(s => ({ notices: s.notices.slice(1) }));
      }, 2800);
    }
    const observer = new MutationObserver(check);
    observer.observe(document.body, { attributes: true, attributeFilter: ["open"], subtree: true });
    document.addEventListener("visibilitychange", check);
    check();
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("visibilitychange", check);
      show(undefined);
    };
  }, [first, blocked, fanfare]);
  if (!first || first !== visible || blocked) return null;
  const [icon, name] = medals[first];
  return <aside key={first} className="achievement-banner" role="status">
    <span aria-hidden>{icon}</span>
    <div><small>Logro desbloqueado</small><strong>{name}</strong>
      <p>✦ {achievementTitles[first]}</p></div>
  </aside>;
}

import { create } from "zustand";
import { playerTitleSchema, type AchievementId, type AthleteId, type Profile } from "@olimpiadas/shared";
import { account, canEquip, explore, loadProfile, medalIds, profileKey } from "../services/achievements.js";
import type { Room } from "./room.js";

export const useProgress = create<{ profile: Profile; notices: AchievementId[]; announced?: AchievementId }>(() => ({
  profile: loadProfile(), notices: [],
}));

function save(profile: Profile) {
  const prior = useProgress.getState();
  if (prior.profile === profile) return;
  const earned = medalIds.filter(id => profile.earned[id] && !prior.profile.earned[id]);
  try { localStorage.setItem(profileKey, JSON.stringify(profile)); } catch { /* Perfil en memoria. */ }
  useProgress.setState({ profile, notices: [...prior.notices, ...earned] });
}

export function recordView(id: AthleteId) {
  save(explore(useProgress.getState().profile, id));
}

export function equip(title: string) {
  const { profile } = useProgress.getState();
  if (profile.title !== title && canEquip(profile, title)) save({ ...profile, title: playerTitleSchema.parse(title) });
}

export function syncProgress(room: Room) {
  if (room.phase === "LOBBY") return equip(room.self.playerTitle ?? "");
  save(account(useProgress.getState().profile, room));
}

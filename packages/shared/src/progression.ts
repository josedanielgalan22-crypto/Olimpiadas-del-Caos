import { z } from "zod";

export const initialTitles = ["Aspirante Olímpico", "Agitador Oficial"] as const;
export const achievementTitles = {
  debut: "Rookie del Estadio", crown: "Leyenda del Caos", lowRoll: "Sin Atajos",
  survivor: "Inmortal", turtle: "Caparazón de Oro", bots: "Terror de los Bots",
  ice: "Rey del Hielo", mine: "Artificiero", turbo: "Sin Frenos", chaos: "Hijo del Caos",
  comeback: "Ave Fénix", trips: "Rey de la Croqueta", party: "Agitador de Masas",
  curious: "Naturalista del Caos", award: "Imán de Premios", hatTrick: "Triple Amenaza",
  sixes: "Dado de Oro", veteran: "Veterano de Pista", collector: "Cazatalentos", wins: "As de la Meta",
} as const;
export type AchievementId = keyof typeof achievementTitles;
export const playerTitleSchema = z.string().trim().max(28).pipe(
  z.enum(["", ...initialTitles, ...Object.values(achievementTitles)]),
);
export type PlayerTitle = z.infer<typeof playerTitleSchema>;

const count = z.int().nonnegative();
const counters = z.strictObject({
  races: count, wins: count, crowns: count, bombs: count, sixes: count, trips: count, emotes: count,
});
const athleteList = z.array(z.string().regex(/^ath_(0[1-9]|[12]\d|3[0-6])$/)).max(36)
  .refine(ids => new Set(ids).size === ids.length);
export const profileSchema = z.strictObject({
  version: z.literal(1),
  stats: counters,
  used: athleteList, viewed: athleteList,
  earned: z.partialRecord(z.enum(Object.keys(achievementTitles) as AchievementId[]), z.iso.datetime()),
  title: playerTitleSchema,
  recent: z.array(counters.extend({ id: z.string().min(1).max(100), podium: z.boolean() })).max(8),
});
export type Profile = z.infer<typeof profileSchema>;

import { z } from "zod";
import { playerTitleSchema } from "./progression.js";
import themeData from "../../../03-ui-ux-and-flow/ui_theme.json" with { type: "json" };
import type { AnimationFxId, AthleteDefinition } from "./types.js";

const text = z.string().min(1);
const positiveInt = z.int().positive();
export const circuits = ["board_chaos", "board_ice", "board_mine", "board_turbo"] as const;
const boardId = z.enum(["board_normal", ...circuits]);

export const teamNameLimit = 24;
export const teamNameSchema = z.string().trim().max(teamNameLimit).regex(/^[^\p{Cc}]*$/u);
export const playerProfileSchema = z.object({
  playerName: z.string().trim().min(1).max(40).regex(/^[^\p{Cc}]+$/u),
  teamName: teamNameSchema.optional(),
  playerTitle: playerTitleSchema.optional(),
});

export const tournamentSchema = z.strictObject({
  minPlayers: z.literal(2),
  maxPlayers: z.literal(6),
  diceSides: z.literal(6),
  athletesPerPlayer: z.literal(4),
  draftsCount: z.literal(2),
  draftPoolMultiplier: z.literal(2),
  draftMode: z.literal("SNAKE"),
  rollOrderBeforeEachDraft: z.boolean(),
  rollOrderBeforeRace1: z.boolean(),
  subsequentRaceOrder: z.literal("INVERSE_PREVIOUS_STANDINGS"),
  tileTieBreaker: z.literal("EARLIEST_ARRIVAL_WINS"),
  draftUI: z.strictObject({
    pickTimeoutSeconds: positiveInt,
    autoPickOnTimeout: z.boolean(),
    allowCardZoomForAllPlayers: z.boolean(),
    activePickerBanner: text,
    waitingBannerTemplate: text,
  }),
  revealConfig: z.strictObject({
    ttsEnabledByDefault: z.boolean(),
    speechRate: z.number().positive(),
    delayBetweenCardsMs: z.int().nonnegative(),
    hostCanSkip: z.boolean(),
  }),
  finishersToEndRace: z.literal(2),
  races: z.array(z.strictObject({
    raceNumber: positiveInt,
    boardId,
    points: z.strictObject({ first: positiveInt, second: positiveInt }),
  })).length(4).refine(
    races => races.every((race, i) => race.raceNumber === i + 1),
    "Las carreras deben estar numeradas del 1 al 4 en orden",
  ),
});

const index = z.int().min(1).max(29);
const specialTile = z.discriminatedUnion("type", [
  z.strictObject({ index, type: z.literal("BOOST"), value: z.literal(2) }),
  z.strictObject({ index, type: z.literal("BACK"), value: z.literal(-2) }),
  z.strictObject({ index, type: z.literal("TRIP") }),
  z.strictObject({ index, type: z.literal("BONUS_PT"), value: z.literal(1), oneTimeOnly: z.boolean() }),
  z.strictObject({ index, type: z.literal("SWAP") }),
  z.strictObject({ index, type: z.literal("RESET_START"), targetIndex: z.literal(0) }),
  z.strictObject({ index, type: z.literal("WARP"), targetIndex: index }),
]);

const board = z.strictObject({
  boardId,
  name: text,
  startIndex: z.literal(0),
  finishIndex: z.literal(30),
  maxTileTriggersPerTurn: z.literal(32),
  specialTiles: z.array(specialTile),
}).refine(({ boardId, specialTiles }) => {
  const expected = { board_normal: 0, board_chaos: 14, board_ice: 21, board_mine: 17, board_turbo: 19 }[boardId];
  if (boardId === "board_chaos" && (!specialTiles.some(t => t.index === 23 && t.type === "RESET_START")
    || !specialTiles.some(t => t.index === 12 && t.type === "WARP" && t.targetIndex === 18))) return false;
  return specialTiles.length === expected && new Set(specialTiles.map(tile => tile.index)).size === expected;
}, "Cantidad o índices de casillas especiales incorrectos").refine(({ specialTiles }) => {
  const bonuses = new Set(specialTiles.filter(t =>
    ["BOOST", "BACK", "WARP", "BONUS_PT"].includes(t.type)).map(t => t.index));
  return specialTiles.every(tile => {
    if (tile.type === "BOOST" || tile.type === "BACK") {
      const end = tile.index + tile.value;
      return end >= 0 && end <= 30 && !bonuses.has(end);
    }
    return tile.type !== "WARP" || !bonuses.has(tile.targetIndex);
  });
}, "Una casilla de desplazamiento no puede terminar en otro bonus");

// Se puede validar por separado la rotación original o el catálogo ampliado.
export const boardsSchema = z.strictObject({
  boards: z.array(board).refine(boards => {
    const ids = new Set(boards.map(b => b.boardId));
    return ids.size === boards.length && ids.has("board_normal") && ids.has("board_chaos") &&
      (ids.size === 2 || ids.size === boardId.options.length);
  }, "Rotación o catálogo de circuitos incompleto o repetido"),
});
export const allBoardsSchema = boardsSchema.refine(data => data.boards.length === boardId.options.length,
  "Faltan circuitos temáticos");

const archetype = z.enum(["SPEED", "GAMBLE", "SABOTAGE", "TACTICAL", "REACTION", "SCORER"]);
const hook = z.enum([
  "ON_RACE_START", "ON_TURN_START", "PRE_ROLL", "ROLL", "POST_ROLL", "MODIFY_ROLL",
  "MOVE", "ON_PASS_PLAYER", "ON_SHARE_TILE", "ON_LAND", "ON_OTHER_ROLL",
  "ON_OTHER_MOVE", "ON_OTHER_TRIP", "ON_OTHER_TURN_END", "ON_RACE_END",
]);
const powerInput = z.strictObject({
  hook,
  type: z.enum(["PICK_NUMBER", "PICK_RIVAL", "CHOOSE_OPTION", "CONFIRM"]),
  promptText: text,
  options: z.union([z.array(z.strictObject({ id: text, label: text })), z.array(z.number())]).optional(),
  defaultAction: z.union([text, z.number(), z.boolean()]),
  // El catálogo conserva el plazo original. La duración de sesión se configura en el tema.
  timeoutSeconds: positiveInt.transform(() => themeData.sessionTimeoutsSeconds.powerDecision),
});

const athleteId = z.custom<keyof typeof themeData.athleteVisuals>(
  id => typeof id === "string" && /^ath_(0[1-9]|[12]\d|3[0-6])$/.test(id)
    && Object.hasOwn(themeData.athleteVisuals, id),
  "Se esperaba un ID de ath_01 a ath_36 con entrada en ui_theme.json",
);
const athlete = z.strictObject({
  id: athleteId,
  name: text,
  archetype,
  ttsSummary: text,
  fullDescription: text,
  hooks: z.array(hook).min(1),
  scope: z.enum(["SELF", "OTHERS", "ALL", "TARGET"]),
  priority: z.literal([10, 20, 30, 40, 50]),
  requiresInput: powerInput.nullable(),
  effectId: text,
  params: z.record(z.string(), z.unknown()),
}) satisfies z.ZodType<AthleteDefinition>;

export const catalogSchema = z.strictObject({
  theme: text,
  version: text,
  totalAthletes: z.literal(36),
  athletes: z.array(athlete).length(36)
    .refine(list => new Set(list.map(a => a.id)).size === list.length, "ID de atleta duplicado")
    .refine(list => new Set(list.map(a => a.effectId)).size === list.length, "effectId duplicado"),
});

const fx = z.enum([
  "FX_SPEED_BURST", "FX_GAMBLE_SPARK", "FX_AURA_DEBUFF", "FX_TRIP_STARS",
  "FX_PUSH_BACK", "FX_TETHER_PULL", "FX_SWAP_TELEPORT", "FX_SHIELD_BLOCK",
  "FX_REACTION_PING", "FX_CHOMP_AND_SCORE",
]) satisfies z.ZodType<AnimationFxId>;
const tileType = z.enum([
  "START", "NORMAL", "FINISH", "BOOST", "BACK", "TRIP", "BONUS_PT", "SWAP", "RESET_START", "WARP",
]);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const cosmetic = z.strictObject({ id: text, label: text, unlocked: z.boolean(), unlockSource: text });

export const themeSchema = z.strictObject({
  version: text,
  sessionTimeoutsSeconds: z.strictObject({
    diceRoll: z.literal(20),
    draftPick: z.literal(25),
    lineupSelect: z.literal(20),
    powerDecision: z.literal(30),
    afkWarning: z.literal(45),
    afkKick: z.literal(60),
  }),
  animationTimingsMs: z.strictObject({
    cardZoomOpen: positiveInt,
    diceRollSpin: positiveInt,
    diceResultHold: positiveInt,
    stepMovePerTile: positiveInt,
    powerFxDuration: positiveInt,
    toastDuration: positiveInt,
    tileEffectPause: positiveInt,
    revealDelayAfterTts: z.int().nonnegative(),
  }),
  ttsConfig: z.strictObject({
    lang: text, rate: z.number().positive(), pitch: z.number(), fallbackDurationMsIfMuted: positiveInt,
  }),
  archetypes: z.record(archetype, z.strictObject({ label: text, color, bg: color, icon: text })),
  tiles: z.record(tileType, z.strictObject({
    label: z.string(),
    icon: z.string(),
    bgColor: color,
    borderColor: color,
    textColor: color,
    tooltip: text,
    connectorStyle: z.literal("DOTTED_ARC_TO_TARGET").optional(),
  })),
  lobbyCosmetics: z.strictObject({
    avatars: z.array(cosmetic.extend({ icon: text })).min(1),
    colors: z.array(cosmetic.extend({ hex: color })).min(1),
  }),
  athleteVisuals: z.record(athleteId, z.strictObject({ emoji: text, primaryFx: fx, assetPath: text })),
});

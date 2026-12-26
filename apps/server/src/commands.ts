import { athletes, circuits, emotes, personalities, playerProfileSchema, playerTitleSchema, teamNameSchema, uiTheme, type ClientCommand } from "@olimpiadas/shared";
import { z } from "zod";

const cosmetics = {
  avatarId: z.enum(uiTheme.lobbyCosmetics.avatars.filter(a => a.unlocked).map(a => a.id)),
  colorId: z.enum(uiTheme.lobbyCosmetics.colors.filter(c => c.unlocked).map(c => c.id)),
};
const roomCode = z.string().regex(/^[A-Z]{4}$/);
const athleteId = z.enum(athletes.map(a => a.id));

export const credentials = z.strictObject({
  roomCode, sessionToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

// La identidad, los plazos, los dados y los comandos internos nunca proceden del cliente.
export const commandSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("SEND_EMOTE"), emote: z.enum(emotes) }),
  z.strictObject({ type: z.literal("CREATE_ROOM"), ...playerProfileSchema.shape, ...cosmetics }),
  z.strictObject({ type: z.literal("JOIN_ROOM"), roomCode, ...playerProfileSchema.shape, ...cosmetics }),
  z.strictObject({ type: z.literal("UPDATE_TEAM_NAME"), teamName: teamNameSchema }),
  z.strictObject({ type: z.literal("UPDATE_PLAYER_TITLE"), playerTitle: playerTitleSchema }),
  z.strictObject({ type: z.literal("UPDATE_COSMETICS"), ...cosmetics }),
  z.strictObject({ type: z.literal("ADD_BOT"), personality: z.enum(personalities) }),
  z.strictObject({ type: z.literal("REMOVE_BOT"), botId: z.uuid() }),
  z.strictObject({ type: z.literal("SET_MATCH_SETTINGS"), circuit: z.enum(circuits), chaosEnabled: z.boolean() }),
  z.strictObject({ type: z.literal("START_MATCH") }),
  z.strictObject({ type: z.literal("ROLL_ORDER_DICE") }),
  z.strictObject({ type: z.literal("SKIP_DRAFT_REVEAL") }),
  z.strictObject({ type: z.literal("CONFIRM_DRAFT_PICK"), athleteId }),
  z.strictObject({ type: z.literal("SELECT_RACE_ATHLETE"), athleteId }),
  z.strictObject({ type: z.literal("ROLL_TURN_DICE") }),
  z.strictObject({ type: z.literal("STAND_UP") }),
  z.strictObject({
    type: z.literal("SUBMIT_POWER_DECISION"), promptId: z.string().min(1).max(64),
    decision: z.union([z.string().max(64), z.number().int(), z.boolean()]),
  }),
  z.strictObject({ type: z.literal("PING_ALIVE") }),
  z.strictObject({ type: z.literal("PLAYER_ACTIVITY") }),
  z.strictObject({ type: z.literal("LEAVE_MATCH") }),
  z.strictObject({ type: z.literal("REQUEST_REMATCH") }),
]) satisfies z.ZodType<ClientCommand>;

export type Command = z.infer<typeof commandSchema>;

export class CommandError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

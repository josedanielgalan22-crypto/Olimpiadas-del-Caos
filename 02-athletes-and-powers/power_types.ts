export type Archetype =
  | "SPEED"
  | "GAMBLE"
  | "SABOTAGE"
  | "TACTICAL"
  | "REACTION"
  | "SCORER";

export type PowerHook =
  | "ON_RACE_START"
  | "ON_TURN_START"
  | "PRE_ROLL"
  | "ROLL"
  | "POST_ROLL"
  | "MODIFY_ROLL"
  | "MOVE"
  | "ON_PASS_PLAYER"
  | "ON_SHARE_TILE"
  | "ON_LAND"
  | "ON_OTHER_ROLL"
  | "ON_OTHER_MOVE"
  | "ON_OTHER_TRIP"
  | "ON_OTHER_TURN_END"
  | "ON_RACE_END";

export type PowerScope = "SELF" | "OTHERS" | "ALL" | "TARGET";

export type InputPromptType =
  | "PICK_NUMBER"
  | "PICK_RIVAL"
  | "CHOOSE_OPTION"
  | "CONFIRM";

export interface PowerInputOption {
  id: string;
  label: string;
}

export interface PowerInputSpec {
  hook: PowerHook;
  type: InputPromptType;
  promptText: string;
  options?: PowerInputOption[] | number[];
  defaultAction: string | number | boolean;
  timeoutSeconds: number;
}

export interface AthleteDefinition {
  id: string;
  name: string;
  archetype: Archetype;
  ttsSummary: string;
  fullDescription: string;
  hooks: PowerHook[];
  scope: PowerScope;
  priority: number; // 10=OVERRIDE, 20=MULTIPLIER, 30=ADD_SUB, 40=CLAMP_MIN, 50=EFFECT/REACTION
  requiresInput: PowerInputSpec | null;
  effectId: string;
  params: Record<string, unknown>;
}

export interface RunnerPowerExtension {
  isEliminated: boolean;
  eliminatedOrder: number | null; // Incremental; mayor = eliminado más tarde
  attachedToPlayerId: string | null; // Usado por Garrapata Chicle
  powerCooldowns: Record<string, number>; // Turnos restantes de enfriamiento
  usedOnceFlags: Record<string, boolean>; // Poderes de 1 uso por carrera o hitos
  powerMemory: Record<string, unknown>; // Estado auxiliar (ej. predictedWinnerId)
}

export interface TurnContext {
  raceNumber: number;
  activePlayerId: string;
  isExtraTurn: boolean;
  isReactiveMove: boolean;
  baseRoll: number | null;
  lastGlobalBaseRoll: number | null;
  lastGlobalFinalMove: number | null;
  calculatedMove: number;
  ignoreModifiers: boolean;
  skipRoll: boolean;
  tileTriggersThisTurn: number;
  userDecision?: unknown;
}

export type PowerHandler = (
  ownerPlayerId: string,
  context: TurnContext,
  params: Record<string, unknown>
) => void;

export type PowerRegistry = Record<string, Partial<Record<PowerHook, PowerHandler>>>;

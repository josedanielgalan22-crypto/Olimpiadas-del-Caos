import type { BotPersonality, ChaosEvent, MatchSettings } from "../packages/shared/src/config.js";
import type { Emote, Reaction } from "../packages/shared/src/social.js";

export type AnimationFxId =
  | "FX_SPEED_BURST"
  | "FX_GAMBLE_SPARK"
  | "FX_AURA_DEBUFF"
  | "FX_TRIP_STARS"
  | "FX_PUSH_BACK"
  | "FX_TETHER_PULL"
  | "FX_SWAP_TELEPORT"
  | "FX_SHIELD_BLOCK"
  | "FX_REACTION_PING"
  | "FX_CHOMP_AND_SCORE";

export type ExtendedGamePhase =
  | "LOBBY"
  | "DRAFT_1_ORDER_ROLL"
  | "DRAFT_1_REVEAL"
  | "DRAFT_1_PICKING"
  | "DRAFT_2_ORDER_ROLL"
  | "DRAFT_2_REVEAL"
  | "DRAFT_2_PICKING"
  | "RACE_1_ORDER_ROLL"
  | "RACE_LINEUP_SELECT"
  | "RACE_INTRO"
  | "RACE_ACTIVE"
  | "RACE_RESULTS"
  | "TOURNAMENT_PODIUM"
  | "MATCH_ABORTED";

export interface LobbyPlayer {
  isBot?: boolean;
  personality?: BotPersonality;
  playerId: string;
  name: string;
  teamName?: string;
  playerTitle?: string;
  isHost: boolean;
  avatarId: string;
  colorId: string;
  connected: boolean;
  totalPoints: number;
  lastInteractionAt: number; // Unix ms para control de AFK (45s aviso / 60s expulsión)
}

export interface ActivePowerPrompt {
  promptId: string;
  targetPlayerId: string;
  athleteId: string;
  hook: string;
  type: "PICK_NUMBER" | "PICK_RIVAL" | "CHOOSE_OPTION" | "CONFIRM";
  promptText: string;
  options: Array<{ id: string | number; label: string }>;
  expiresAt: number; // Unix ms, incluye la reproducción previa y 30 segundos para decidir
}

export interface AnimationStep {
  stepId: string;
  botReaction?: Reaction;
  kind:
    | "CHAOS_ALERT"
    | "DICE_ROLLED"
    | "POWER_TRIGGERED"
    | "RUNNER_MOVED"
    | "TILE_TRIGGERED"
    | "RUNNER_TRIPPED"
    | "RUNNER_STOOD_UP"
    | "RUNNER_ELIMINATED"
    | "POINTS_AWARDED"
    | "EXTRA_TURN_GRANTED";
  actorPlayerId: string;
  targetPlayerIds?: string[];
  athleteId?: string;
  fxId?: AnimationFxId;
  fromTile?: number;
  toTile?: number;
  tileType?: "BOOST" | "BACK" | "TRIP" | "BONUS_PT" | "SWAP" | "RESET_START" | "WARP";
  // SWAP y su pareja son dos desplazamientos lógicos en el mismo intervalo visual.
  moveStyle?: "RESET_START" | "WARP" | "SWAP" | "SWAP_PARTNER";
  lastPositionSeq?: number;
  diceValues?: number[];
  effectiveDice?: number[];
  chaosEvent?: ChaosEvent;
  roundNumber?: number;
  deltaPoints?: number;
  toastText: string;
  feedText: string;
}

/**
 * Comandos enviados desde el Cliente hacia el Servidor
 */
export type ClientCommand =
  | { type: "SEND_EMOTE"; emote: Emote }
  | { type: "ADD_BOT"; personality: BotPersonality }
  | { type: "REMOVE_BOT"; botId: string }
  | ({ type: "SET_MATCH_SETTINGS" } & MatchSettings)
  | { type: "CREATE_ROOM"; playerName: string; teamName?: string; playerTitle?: string; avatarId: string; colorId: string }
  | { type: "JOIN_ROOM"; roomCode: string; playerName: string; teamName?: string; playerTitle?: string; avatarId: string; colorId: string }
  | { type: "UPDATE_PLAYER_TITLE"; playerTitle: string }
  | { type: "UPDATE_TEAM_NAME"; teamName: string }
  | { type: "UPDATE_COSMETICS"; avatarId: string; colorId: string }
  | { type: "START_MATCH" } // Solo host, requiere >= 2 jugadores
  | { type: "ROLL_ORDER_DICE" } // Pulsación manual (límite 20s)
  | { type: "SKIP_DRAFT_REVEAL" } // Solo host
  | { type: "CONFIRM_DRAFT_PICK"; athleteId: string } // Jugador en turno (límite 25s)
  | { type: "SELECT_RACE_ATHLETE"; athleteId: string } // Blind pick previo a carrera
  | { type: "ROLL_TURN_DICE" } // Pulsación manual en turno de carrera (límite 20s)
  | { type: "STAND_UP" } // Consume el turno de recuperación sin tirar el dado.
  | { type: "SUBMIT_POWER_DECISION"; promptId: string; decision: unknown } // Poder activo (límite 30s)
  | { type: "PLAYER_ACTIVITY" } // Gesto local, sin identificador ni hora del cliente
  | { type: "PING_ALIVE" } // Confirmación manual de presencia
  | { type: "LEAVE_MATCH" } // Abandono voluntario sin penalización
  | { type: "REQUEST_REMATCH" }; // Solo host en TOURNAMENT_PODIUM

/**
 * Eventos enviados desde el Servidor hacia los Clientes
 */
export type ServerEvent =
  | ({ type: "EMOTE" } & Reaction)
  | { type: "ROOM_STATE_SYNC"; roomCode: string; phase: ExtendedGamePhase; players: LobbyPlayer[]; payload: unknown }
  | { type: "ORDER_ROLL_PROMPT"; eligiblePlayerIds: string[]; roundNumber: number; expiresAt: number }
  | { type: "ORDER_ROLL_PRIVATE"; roundNumber: number; value: number } // Exclusivo del jugador que tiró
  | { type: "ORDER_ROLL_RESULT"; rolls: Record<string, number>; tiedGroups: string[][]; resolvedOrder?: string[] }
  | { type: "REVEAL_CARD_SHOW"; draftNumber: 1 | 2; cardIndex: number; totalCards: number; athleteId: string }
  | { type: "REVEAL_SKIPPED"; draftNumber: 1 | 2 }
  | { type: "DRAFT_TURN_CHANGED"; activePickerId: string; expiresAt: number; remainingPool: string[] }
  | { type: "DRAFT_PICK_CONFIRMED"; playerId: string; athleteId: string; autoPicked: boolean }
  | { type: "RACE_LINEUP_REVEALED"; raceNumber: number; assignments: Record<string, string> }
  | { type: "TURN_ROLL_PROMPT"; activePlayerId: string; isExtraTurn: boolean; expiresAt: number }
  | { type: "STAND_UP_PROMPT"; activePlayerId: string; isExtraTurn: boolean; expiresAt: number }
  | { type: "POWER_DECISION_PROMPT"; prompt: ActivePowerPrompt }
  | { type: "ANIMATION_BATCH"; steps: AnimationStep[] } // Se reproduce en cola estricta (AnimationQueue)
  | { type: "AFK_WARNING"; secondsRemaining: number } // Enviado solo al jugador afectado a los 45s
  | { type: "AFK_CLEARED" } // Privado, solo al retirar un aviso tras un gesto
  | { type: "PLAYER_KICKED_AFK"; playerId: string; playerName: string }
  | { type: "PLAYER_LEFT"; playerId: string; playerName: string }
  | { type: "HOST_CHANGED"; newHostPlayerId: string }
  | { type: "MATCH_ABORTED"; reason: "NOT_ENOUGH_PLAYERS"; message: string }
  | { type: "ERROR_NOTICE"; code: string; message: string };

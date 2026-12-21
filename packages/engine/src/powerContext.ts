import type {
  AthleteDefinition, PowerHook, PowerInputSpec, TurnContext, SpecialTile,
} from "@olimpiadas/shared";
import type { RaceState, Runner } from "./board.js";
import type { RngProvider } from "./rng.js";

export interface Invocation {
  hook: PowerHook;
  ownerId: string;
  targetId?: string;
}

// Solo datos serializables. La siguiente llamada a un poder queda al frente
// hasta que recibe su respuesta, sin conservar funciones ni el generador.
export interface TurnFrame extends TurnContext {
  stage: "ON_RACE_START" | "ON_TURN_START" | "STAND_UP" | "PRE_ROLL" | "ROLL" | "POST_ROLL" |
    "MODIFY_ROLL" | "MOVE" | "ON_SHARE_TILE" | "ON_LAND" | "END";
  calls: Invocation[];
  // Compartido por los desplazamientos anidados y serializable entre decisiones.
  reactionKeys: string[];
  rollRequested: boolean;
  startingGaps: number[];
  startPosition: number;
  dice: number[];
  stopped: boolean;
  stolen: boolean;
  ignoreTile: boolean;
  defaultAction?: PowerInputSpec["defaultAction"];
}

export interface PowerContext {
  owner: Runner;
  actor: Runner;
  target?: Runner;
  turn: TurnFrame;
  race: RaceState;
  rng: RngProvider;
  active: Runner[];
  rivals: Runner[];
  leader: Runner | undefined;
  tile?: SpecialTile;
  params: AthleteDefinition["params"];
  num(key: string): number;
  numbers(key: string): number[];
  ask(overrides?: Partial<PowerInputSpec>): string | number | boolean | undefined;
  fx(message: string, ...targets: Runner[]): void;
  points(amount: number): void;
  trip(runner: Runner): void;
  immuneToTrip(runner: Runner): boolean;
  stopAt(position: number): void;
  claimReaction(target?: Runner): boolean;
  move(runner: Runner, destination: number): void;
  swap(other: Runner): void;
  react(distance: number): void;
  extraTurn(): void;
  eliminate(victims: Runner[]): void;
}

export type Effects = Record<string, Partial<Record<PowerHook, (ctx: PowerContext) => void>>>;

export function isEngineContext(context: TurnContext): context is TurnContext & { power: PowerContext } {
  return "power" in context;
}

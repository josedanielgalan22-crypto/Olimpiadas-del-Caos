import boardsData from "../../../01-core-rules/boards.json" with { type: "json" };
import tournamentData from "../../../01-core-rules/tournament_config.json" with { type: "json" };
import athletesData from "../../../02-athletes-and-powers/athletes.json" with { type: "json" };
import themeData from "../../../03-ui-ux-and-flow/ui_theme.json" with { type: "json" };
import { allBoardsSchema, catalogSchema, circuits, themeSchema, tournamentSchema } from "./schemas.js";

export const tournamentConfig = tournamentSchema.parse(tournamentData);
export const { boards: allBoards } = allBoardsSchema.parse(boardsData);
export const finishIndex = allBoards[0]!.finishIndex;
export const sprintIndex = finishIndex - 6;
// La rotación original sigue disponible para consumidores del torneo clásico.
export const boards = allBoards.filter(b => tournamentConfig.races.some(r => r.boardId === b.boardId));
export function boardFor(id: BoardId) {
  const board = allBoards.find(b => b.boardId === id);
  if (!board) throw new Error("Circuito desconocido");
  return board;
}
export { circuits };
export type CircuitId = typeof circuits[number];
export interface MatchSettings { circuit: CircuitId; chaosEnabled: boolean }
export function raceBoard(raceNumber: number, circuit: CircuitId = "board_chaos") {
  return boardFor(circuit === "board_chaos" ? tournamentConfig.races[raceNumber - 1]!.boardId : circuit);
}
export const chaosEvents = {
  INVERTED: { name: "Dados Invertidos", icon: "🎲", description: "Cada dado se invierte · 1 ↔ 6, 2 ↔ 5, 3 ↔ 4" },
  WET: { name: "Pista Mojada", icon: "💧", description: "Un 1 provoca un tropiezo tras moverte" },
  WIND: { name: "Viento a Favor", icon: "🌬️", description: "+1 casilla en cada avance con dado" },
  GOLD: { name: "Fiebre del Oro", icon: "🪙", description: "Las casillas de puntos valen el doble" },
} as const;
export type ChaosEvent = keyof typeof chaosEvents;
export const chaosEventIds = Object.keys(chaosEvents) as ChaosEvent[];
export const personalities = ["KAMIKAZE", "SABOTEADOR", "ESTRATEGA"] as const;
export type BotPersonality = typeof personalities[number];
export const athleteCatalog = catalogSchema.parse(athletesData);
export const { athletes } = athleteCatalog;
export const uiTheme = themeSchema.parse(themeData);

for (const { id } of athletes) {
  const visual = uiTheme.athleteVisuals[id];
  if (!visual || visual.assetPath !== `/assets/athletes/${id}.png`) {
    throw new Error(`ui_theme.json: falta la entrada visual o la ruta de arte es incorrecta para ${id}`);
  }
}

if (tournamentConfig.draftUI.pickTimeoutSeconds !== uiTheme.sessionTimeoutsSeconds.draftPick) {
  throw new Error("El tiempo de selección del draft difiere entre tournament_config.json y ui_theme.json");
}

export type TournamentConfig = typeof tournamentConfig;
export type Board = (typeof boards)[number];
export type BoardId = Board["boardId"];
export type SpecialTile = Board["specialTiles"][number];
export type UiTheme = typeof uiTheme;
export type TileType = keyof UiTheme["tiles"];
export type AthleteId = (typeof athletes)[number]["id"];

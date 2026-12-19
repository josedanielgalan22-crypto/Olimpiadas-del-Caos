import boardsData from "../../../01-core-rules/boards.json" with { type: "json" };
import tournamentData from "../../../01-core-rules/tournament_config.json" with { type: "json" };
import athletesData from "../../../02-athletes-and-powers/athletes.json" with { type: "json" };
import themeData from "../../../03-ui-ux-and-flow/ui_theme.json" with { type: "json" };
import { boardsSchema, catalogSchema, themeSchema, tournamentSchema } from "./schemas.js";

export const tournamentConfig = tournamentSchema.parse(tournamentData);
export const { boards } = boardsSchema.parse(boardsData);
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

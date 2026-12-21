import { expect, test } from "vitest";
import { athletes, boards, tournamentConfig, uiTheme } from "../src/index.js";
import { boardsSchema } from "../src/schemas.js";

test.each([4, 14, 15])("rechaza un BOOST en %i que llevaría a un punto o a otro desplazamiento", index => {
  const copy = structuredClone(boards);
  const chaos = copy.find(b => b.boardId === "board_chaos")!;
  chaos.specialTiles.find(t => t.type === "BOOST")!.index = index;
  expect(boardsSchema.safeParse({ boards: copy }).success).toBe(false);
});

test("el catálogo tiene 36 atletas distintos y una entrada visual para cada ID", () => {
  const ids = athletes.map(athlete => athlete.id);
  expect(ids).toHaveLength(36);
  expect(new Set(ids).size).toBe(36);
  expect(Object.keys(uiTheme.athleteVisuals).sort()).toEqual([...ids].sort());
});

test("los dos tableros del torneo tienen 31 posiciones, de la 0 a la 30", () => {
  expect(boards).toHaveLength(2);
  const ids = new Set(boards.map(board => board.boardId));
  expect(ids).toEqual(new Set(["board_normal", "board_chaos"]));
  expect(new Set(tournamentConfig.races.map(race => race.boardId))).toEqual(ids);

  for (const { startIndex, finishIndex, specialTiles } of boards) {
    expect(startIndex).toBe(0);
    expect(finishIndex).toBe(30);
    expect(finishIndex - startIndex + 1).toBe(31);
    for (const { index } of specialTiles) {
      expect(index).toBeGreaterThan(startIndex);
      expect(index).toBeLessThan(finishIndex);
    }
  }
});

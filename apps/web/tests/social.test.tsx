import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { createRace } from "@olimpiadas/engine";
import { athletes, emotes, type AnimationStep, type AthleteId, type LobbyPlayer } from "@olimpiadas/shared";
import { Commentator } from "../src/services/commentator.js";
import { playerLabel } from "../src/store/room.js";
import { RaceChart, turnCoordinates } from "../src/components/RaceChart.js";
import { EmoteBar } from "../src/components/Reactions.js";

const step = (kind: AnimationStep["kind"], data?: Partial<AnimationStep>): AnimationStep => ({
  stepId: "1", kind, actorPlayerId: "a", toastText: "Efecto", feedText: "FX", ...data,
});

it("rota el guion por jugada y respeta nombres, equipos opcionales y caracteres especiales", () => {
  const commentator = new Commentator();
  for (const teamName of ["", "  ", "Rayo $& <Sol>"]) {
    const name = "Mía $1 & Ø";
    const label = playerLabel({ name, teamName });
    expect(label).toBe(teamName.trim() ? name + " de " + teamName : name);
    for (const event of [step("DICE_ROLLED", { diceValues: [6] }), step("DICE_ROLLED", { diceValues: [1] }),
      step("TILE_TRIGGERED", { tileType: "RESET_START" }), step("RUNNER_MOVED", { moveStyle: "WARP" }),
      step("RUNNER_MOVED", { moveStyle: "SWAP" }), step("RUNNER_TRIPPED"), step("RUNNER_STOOD_UP"),
      step("POWER_TRIGGERED", { athleteId: "ath_28" }), step("RUNNER_MOVED", { toTile: 30 })]) {
      let last;
      for (let n = 0; n < 7; n++) {
        const line = commentator.narrate(event, [], label);
        expect(line).toContain(label);
        expect(line).not.toBe(last);
        if (event.kind === "POWER_TRIGGERED") expect(line).toContain("Loro Envidioso");
        last = line;
      }
    }
  }
  expect(commentator.narrate(step("CHAOS_ALERT", { chaosEvent: "WET" }), [])).toContain("Pista Mojada");
  expect(commentator.narrate(step("DICE_ROLLED", { diceValues: [4] }), [])).toBeUndefined();
  expect(commentator.narrate(step("POWER_TRIGGERED", { athleteId: "ath_02" }), [])).toBeUndefined();
});

it("distingue adelantar al líder de empatarlo o adelantar solo a un eliminado", () => {
  const commentator = new Commentator();
  const { runners } = createRace("board_normal", ["a","b","c"], { a: "ath_01", b: "ath_02", c: "ath_03" });
  runners[1]!.position = 10;
  runners[2]!.position = 14;
  runners[2]!.isEliminated = true;
  const move = (fromTile: number, toTile: number) =>
    commentator.narrate(step("RUNNER_MOVED", { fromTile, toTile }), runners, "Ada");
  expect(move(8,10)).toBeUndefined();
  expect(move(9,11)).toContain("Ada");
  expect(move(11,15)).toBeUndefined();
});

it.each([2,3,4,5,6])("dibuja %i líneas SVG con miniatura, leyenda, hitos y tiempos proporcionales", count => {
  const players: LobbyPlayer[] = Array.from({ length: count }, (_, i) => ({
    name: "Atleta " + i, teamName: i ? "" : "Rayo & Sol", playerId: "p" + i, colorId: "col_red",
    avatarId: "av_star", isHost: !i, connected: true, totalPoints: 0, lastInteractionAt: 0,
  }));
  const ids = players.map(p => p.playerId);
  const picks: Record<string, AthleteId> = Object.fromEntries(ids.map((id,i) => [id, athletes[i]!.id]));
  const race = createRace("board_chaos", ids, picks);
  race.history.frames.push(
    { turn: 1, round: 1, positions: ids.map(() => 23) },
    { turn: 1, round: 1, positions: ids.map(() => 0), event: { kind: "RESET_START", indices: [0] } },
    { turn: 2, round: 1, positions: ids.map(() => 20), event: { kind: "SWAP", indices: [0,1] } },
  );
  expect(turnCoordinates(race.history.frames)).toEqual([0, .5, 1, 2]);
  const html = renderToStaticMarkup(<RaceChart players={players} result={{ raceNumber: 1, race, points: {}, standings: ids }}/>);
  expect(html.match(/<polyline/g)).toHaveLength(count);
  expect(html.match(/<button/g)).toHaveLength(count);
  expect(html.match(/class="chart-mark"/g)).toHaveLength(3);
  expect(html).toContain("Atleta 0 de Rayo &amp; Sol");
  expect(html).not.toContain("Atleta 1 de ");
  for (const id of Object.values(picks)) expect(html).toContain("/assets/athletes/" + id + ".png");
});

it("la barra solo ofrece las seis reacciones autorizadas", () => {
  const html = renderToStaticMarkup(<EmoteBar/>);
  expect(html.match(/<button/g)).toHaveLength(6);
  for (const emote of emotes) expect(html).toContain(emote);
});

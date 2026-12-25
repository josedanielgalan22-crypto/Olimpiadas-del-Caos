import { tournamentConfig } from "@olimpiadas/shared";
import { raceStandings } from "../board.js";
import type { Effects } from "../powerContext.js";
import { randomInt, rollDie } from "../rng.js";

export const gamble = {
  GAMBLE_EXACT_DOUBLE: {
    PRE_ROLL({ ask, turn }) { turn.userDecision = ask(); },
    MODIFY_ROLL({ turn, num, fx }) {
      if (turn.baseRoll === turn.userDecision) {
        turn.calculatedMove *= num("multiplier");
        fx("Predicción acertada, avance doble");
      } else fx("Predicción fallida");
    },
  },
  GAMBLE_PREDICT_RACE_WINNER: {
    ON_RACE_START({ ask, owner, fx }) {
      const prediction = ask();
      if (prediction === undefined) return;
      owner.powerMemory.predictedWinnerId = prediction;
      fx("Predicción guardada");
    },
    ON_RACE_END({ race, owner, fx, points }) {
      if (raceStandings(race.runners)[0] !== owner.powerMemory.predictedWinnerId) return;
      fx("Acierta el ganador");
      points(tournamentConfig.races[race.raceNumber - 1]!.points.second);
    },
  },
  GAMBLE_EVEN_DOUBLE_ODD_ZERO: {
    PRE_ROLL({ ask, turn }) { turn.userDecision = ask(); },
    MODIFY_ROLL({ turn, num, fx }) {
      if (!turn.userDecision) return;
      const even = turn.baseRoll! % 2 === 0;
      turn.calculatedMove *= even ? num("multiplier") : 0;
      fx(even ? "Par, avance doble" : "Impar, sin avance");
    },
  },
  GAMBLE_TWO_DICE_DOUBLES_TRIP: {
    ROLL({ turn, rng, race, fx }) {
      const other = rollDie(rng, race.chaosEvent === "INVERTED");
      turn.dice.push(other);
      turn.baseRoll = Math.max(other, turn.baseRoll!);
      turn.calculatedMove = turn.dice[0] === other ? 0 : turn.baseRoll;
      fx(turn.calculatedMove ? "Usa el dado mayor" : "Dobles, sin avance");
    },
    ON_LAND({ turn, trip, owner }) { if (turn.dice[0] === turn.dice[1]) trip(owner); },
  },
  GAMBLE_COIN_FLIP: {
    PRE_ROLL({ ask, turn }) { if (ask() === "COIN") turn.skipRoll = true; },
    ROLL({ turn, rng, num, fx }) {
      if (!turn.skipRoll) return;
      const heads = randomInt(rng, 0, 1) === 1;
      turn.calculatedMove = num(heads ? "headsMove" : "tailsMove");
      fx(heads ? "Cara, avance de 7" : "Cruz, avance de 1");
    },
  },
  GAMBLE_HIGH_LOW: {
    PRE_ROLL({ ask, turn }) { turn.userDecision = ask(); },
    MODIFY_ROLL({ turn, num, fx }) {
      const hit = turn.userDecision === (turn.baseRoll! >= 4 ? "HIGH" : "LOW");
      turn.calculatedMove += num(hit ? "hitBonus" : "missPenalty");
      fx(hit ? "Acierto +2" : "Fallo −1");
    },
  },
} satisfies Effects;

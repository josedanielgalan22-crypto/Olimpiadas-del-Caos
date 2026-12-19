import { raceStandings } from "../board.js";
import type { Effects } from "../powerContext.js";

export const scorer = {
  SCORER_ELIMINATE_ON_LAND: {
    ON_LAND({ owner, rivals, num, fx, eliminate, points }) {
      if (owner.position < num("minTileIndex") || owner.position > num("maxTileIndex")) return;
      const victims = rivals.filter(r => r.position === owner.position);
      if (!victims.length) return;
      fx("Mordisco", ...victims);
      eliminate(victims);
      points(victims.length * num("pointsPerElimination"));
    },
  },
  SCORER_POINT_IF_SOLE_LAST: {
    ON_TURN_START({ rivals, owner, num, fx, points }) {
      if (rivals.length && rivals.every(r => r.position > owner.position)) {
        fx("Última en solitario");
        points(num("bonusPoints"));
      }
    },
  },
  SCORER_POINT_ON_SIX: {
    ROLL({ turn, num, fx, points }) {
      if (turn.baseRoll === num("triggerRoll")) {
        fx("Seis premiado");
        points(num("bonusPoints"));
      }
    },
  },
  SCORER_COMEBACK_BOOST: {
    MODIFY_ROLL({ turn, num, fx }) {
      if (Math.max(...turn.startingGaps) >= num("minGapFromLeader")) {
        turn.calculatedMove += num("rollBonus");
        fx("Remontada +3");
      }
    },
  },
  SCORER_CHECKPOINT_POINTS: {
    MOVE({ owner, numbers, num, fx, points }) {
      for (const index of numbers("checkpoints")) {
        const flag = `checkpoint${index}`;
        if (owner.position >= index && !owner.usedOnceFlags[flag]) {
          owner.usedOnceFlags[flag] = true;
          fx(`Hito de la casilla ${index}`);
          points(num("pointsPerCheckpoint"));
        }
      }
    },
  },
  SCORER_THIRD_PLACE_BONUS: {
    ON_RACE_END({ owner, race, num, fx, points }) {
      if (raceStandings(race.runners)[num("targetRank") - 1] === owner.playerId) {
        fx("Medalla de bronce");
        points(num("bonusPoints"));
      }
    },
  },
} satisfies Effects;

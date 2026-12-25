import type { Effects } from "../powerContext.js";
import { rollDie } from "../rng.js";

export const speed = {
  SPEED_SLEEP_IF_FIRST: {
    ON_TURN_START({ owner, leader, rivals, turn, num, fx }) {
      if (rivals.length && owner === leader && owner.position >= num("minPosToSleep")) {
        turn.skipRoll = true;
        fx("Se queda dormido");
      }
    },
    MODIFY_ROLL({ turn, num, fx }) {
      turn.calculatedMove += num("rollBonus");
      fx("+2 al dado");
    },
  },
  SPEED_CHOOSE_FIXED_MOVE: {
    PRE_ROLL({ ask, turn }) {
      if (ask() === "FIXED_5") turn.skipRoll = true;
    },
    MODIFY_ROLL({ turn, params, num, fx }) {
      if (!turn.skipRoll) return;
      turn.calculatedMove = num("fixedMove");
      turn.ignoreModifiers = params.ignoreModifiers === true;
      fx("Avance fijo de 5");
    },
  },
  SPEED_DOUBLE_AND_TRIP: {
    POST_ROLL({ ask, turn }) { turn.userDecision = ask(); },
    MODIFY_ROLL({ turn, num, fx }) {
      if (turn.userDecision) {
        turn.calculatedMove *= num("multiplier");
        fx("Salto doble");
      }
    },
    ON_LAND({ turn, trip, owner }) { if (turn.userDecision) trip(owner); },
  },
  SPEED_INVERT_LOW_NITRO: {
    MODIFY_ROLL({ turn, numbers, num, fx }) {
      turn.calculatedMove = num(numbers("lowRolls").includes(turn.baseRoll!) ? "lowOverride" : "highOverride");
      fx(`Nitro de ${turn.calculatedMove} casillas`);
    },
  },
  SPEED_REROLL_ON_SIX: {
    ROLL({ turn, num, rng, race, fx }) {
      if (turn.baseRoll !== num("triggerRoll")) return;
      const extra = rollDie(rng, race.chaosEvent === "INVERTED");
      turn.dice.push(extra);
      turn.calculatedMove += extra;
      fx(`Segundo dado +${extra}`);
    },
  },
  SPEED_MIN_MOVE_FLOOR: {
    MODIFY_ROLL({ turn, num, fx }) {
      if (turn.calculatedMove < num("minMove")) {
        turn.calculatedMove = num("minMove");
        fx("Mínimo de 3 casillas");
      }
    },
  },
} satisfies Effects;

import type { Effects } from "../powerContext.js";

export const reaction = {
  REACTION_CUT_TURN_ON_TWO: {
    ON_OTHER_ROLL({ turn, num, extraTurn }) {
      if (turn.baseRoll === num("triggerRoll")) extraTurn();
    },
  },
  REACTION_STEAL_ONE: {
    ON_OTHER_ROLL({ turn, actor, num, react, fx }) {
      if (turn.baseRoll !== num("triggerRoll")) return;
      turn.stolen = true;
      fx("Roba el uno", actor);
      react(num("stealAdvance"));
    },
  },
  REACTION_ADVANCE_ON_WEAK_TURN: {
    ON_OTHER_TURN_END({ turn, num, react, fx }) {
      if (turn.calculatedMove <= num("maxRivalMove")) {
        fx("Aprovecha el turno corto");
        react(num("advanceAmount"));
      }
    },
  },
  REACTION_ADVANCE_ON_OTHER_SIX: {
    ON_OTHER_ROLL({ turn, num, fx, react }) {
      if (turn.baseRoll === num("triggerRoll")) {
        fx("Se aprovecha del seis");
        react(num("advanceAmount"));
      }
    },
  },
  REACTION_ADVANCE_ON_OTHER_TRIP: {
    ON_OTHER_TRIP({ target, owner, num, fx, react }) {
      if (target && target !== owner) {
        fx("Se ríe del tropiezo", target);
        react(num("advanceAmount"));
      }
    },
  },
  REACTION_ADVANCE_ON_REPEAT_ROLL: {
    ON_OTHER_ROLL({ turn, num, fx, react }) {
      if (turn.baseRoll !== null && turn.baseRoll === turn.lastGlobalBaseRoll) {
        fx("Eco del dado anterior");
        react(num("advanceAmount"));
      }
    },
  },
} satisfies Effects;

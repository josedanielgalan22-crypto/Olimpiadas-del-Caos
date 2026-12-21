import type { Effects } from "../powerContext.js";

export const reaction = {
  REACTION_CUT_TURN_ON_TWO: {
    ON_OTHER_ROLL({ turn, num, extraTurn, claimReaction }) {
      if (turn.baseRoll === num("triggerRoll") && claimReaction()) extraTurn();
    },
  },
  REACTION_STEAL_ONE: {
    ON_OTHER_ROLL({ turn, actor, num, react, fx, claimReaction }) {
      if (turn.baseRoll !== num("triggerRoll") || !claimReaction()) return;
      turn.stolen = true;
      fx(`Roba el uno +${num("stealAdvance")}`, actor);
      react(num("stealAdvance"));
    },
  },
  REACTION_ADVANCE_ON_WEAK_TURN: {
    ON_OTHER_TRIP({ turn, target, num, react, fx, claimReaction }) {
      if (turn.isReactiveMove && target && claimReaction()) {
        fx(`Aprovecha el tropiezo +${num("advanceAmount")}`, target);
        react(num("advanceAmount"));
      }
    },
    ON_OTHER_TURN_END({ turn, num, react, fx, claimReaction }) {
      if (turn.calculatedMove <= num("maxRivalMove") && claimReaction()) {
        fx(`Aprovecha el turno corto +${num("advanceAmount")}`);
        react(num("advanceAmount"));
      }
    },
  },
  REACTION_ADVANCE_ON_OTHER_SIX: {
    ON_OTHER_ROLL({ turn, num, fx, react, claimReaction }) {
      if (turn.baseRoll === num("triggerRoll") && claimReaction()) {
        fx(`Se aprovecha del seis +${num("advanceAmount")}`);
        react(num("advanceAmount"));
      }
    },
  },
  REACTION_ADVANCE_ON_OTHER_TRIP: {
    ON_OTHER_TRIP({ target, owner, num, fx, react, claimReaction }) {
      if (target && target !== owner && claimReaction(target)) {
        fx(`Se ríe del tropiezo +${num("advanceAmount")}`, target);
        react(num("advanceAmount"));
      }
    },
  },
  REACTION_ADVANCE_ON_REPEAT_ROLL: {
    ON_OTHER_ROLL({ turn, num, fx, react, claimReaction }) {
      if (turn.baseRoll !== null && turn.baseRoll === turn.lastGlobalBaseRoll && claimReaction()) {
        fx(`Eco del dado anterior +${num("advanceAmount")}`);
        react(num("advanceAmount"));
      }
    },
  },
} satisfies Effects;

import type { Effects } from "../powerContext.js";

export const sabotage = {
  SABOTAGE_GLOBAL_MINUS_ONE: {
    MODIFY_ROLL({ turn, actor, num, fx }) {
      turn.calculatedMove += num("penalty");
      fx("Frena al rival −1", actor);
    },
  },
  SABOTAGE_TRIP_ON_OVERTAKE: {
    ON_PASS_PLAYER({ actor, owner, num, trip, fx, immuneToTrip, stopAt, claimReaction }) {
      if (actor === owner || !claimReaction(actor)) return;
      if (immuneToTrip(actor)) {
        trip(actor);
        return;
      }
      stopAt(owner.position + num("stopOffset"));
      fx("Interrumpe el adelantamiento", actor);
      trip(actor);
    },
  },
  SABOTAGE_TRIP_ON_SHARE: {
    ON_SHARE_TILE({ actor, trip, fx, num, claimReaction }) {
      if (actor.position < num("minTileIndex") || !claimReaction(actor)) return;
      fx("Provoca un tropiezo al compartir casilla", actor);
      trip(actor);
    },
  },
  SABOTAGE_KNOCKBACK_ON_LAND: {
    ON_LAND({ owner, rivals, num, fx, move, claimReaction }) {
      if (owner.position < num("minTileIndex")) return;
      const targets = rivals.filter(r => r.position === owner.position && claimReaction(r));
      if (targets.length) fx(`Empuja ${Math.abs(num("knockback"))} casillas atrás`, ...targets);
      for (const target of targets) move(target, target.position + num("knockback"));
    },
  },
  SABOTAGE_PINCH_ON_PASS: {
    ON_PASS_PLAYER({ owner, actor, target, num, move, fx, claimReaction }) {
      if (actor !== owner || !target || !claimReaction(target)) return;
      fx("Pinzazo −1", target);
      move(target, target.position + num("pushBack"));
    },
  },
  SABOTAGE_TRIP_LEADER_ON_LOW: {
    ROLL({ owner, turn, leader, numbers, fx, trip }) {
      if (leader && leader !== owner && numbers("triggerRolls").includes(turn.baseRoll!)) {
        fx("Duerme al líder", leader);
        trip(leader);
      }
    },
  },
} satisfies Effects;

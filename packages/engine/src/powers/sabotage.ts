import type { Effects } from "../powerContext.js";

export const sabotage = {
  SABOTAGE_GLOBAL_MINUS_ONE: {
    MODIFY_ROLL({ turn, actor, num, fx }) {
      turn.calculatedMove += num("penalty");
      fx("Frena al rival −1", actor);
    },
  },
  SABOTAGE_TRIP_ON_OVERTAKE: {
    ON_PASS_PLAYER({ turn, actor, owner, num, trip, fx }) {
      if (actor === owner) return;
      if (actor.powerMemory.immuneToTrip) {
        trip(actor);
        return;
      }
      turn.calculatedMove = owner.position + num("stopOffset") - actor.position;
      turn.stopped = true;
      fx("Interrumpe el adelantamiento", actor);
      trip(actor);
    },
  },
  SABOTAGE_TRIP_ON_SHARE: {
    ON_SHARE_TILE({ actor, trip, fx, num }) {
      if (actor.position < num("minTileIndex")) return;
      fx("Nube tóxica", actor);
      trip(actor);
    },
  },
  SABOTAGE_KNOCKBACK_ON_LAND: {
    ON_LAND({ owner, rivals, num, fx, move }) {
      if (owner.position < num("minTileIndex")) return;
      const targets = rivals.filter(r => r.position === owner.position);
      if (targets.length) fx("Embiste a los rivales", ...targets);
      for (const target of targets) move(target, target.position + num("knockback"));
    },
  },
  SABOTAGE_PINCH_ON_PASS: {
    ON_PASS_PLAYER({ owner, actor, target, num, move, fx }) {
      if (actor !== owner || !target) return;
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

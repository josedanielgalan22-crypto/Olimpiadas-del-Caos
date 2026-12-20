import type { Effects } from "../powerContext.js";

export const tactical = {
  TACTICAL_ATTACH_TO_RIVAL: {
    ON_SHARE_TILE({ owner, target, num, ask, fx }) {
      if (!target || owner.attachedToPlayerId || owner.position < num("minTileIndex")) return;
      if (ask() === true) {
        owner.attachedToPlayerId = target.playerId;
        fx("Se pega al rival", target);
      }
    },
    ON_TURN_START({ owner, ask, rivals, turn, fx }) {
      if (!owner.attachedToPlayerId) return;
      if (!rivals.some(r => r.playerId === owner.attachedToPlayerId)) {
        owner.attachedToPlayerId = null;
        fx("Se suelta del corredor inactivo");
        return;
      }
      const detach = ask({ promptText: "¿Soltarte del corredor y tirar el dado?", defaultAction: false });
      if (detach === undefined) return;
      if (detach) {
        owner.attachedToPlayerId = null;
        fx("Se suelta del rival");
      } else {
        turn.skipRoll = true;
        fx("Sigue pegada");
      }
    },
    ON_OTHER_MOVE({ owner, target, react, fx, claimReaction }) {
      if (target && owner.attachedToPlayerId === target.playerId && owner.position !== target.position &&
          claimReaction(target)) {
        fx("Sigue al corredor", target);
        react(target.position - owner.position);
        if (target.finished || owner.finished || target.position !== owner.position) owner.attachedToPlayerId = null;
      }
    },
  },
  TACTICAL_PULL_RIVAL: {
    PRE_ROLL({ owner, rivals, ask, turn, num, fx, move }) {
      if (!rivals.length || owner.powerCooldowns.pull) return;
      const id = ask();
      if (id === undefined || id === "SKIP_POWER") return;
      const target = rivals.find(r => r.playerId === id)!;
      fx("Atrae a un rival", target);
      move(target, owner.position);
      owner.powerCooldowns.pull = num("cooldownTurns") + 1;
      turn.skipRoll = true;
      turn.stage = "END";
    },
  },
  TACTICAL_COPY_LAST_MOVE: {
    PRE_ROLL({ ask, turn }) {
      if (turn.lastGlobalFinalMove !== null && ask() === "COPY") turn.skipRoll = true;
    },
    MODIFY_ROLL({ turn, params, fx }) {
      if (!turn.skipRoll) return;
      turn.calculatedMove = turn.lastGlobalFinalMove!;
      turn.ignoreModifiers = params.ignoreModifiers === true;
      fx(`Copia ${turn.calculatedMove} casillas`);
    },
  },
  TACTICAL_SWAP_LEADER_ONCE: {
    PRE_ROLL({ owner, leader, ask, swap, fx }) {
      if (!leader || leader === owner || owner.usedOnceFlags.swap) return;
      if (ask() === true) {
        owner.usedOnceFlags.swap = true;
        fx("Cambia de lugar con el líder", leader);
        swap(leader);
      }
    },
  },
  TACTICAL_SLIPSTREAM_BONUS: {
    MODIFY_ROLL({ turn, num, fx }) {
      if (turn.startingGaps.some(gap => gap >= num("minDistance") && gap <= num("maxDistance"))) {
        turn.calculatedMove += num("rollBonus");
        fx("Rebufo +2");
      }
    },
  },
  TACTICAL_IMMUNE_NEGATIVE: {
    ON_TURN_START({ owner }) {
      owner.isTripped = false;
    },
    ON_LAND({ turn, tile, params, fx }) {
      if (tile && Array.isArray(params.ignoredTileTypes) && params.ignoredTileTypes.includes(tile.type)) {
        turn.ignoreTile = true;
        fx("Bloquea la casilla negativa");
      }
    },
  },
} satisfies Effects;

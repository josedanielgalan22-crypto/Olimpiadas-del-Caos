import { rollDie, type RngProvider } from "./rng.js";

export interface RollRound {
  roundNumber: number;
  eligiblePlayerIds: string[];
  rolls: Record<string, number>;
  autoRolled: string[];
  tiedGroups: string[][];
}

export interface DiceOrderState {
  // Cada grupo ocupa un bloque fijo de la clasificación. Solo se divide internamente.
  groups: string[][];
  pendingRolls: Record<string, number>;
  rollRounds: RollRound[];
}

export function startDiceOrder(groups: string[][]): DiceOrderState {
  const ids = groups.flat();
  if (!ids.length || new Set(ids).size !== ids.length || groups.some(g => !g.length)) {
    throw new Error("Participantes de la tirada de orden inválidos");
  }
  return { groups, pendingRolls: {}, rollRounds: [] };
}

export function pendingRollers({ groups, pendingRolls }: DiceOrderState): string[] {
  return groups.filter(group => group.length > 1).flat().filter(id => !Object.hasOwn(pendingRolls, id));
}

function splitByRoll(group: string[], rolls: Record<string, number>): string[][] {
  if (group.length === 1) return [group];
  const byValue = new Map<number, string[]>();
  for (const id of group) {
    const value = rolls[id]!;
    if (!byValue.has(value)) byValue.set(value, []);
    byValue.get(value)!.push(id);
  }
  return [...byValue].sort(([a], [b]) => b - a).map(([, ids]) => ids);
}

// Una acción manual aporta un dado. Al vencer el plazo solo se generan los pendientes.
export function rollOrder(
  state: DiceOrderState,
  source: string | null,
  rng: RngProvider,
): DiceOrderState {
  const pending = pendingRollers(state);
  if (!pending.length || (source !== null && !pending.includes(source))) {
    throw new Error("El jugador no tiene una tirada de orden pendiente");
  }
  const ids = source === null ? pending : [source];
  const rolls = { ...state.pendingRolls, ...Object.fromEntries(ids.map(id => [id, rollDie(rng)])) };
  if (ids.length < pending.length) return { ...state, pendingRolls: rolls };
  return completeRound(state, rolls, source === null ? pending : []);
}

// Puede quedar resuelta una ronda sin tirar otro dado si sale el último pendiente.
export function removeFromOrder(state: DiceOrderState, playerId: string): DiceOrderState {
  const groups = state.groups.map(group => group.filter(id => id !== playerId)).filter(group => group.length);
  const eligible = groups.filter(group => group.length > 1).flat();
  const pendingRolls = Object.fromEntries(Object.entries(state.pendingRolls).filter(([id]) => eligible.includes(id)));
  const remaining = { ...state, groups, pendingRolls };
  return eligible.length && !pendingRollers(remaining).length
    ? completeRound(remaining, pendingRolls, [])
    : remaining;
}

function completeRound(state: DiceOrderState, rolls: Record<string, number>, autoRolled: string[]): DiceOrderState {
  const groups = state.groups.flatMap(group => splitByRoll(group, rolls));
  const round: RollRound = {
    roundNumber: state.rollRounds.length + 1,
    eligiblePlayerIds: state.groups.filter(group => group.length > 1).flat(),
    rolls,
    autoRolled,
    tiedGroups: groups.filter(group => group.length > 1),
  };
  return { groups, rollRounds: [...state.rollRounds, round], pendingRolls: {} };
}

export function resolveDiceOrder(playerIds: readonly string[], rng: RngProvider) {
  function resolve(state: DiceOrderState): { order: string[]; rollRounds: RollRound[] } {
    if (!pendingRollers(state).length) return { order: state.groups.flat(), rollRounds: state.rollRounds };
    return resolve(rollOrder(state, null, rng));
  }
  return resolve(startDiceOrder([[...playerIds]]));
}

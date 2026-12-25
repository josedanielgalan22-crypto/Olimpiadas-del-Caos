import { tournamentConfig } from "@olimpiadas/shared";

export interface RngProvider {
  /** Flujo opcional independiente para la ruleta, sin consumir dados ni sorteos de draft. */
  chaos?: RngProvider;
  /** Ambos límites están incluidos. */
  randomInt(min: number, max: number): number;
}

export function createRngProvider(random: () => number): RngProvider {
  return {
    randomInt(min, max) {
      const sample = random();
      if (!(sample >= 0 && sample < 1)) throw new RangeError("Muestra fuera de [0, 1)");
      return min + Math.floor(sample * (max - min + 1));
    },
  };
}

export function randomInt(rng: RngProvider, min: number, max: number): number {
  const value = rng.randomInt(min, max);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`Resultado ${value} fuera de [${min}, ${max}]`);
  }
  return value;
}

export function rollDie(rng: RngProvider, inverted = false): number {
  const face = randomInt(rng, 1, tournamentConfig.diceSides);
  return inverted ? 7 - face : face;
}

export function choose<T>(items: readonly T[], rng: RngProvider): T {
  if (!items.length) throw new Error("No hay opciones disponibles");
  return items[randomInt(rng, 0, items.length - 1)]!;
}

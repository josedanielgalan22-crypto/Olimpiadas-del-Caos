export type GamePhase =
  | "LOBBY"
  | "DRAFT_1_ORDER_ROLL" // Tirada simultánea + desempates para Draft 1
  | "DRAFT_1_REVEAL"     // Presentación 1 a 1 + TTS (omisible por host)
  | "DRAFT_1_PICKING"    // Snake draft 1 (zoom carta, 25s por turno)
  | "DRAFT_2_ORDER_ROLL" // Nueva tirada simultánea + desempates para Draft 2
  | "DRAFT_2_REVEAL"     // Presentación 1 a 1 + TTS (omisible por host)
  | "DRAFT_2_PICKING"    // Snake draft 2 (zoom carta, 25s por turno)
  | "RACE_1_ORDER_ROLL"  // Tirada simultánea + desempates exclusiva para Carrera 1
  | "RACE_LINEUP_SELECT" // Elección secreta del atleta para la carrera actual
  | "RACE_INTRO"         // Presentación simultánea antes de abrir el primer turno
  | "RACE_ACTIVE"        // Bucle de turnos (6 hooks)
  | "RACE_RESULTS"       // Reparto de puntos y cálculo de orden inverso para la siguiente
  | "TOURNAMENT_PODIUM"; // Clasificación final tras Carrera 4

export interface RunnerState {
  playerId: string;
  athleteId: string;
  position: number;        // 0 a 30
  lastPositionSeq: number; // Menor valor = llegó antes a su casilla actual (desempate)
  isTripped: boolean;
  finished: boolean;
  finishRank: number | null; // 1 o 2 si cruzó la meta
}

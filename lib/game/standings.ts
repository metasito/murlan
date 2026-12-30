// The order an end-of-round scoreboard is listed in.
//
// Free of runtime `@/` imports, so `node --test` can load it — docs/agents/checks.md,
// "Node's TypeScript loader".

/**
 * One row of a scoreboard, however the screen showing it keys its players.
 * Callers extend this with whatever else their row renders.
 */
export interface StandingRow {
  /** Running match points — what the standings are ranked by. */
  total: number;
  /** What the round just played earned this row. */
  points: number;
  /** Placement in the round just played, best first. */
  finishedAt: number;
}

/**
 * Standings, best first: match points descending, a tie broken by the round
 * just played.
 *
 * Presentation order, not a rule — who actually wins the match is decided by
 * `foldRound` in lib/game/gameEngine.ts (docs/product/GAME-RULES.md §12). This is the one
 * place the *listing* order is decided, so the two end-of-round screens
 * cannot rank the same table differently.
 */
export function standings<T extends StandingRow>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.total - a.total || a.finishedAt - b.finishedAt);
}

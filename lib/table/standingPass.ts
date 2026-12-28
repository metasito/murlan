import type { GameState } from "../game/gameEngine.ts";

/** A pass that stands until the trick ends: whose it is, and the last move it has seen. */
export interface StandingPass {
  readonly seat: number;
  readonly seq: number;
}

type Table = Pick<GameState, "players" | "lastPlayedCombination" | "lastPlayedBy" | "roundOver" | "lastMove"> & { exchangePhase?: { kind: string } };

/** Whether `seat` may leave the rest of the trick alone: another seat holds it and this one is still playing. Null is a seat nobody acts for here. */
export function mayStand(table: Table, seat: number | null): seat is number {
  if (seat === null || table.lastPlayedCombination === null || table.lastPlayedBy === seat) return false;
  if (table.roundOver || table.exchangePhase?.kind === "open") return false;
  const player = table.players[seat];
  return player !== undefined && player.finishPosition === undefined;
}

export function standAt(table: Table, seat: number | null): StandingPass | null {
  return mayStand(table, seat) ? { seat, seq: table.lastMove.seq } : null;
}

/** What is left of `standing` once the table is at `table`. A move it did not see may have closed the trick and opened another, so a gap ends it. */
export function standingAfter(standing: StandingPass | null, table: Table, seat: number | null): StandingPass | null {
  if (standing === null || standing.seat !== seat) return null;
  const since = table.lastMove.seq - standing.seq;
  if (since === 0 && mayStand(table, seat)) return standing;
  return since === 1 ? standAt(table, seat) : null;
}

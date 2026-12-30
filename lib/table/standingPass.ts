import type { GameState } from "../game/gameEngine.ts";

/** The trick a device has followed without a gap, by a number of its own, up to the move `seq` of its `round`. */
export interface TrickSeen {
  readonly id: number;
  readonly seq: number;
  readonly round: string;
}

/** A pass that stands until the trick ends: whose it is, which trick, and the last move it has met. */
export interface StandingPass {
  readonly seat: number;
  readonly trick: number;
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

/** The trick after `table`, to be asked of every state received and not only of those drawn. A move that went by unseen may have closed the trick and opened another, so a gap starts a new one. */
export function trickSeen(prev: TrickSeen | null, table: Pick<Table, "lastPlayedCombination" | "lastMove">, round = ""): TrickSeen {
  const { seq } = table.lastMove;
  const since = prev?.round === round ? seq - prev.seq : NaN;
  if (prev !== null && since === 0) return prev;
  const goesOn = since === 1 && table.lastPlayedCombination !== null;
  return { id: (prev?.id ?? 0) + (goesOn ? 0 : 1), seq, round };
}

export function standAt(table: Table, seat: number | null, trick: number): StandingPass | null {
  return mayStand(table, seat) ? { seat, trick, seq: table.lastMove.seq } : null;
}

/** What is left of `standing` once the table is at `table`, in the `trick` its device follows. */
export function standingAfter(standing: StandingPass | null, table: Table, seat: number | null, trick: number): StandingPass | null {
  if (standing === null || standing.seat !== seat || standing.trick !== trick) return null;
  const now = standAt(table, seat, trick);
  return now?.seq === standing.seq ? standing : now;
}

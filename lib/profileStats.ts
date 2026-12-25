// Trends over a player's finished matches.
//
// A lifetime average is the least interesting number a player has: it stops
// moving after fifty rounds and never says whether they are improving. Every
// shape here reads the same bounded `round_history` rows the profile already
// fetches — nothing new is stored, and nothing reads further back than the
// server already sends.

import type { RoundHistoryDto } from "../shared/http.ts";

/** The fields of a history row these trends read. */
export type MatchRecord = Pick<RoundHistoryDto, "finishedAt" | "placement" | "playerCount" | "gameMode">;

export interface PlacementSlice {
  placement: number;
  played: number;
  /** 0–1 of the place reached most often, for a bar to be drawn from. */
  share: number;
}

/** The tables there are: by how many sit at them each for themselves, and two against two. */
export const TABLES = [2, 3, 4, "teams"] as const;
export type Table = (typeof TABLES)[number];
const SEATS = 4;

export interface TableSlice {
  table: Table;
  played: number;
  won: number;
  /** Rounded to one decimal: an average placement of exactly 2 is rare. Null where no round was played. */
  averagePlacement: number | null;
  /** 0–1 from the last place to the first, for a bar to be drawn from. */
  share: number;
}

/** How many results the form strip shows, so a long history cannot grow it. */
export const RECENT_FORM_LIMIT = 9;

/** Newest first. The server orders these already; this does not depend on it. */
export function newestFirst<T extends MatchRecord>(history: T[]): T[] {
  return [...history].sort(
    (a, b) => new Date(b.finishedAt).getTime() - new Date(a.finishedAt).getTime()
  );
}

/**
 * The last few placements, newest first. Bounded, because `round_history`
 * grows with every match a player finishes and this strip must not.
 */
export function recentForm(history: MatchRecord[], limit = RECENT_FORM_LIMIT): number[] {
  return newestFirst(history)
    .slice(0, limit)
    .map((match) => match.placement);
}

/** How often each place was reached, the first first; a place never reached says so with a zero, and no match at all with nothing. */
export function placementDistribution(history: MatchRecord[]): PlacementSlice[] {
  if (history.length === 0) return [];
  const slices = Array.from({ length: SEATS }, (_, i) => ({ placement: i + 1, played: history.filter((match) => match.placement === i + 1).length }));
  const most = Math.max(1, ...slices.map(({ played }) => played));
  return slices.map((slice) => ({ ...slice, share: slice.played / most }));
}

/**
 * Results split by the table they were played at, every table there is. A player can be strong at three
 * and weak at four, and a lifetime win rate hides exactly that.
 */
export function byTable(history: MatchRecord[]): TableSlice[] {
  return TABLES.map((table) => {
    const at = history.filter((match) => (table === "teams" ? match.gameMode === table : match.gameMode !== "teams" && match.playerCount === table));
    if (at.length === 0) return { table, played: 0, won: 0, averagePlacement: null, share: 0 };
    const average = at.reduce((sum, match) => sum + match.placement, 0) / at.length;
    const seats = table === "teams" ? SEATS : table;
    return {
      table,
      played: at.length,
      won: at.filter((match) => match.placement === 1).length,
      averagePlacement: Math.round(average * 10) / 10,
      share: (seats - average) / (seats - 1),
    };
  });
}

// The ranked ladder's arithmetic. No db, so it rides into the profile and leaderboard
// screens' bundle; loads under `node --test` — docs/agents/checks.md, "Node's TypeScript loader".
import type { TranslationKey } from "../../shared/i18n.ts";
//
// Every constant here carries its own reasoning; the two that are conventions
// rather than measurements (SEASON_CARRY, the K tiers) say so.

/** Two accounts that are friends, in either order. */
export type FriendPair = [string, string];

/** What a match's results count for on the ladder, settled when it is dealt; null where it counts for nothing. */
export type LadderTerms = { friends: FriendPair[] } | null;

function strangersOf<S extends { userId: string }>(userId: string, seats: readonly S[], friends: readonly FriendPair[]): S[] {
  const befriended = (id: string) => friends.some(([a, b]) => (a === userId && b === id) || (b === userId && a === id));
  return seats.filter((other) => other.userId !== userId && !befriended(other.userId));
}

/** One account's place in a match as it ended; level on points is the same place. */
export interface Standing {
  userId: string;
  placement: number;
}

/**
 * What a match that has ended is rated on: those `here` by their points, and whoever is `gone` behind them all.
 * Nobody among the gone finished against another, and in a match `cutShort` nor did those who stayed: those
 * pairs exchange nothing, so each who stayed gains from the gone alone.
 */
export function standingsOf(
  terms: LadderTerms,
  { here, gone, cutShort }: { here: readonly { userId: string; points: number }[]; gone: readonly string[]; cutShort: boolean }
): { terms: LadderTerms; standings: Standing[] } {
  if (!terms || here.length === 0) return { terms: null, standings: [] };
  const pairs = (ids: readonly string[]) => ids.flatMap((a, i) => ids.slice(i + 1).map((b): FriendPair => [a, b]));
  return {
    terms: { friends: [...terms.friends, ...pairs(gone), ...(cutShort ? pairs(here.map((h) => h.userId)) : [])] },
    standings: [
      ...here.map(({ userId, points }) => ({ userId, placement: 1 + here.filter((other) => other.points > points).length })),
      ...gone.map((userId) => ({ userId, placement: here.length + 1 })),
    ],
  };
}

/** Those of `userIds` with a stranger to play, the only ones `ratingDeltas` rates. */
export function rankedAmong(userIds: readonly string[], friends: readonly FriendPair[]): string[] {
  const seats = userIds.map((userId) => ({ userId }));
  return userIds.filter((userId) => strangersOf(userId, seats, friends).length > 0);
}

/** Where an unrated player starts, and the centre a season's soft reset pulls toward. */
export const START_RATING = 1000;

/**
 * Rated matches before a rating is settled enough to list publicly. `rounds`, here, in `user_ratings` and on
 * the wire, counts matches: it is named for the rounds it counted before 2027.
 */
export const PROVISIONAL_ROUNDS = 5;

/** Matches a record still needs before it is listed; undefined once it is. */
export function provisionalLeft(record: { rounds: number }): number | undefined {
  return record.rounds < PROVISIONAL_ROUNDS ? PROVISIONAL_ROUNDS - record.rounds : undefined;
}

/**
 * How much one result can move a rating. Falls as a record grows, so a new
 * account converges quickly and an established rating stops jittering.
 */
export function kFactor(matchesRated: number): number {
  if (matchesRated < PROVISIONAL_ROUNDS * 2) return 40;
  if (matchesRated < 30) return 24;
  return 16;
}

/**
 * Half the distance from the mean carries into the next season.
 *
 * A hard reset throws away every round of signal each month; no reset at all
 * ossifies the ladder around whoever played first. Halving is a convention
 * rather than a measurement, which is exactly why it is named.
 */
const SEASON_CARRY = 0.5;

/**
 * The season a moment belongs to, as `YYYY-MM` in UTC.
 *
 * Derived rather than scheduled: the season a result belongs to *is* its month,
 * so the reset cannot be missed, run twice, or run late. A free-tier host can
 * sleep, and a scheduled reset on a host that sleeps is one that eventually
 * does not happen.
 */
export function seasonKey(at: Date): string {
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * The season as a player should read it: "Agosto 2026", not "2026-08".
 *
 * The key stays exactly as stored — it is half the `user_ratings` primary key
 * and it sorts lexicographically, which is what makes "the season before this
 * one" a plain descending order. This is presentation only.
 *
 * A key that is not `YYYY-MM` is shown as-is rather than mangled into a wrong
 * month: the only way to get one is a future change to `seasonKey`, and a
 * visibly odd label is a better failure than a confidently wrong one.
 */
export function formatSeason(season: string, t: (key: TranslationKey) => string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(season);
  if (!match) return season;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return season;
  return `${t(`month.${month}` as TranslationKey)} ${match[1]}`;
}

/** The rating a player starts a new season on, given how they ended the last one. */
export function seedRating(previousSeasonRating: number | null): number {
  if (previousSeasonRating === null) return START_RATING;
  // Truncated toward the mean, not rounded: rounding lets a rating one point
  // off centre halve to a half-point and round straight back, so an inactive
  // player never actually returns to the middle.
  return START_RATING + Math.trunc((previousSeasonRating - START_RATING) * SEASON_CARRY);
}

/** Elo's logistic curve: the share of the pair `a` is expected to take. */
export function expectedScore(a: number, b: number): number {
  return 1 / (1 + 10 ** ((b - a) / 400));
}

export interface RatedSeat {
  userId: string;
  rating: number;
  rounds: number;
  /** Only the order counts: a lower number finished ahead, the same number drew. */
  placement: number;
}

/**
 * The rating change for every seat in one match: `n(n-1)/2` pairwise results,
 * a draw half to each, actual and expected share each normalised to sum to 1. At `n = 2` it reduces
 * to textbook Elo.
 *
 * **Conservation:** one K across the table makes the deltas sum to exactly
 * zero, and the rounding below is what keeps that exact. Mixed K — a
 * provisional account among veterans — cannot sum to zero, which is what a
 * provisional period is. Both pinned by tests/engine/rating.test.ts.
 *
 * A pair in `friends` exchanges nothing and every other pair keeps its weight. A seat with only
 * friends to play is absent from the answer: it is not rated.
 */
export function ratingDeltas(seats: RatedSeat[], friends: readonly FriendPair[] = []): Map<string, number> {
  const out = new Map<string, number>();
  const n = seats.length;
  if (n < 2) return out;

  const pairs = (n * (n - 1)) / 2;

  const exact = seats.flatMap((seat) => {
    const strangers = strangersOf(seat.userId, seats, friends);
    if (strangers.length === 0) return [];
    const actual = strangers.reduce((won, other) => won + (other.placement > seat.placement ? 1 : other.placement === seat.placement ? 0.5 : 0), 0) / pairs;
    const expected = strangers.reduce((total, other) => total + expectedScore(seat.rating, other.rating), 0);
    const value = kFactor(seat.rounds) * (n - 1) * (actual - expected / pairs);
    return [{ userId: seat.userId, value, whole: Math.floor(value), frac: value - Math.floor(value) }];
  });

  // Rounding each delta on its own would move the table's total, so a match
  // could leak a point into or out of the ladder through arithmetic alone.
  // Largest remainder makes the rounded total match the exact one — which is
  // zero whenever every seat shares a K. Ties break on id, so the result never
  // depends on seat order.
  const target = Math.round(exact.reduce((total, e) => total + e.value, 0));
  let residual = target - exact.reduce((total, e) => total + e.whole, 0);
  for (const item of [...exact].sort((a, b) => b.frac - a.frac || (a.userId < b.userId ? -1 : 1))) {
    if (residual <= 0) break;
    item.whole += 1;
    residual -= 1;
  }

  for (const e of exact) out.set(e.userId, e.whole);
  return out;
}

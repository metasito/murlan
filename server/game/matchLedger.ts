import type { OnlineGameState } from "./gameRoom.ts";
import type { ResolveRoundEndResult } from "./onlineGameLogic.ts";
import type { LadderTerms } from "../../lib/game/rating.ts";

/**
 * The only writer of a table's match fields — `rematchVotes`, `cumulativeScores`,
 * `matchTarget`, `roundsPlayed`, `matchOver`, `endedByVote`, `ladder` and `matchRatings`, read-only
 * everywhere else (`tests/server/ledgerFields.types.test.ts`). It mutates state
 * and nothing else: emits, timers and persistence stay with the callers.
 */
interface MatchFields {
  rematchVotes: Set<string>;
  cumulativeScores: Record<string, number>;
  matchTarget: number;
  roundsPlayed: number;
  matchOver: boolean;
  endedByVote?: boolean;
  ladder: LadderTerms;
  matchRatings?: OnlineGameState["matchRatings"];
}

function match(game: OnlineGameState): MatchFields {
  return game as unknown as MatchFields;
}

export function castRematchVote(game: OnlineGameState, userId: string): void {
  match(game).rematchVotes.add(userId);
}

export function withdrawRematchVote(game: OnlineGameState, userId: string): void {
  match(game).rematchVotes.delete(userId);
}

export function clearRematchVotes(game: OnlineGameState): void {
  match(game).rematchVotes.clear();
}

const dealing = new WeakSet<OnlineGameState>();

/**
 * Discards the tally and holds the table's votes shut until `endDeal`, for a
 * deal that awaits after the discard. A vote taken in that gap would be counted
 * for a round it was never cast for.
 */
export function beginDeal(game: OnlineGameState): void {
  clearRematchVotes(game);
  dealing.add(game);
}

export function endDeal(game: OnlineGameState): void {
  dealing.delete(game);
}

export function isDealing(game: OnlineGameState): boolean {
  return dealing.has(game);
}

/** A match not over, with a human seated to play it. */
export function matchStillPlayed(table: { matchOver: boolean; userIds: readonly string[] }): boolean {
  return !table.matchOver && table.userIds.length > 0;
}

export function applyRoundFold(
  game: OnlineGameState,
  result: Pick<ResolveRoundEndResult, "cumulativeScores" | "matchTarget" | "matchOver">
): void {
  const fields = match(game);
  fields.cumulativeScores = result.cumulativeScores;
  fields.matchTarget = result.matchTarget;
  fields.matchOver = result.matchOver;
  fields.roundsPlayed += 1;
  fields.rematchVotes = new Set();
}

export function closeMatch(game: OnlineGameState, { endedByVote }: { endedByVote: boolean }): void {
  const fields = match(game);
  if (endedByVote) fields.endedByVote = true;
  fields.matchOver = true;
}

export function rollForward(game: OnlineGameState, firstTarget: number): void {
  const fields = match(game);
  fields.cumulativeScores = {};
  fields.matchTarget = firstTarget;
  fields.roundsPlayed = 0;
  fields.matchOver = false;
  fields.matchRatings = unratedYet(game.pendingResults);
}

/** A match with no round rated, at a table still holding `pending` from the one before. */
export function unratedYet(pending: readonly { round: number }[]): NonNullable<OnlineGameState["matchRatings"]> {
  return { after: pending.at(-1)?.round ?? 0, deltas: {} };
}

export function foldRatings(game: OnlineGameState, round: number, ratingDeltas: Readonly<Record<string, number>>): void {
  const fields = match(game);
  const held = fields.matchRatings;
  if (!held || round <= held.after) return;
  const deltas = { ...held.deltas };
  for (const [userId, delta] of Object.entries(ratingDeltas)) deltas[userId] = (deltas[userId] ?? 0) + delta;
  fields.matchRatings = { after: held.after, deltas };
}

export function settleLadder(game: OnlineGameState, ladder: LadderTerms): void {
  match(game).ladder = ladder;
}

export function carrySeatScore(game: OnlineGameState, fromKey: string, toUserId: string): number {
  const scores = match(game).cumulativeScores;
  const carried = scores[fromKey] ?? 0;
  if (carried !== 0) scores[toUserId] = (scores[toUserId] ?? 0) + carried;
  delete scores[fromKey];
  return carried;
}

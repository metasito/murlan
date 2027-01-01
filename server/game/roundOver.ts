import { now } from "../http/clock.ts";
import type { TableRuntime } from "./tableRuntime.ts";
import { logger } from "../shared/logger.ts";
import { arm, clearRoomTimers, clearRoomDisconnectTimers, voteDeadlineMs } from "./gameTimers.ts";
import { voteStateOf, type OnlineGameState } from "./gameRoom.ts";
import { resolveRoundEnd, scoreLines, type Walkout } from "./onlineGameLogic.ts";
import { serveState } from "./gamePersistence.ts";
import { closeMatch, applyRoundFold, rollForward } from "./matchLedger.ts";
import { clearEndMatchVotes, restartAway } from "./seatLedger.ts";
import { replaySeatsOf } from "./replayShape.ts";
import { isContestedTable } from "../../lib/game/contestedTable.ts";
import { firstTargetFor, placementPoints } from "../../lib/game/gameEngine.ts";
import { ratedAtEnd } from "./ladderTerms.ts";
import { activeGames } from "./gameRoom.ts";
import { isTransientDbError, type CommittedRatings, type UnlockedAchievements } from "./roundResults.ts";
import type { RoundOverPayload } from "../../shared/protocol.ts";
import type { PendingResult, RoundOutcome } from "../../shared/persistedEnvelope.ts";
import { track } from "../shared/inFlight.ts";

/**
 * The database writes a finished round performs, taken as an argument rather
 * than imported: importing them would put storage, stats, ratings and replays
 * behind this module, and the point of splitting it out is that the function
 * deciding who won a match can be run against a hand-built game and a
 * recording runtime. server/game/gamePersistence.ts holds the production set;
 * a table reaches it only as `rt.writers`.
 */
export interface RoundOverWriters {
  updateRoomStatus: (
    roomId: string,
    status: "waiting" | "in_progress" | "finished"
  ) => Promise<void>;
  persistGameState: (roomId: string, game: OnlineGameState) => Promise<unknown>;
  /** The round's final state with its pending results, ahead of every later write for the table. */
  persistFinalState: (roomId: string, game: OnlineGameState) => Promise<unknown>;
  /** Commits `game.pendingResults` oldest first, after every write queued before it. Never rejects. */
  applyPendingResults: (roomId: string, game: OnlineGameState) => Promise<AppliedResults>;
  /** Counts a match won by a walkout between two rounds. Never rejects. */
  creditMatchWin: (roomId: string, userIds: string[]) => Promise<unknown>;
}

/** `held: false`: this process no longer owns the table, and committed nothing more. */
export interface AppliedResults {
  /** `ratings` is null for a round found already applied, whose ratings this process never saw. */
  applied: { entry: PendingResult; ratings: CommittedRatings | null; unlocked?: UnlockedAchievements }[];
  held: boolean;
  failure?: unknown;
}

/** docs/product/GAME-RULES.md § Decisions, "The next-round vote deadline". The next deal clears it. */
export function armVoteDeadline(rt: TableRuntime, roomId: string) {
  arm("voteDeadline", roomId, voteDeadlineMs(), () => void track(rt.expireVoteDeadline(roomId)));
}

/** Queues a round, a match's rating, or both for the commit, and has the table wait to be told of it. */
function owe(rt: TableRuntime, game: OnlineGameState, entry: Omit<PendingResult, "round" | "finishedAt" | "gameMode">): Promise<void> {
  // One clock for the whole entry: the season key is derived from it, and the
  // history row and the replay are paired on it.
  const finishedAt = Math.max(now(), (game.pendingResults.at(-1)?.round ?? 0) + 1);
  game.pendingResults.push({ round: finishedAt, finishedAt, gameMode: game.gameState.gameMode, ...entry });
  game.roundOverDue = finishedAt;
  void track(rt.writers.persistFinalState(game.roomId, game));
  return settleRoundResults(rt, game);
}

/**
 * Owes what a match that has just ended moves on the ladder, told with `outcome`, where no round is recorded
 * beside it. Null for a match that is not rated, and for one nobody left.
 */
function oweRating(rt: TableRuntime, game: OnlineGameState, outcome: RoundOutcome, end: Parameters<typeof ratedAtEnd>[1]): Promise<void> | null {
  const { terms, standings } = ratedAtEnd(game, end);
  if (!terms || standings.length < 2) return null;
  return owe(rt, game, { ladder: terms, standings, results: [], outcome, seats: [], opening: null, moveLog: null });
}

/**
 * Resolves a finished round and hands its results to the commit. Never rejects; settles once
 * `game:round_over` has gone out, or the commit was left to retry. `last` is who left the table empty with it.
 */
export function handleRoundOver(rt: TableRuntime, roomId: string, game: OnlineGameState, walkout?: Walkout, last?: string): Promise<void> {
  // Cleared here, synchronously: the caller already flipped `state.roundOver`
  // true in this same tick, so a rejoin reading `game.lastRoundOverPayload`
  // must never be able to observe that flag alongside the previous round's payload.
  game.lastRoundOverPayload = undefined;
  const state = game.gameState;
  clearRoomTimers(roomId);
  // A pending grace timer must not fire into a finished game and evict the
  // survivors from the rematch screen.
  clearRoomDisconnectTimers(game);

  const result = resolveRoundEnd({
    state,
    playerMap: game.playerMap,
    cumulativeScores: game.cumulativeScores,
    matchTarget: game.matchTarget,
    matchLength: game.matchLength,
    gameMode: game.gameState.gameMode,
    roundFlags: game.roundFlags,
    abandonedSeats: game.abandonedSeats,
    botSeatsAtStart: game.botSeatsAtStart,
    vacatedSeats: game.vacatedSeats,
    walkout,
  });
  const { roundByKey, matchWinners, isDraw, detailed, winnerEngineIds } = result;
  applyRoundFold(game, result);
  // The caller disposes the table once its results land: until then it must not be dealt again, nor resumed.
  if (walkout || last !== undefined) closeMatch(game, { endedByVote: true });
  // Before the awaits below, so no rejoin can read the vote without its deadline.
  if (!game.matchOver) armVoteDeadline(rt, roomId);

  const outcome: RoundOutcome = {
    finishingOrder: state.finishingOrder,
    scores: detailed,
    matchTarget: game.matchTarget,
    matchLength: game.matchLength,
    roundsPlayed: game.roundsPlayed,
    matchOver: game.matchOver,
    matchWinnerIds: winnerEngineIds,
    matchContinues: true,
    isDraw,
    recorded: result.recordable,
    voided: false,
  };

  // The one record of how a round resolved. `round_replays` is not a substitute:
  // it is written only for a table with a human seat and a live moveLog, and it
  // stores no scores. Ids and integers only — never hand contents.
  logger.info(
    {
      roomId,
      gameMode: game.gameState.gameMode,
      matchLength: game.matchLength,
      finishingOrder: state.finishingOrder,
      roundByKey,
      cumulative: game.cumulativeScores,
      matchTarget: game.matchTarget,
      matchOver: game.matchOver,
      isDraw,
      matchWinners,
    },
    "Hand over"
  );

  const end = { cutShort: walkout !== undefined || last !== undefined, last };
  if (!result.recordable) {
    logger.info({ roomId }, "Bot-majority table — stats, history and achievements not recorded");
    const rated = game.matchOver ? oweRating(rt, game, outcome, end) : null;
    if (rated) return rated;
    announce(rt, game, outcome, null);
    return closeRound(rt, roomId, game, "Failed to set rooms.status = finished after the round ended");
  }

  const { terms, standings } = game.matchOver ? ratedAtEnd(game, end) : { terms: null, standings: [] };
  return owe(rt, game, {
    ladder: terms,
    standings,
    results: result.gameResults,
    outcome,
    seats: replaySeatsOf(state.players, game.playerMap, game.vacatedSeats),
    opening: game.replayOpening ?? null,
    moveLog: game.moveLog && game.moveLog.length > 0 ? [...game.moveLog] : null,
  });
}

/** Per room: the delay before the next retry of a transient failure, and its timer. */
const retries = new Map<string, { delayMs: number; timer: ReturnType<typeof setTimeout> | null }>();
const RETRY_FIRST_MS = 500;
const RETRY_MAX_MS = 5_000;

/**
 * Commits the table's pending rounds and announces the one the table is waiting on: with the
 * committed ratings, or, when its commit failed, without them so the table moves on. A transient
 * failure is retried on a backoff while this process holds the table; any other is logged
 * and waits for the next round's commit, a restore or the sweep. Never rejects.
 */
export async function settleRoundResults(rt: TableRuntime, game: OnlineGameState): Promise<void> {
  const { roomId } = game;
  const { applied, held, failure } = await rt.writers.applyPendingResults(roomId, game);
  for (const { entry, ratings, unlocked } of applied) {
    if (game.roundOverDue === entry.round) announce(rt, game, entry.outcome, ratings);
    // Whichever round the table is on by now: a commit that landed on a retry is the only one that names them.
    tellUnlocked(rt, game, unlocked ?? {});
  }
  if (!held) return;
  if (failure === undefined) {
    const retry = retries.get(roomId);
    if (retry?.timer) clearTimeout(retry.timer);
    retries.delete(roomId);
    return;
  }

  const head = game.pendingResults[0];
  if (isTransientDbError(failure)) {
    logger.warn({ err: failure, roomId, round: head?.round }, "A finished round's results did not commit — retrying");
    scheduleRetry(rt, roomId);
  } else {
    logger.error({ err: failure, roomId, entry: head }, "A finished round's results failed to commit — left pending");
  }
  const due = game.pendingResults.find((e) => e.round === game.roundOverDue);
  if (due) {
    announce(rt, game, due.outcome, null);
    void track(rt.writers
      .updateRoomStatus(roomId, "finished")
      .catch((err: unknown) => logger.warn({ err, roomId }, "Failed to set rooms.status = finished after the round ended")));
  }
}

function scheduleRetry(rt: TableRuntime, roomId: string): void {
  const retry = retries.get(roomId) ?? { delayMs: RETRY_FIRST_MS, timer: null };
  retries.set(roomId, retry);
  if (retry.timer) return;
  const delayMs = retry.delayMs;
  retry.delayMs = Math.min(delayMs * 2, RETRY_MAX_MS);
  retry.timer = setTimeout(() => {
    retry.timer = null;
    // Whichever game holds the table now: a new match at it carries the same pending rounds.
    const live = activeGames.get(roomId);
    if (live && live.pendingResults.length > 0) void track(settleRoundResults(rt, live));
    else retries.delete(roomId);
  }, delayMs);
  (retry.timer as unknown as { unref?: () => void }).unref?.();
}

/** Rounds a restore found in a row and could not read, so cannot commit; the row keeps them. */
export function noteUnreadableResults(roomId: string, count: number): void {
  if (count === 0) return;
  logger.error({ roomId, count }, "A table's row holds pending results that do not parse — they cannot be committed");
}

function announce(rt: TableRuntime, game: OnlineGameState, outcome: RoundOutcome, ratings: CommittedRatings | null): void {
  game.roundOverDue = undefined;
  const over: RoundOverPayload = { ...outcome, ratingDeltas: ratings?.ratingDeltas ?? {}, ratingsAfter: ratings?.ratingsAfter ?? {} };
  rt.out.room(game.roomId).emit("game:round_over", over);
  if (!outcome.matchOver) rt.out.room(game.roomId).emit("game:vote_state", voteStateOf(game));
  // Kept so `announceRejoin` can hand this round's scores to a client that
  // rejoins after everyone still in the room has already been sent them.
  game.lastRoundOverPayload = over;
}

/** Each player their own, and nobody else's. Kept for a rejoin until the next deal, as the round's own payload is. */
function tellUnlocked(rt: TableRuntime, game: OnlineGameState, unlocked: UnlockedAchievements): void {
  for (const [userId, achievementIds] of Object.entries(unlocked)) {
    game.unlocked = { ...game.unlocked, [userId]: [...(game.unlocked?.[userId] ?? []), ...achievementIds] };
    rt.out.user(userId).emit("game:achievements_unlocked", { achievementIds });
  }
}

/** A round that records nothing: its status and its row, through the chain. */
async function closeRound(rt: TableRuntime, roomId: string, game: OnlineGameState, failed: string): Promise<void> {
  await rt.writers.updateRoomStatus(roomId, "finished").catch((err: unknown) => logger.warn({ err, roomId }, failed));
  // The row is kept (not deleted) so a restart between rounds restores the
  // running match instead of silently resetting the scoreboard. Awaited so a
  // caller that disposes the table straight after cannot delete the row
  // before this write lands on it.
  await rt.writers.persistGameState(roomId, game);
}

/** The standings as the last finished round left them; the round in progress placed nobody. */
function closedMatchPayload(game: OnlineGameState, voided: boolean): RoundOverPayload {
  return {
    finishingOrder: [],
    scores: scoreLines({ ...game, players: game.gameState.players }, {}),
    matchTarget: game.matchTarget,
    matchLength: game.matchLength,
    roundsPlayed: game.roundsPlayed,
    matchOver: true,
    matchWinnerIds: [],
    matchContinues: false,
    isDraw: false,
    ratingDeltas: {},
    ratingsAfter: {},
    recorded: false,
    voided,
  };
}

/** What a rejoin at the results is told. A restart keeps the vote's end and not its payload. */
export function roundOverToResend(game: OnlineGameState): RoundOverPayload | undefined {
  return game.lastRoundOverPayload ?? (game.endedByVote ? closedMatchPayload(game, false) : undefined);
}

/**
 * Ends the match without scoring whatever round was in progress: nothing is
 * folded into `cumulativeScores`, `roundsPlayed` does not advance, and no
 * stats or replay write runs — the whole point being that this round
 * never happened. Those who left still owe the ladder their last place. The table is told the way every round's end is: the finished state, then
 * `game:round_over`, which the clients' board needs in that order.
 */
async function closeMatchWithoutScoring(
  rt: TableRuntime,
  roomId: string,
  game: OnlineGameState,
  voided: boolean
): Promise<void> {
  game.lastRoundOverPayload = undefined;
  clearRoomTimers(roomId);
  clearRoomDisconnectTimers(game);
  // A finished round whose results are still landing must not announce itself over this close.
  game.roundOverDue = undefined;
  game.gameState.roundOver = true;
  // Its choice went with the round: left open, every client draws it over the board.
  game.gameState.exchangePhase = undefined;
  closeMatch(game, { endedByVote: !voided });
  clearEndMatchVotes(game);

  serveState(rt, game);
  const over = closedMatchPayload(game, voided);
  const rated = voided ? null : oweRating(rt, game, over, { cutShort: true });
  if (rated) return rated;
  rt.out.room(roomId).emit("game:round_over", over);
  game.lastRoundOverPayload = over;
  await closeRound(rt, roomId, game, "Failed to set rooms.status = finished after the match closed with no further scoring");
}

/**
 * A match everybody left before its first point (docs/product/GAME-RULES.md § Decisions): nothing
 * earned, nothing taken, rated for nobody. The caller disposes the table; there is nobody left to
 * show a results screen to.
 */
export async function voidAbandonedMatch(rt: TableRuntime, roomId: string, game: OnlineGameState): Promise<void> {
  await closeMatchWithoutScoring(rt, roomId, game, true);
}

/**
 * Nobody left between two rounds of an undecided match: whoever went before the `last` owes the ladder last
 * place. Without one, those still seated went together and exchange nothing.
 */
export function rateEmptiedMatch(rt: TableRuntime, game: OnlineGameState, last?: string): void {
  if (game.matchOver) return;
  closeMatch(game, { endedByVote: true });
  void track(oweRating(rt, game, closedMatchPayload(game, false), { cutShort: true, last }) ?? Promise.resolve());
}

/**
 * A walkout at the results, before the match was decided: the round there is already scored, so
 * its own results are told again with the match over. The caller disposes the table.
 */
export async function endMatchBetweenRounds(rt: TableRuntime, roomId: string, game: OnlineGameState, winners: number[]): Promise<void> {
  const players = game.gameState.players;
  const landing = game.pendingResults.find((entry) => entry.round === game.roundOverDue);
  const { finishingOrder } = game.gameState;
  // Whoever just left was a person for that round, as in resolveRoundEnd.
  const people = Object.keys(game.playerMap).length + 1 + game.abandonedSeats.size;
  const closed = closedMatchPayload(game, false);
  // A restart keeps the finished round and not its payload.
  const last = game.lastRoundOverPayload ?? {
    ...closed,
    finishingOrder,
    scores: closed.scores.map((line) => ({ ...line, points: placementPoints(finishingOrder.indexOf(line.engineId), players.length) })),
    recorded: isContestedTable(people, Math.max(players.length - people, 0)),
    ...landing?.outcome,
  };
  // A finished round whose results are still landing must not announce itself over this close.
  game.roundOverDue = undefined;
  // As by vote: no deal may start at a table that is about to be disposed.
  closeMatch(game, { endedByVote: true });
  if (last.recorded) void track(rt.writers.creditMatchWin(roomId, winners.flatMap((seat) => game.playerMap[seat] ?? [])));
  const over = {
    ...last,
    ratingDeltas: {},
    ratingsAfter: {},
    matchOver: true,
    matchWinnerIds: winners.flatMap((seat) => players[seat]?.id ?? []),
    isDraw: false,
  };
  const rated = oweRating(rt, game, over, { cutShort: true });
  if (rated) return rated;
  // A row still owing its results outlives the table, and must not be resumed as a match in play.
  if (game.pendingResults.length > 0) void track(rt.writers.persistFinalState(roomId, game));
  rt.out.room(roomId).emit("game:round_over", over);
}

/**
 * The table's own unanimous vote to end a match a seat has been vacated
 * from (docs/product/GAME-RULES.md § Decisions) — penalty-free for everyone still present. Every
 * round already finished stays exactly as recorded; only the one in progress,
 * if any, goes unscored. The table is left in place, at the results screen,
 * rather than disposed: the players who agreed to stop are still here.
 */
export async function endMatchByAgreement(rt: TableRuntime, roomId: string, game: OnlineGameState): Promise<void> {
  await closeMatchWithoutScoring(rt, roomId, game, false);
}

/** Between rounds: a finished match starts over, an unfinished one carries on. */
export function rollMatchForward(game: OnlineGameState) {
  if (!game.matchOver) return;
  rollForward(game, firstTargetFor(game.gameState.players.length, game.matchLength));
  restartAway(game);
}

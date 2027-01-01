// server/game/roundResults.ts — the one writer of a finished round's results: stats, ratings,
// round history, achievements, the replay and the room's status, in one transaction that also
// clears the round from the table's row (ADR 0014, decision 1).
import { now } from "../http/clock.ts";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, transaction } from "../store/db.ts";
import { lockUsers } from "../store/userLock.ts";
import type { TableStore } from "./tableRuntime.ts";
import { rooms, roundHistory, roundReplays, userAchievements, userRatings, userStats } from "../../shared/schema.ts";
import { evaluateAchievements } from "../../lib/achievements.ts";
import { placementPoints } from "../../lib/game/gameEngine.ts";
import { isBotSeatKey } from "../../lib/game/botSeat.ts";
import { ratingDeltas, seasonKey } from "../../lib/game/rating.ts";
import { liveSeatsOf, namedInSeats, replayPlayerIdsOf } from "./replayShape.ts";
import { ratedSeatsOf } from "./ratings.ts";
import { MAX_HISTORY_ROWS_PER_USER } from "./stats.ts";
import { packMoveLog, type PendingResult } from "../../shared/persistedEnvelope.ts";
import type { RoundOverPayload } from "../../shared/protocol.ts";

/** What the commit did to the ladder, as `game:round_over` states it. */
export type CommittedRatings = Pick<RoundOverPayload, "ratingDeltas" | "ratingsAfter">;

/** The achievements a round unlocked, by user id; a player it unlocked none for is not in it. */
export type UnlockedAchievements = Record<string, string[]>;

/** `absent`: the row holds no such round at this epoch, and nothing was written. */
export type ResultsCommit = { kind: "committed"; ratings: CommittedRatings; unlocked: UnlockedAchievements } | { kind: "absent" };

const ABSENT = Symbol("absent");

function byUser(rows: readonly { userId: string; achievementId: string }[]): UnlockedAchievements {
  const unlocked: UnlockedAchievements = {};
  for (const { userId, achievementId } of rows) (unlocked[userId] ??= []).push(achievementId);
  return unlocked;
}

/** What `entry` unlocked, read back once its commit landed and its answer was lost: the commit dates each row at the round's own end. */
export async function unlockedBy(entry: PendingResult): Promise<UnlockedAchievements> {
  const humans = entry.results.map((r) => r.userId).filter((id) => !isBotSeatKey(id));
  if (humans.length === 0) return {};
  return byUser(
    await db()
      .select({ userId: userAchievements.userId, achievementId: userAchievements.achievementId })
      .from(userAchievements)
      .where(and(inArray(userAchievements.userId, humans), eq(userAchievements.unlockedAt, new Date(entry.finishedAt))))
  );
}

/**
 * Commits one pending round under `epoch`. Its statement count is fixed, whatever the seat
 * count: each table is written by one multi-row statement.
 */
export async function commitRoundResults(
  games: Pick<TableStore["games"], "clearPendingResult">,
  roomId: string,
  epoch: number,
  entry: PendingResult,
  opts: { markFinished: boolean }
): Promise<ResultsCommit> {
  const finishedAt = new Date(entry.finishedAt);
  const humans = entry.results.filter((r) => !isBotSeatKey(r.userId));
  // A row stored before matches were rated whole names no standings: its round is rated as it then was.
  const rated = entry.ladder ? (entry.standings ?? entry.results).filter((r) => !isBotSeatKey(r.userId)) : [];
  try {
    const { unlocked, ...ratings } = await transaction(async (tx) => {
      // Everyone the round names, so none is deleted between this read and the commit, and an
      // account already gone is written as `deleteUser` leaves one.
      const live = await lockUsers(tx, [...new Set([...humans.map((r) => r.userId), ...namedInSeats(entry.seats), ...rated.map((r) => r.userId)])]);
      const seats = liveSeatsOf(entry.seats, live);
      const opponentIds = entry.results.map((o) => (isBotSeatKey(o.userId) || live.has(o.userId) ? o.userId : ""));
      const seated = humans.filter((r) => live.has(r.userId));

      const finishers = await ratedSeatsOf(tx, rated, seasonKey(finishedAt), live);
      const deltas = ratingDeltas(finishers, entry.ladder?.friends);
      const after = finishers.flatMap((s) => {
        const delta = deltas.get(s.userId);
        return delta === undefined ? [] : [{ userId: s.userId, delta, rating: s.rating + delta, rounds: s.rounds + 1 }];
      });
      if (after.length > 0) {
        await tx
          .insert(userRatings)
          .values(after.map((a) => ({ userId: a.userId, season: seasonKey(finishedAt), rating: a.rating, rounds: a.rounds })))
          .onConflictDoUpdate({
            target: [userRatings.userId, userRatings.season],
            set: {
              rating: sql`excluded.rating`,
              rounds: sql`excluded.rounds`,
              updatedAt: new Date(now()),
            },
          });
      }

      let unlocked: UnlockedAchievements = {};
      if (seated.length > 0) {
        // First of a round somebody else cut short won nothing, and lost nothing either: a streak stands.
        const wonRound = (r: (typeof seated)[number]) => (r.placement === 1 && !r.cutShort ? 1 : 0);
        const held = seated.filter((r) => r.cutShort && !r.abandoned).map((r) => r.userId);
        const streakStands = held.length > 0 ? inArray(userStats.userId, held) : sql`false`;
        // The inserted row is this round alone; the update folds it into the stored one.
        await tx
          .insert(userStats)
          .values(
            seated.map((r) => ({
              userId: r.userId,
              roundsPlayed: 1,
              roundsWon: wonRound(r),
              matchesWon: r.matchWon ? 1 : 0,
              currentStreak: wonRound(r),
              bestStreak: wonRound(r),
              bombsPlayed: r.playedBomb ? 1 : 0,
            }))
          )
          .onConflictDoUpdate({
            target: userStats.userId,
            set: {
              roundsPlayed: sql`${userStats.roundsPlayed} + 1`,
              roundsWon: sql`${userStats.roundsWon} + excluded.rounds_won`,
              matchesWon: sql`${userStats.matchesWon} + excluded.matches_won`,
              currentStreak: sql`case when excluded.rounds_won = 1 then ${userStats.currentStreak} + 1 when ${streakStands} then ${userStats.currentStreak} else 0 end`,
              bestStreak: sql`case when excluded.rounds_won = 1
                then greatest(${userStats.bestStreak}, ${userStats.currentStreak} + 1)
                else ${userStats.bestStreak} end`,
              bombsPlayed: sql`${userStats.bombsPlayed} + excluded.bombs_played`,
            },
          });

        await tx.insert(roundHistory).values(
          seated.map((r) => ({
            userId: r.userId,
            finishedAt,
            gameMode: entry.gameMode,
            placement: r.placement,
            playerCount: r.playerCount,
            points: r.cutShort ? 0 : placementPoints(r.placement - 1, r.playerCount),
            opponents: opponentIds.filter((id) => id !== r.userId),
            ratingDelta: deltas.get(r.userId) ?? null,
            abandoned: r.abandoned ?? false,
          }))
        );

        // Under the users' row locks, so no other round's row commits between choosing what to
        // keep and deleting the rest.
        await tx.execute(sql`
          DELETE FROM ${roundHistory} WHERE ${roundHistory.id} IN (
            SELECT id FROM (
              SELECT ${roundHistory.id} AS id, row_number() OVER (
                PARTITION BY ${roundHistory.userId}
                ORDER BY ${roundHistory.finishedAt} DESC, ${roundHistory.id} DESC
              ) AS kept
              FROM ${roundHistory}
              WHERE ${roundHistory.userId} IN (${sql.join(seated.map((r) => sql`${r.userId}`), sql`, `)})
            ) ranked WHERE kept > ${MAX_HISTORY_ROWS_PER_USER}
          )`);

        const earned = seated.flatMap((r) => evaluateAchievements(r).map((achievementId) => ({ userId: r.userId, achievementId, unlockedAt: finishedAt })));
        if (earned.length > 0) {
          unlocked = byUser(
            await tx
              .insert(userAchievements)
              .values(earned)
              .onConflictDoNothing()
              .returning({ userId: userAchievements.userId, achievementId: userAchievements.achievementId })
          );
        }
      }

      if (entry.moveLog && entry.moveLog.length > 0 && replayPlayerIdsOf(seats).length > 0) {
        await tx.insert(roundReplays).values({
          finishedAt,
          gameMode: entry.gameMode,
          seats,
          moves: packMoveLog(entry.moveLog),
          opening: entry.opening,
          finishingOrder: entry.outcome.finishingOrder,
        });
      }

      if (opts.markFinished) await tx.update(rooms).set({ status: "finished" }).where(eq(rooms.id, roomId));

      if (!(await games.clearPendingResult(tx, roomId, epoch, entry.round))) throw ABSENT;
      return {
        ratingDeltas: Object.fromEntries(after.map((a) => [a.userId, a.delta])),
        ratingsAfter: Object.fromEntries(after.map((a) => [a.userId, { rating: a.rating, rounds: a.rounds }])),
        unlocked,
      };
    });
    return { kind: "committed", ratings, unlocked };
  } catch (err) {
    if (err === ABSENT) return { kind: "absent" };
    throw err;
  }
}

/** A match won between two rounds, when somebody left: the last round's own results are already written. */
export async function creditMatchWin(userIds: readonly string[]): Promise<void> {
  if (userIds.length === 0) return;
  await db()
    .insert(userStats)
    .values(userIds.map((userId) => ({ userId, matchesWon: 1 })))
    .onConflictDoUpdate({ target: userStats.userId, set: { matchesWon: sql`${userStats.matchesWon} + 1` } });
}

const TRANSIENT_CODES = new Set([
  "25P03", // idle_in_transaction_session_timeout
  "25P04", // transaction_timeout
  "40001", // serialization_failure
  "40P01", // deadlock_detected
  "55P03", // lock_not_available
  "57014", // query_canceled: statement_timeout
  "57P01", // admin_shutdown
  "57P02", // crash_shutdown
  "57P03", // cannot_connect_now
  "53300", // too_many_connections
]);

const TRANSIENT_NETWORK = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE", "ENOTFOUND", "EAI_AGAIN"]);

/** Whether retrying the same commit later can succeed: a lost or saturated connection, a lock or a timeout. */
export function isTransientDbError(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e instanceof Error && depth < 5; e = e.cause, depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && (TRANSIENT_CODES.has(code) || code.startsWith("08") || TRANSIENT_NETWORK.has(code))) {
      return true;
    }
    // `not queryable`: the connection was ended between two statements, so no query carries its code.
    if (/Connection terminated|is not queryable|timeout exceeded when trying to connect|Query read timeout|connection timeout/i.test(e.message)) {
      return true;
    }
  }
  return false;
}

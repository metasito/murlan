// The only home of every age-based delete (tests/server/retentionOffWritePath.test.ts), run by
// server/game/gamePersistence.ts's startSweeper.
import { and, gte, lt, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db, pool, transaction } from "../store/db.ts";
import { roomStore } from "../store/roomStore.ts";
import { now } from "../http/clock.ts";
import {
  accountDeletions,
  activeGames,
  activeGameSettled,
  clientErrors,
  errorGroups,
  errorGroupUsers,
  usageDaily,
  roundReplays,
  authTokens,
  bugReports,
  playerReports,
  socketTicketNonces,
  rooms,
} from "../../shared/schema.ts";
import { activeGames as liveGames } from "./gameRoom.ts";
import { CLIENT_ERROR_RETENTION_DAYS } from "../http/clientErrors.ts";
import { expiredErrorGroups, pastErrorRetention } from "../http/serverErrors.ts";
import { USAGE_RETENTION_DAYS } from "../shared/usage.ts";
import { REPLAY_RETENTION_DAYS } from "../../lib/game/replay.ts";
import { BUG_REPORT_RETENTION_DAYS } from "../http/bugReports.ts";
import { PLAYER_REPORT_RETENTION_DAYS } from "../store/playerReports.ts";
import { TICKET_TTL_MS } from "../socket/ticket.ts";
import { logger } from "../shared/logger.ts";
import { retentionSweepLockFailures, retentionSweepsSkipped, sessionsPruned } from "../shared/metrics.ts";

const DAY_MS = 24 * 60 * 60_000;

/**
 * How long an `active_games` row may sit untouched before it is abandoned.
 *
 * Every path that deletes a row walks the in-memory `activeGames`, which a
 * restart empties — so a game live when the process went down, and never
 * rejoined, is invisible to all of them. On a host that sleeps, that is every
 * sleep with a game open.
 *
 * A day is far past any live game: `persistGameState` refreshes `updated_at`
 * on every move. The margin is so a rejoinable row is never taken from under
 * a player.
 *
 * Age is the only cluster signal read: whichever instance holds the game writes
 * `updated_at`, so no other check is made, and a game left untouched for a day on
 * a live instance is taken with the rest.
 */
export const ABANDONED_GAME_MAX_AGE_MS = 24 * 60 * 60_000;

/**
 * How long a `rooms` row may live before the sweeper takes it.
 *
 * Derived from `created_at` rather than a "finished at" column: no game
 * lasts a day, so age alone separates a live room from a dead one, and it
 * covers the rooms a restart stranded in `waiting` as well as the finished
 * ones.
 */
export const STALE_ROOM_MAX_AGE_MS = 24 * 60 * 60_000;

/** Longer than any backup lives: 14 days, and as long again as an old version in the versioned bucket. */
export const ACCOUNT_DELETION_RETENTION_DAYS = 30;

const BATCH = 5_000;
const MAX_BATCHES = 20;
const STALE_ROOM_BATCH = 500;

/**
 * At most `batch × maxBatches` rows per call, `batch` per statement: one
 * unbatched DELETE over a backlog outruns the pool's `statement_timeout` and
 * then never shrinks it.
 */
export async function deleteInBatches(
  table: PgTable,
  where: SQL,
  batch = BATCH,
  maxBatches = MAX_BATCHES
): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxBatches; i++) {
    const result = await db().execute(
      sql`DELETE FROM ${table} WHERE ctid IN (SELECT ctid FROM ${table} WHERE ${where} LIMIT ${batch})`
    );
    const gone = result.rowCount ?? 0;
    total += gone;
    if (gone < batch) break;
  }
  return total;
}

/**
 * Deletes `active_games` rows untouched for longer than
 * `ABANDONED_GAME_MAX_AGE_MS`, except one still holding unapplied results. Returns how many went, so a caller can tell
 * "nothing to do" from "did not run".
 */
export async function pruneAbandonedGames(): Promise<number> {
  const gone = await deleteInBatches(
    activeGames,
    and(lt(activeGames.updatedAt, new Date(now() - ABANDONED_GAME_MAX_AGE_MS)), activeGameSettled)!
  );
  if (gone > 0) logger.info({ count: gone }, "Pruned abandoned games orphaned by a restart");
  return gone;
}

/**
 * Deletes rooms nobody can still be playing in, and the seats that name them.
 *
 * A room whose `active_games` row was touched within the window is held by a
 * live game on some instance, so the cluster's answer comes from that row; the
 * in-memory map answers only for this instance.
 *
 * A room still waiting has no such row, and nothing written while it waits
 * (`users.last_seen` is stamped on disconnect) says it is live, so a lobby open
 * for longer than the window on another instance is purged.
 */
export async function pruneStaleRooms(): Promise<number> {
  const cutoff = new Date(now() - STALE_ROOM_MAX_AGE_MS);
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    // Live rooms are excluded in the query, not filtered from the batch:
    // a full batch of them would otherwise be re-selected every sweep and
    // starve every stale room behind it. One uuid[] parameter however many
    // are live — `sql.param` binds the array whole, where a plain array in
    // the template would expand to a parameter per room.
    const live = [...liveGames.keys()];
    const { rows } = await db().execute<{ id: string }>(
      sql`SELECT ${rooms.id} AS id FROM ${rooms}
          WHERE ${lt(rooms.createdAt, cutoff)}
            AND NOT EXISTS (
              SELECT 1 FROM ${activeGames}
              WHERE ${activeGames.roomId} = ${rooms.id} AND ${gte(activeGames.updatedAt, cutoff)}
            )
            ${live.length > 0 ? sql`AND ${rooms.id} <> ALL(${sql.param(live)}::uuid[])` : sql``}
          ORDER BY ${rooms.createdAt}, ${rooms.id}
          LIMIT ${STALE_ROOM_BATCH}`
    );
    const ids = rows.map((r) => r.id).filter((id) => !liveGames.has(id));
    if (ids.length === 0) {
      if (rows.length < STALE_ROOM_BATCH) break;
      continue;
    }
    const gone = await transaction((tx) => roomStore.purgeRooms(tx, ids));
    total += gone;
    if (rows.length < STALE_ROOM_BATCH || gone === 0) break;
  }
  if (total > 0) logger.info({ count: total }, "Pruned rooms nobody can still be playing in");
  return total;
}

/**
 * Deletes expired `session` rows, a batch per statement like every other rule.
 *
 * The table is connect-pg-simple's, absent from shared/schema.ts, so the delete is raw
 * SQL; `expire` is judged exactly as the library judged it (`expire < to_timestamp(...)`,
 * on the server clock, which is the real clock in production), and IDX_session_expire backs the scan.
 * The library's own prune timer is off (server/http/session.ts): this runs under the
 * leader lock, so exactly one instance prunes, in bounded batches.
 */
export async function pruneExpiredSessions(batch = BATCH, maxBatches = MAX_BATCHES): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxBatches; i++) {
    const result = await db().execute(
      sql`DELETE FROM session WHERE ctid IN (SELECT ctid FROM session WHERE expire < to_timestamp(${now() / 1000}) LIMIT ${batch})`
    );
    const gone = result.rowCount ?? 0;
    total += gone;
    if (gone < batch) break;
  }
  if (total > 0) {
    sessionsPruned.inc(total);
    logger.info({ count: total }, "Pruned expired sessions");
  }
  return total;
}

/** The two-key form, which keeps it out of the one-key space room ownership locks in. */
const RETENTION_LOCK_CLASS = 0x6d757273;

/** The slice of a pooled client the leader lock needs, so a unit test can stand in for Postgres. */
export interface RetentionLockClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: { locked?: boolean; released?: boolean }[] }>;
  release(err?: unknown): void;
}

/**
 * Runs `run` only while this instance holds the retention leader lock, so the instances'
 * timers cannot delete the same backlog against each other. The lock is session-scoped:
 * a crashed holder's connection ends and Postgres hands the lock back, so no lease or
 * heartbeat is needed. Schema-scoped like the DDL lock, so suites sharing one database
 * do not block each other.
 */
export async function withRetentionLock(
  connect: () => Promise<RetentionLockClient>,
  run: () => Promise<void>
): Promise<"ran" | "skipped"> {
  // A database that cannot hand out the lock is counted apart from a peer
  // holding it: the skip counter alone reads a dead database as a healthy
  // leader elsewhere, and the sweep silently never runs.
  let client: RetentionLockClient;
  try {
    client = await connect();
  } catch (err) {
    retentionSweepLockFailures.inc();
    throw err;
  }
  let locked: boolean;
  try {
    const { rows } = await client.query(
      "SELECT pg_try_advisory_lock($1, hashtext(current_schema() || ':retention')) AS locked",
      [RETENTION_LOCK_CLASS]
    );
    locked = rows[0]?.locked === true;
  } catch (err) {
    retentionSweepLockFailures.inc();
    client.release(err);
    throw err;
  }
  if (!locked) {
    client.release();
    retentionSweepsSkipped.inc();
    logger.info("Retention sweep skipped: a peer holds the leader lock");
    return "skipped";
  }
  try {
    await run();
  } finally {
    try {
      await client.query(
        "SELECT pg_advisory_unlock($1, hashtext(current_schema() || ':retention')) AS released",
        [RETENTION_LOCK_CLASS]
      );
      client.release();
    } catch (err) {
      // Back in the pool this session would hold the lock idle and every later sweep,
      // on every instance, would skip. Destroying the client ends the session instead.
      logger.error({ err }, "Could not release the retention leader lock; destroying its connection");
      client.release(err);
    }
  }
  return "ran";
}

/**
 * Never thrown: this is diagnostic hygiene, not gameplay, and one rule
 * failing (e.g. a transient connection error) must not stop the others —
 * each rule is independent and gets its own try/catch.
 */
async function sweepRetentionRules(): Promise<void> {
  const daysAgo = (days: number) => sql`now() - make_interval(days => ${days})`;
  await pruneOlderThan("client_errors", () =>
    deleteInBatches(clientErrors, lt(clientErrors.occurredAt, daysAgo(CLIENT_ERROR_RETENTION_DAYS)))
  );
  await pruneOlderThan("error_groups", () => deleteInBatches(errorGroups, expiredErrorGroups()));
  await pruneOlderThan("error_group_users", () => deleteInBatches(errorGroupUsers, pastErrorRetention()));
  await pruneOlderThan("usage_daily", () =>
    deleteInBatches(usageDaily, lt(usageDaily.day, sql`(now() - make_interval(days => ${USAGE_RETENTION_DAYS}))::date`))
  );
  await pruneOlderThan("round_replays", () =>
    deleteInBatches(roundReplays, lt(roundReplays.finishedAt, new Date(now() - REPLAY_RETENTION_DAYS * DAY_MS)))
  );
  await pruneOlderThan("auth_tokens", () =>
    deleteInBatches(authTokens, lt(authTokens.expiresAt, new Date(now())))
  );
  await pruneOlderThan("bug_reports", () =>
    deleteInBatches(bugReports, lt(bugReports.createdAt, daysAgo(BUG_REPORT_RETENTION_DAYS)))
  );
  await pruneOlderThan("player_reports", () =>
    deleteInBatches(playerReports, lt(playerReports.createdAt, daysAgo(PLAYER_REPORT_RETENTION_DAYS)))
  );
  await pruneOlderThan("account_deletions", () =>
    deleteInBatches(accountDeletions, lt(accountDeletions.deletedAt, daysAgo(ACCOUNT_DELETION_RETENTION_DAYS)))
  );
  await pruneOlderThan("socket_ticket_nonces", () =>
    deleteInBatches(socketTicketNonces, lt(socketTicketNonces.expiresAt, new Date(now() - TICKET_TTL_MS)))
  );
  await pruneOlderThan("session", pruneExpiredSessions);
  await pruneOlderThan("active_games", pruneAbandonedGames);
  await pruneOlderThan("rooms", pruneStaleRooms);
}

async function pruneOlderThan(table: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (err) {
    logger.error({ err, table }, "Retention sweep failed");
  }
}

/**
 * One retention pass, on whichever instance takes the leader lock; the others skip and
 * say so. Never thrown: a database that cannot even hand out the lock is logged here,
 * as each rule's own failure already is.
 */
export async function sweepRetention(): Promise<"ran" | "skipped"> {
  try {
    return await withRetentionLock(() => pool().connect(), sweepRetentionRules);
  } catch (err) {
    logger.error({ err }, "Retention sweep could not take the leader lock");
    return "skipped";
  }
}

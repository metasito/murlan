// The seven questions #103 established are worth answering, each a SELECT over
// rows the game already keeps for its own reasons.
//
// Nothing here records anything new. Every figure is aggregated at read time,
// so no per-user tracking is introduced and the store's privacy answers do not
// change.
//
// Every query is bounded — by an aggregate, a date window, or a LIMIT. This
// database has tables that grow with every match played, and a dashboard that
// gets slower the more the game is used is a dashboard that stops being opened.
import { now } from "./clock.ts";
import { sql } from "drizzle-orm";
import { adminDb, type Database } from "../store/db.ts";
import { profileMax } from "../store/pool.ts";
import { activeGameStore } from "../store/activeGameStore.ts";
import { ABANDONED_GAME_MAX_AGE_MS } from "../game/retention.ts";
import { funnel, type FunnelStep } from "../shared/events.ts";
import { recentClientErrorGroups, topFrame, type ClientErrorGroup } from "./clientErrors.ts";
import { recentServerErrorGroups, serverErrorsDropped, serverErrorsThisWeek, type ServerErrorGroup } from "./serverErrors.ts";
import { recentBugReports } from "./bugReports.ts";
import { recentPlayerReports } from "../store/playerReports.ts";
import { symbolicate } from "./sourceMaps.ts";
import { mailHealth, type MailHealth } from "./mail.ts";
import { seasonKey } from "../../lib/game/rating.ts";

/** How far back the time series look. One screen, not an analytics product. */
export const WINDOW_DAYS = 30;
/** The longest list any panel will render. */
const ROW_LIMIT = 30;

/**
 * The server clock as a timestamp, for the columns the server writes. Drizzle
 * writes those as UTC ISO text into `timestamp` (no zone), so this is cast the
 * same way; Postgres-stamped columns keep Postgres' now().
 */
const serverNow = () => sql`${new Date(now()).toISOString()}::timestamp`;

interface DayCount {
  day: string;
  n: number;
}

export interface AdminSnapshot {
  generatedAt: string;
  signups: DayCount[];
  totalUsers: number;
  activeToday: number;
  activeThisWeek: number;
  retention: { cohort: string; joined: number; played: number }[];
  aroundNotPlaying: number;
  ratings: { bucket: string; n: number }[];
  provisionalPlayers: number;
  matchBalance: { playerCount: number; matches: number; averagePoints: number }[];
  placements: { placement: number; n: number }[];
  unfinished: { status: string; n: number }[];
  staleGames: number;
  crashesThisWeek: number;
  crashGroups: { message: string; count: number; lastSeen: string; location: string }[];
  serverErrorsThisWeek: number;
  serverErrorsDropped: number;
  serverErrorGroups: ServerErrorGroup[];
  bugReports: { at: string; who: string; description: string; where: string; build: string }[];
  playerReports: { at: string; reporter: string; reported: string; reason: string; details: string }[];
  funnel: FunnelStep[];
  mail: MailHealth;
}

/** 1. Signups over time — users.created_at, one row per day in the window. */
async function signups(database: Database): Promise<DayCount[]> {
  const rows = await database.execute<{ day: string; n: number }>(sql`
    SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day,
           count(*)::int AS n
    FROM users
    WHERE created_at >= now() - make_interval(days => ${WINDOW_DAYS})
    GROUP BY 1
    ORDER BY 1 DESC
    LIMIT ${ROW_LIMIT}
  `);
  return rows.rows;
}

/** 2. Played today / this week — distinct players with a finished match. */
async function activePlayers(database: Database, days: number): Promise<number> {
  const rows = await database.execute<{ n: number }>(sql`
    SELECT count(DISTINCT user_id)::int AS n
    FROM round_history
    WHERE finished_at >= ${serverNow()} - make_interval(days => ${days})
  `);
  return rows.rows[0]?.n ?? 0;
}

/**
 * 3. Retention cohorts — of the players who joined in a given week, how many
 * ever finished a match. Bounded to the recent weeks, not the whole history.
 */
async function retention(database: Database): Promise<{ cohort: string; joined: number; played: number }[]> {
  const rows = await database.execute<{ cohort: string; joined: number; played: number }>(sql`
    SELECT to_char(date_trunc('week', u.created_at), 'YYYY-MM-DD') AS cohort,
           count(*)::int AS joined,
           count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM round_history m WHERE m.user_id = u.id
           ))::int AS played
    FROM users u
    WHERE u.created_at >= now() - make_interval(days => ${WINDOW_DAYS * 2})
    GROUP BY 1
    ORDER BY 1 DESC
    LIMIT ${ROW_LIMIT}
  `);
  return rows.rows;
}

/** 4. Around but not playing — seen this week, no finished match this week. */
async function aroundNotPlaying(database: Database): Promise<number> {
  const rows = await database.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n
    FROM users u
    WHERE u.last_seen >= ${serverNow()} - make_interval(days => 7)
      AND NOT EXISTS (
        SELECT 1 FROM round_history m
        WHERE m.user_id = u.id
          AND m.finished_at >= ${serverNow()} - make_interval(days => 7)
      )
  `);
  return rows.rows[0]?.n ?? 0;
}

/**
 * 5. Ladder health — the rating spread for the current season, in buckets.
 * `user_ratings_season_idx` on (season, rating) covers this.
 */
async function ratingSpread(database: Database): Promise<{ bucket: string; n: number }[]> {
  const rows = await database.execute<{ bucket: string; n: number }>(sql`
    SELECT (floor(rating / 100) * 100)::int || '–' || ((floor(rating / 100) * 100) + 99)::int AS bucket,
           count(*)::int AS n
    FROM user_ratings
    WHERE season = ${seasonKey(new Date(now()))}
    GROUP BY floor(rating / 100)
    ORDER BY floor(rating / 100)
    LIMIT ${ROW_LIMIT}
  `);
  return rows.rows;
}

/** provisionalLeft (lib/game/rating.ts) in SQL: counts the records it is defined for. */
async function provisionalPlayers(database: Database, provisionalRounds: number): Promise<number> {
  const rows = await database.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n
    FROM user_ratings
    WHERE season = ${seasonKey(new Date(now()))} AND rounds < ${provisionalRounds}
  `);
  return rows.rows[0]?.n ?? 0;
}

/** 6. Match balance — how tables of each size actually play out. */
async function matchBalance(database: Database): Promise<{ playerCount: number; matches: number; averagePoints: number }[]> {
  const rows = await database.execute<{ playerCount: number; matches: number; averagePoints: number }>(sql`
    SELECT player_count AS "playerCount",
           count(*)::int AS matches,
           round(avg(points)::numeric, 1)::float8 AS "averagePoints"
    FROM round_history
    WHERE finished_at >= ${serverNow()} - make_interval(days => ${WINDOW_DAYS})
    GROUP BY 1
    ORDER BY 1
    LIMIT ${ROW_LIMIT}
  `);
  return rows.rows;
}

async function placements(database: Database): Promise<{ placement: number; n: number }[]> {
  const rows = await database.execute<{ placement: number; n: number }>(sql`
    SELECT placement, count(*)::int AS n
    FROM round_history
    WHERE finished_at >= ${serverNow()} - make_interval(days => ${WINDOW_DAYS})
    GROUP BY 1
    ORDER BY 1
    LIMIT ${ROW_LIMIT}
  `);
  return rows.rows;
}

/** 7. Started but never finished — rooms by status, and games left mid-round. */
async function unfinished(database: Database): Promise<{ status: string; n: number }[]> {
  const rows = await database.execute<{ status: string; n: number }>(sql`
    SELECT status::text AS status, count(*)::int AS n
    FROM rooms
    GROUP BY 1
    ORDER BY 2 DESC
    LIMIT ${ROW_LIMIT}
  `);
  return rows.rows;
}


async function totalUsers(database: Database): Promise<number> {
  const rows = await database.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM users`);
  return rows.rows[0]?.n ?? 0;
}

async function crashesThisWeek(database: Database): Promise<number> {
  const rows = await database.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n
    FROM client_errors
    WHERE occurred_at >= now() - make_interval(days => 7)
  `);
  return rows.rows[0]?.n ?? 0;
}

async function forDisplay(groups: ClientErrorGroup[]): Promise<AdminSnapshot["crashGroups"]> {
  return Promise.all(
    groups.map(async (g) => ({
      message: g.message,
      count: g.count,
      // db.execute() is untyped raw SQL — node-postgres hands back a Date for
      // a timestamp column, but nothing here guarantees drizzle won't; going
      // through the constructor handles either.
      lastSeen: new Date(g.lastSeen).toISOString(),
      location: (await symbolicate(topFrame(g.stack ?? undefined))) ?? "—",
    }))
  );
}

/** The admin pool's size, so the page's queries never wait on a connection of their own pool. */
export function adminQueryLimit(): number {
  return profileMax("admin");
}

type Results<T extends readonly (() => Promise<unknown>)[]> = { -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> };

/** `Promise.all` over `tasks`, never more than `limit` of them running at once. */
export async function allLimited<const T extends readonly (() => Promise<unknown>)[]>(
  limit: number,
  tasks: T
): Promise<Results<T>> {
  const results: unknown[] = new Array(tasks.length);
  const queue = tasks.map((task, i) => [task, i] as const);
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [task, i] = item;
      results[i] = await task();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results as Results<T>;
}

let previousSnapshot: Promise<unknown> = Promise.resolve();

/**
 * Every panel on the page, gathered on the admin pool `adminQueryLimit` at a time. One snapshot
 * after another: each fills the whole pool, so a second beside it would queue past the pool's
 * connect timeout.
 */
export function adminSnapshot(provisionalRounds: number): Promise<AdminSnapshot> {
  const snapshot = previousSnapshot.then(() => gatherSnapshot(provisionalRounds));
  previousSnapshot = snapshot.catch(() => {});
  return snapshot;
}

async function gatherSnapshot(provisionalRounds: number): Promise<AdminSnapshot> {
  const database = adminDb();
  const [
    signupRows,
    users,
    today,
    week,
    retentionRows,
    idle,
    ratingRows,
    provisional,
    balance,
    placementRows,
    unfinishedRows,
    stale,
    crashes,
    crashGroupRows,
    funnelRows,
    bugReportRows,
    serverWeek,
    serverGroupRows,
    playerReportRows,
  ] = await allLimited(adminQueryLimit(), [
    () => signups(database),
    () => totalUsers(database),
    () => activePlayers(database, 1),
    () => activePlayers(database, 7),
    () => retention(database),
    () => aroundNotPlaying(database),
    () => ratingSpread(database),
    () => provisionalPlayers(database, provisionalRounds),
    () => matchBalance(database),
    () => placements(database),
    () => unfinished(database),
    () => activeGameStore.countUntouchedSince(database, new Date(now() - ABANDONED_GAME_MAX_AGE_MS)),
    () => crashesThisWeek(database),
    () => recentClientErrorGroups(database, ROW_LIMIT),
    () => funnel(database, WINDOW_DAYS),
    () => recentBugReports(database, ROW_LIMIT),
    () => serverErrorsThisWeek(database),
    () => recentServerErrorGroups(database, ROW_LIMIT),
    () => recentPlayerReports(database, ROW_LIMIT),
  ]);

  return {
    generatedAt: new Date(now()).toISOString(),
    signups: signupRows,
    totalUsers: users,
    activeToday: today,
    activeThisWeek: week,
    retention: retentionRows,
    aroundNotPlaying: idle,
    ratings: ratingRows,
    provisionalPlayers: provisional,
    matchBalance: balance,
    placements: placementRows,
    unfinished: unfinishedRows,
    staleGames: stale,
    crashesThisWeek: crashes,
    crashGroups: await forDisplay(crashGroupRows),
    serverErrorsThisWeek: serverWeek,
    serverErrorsDropped: serverErrorsDropped(),
    serverErrorGroups: serverGroupRows.map((g) => ({ ...g, lastSeen: new Date(g.lastSeen).toISOString() })),
    funnel: funnelRows,
    mail: mailHealth(),
    bugReports: bugReportRows.map((r) => ({
      at: r.createdAt.toISOString(),
      // The LEFT JOIN types this nullable, but `bug_reports.user_id` is
      // NOT NULL with ON DELETE CASCADE (shared/schema.ts) — a row whose user
      // was deleted no longer exists to be read, so this never actually
      // renders. Kept for the type, not for a real state.
      who: r.username ?? "(deleted)",
      description: r.description,
      where: r.screen ?? "",
      build: [r.appVersion, r.platform, r.locale].filter(Boolean).join(" · "),
    })),
    playerReports: playerReportRows.map((r) => ({
      at: r.createdAt.toISOString(),
      reporter: r.reporter,
      reported: r.reportedDeleted ? `${r.reportedUsername} (account deleted)` : r.reportedUsername,
      reason: r.reason,
      details: r.details ?? "",
    })),
  };
}

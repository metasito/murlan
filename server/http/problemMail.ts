// Tells the administrators, by email, that something new is failing. Run by the sweeper
// (server/game/gamePersistence.ts); what it counts is read on /admin.
import { sql } from "drizzle-orm";
import { db } from "../store/db.ts";
import { parseUtcTimestamp } from "../store/pool.ts";
import { now } from "./clock.ts";
import { publicOrigin } from "./cors.ts";
import { mailAdmins } from "./reportMail.ts";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Errors reach their table seconds after they happen; a window ending now would pass over them for good. */
const SETTLE_MS = 60_000;
/** Fewer than this is never a rise. */
const RISE_MIN = 10;
/** How many times its usual rate something must reach. */
const RISE_FACTOR = 3;
const CRASH_BASELINE_DAYS = 7;

const at = (ms: number) => sql`${new Date(ms).toISOString()}::timestamp`;

interface Problems extends Record<string, unknown> {
  newErrors: number;
  rising: string[];
  crashes: number;
  crashers: number;
  crashesBefore: number;
  bugReports: number;
}

async function problemsBetween(since: number, until: number): Promise<Problems | undefined> {
  const { rows } = await db().execute<Problems>(sql`
    SELECT
      (SELECT count(*)::int FROM error_groups WHERE first_seen > ${at(since)} AND first_seen <= ${at(until)}) AS "newErrors",
      ARRAY(
        SELECT fingerprint FROM error_groups
        WHERE first_seen <= ${at(since)} AND last_seen > ${at(since)} AND last_seen::date = ${at(until)}::date
          AND day_count >= ${RISE_MIN}
          AND day_count::bigint * (last_seen::date - first_seen::date) >= ${RISE_FACTOR} * (count - day_count)::bigint
      ) AS rising,
      crash.*,
      (SELECT count(*)::int FROM bug_reports WHERE created_at > ${at(since)} AND created_at <= ${at(until)}) AS "bugReports"
    FROM (
      SELECT
        count(*) FILTER (WHERE occurred_at > ${at(until - HOUR_MS)})::int AS crashes,
        count(DISTINCT user_id) FILTER (WHERE occurred_at > ${at(until - HOUR_MS)})::int AS crashers,
        count(*) FILTER (WHERE occurred_at <= ${at(until - HOUR_MS)})::int AS "crashesBefore"
      FROM client_errors
      WHERE occurred_at > ${at(until - HOUR_MS - CRASH_BASELINE_DAYS * DAY_MS)} AND occurred_at <= ${at(until)}
    ) AS crash
  `);
  return rows[0];
}

/** At most one an hour, sent or not, whichever instance asks. */
async function claimHour(since: number): Promise<boolean> {
  const { rowCount } = await db().execute(sql`
    INSERT INTO problem_mail AS m (tried_at, covered_to) VALUES (${at(now())}, ${at(since)})
    ON CONFLICT (id) DO UPDATE SET tried_at = excluded.tried_at WHERE m.tried_at <= ${at(now() - HOUR_MS)}
  `);
  return rowCount === 1;
}

/**
 * Mails what is new since the last email that went out, if anything is. Counts only: a mailbox keeps
 * what an account's deletion erases here, and an error's text can quote a player. English only, like /admin.
 */
export async function mailProblems(): Promise<void> {
  const { rows } = await db().execute<{ triedAt: string; coveredTo: string; told: string[] }>(
    sql`SELECT tried_at AS "triedAt", covered_to AS "coveredTo", told FROM problem_mail`
  );
  const last = rows[0];
  if (last && Number(parseUtcTimestamp(last.triedAt)) > now() - HOUR_MS) return;

  const until = now() - SETTLE_MS;
  const since = last ? Number(parseUtcTimestamp(last.coveredTo)) : until - DAY_MS;
  const found = await problemsBetween(since, until);
  if (!found) return;

  const today = new Date(until).toISOString().slice(0, 10);
  const toldToday = (last?.told ?? []).filter((key) => key.startsWith(today));
  const untold = (what: string) => !toldToday.includes(`${today} ${what}`);
  const rising = found.rising.filter(untold);
  const crashSpike =
    found.crashes >= RISE_MIN &&
    found.crashes * CRASH_BASELINE_DAYS * 24 >= RISE_FACTOR * found.crashesBefore &&
    untold("crashes");

  const lines = [
    found.newErrors > 0 && `New server errors: ${found.newErrors}`,
    rising.length > 0 && `Server errors happening far more than usual: ${rising.length}`,
    crashSpike && `App crash reports are up: ${found.crashes} in an hour, from ${found.crashers} player(s)`,
    found.bugReports > 0 && `New bug reports: ${found.bugReports}`,
  ].filter((line) => line !== false);
  if (lines.length === 0 || !(await claimHour(since))) return;

  const text =
    `${lines.join("\n")}\n\nRead them at ${publicOrigin() ?? ""}/admin.\n\n` +
    `At most one email like this is sent an hour; the next one counts from here.`;
  if (!(await mailAdmins("Something in Murlan needs a look", text))) return;
  const told = [...toldToday, ...[...rising, ...(crashSpike ? ["crashes"] : [])].map((what) => `${today} ${what}`)];
  await db().execute(sql`UPDATE problem_mail SET covered_to = ${at(until)}, told = ${sql.param(told)}::text[]`);
}

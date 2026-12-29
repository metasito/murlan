// How many players reach each step, per UTC day. Counted here, on the server's clock: a step the
// client reports is one a player can forge or block.
import { sql } from "drizzle-orm";
import type { Database } from "../store/db.ts";
import type { UsageName } from "../../shared/usage.ts";
import { now } from "../http/clock.ts";
import { telemetryTally } from "./telemetryBatch.ts";

export const USAGE_RETENTION_DAYS = 90;

export interface UsageRow {
  day: string;
  name: UsageName;
  /** Times taken. */
  count: number;
  /** Different players who took it that day. */
  players: number;
}

const tally = telemetryTally<UsageRow>({
  table: "usage_daily",
  cap: 1_000,
  insert: `INSERT INTO usage_daily (day, name, count, players)
    SELECT * FROM unnest($1::date[], $2::text[], $3::int[], $4::int[])
    ON CONFLICT (day, name) DO UPDATE
    SET count = usage_daily.count + excluded.count, players = usage_daily.players + excluded.players`,
  columns: (rows) => [
    rows.map((r) => r.day),
    rows.map((r) => r.name),
    rows.map((r) => r.count),
    rows.map((r) => r.players),
  ],
  merge: (kept, later) => ({ ...kept, count: kept.count + later.count, players: kept.players + later.players }),
});

/**
 * Who took which step today, so a player counts once a day however often they take it. Memory
 * only, so that no account id is stored with a step.
 * shortcut: a restart, or another instance, counts a player again that day; move the set to
 * Valkey (PFADD per day and step) if deploys come to skew the funnel.
 */
const seenToday = new Set<string>();
let today = "";

export function trackStep(name: UsageName, userId: string): void {
  const day = new Date(now()).toISOString().slice(0, 10);
  if (day !== today) {
    today = day;
    seenToday.clear();
  }
  const key = `${name} ${userId}`;
  const players = seenToday.has(key) ? 0 : 1;
  seenToday.add(key);
  tally(`${day} ${name}`, { day, name, count: 1, players });
}

/** Every step's row for the last `days` UTC days, newest day first. */
export async function usageByDay(database: Database, days: number): Promise<UsageRow[]> {
  const since = new Date(now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const { rows } = await database.execute<UsageRow & Record<string, unknown>>(sql`
    SELECT day::text AS day, name, count, players
    FROM usage_daily
    WHERE day >= ${since}::date
    ORDER BY usage_daily.day DESC, name
  `);
  return rows;
}

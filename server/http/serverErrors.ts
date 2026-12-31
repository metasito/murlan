// Server log lines at `error` or above, one row per cause, for /admin. The log stream keeps every
// line; this answers "what is failing now, since when, and how often".
import { createHash } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import type { Database } from "../store/db.ts";
import { errorGroups } from "../../shared/schema.ts";
import { setErrorRecorder } from "../shared/logger.ts";
import { telemetryTally, telemetryText } from "../shared/telemetryBatch.ts";
import { normalizeForFingerprint } from "./clientErrors.ts";
import { now } from "./clock.ts";
import { parseUtcTimestamp } from "../store/pool.ts";

/** Counted from the last time the error happened. */
export const ERROR_GROUP_RETENTION_DAYS = 30;
/** The most groups the retention sweep leaves; those seen longest ago go first. */
export const ERROR_GROUPS_KEPT = 500;

const TEXT_MAX = 300;
const FRAMES_KEPT = 8;

export interface ServerErrorGroup {
  message: string;
  cause: string;
  location: string;
  count: number;
  dayCount: number;
  firstSeen: string;
  lastSeen: string;
  sample: string;
}

type Tallied = Omit<ServerErrorGroup, "dayCount"> & { fingerprint: string };

const tally = telemetryTally<Tallied>({
  table: "error_groups",
  cap: 100,
  insert: `INSERT INTO error_groups AS g
      (fingerprint, message, cause, location, count, day_count, first_seen, last_seen, sample)
    SELECT fingerprint, message, cause, location, count, count, first_seen, last_seen, sample
    FROM unnest(
      $1::text[], $2::text[], $3::text[], $4::text[], $5::int[], $6::timestamptz[], $7::timestamptz[], $8::text[]
    ) AS t(fingerprint, message, cause, location, count, first_seen, last_seen, sample)
    ON CONFLICT (fingerprint) DO UPDATE SET
      message = excluded.message, cause = excluded.cause, location = excluded.location, sample = excluded.sample,
      count = g.count + excluded.count,
      day_count = excluded.day_count
        + CASE WHEN g.last_seen::date = excluded.last_seen::date THEN g.day_count ELSE 0 END,
      last_seen = greatest(g.last_seen, excluded.last_seen)`,
  columns: (rows) => [
    rows.map((r) => r.fingerprint),
    rows.map((r) => r.message),
    rows.map((r) => r.cause),
    rows.map((r) => r.location),
    rows.map((r) => r.count),
    rows.map((r) => r.firstSeen),
    rows.map((r) => r.lastSeen),
    rows.map((r) => r.sample),
  ],
  merge: (kept, later) => ({ ...later, count: kept.count + later.count, firstSeen: kept.firstSeen }),
});

/** What could name a player or quote what one sent. The rows outlive an account, so none of it is stored. */
const PERSONAL: [RegExp, string][] = [
  [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>"],
  [/[^\s"'<>()@]+@[^\s"'<>()@]+\.[a-z]{2,}/gi, "<email>"],
  [/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "<ip>"],
  [/(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{0,4}/gi, "<ip>"],
  // V8's JSON errors and Postgres' data errors quote the text they were given.
  [/(?:\.\.\.)?"[\s\S]*?"(?:\.\.\.)? is not valid JSON/g, "<text> is not valid JSON"],
  [/(: |value )"[\s\S]*?"(?=\n|$| is )/g, "$1<text>"],
];

function redacted(text: string): string {
  return PERSONAL.reduce((out, [pattern, word]) => out.replace(pattern, word), telemetryText(text));
}

const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/** Fields that say who or which request, or that the row states elsewhere. */
const NOT_SAMPLED = new Set(["level", "time", "pid", "hostname", "msg", "err", "reqId", "userId", "roomId", "username"]);

function groupOf({ msg, err, req, ...fields }: Record<string, unknown>): Omit<Tallied, "count" | "firstSeen" | "lastSeen"> {
  const { type, code, message, stack } = (err && typeof err === "object" ? err : { message: err }) as Record<string, unknown>;
  const lines = redacted(text(stack)).replaceAll("file://", "").replaceAll(`${process.cwd()}/`, "").split("\n");
  const frames = lines.filter((line) => /^\s*at /.test(line)).map((line) => line.trim());
  const location = (frames.find((f) => !/node_modules|node:/.test(f)) ?? frames[0] ?? "").replace(/^at /, "");
  // The innermost error: a failed query's own message is its SQL, whose length follows its rows.
  const root = lines.findLast((line) => line.startsWith("caused by: "))?.slice("caused by: ".length);
  const cause = root ?? [text(type), text(code), redacted(text(message)).split("\n")[0]].filter(Boolean).join(" ");
  // A request's line has its route pattern alone (`HTTP_SERIALIZERS`), and only that tells two failing routes apart.
  const { method, url } = (req ?? {}) as Record<string, unknown>;
  // Nested values can hold ids and what a player sent, so only plain ones are kept.
  const plain = Object.entries(fields)
    .filter(([key, value]) => !NOT_SAMPLED.has(key) && ["string", "number", "boolean"].includes(typeof value))
    .map(([key, value]) => `${key}: ${redacted(String(value))}`);
  const group = {
    message: redacted([text(msg), url ? `${text(method)} ${text(url)}` : ""].filter(Boolean).join(": ")).slice(0, TEXT_MAX),
    cause: cause.slice(0, TEXT_MAX),
    location: location.slice(0, TEXT_MAX),
  };
  return {
    ...group,
    fingerprint: createHash("sha256").update(normalizeForFingerprint(Object.values(group).join("\n"))).digest("hex"),
    sample: [cause.slice(0, 2_000), ...plain, ...frames.slice(0, FRAMES_KEPT)].filter(Boolean).join("\n"),
  };
}

export function installServerErrorRecorder(): void {
  setErrorRecorder((line) => {
    const at = new Date(now()).toISOString();
    const group = groupOf(line);
    tally(group.fingerprint, { ...group, count: 1, firstSeen: at, lastSeen: at });
  });
}

/** What is still happening first (seen within the hour), then the latest day, the most frequent first in each. An hour past midnight is still one hour. */
export async function recentServerErrors(database: Database, limit: number): Promise<ServerErrorGroup[]> {
  const { rows } = await database.execute<ServerErrorGroup & Record<string, unknown>>(sql`
    SELECT message, cause, location, count, day_count AS "dayCount",
           first_seen AS "firstSeen", last_seen AS "lastSeen", sample
    FROM error_groups, LATERAL (SELECT last_seen >= ${new Date(now() - 3_600_000).toISOString()}::timestamp AS going) AS recent
    ORDER BY going DESC, CASE WHEN NOT going THEN last_seen::date END DESC, day_count DESC, last_seen DESC
    LIMIT ${limit}
  `);
  return rows.map((r) => ({
    ...r,
    firstSeen: new Date(parseUtcTimestamp(r.firstSeen)).toISOString(),
    lastSeen: new Date(parseUtcTimestamp(r.lastSeen)).toISOString(),
  }));
}

export function expiredErrorGroups(): SQL {
  return sql`last_seen < ${new Date(now() - ERROR_GROUP_RETENTION_DAYS * 86_400_000).toISOString()}::timestamp
    OR fingerprint IN (SELECT fingerprint FROM ${errorGroups} ORDER BY last_seen DESC OFFSET ${ERROR_GROUPS_KEPT})`;
}

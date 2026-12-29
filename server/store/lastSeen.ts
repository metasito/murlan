// server/store/lastSeen.ts — `users.last_seen`, written a batch at a time: a drained or crashed
// instance ends every one of its accounts' connections at once.
import { pool } from "./db.ts";

/** Below the wait before friends are told (`emitFriendStatusOffline`), so nobody is shown the wait. */
const GATHER_MS = 100;
const BATCH_ROWS = 500;

interface Departure {
  at: Date;
  /** When given, a last_seen no older than this stays. */
  since: Date | null;
}

interface Batch {
  departures: Map<string, Departure>;
  /** What last_seen holds for each account that still exists. */
  written: Promise<Map<string, Date>>;
}

/** `locked` is `lockUsers`' order: any other could deadlock with a results commit. */
const WRITE = `
  WITH gone AS (SELECT * FROM unnest($1::uuid[], $2::timestamp[], $3::timestamp[]) AS g(id, at, since)),
  locked AS (SELECT id FROM users WHERE id IN (SELECT id FROM gone) ORDER BY id FOR NO KEY UPDATE)
  UPDATE users
  SET last_seen = CASE WHEN users.last_seen >= gone.since THEN users.last_seen ELSE gone.at END
  FROM gone JOIN locked ON locked.id = gone.id
  WHERE users.id = gone.id
  RETURNING users.id, users.last_seen`;

async function write(departures: ReadonlyMap<string, Departure>): Promise<Map<string, Date>> {
  const gone = [...departures.values()];
  const { rows } = await pool().query<{ id: string; last_seen: Date }>(WRITE, [
    [...departures.keys()],
    gone.map((d) => d.at.toISOString()),
    gone.map((d) => d.since?.toISOString() ?? null),
  ]);
  return new Map(rows.map((row) => [row.id, row.last_seen]));
}

let gathering: Batch | null = null;

function openBatch(): Batch {
  const departures = new Map<string, Departure>();
  const batch: Batch = {
    departures,
    written: new Promise<void>((resolve) => setTimeout(resolve, GATHER_MS)).then(() => {
      if (gathering === batch) gathering = null;
      return write(departures);
    }),
  };
  return batch;
}

/** Settles once the write has landed, with what last_seen now holds, or null for an account that is gone. */
export async function recordLastSeen(userId: string, at: Date, since: Date | null = null): Promise<Date | null> {
  if (!gathering || gathering.departures.size >= BATCH_ROWS || gathering.departures.has(userId)) gathering = openBatch();
  gathering.departures.set(userId, { at, since });
  return (await gathering.written).get(userId) ?? null;
}

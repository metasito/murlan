// What a server error's row holds: one group per cause, and nothing that names a player.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { DrizzleQueryError } from "drizzle-orm";
import { openDatabase, pool } from "../../server/store/db.ts";
import { installServerErrorRecorder } from "../../server/http/serverErrors.ts";
import { createLogger } from "../../server/shared/logger.ts";
import { flushTelemetry } from "../../server/shared/telemetryBatch.ts";

openDatabase();
installServerErrorRecorder();
const log = createLogger(new Writable({ write: (_chunk, _enc, done) => done() }));

const COLUMNS = ["fingerprint", "message", "cause", "location", "count", "firstSeen", "lastSeen", "sample"] as const;

/** What `raise` leaves to be written, one object per group. */
async function groupsFrom(t: TestContext, raise: () => void) {
  const rows: Record<(typeof COLUMNS)[number], unknown>[] = [];
  t.mock.method(pool(), "query", async (sql: string, values: unknown[][]) => {
    if (!sql.includes("INSERT INTO error_groups ")) return { rows: [], rowCount: 0 };
    values[0]!.forEach((_v, i) => rows.push(Object.fromEntries(COLUMNS.map((c, n) => [c, values[n]![i]])) as never));
    return { rows: [], rowCount: values[0]!.length };
  });
  raise();
  await flushTelemetry();
  return rows;
}

test("only error and above is recorded", async (t) => {
  const rows = await groupsFrom(t, () => {
    log.warn("a warning");
    log.error("an error");
    log.fatal("a crash");
  });
  assert.deepEqual(rows.map((r) => r.message).sort(), ["a crash", "an error"]);
});

test("ids, numbers and row counts do not split a cause; a different cause or place does", async (t) => {
  const failed = (rows: number, reason: string) =>
    new DrizzleQueryError(`insert into "t" values ${Array(rows).fill("($1)").join(", ")}`, ["secret"], new Error(reason));
  const rows = await groupsFrom(t, () => {
    for (const n of [1, 2, 3]) log.error({ err: failed(n, `timeout after ${n} ms`), roomId: `r${n}` }, "write failed");
    log.error({ err: failed(1, "deadlock detected") }, "write failed");
    (function elsewhere() {
      const err = new DrizzleQueryError("select 1", [], new Error("deadlock detected"));
      log.error({ err }, "write failed");
    })();
  });
  assert.deepEqual(rows.map((r) => r.count).sort(), [1, 1, 3], JSON.stringify(rows, null, 1));
  assert.ok(rows.some((r) => /deadlock detected/.test(String(r.cause))), "the row does not say the root cause");
  for (const r of rows) assert.match(String(r.location), /serverErrors\.test\.ts/, "the place is not in our own code");
});

test("a failed request names its route, so two failing routes are two groups", async (t) => {
  const rows = await groupsFrom(t, () => {
    for (const url of ["/api/friends", "/api/replays/:id"]) log.error({ req: { method: "GET", url }, res: { statusCode: 500 } }, "request errored");
  });
  assert.deepEqual(rows.map((r) => r.message).sort(), ["request errored: GET /api/friends", "request errored: GET /api/replays/:id"]);
});

test("nothing that names a player or quotes one is stored, and what diagnoses it is", async (t) => {
  const id = "0b1f6e0c-1111-4222-8333-444455556666";
  const [row] = await groupsFrom(t, () =>
    log.error(
      {
        err: new Error(`bad row ${id} for ana@example.test from 203.0.113.7 and 2001:db8:0:1::7: invalid input: "Hunter2"`),
        userId: id, username: "ana_the_great", roomId: id, entry: { players: ["ana_the_great"] }, holder: id,
        event: "room:join", status: 500,
      },
      `lost ${id}`
    )
  );
  assert.doesNotMatch(JSON.stringify(row), /0b1f6e0c|ana|203\.0|2001:db8|Hunter2/);
  assert.match(String(row!.sample), /event: room:join\nstatus: 500/);
});

test("JSON that a message quotes is not stored", async (t) => {
  const [row] = await groupsFrom(t, () => {
    try {
      JSON.parse("Hunter2 is my password");
    } catch (err) {
      log.error({ err }, "unreadable");
    }
  });
  assert.doesNotMatch(JSON.stringify(row), /Hunter2|password/);
});

test("a parameter with a line break in it is stored nowhere, even where a line reads like a frame", async (t) => {
  const typed = "The game froze\nat Ana Hoxha's table, ring 0691234567\n    at home (flat:3:4)";
  const [row] = await groupsFrom(t, () => log.error({ err: new DrizzleQueryError("insert into t values ($1)", [typed], new Error("disk full")) }, "report failed"));
  assert.doesNotMatch(JSON.stringify(row), /Hoxha|froze|069123|flat/);
  assert.match(String(row!.location), /serverErrors\.test\.ts/);
});

test("a value Postgres quotes back is cut, across lines and in its range errors", async (t) => {
  const rows = await groupsFrom(t, () => {
    log.error({ err: new Error('invalid input syntax for type integer: "Ana\nat Hoxha"') }, "a");
    log.error({ err: new Error('value "0691234567" is out of range for type integer') }, "b");
  });
  assert.doesNotMatch(JSON.stringify(rows), /Ana|Hoxha|069123/);
});

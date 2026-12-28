// `events` has no index on `occurred_at` alone: Postgres searches events_name_occurred_idx once per
// name instead (a skip scan). A plan that stops doing that reads the whole table.
import { test, before, after, describe, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register } from "../helpers/client.ts";
import { indexNodes, recordStatements } from "../helpers/statements.ts";
import { db, pool } from "../../server/store/db.ts";
import { EVENT_RETENTION_DAYS, funnel } from "../../server/shared/events.ts";
import { sweepRetention } from "../../server/game/retention.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { EVENT_NAMES } from "../../shared/events.ts";

const ROWS = 20_000;

describe("the plans that stand in for a dropped index", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
    const { user } = await register(server, "skipscan");
    // One day past the retention window, which is about what a sweep finds.
    await server.query(
      `INSERT INTO events (user_id, context, occurred_at, name)
       SELECT $4, '{"reason": "transport close"}', now() - ($1 - i) * make_interval(days => $2) / $1, ($3::text[])[1 + i % cardinality($3::text[])]
       FROM generate_series(1, $1::int) i`,
      [ROWS, EVENT_RETENTION_DAYS + 1, [...EVENT_NAMES], user.id]
    );
    await server.query(
      `INSERT INTO rooms (code, host_user_id, status, game_mode, visibility)
       SELECT lpad(to_hex(i), 6, '0'), $2, (CASE WHEN i % 100 = 0 THEN 'waiting' ELSE 'finished' END)::room_status,
         (CASE WHEN i % 5 = 0 THEN 'teams' ELSE 'free_for_all' END)::game_mode_type,
         (CASE WHEN i % 2 = 0 THEN 'public' ELSE 'private' END)::room_visibility
       FROM generate_series(1, $1::int) i`,
      [ROWS, user.id]
    );
    await server.query("ANALYZE events, rooms");
  });
  after(async () => { if (server) await server.stop(); });

  /** The index scans of the first statement `run` sends that matches `which`, explained and rolled back. */
  async function scansOf(t: TestContext, which: RegExp, run: () => Promise<unknown>) {
    const seen = recordStatements(t);
    await run();
    t.mock.restoreAll();
    const statement = seen.find((s) => which.test(s.text));
    assert.ok(statement, `nothing sent matches ${which}`);
    const client = await pool().connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${statement.text}`, statement.values);
      return indexNodes(rows).map((node) => ({ index: node["Index Name"], searches: Number(node["Index Searches"]) }));
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  }

  function assertSkips(scans: Awaited<ReturnType<typeof scansOf>>) {
    assert.deepEqual(scans.map((s) => s.index), ["events_name_occurred_idx"]);
    assert.ok(scans[0]!.searches >= EVENT_NAMES.length, `${scans[0]!.searches} searches: the index was read end to end`);
  }

  // A week, not the page's 30 days: those are a third of what retention keeps, where reading the
  // whole table costs the same and either plan is right.
  test("the funnel searches events_name_occurred_idx once per name", async (t) => {
    assertSkips(await scansOf(t, /from "events"/, () => funnel(db(), 7)));
  });

  test("the retention sweep searches events_name_occurred_idx once per name", async (t) => {
    assertSkips(await scansOf(t, /^DELETE FROM "events"/, sweepRetention));
  });

  test("the open-rooms lookup is planned on rooms_open_idx", async (t) => {
    const scans = await scansOf(t, /from "rooms"/, async () => {
      await roomStore.findQuickMatchCandidates({ userId: randomUUID(), gameMode: "teams", maxPlayers: 4 }).next();
    });
    assert.ok(scans.some((s) => s.index === "rooms_open_idx"), JSON.stringify(scans));
  });
});

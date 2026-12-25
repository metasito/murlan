// A cutoff and the column it is compared with read one clock. A column the
// server writes is written from server/http/clock.ts and judged against it; a column
// Postgres stamps (defaultNow) is judged against Postgres' now().
import { test, describe, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { getTableName } from "drizzle-orm";
import { adminDb, openDatabase, pool } from "../../server/store/db.ts";
import { emptyDatabase, near } from "../helpers/emptyDatabase.ts";
import { installClock } from "../../server/http/clock.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { adminSnapshot } from "../../server/http/admin.ts";
import { ABANDONED_GAME_MAX_AGE_MS, STALE_ROOM_MAX_AGE_MS, sweepRetention } from "../../server/game/retention.ts";
import { TICKET_TTL_MS } from "../../server/socket/ticket.ts";
import { activeGameStore } from "../../server/store/activeGameStore.ts";
import { roundReplays, rooms } from "../../shared/schema.ts";
import { seasonKey } from "../../lib/game/rating.ts";
import { REPLAY_RETENTION_DAYS } from "../../lib/game/replay.ts";
import { skewedClock } from "../helpers/fakeClock.ts";

openDatabase();

const DAY_MS = 24 * 60 * 60_000;

function ahead(t: TestContext) {
  const clock = skewedClock();
  clock.skip(40 * DAY_MS);
  t.after(installClock(clock));
  return clock;
}

/** What one retention sweep asks the database for, on a clock far ahead of Postgres'. */
async function swept(t: TestContext) {
  const clock = ahead(t);
  const statements = emptyDatabase(t);
  await sweepRetention();
  return { clock, statements };
}

/** Resolves every builder chain to no rows. */
function emptyChain(): unknown {
  const chain: unknown = new Proxy(() => {}, {
    get: (_t, key) => (key === "then" ? (ok: (rows: unknown[]) => void) => ok([]) : chain),
    apply: () => chain,
  });
  return chain;
}

describe("a cutoff reads the clock its column was written on", () => {
  test("a room is stamped from the installed clock, the clock its stale-room sweep reads", async (t) => {
    const clock = ahead(t);
    const inserts: { text: string; values: unknown[] }[] = [];
    const client = {
      query: async (q: string | { text: string }, values: unknown[] = []) => {
        if (typeof q !== "string" && q.text.startsWith(`insert into "${getTableName(rooms)}"`)) {
          inserts.push({ text: q.text, values });
        }
        return { rows: [], rowCount: 0, fields: [] };
      },
      release: () => {},
    };
    t.mock.method(pool(), "connect", async () => client);
    await assert.rejects(roomStore.createRoom("host", { gameMode: "teams", maxPlayers: 4 }), /insert returned no row/);
    const [insert] = inserts;
    assert.ok(insert, "createRoom wrote no room");
    assert.ok(
      insert.values.some((v) => near(v, clock.now())),
      `created_at is left to Postgres' defaultNow(): ${JSON.stringify(insert.values)}`
    );
  });

  test("the replay sweep judges server-written finished_at on the installed clock", async (t) => {
    const { clock, statements } = await swept(t);
    const prune = statements.find((q) => q.sql.startsWith(`DELETE FROM "${getTableName(roundReplays)}"`));
    assert.ok(prune, "the sweep no longer prunes round_replays");
    assert.doesNotMatch(prune.sql, /now\(\)/i);
    assert.ok(prune.params.some((p) => near(p, clock.now() - REPLAY_RETENTION_DAYS * DAY_MS)));
  });

  // node-postgres serializes a Date in the process's local zone with an offset, and a
  // `timestamp` column drops the offset: east of UTC every cutoff lands hours early.
  test("every cutoff the sweep binds is the column's UTC string, never a Date", async (t) => {
    const { clock, statements } = await swept(t);
    assert.ok(statements.length > 0);
    for (const q of statements) {
      assert.ok(!q.params.some((p) => p instanceof Date), `a Date reaches the driver:\n${q.sql}`);
    }
    const staleRooms = statements.find((q) => /^SELECT\b.*\bFROM "rooms"/s.test(q.sql));
    assert.ok(staleRooms, "the sweep no longer selects stale rooms");
    const cutoffs = staleRooms.params.filter((p) => near(p, clock.now() - STALE_ROOM_MAX_AGE_MS));
    assert.equal(cutoffs.length, 2, "created_at and active_games.updated_at are both judged at the cutoff");
    for (const p of cutoffs) assert.match(String(p), /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  });

  test("a nonce outlives its expiry by a ticket's lifetime, so a skewed clock opens no replay", async (t) => {
    const { clock, statements } = await swept(t);
    const prune = statements.find((q) => q.sql.startsWith('DELETE FROM "socket_ticket_nonces"'));
    assert.ok(prune, "the sweep no longer prunes socket_ticket_nonces");
    assert.ok(prune.params.some((p) => near(p, clock.now() - TICKET_TTL_MS)));
  });

  test("the admin page judges server-written columns on the installed clock, Postgres-stamped ones on Postgres'", async (t) => {
    const clock = ahead(t);
    const statements = emptyDatabase(t, adminDb());
    t.mock.method(adminDb(), "select", () => emptyChain());
    const staleCutoffs: Date[] = [];
    t.mock.method(activeGameStore, "countUntouchedSince", async (database: unknown, cutoff: Date) => {
      assert.equal(database, adminDb());
      staleCutoffs.push(cutoff);
      return 0;
    });
    await adminSnapshot(10);
    assert.equal(staleCutoffs.length, 1);
    assert.ok(near(staleCutoffs[0], clock.now() - ABANDONED_GAME_MAX_AGE_MS), "active_games.updated_at is server-written");

    const SERVER_WRITTEN = /\b(finished_at|last_seen|season|updated_at)\b/;
    const judged = statements.filter((q) => SERVER_WRITTEN.test(q.sql) && /WHERE/i.test(q.sql));
    assert.ok(judged.length >= 5, `expected the server-written windows, saw ${judged.length}`);
    for (const { sql, params } of judged) {
      assert.doesNotMatch(sql, /now\(\)/i, `judged on Postgres' clock:\n${sql}`);
      const expected = (p: unknown) => (/\bseason\b/.test(sql) ? p === seasonKey(new Date(clock.now())) : near(p, clock.now()));
      assert.ok(params.some(expected), `no server-clock time in:\n${sql}`);
    }
    const signups = statements.find((q) => /FROM users\s+WHERE created_at/i.test(q.sql));
    assert.match(signups?.sql ?? "", /now\(\)/i, "users.created_at is stamped by Postgres, so Postgres' now() judges it");
  });
});

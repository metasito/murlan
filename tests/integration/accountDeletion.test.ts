// tests/integration/accountDeletion.test.ts — deleting an account costs the same at any table size:
// every lookup it makes, its own and its foreign keys' cascades, is served by an index, its
// replay erasure is a fixed number of statements, and the log purge runs after it commits.
import { test, before, after, describe, type TestContext } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { eventually, register } from "../helpers/client.ts";
import { recordRound } from "../helpers/recordRound.ts";
import { deleteUser } from "../../server/http/deleteAccount.ts";
import { db, pool } from "../../server/store/db.ts";
import type { ReplaySeat } from "../../lib/game/replay.ts";

type Statement = { client: pg.Client; text: string; values: unknown[] };

function recordStatements(t: TestContext): Statement[] {
  const seen: Statement[] = [];
  const original = pg.Client.prototype.query as (...args: unknown[]) => unknown;
  t.mock.method(pg.Client.prototype, "query", function (this: pg.Client, ...args: unknown[]) {
    const [q, v] = args as [string | { text?: string; values?: unknown[] }, unknown];
    const text = typeof q === "string" ? q : (q?.text ?? "");
    seen.push({ client: this, text, values: Array.isArray(v) ? v : typeof q === "string" ? [] : (q?.values ?? []) });
    return original.apply(this, args);
  });
  return seen;
}

/** What the delete's transaction sent, between its BEGIN and its COMMIT. */
function insideTransaction(seen: Statement[]): Statement[] {
  const begin = seen.findIndex((s) => s.text === "BEGIN");
  assert.ok(begin >= 0, "no transaction was recorded");
  const client = seen[begin]!.client;
  const commit = seen.findIndex((s, i) => i > begin && s.client === client && s.text === "COMMIT");
  assert.ok(commit > begin, "the transaction never committed");
  return seen.slice(begin + 1, commit).filter((s) => s.client === client);
}

function indexesUsed(plan: unknown): string[] {
  if (Array.isArray(plan)) return plan.flatMap(indexesUsed);
  if (!plan || typeof plan !== "object") return [];
  const node = plan as Record<string, unknown>;
  return [
    ...(typeof node["Index Name"] === "string" ? [node["Index Name"]] : []),
    ...Object.values(node).flatMap(indexesUsed),
  ];
}

const seat = (seatIndex: number, userId: string | null, name: string, vacatedBy: string | null = null): ReplaySeat => ({
  seatIndex,
  userId,
  vacatedBy,
  name,
});

describe("account deletion at any size", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => { server = await startTestServer(); });
  after(async () => { if (server) await server.stop(); });

  async function replay(roomId: string, seats: ReplaySeat[]) {
    await recordRound([], "free_for_all", new Date(), { roomId, seats, moves: [{ seat: 0, combo: null, handCounts: [1] }] });
  }

  async function history(userId: string, opponents: string[]) {
    await server.query(
      `INSERT INTO round_history (user_id, game_mode, placement, player_count, points, opponents) VALUES ($1, 'free_for_all', 1, $2, 3, $3::jsonb)`,
      [userId, opponents.length + 1, JSON.stringify(opponents)]
    );
  }

  test("every index the deletion and the admin page read exists", async () => {
    const rows = await server.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1`,
      [server.schema]
    );
    const def = new Map(rows.map((r) => [r.indexname, r.indexdef]));
    const expected: [string, RegExp][] = [
      ["events_user_id_idx", /ON \S*events USING btree \(user_id\)$/],
      ["client_errors_user_id_idx", /ON \S*client_errors USING btree \(user_id\)$/],
      ["bug_reports_user_id_idx", /ON \S*bug_reports USING btree \(user_id\)$/],
      ["game_invites_inviter_id_idx", /ON \S*game_invites USING btree \(inviter_id\)$/],
      ["round_replays_seats_idx", /ON \S*round_replays USING gin \(seats\)$/],
      ["session_user_id_idx", /ON \S*session USING btree \(\(\(sess ->> 'userId'::text\)\)\)$/],
      ["round_history_finished_idx", /ON \S*round_history USING brin \(finished_at\)$/],
      ["round_history_opponents_idx", /ON \S*round_history USING gin \(opponents\)$/],
    ];
    assert.deepEqual(expected.filter(([name]) => !def.has(name)).map(([name]) => name), []);
    for (const [name, shape] of expected) assert.match(def.get(name)!, shape, name);
  });

  test("every lookup the deletion makes is planned on an index", async (t) => {
    const { user: leaver } = await register(server, "plan_leaver");
    const { user: stayer } = await register(server, "plan_stayer");
    await replay("plan-room", [seat(0, stayer.id, stayer.username), seat(1, null, leaver.username, leaver.id)]);
    await history(stayer.id, [leaver.id]);

    const seen = recordStatements(t);
    await deleteUser(leaver.id);
    t.mock.restoreAll();

    const own = insideTransaction(seen).filter((s) => /\b(round_replays|round_history|session)\b/.test(s.text));
    const cascades: Statement[] = [
      ["events", "user_id"],
      ["client_errors", "user_id"],
      ["bug_reports", "user_id"],
      ["game_invites", "inviter_id"],
    ].map(([table, column]) => ({
      client: seen[0]!.client,
      // The statement Postgres' own ON DELETE CASCADE trigger runs (ri_triggers.c).
      text: `DELETE FROM ONLY "${table}" WHERE $1 OPERATOR(pg_catalog.=) "${column}"`,
      values: [leaver.id],
    }));
    assert.ok(
      own.some((s) => /round_replays/.test(s.text)) && own.some((s) => /round_history/.test(s.text)) && own.some((s) => /\bsession\b/.test(s.text)),
      own.map((s) => s.text).join("\n")
    );

    const client = await pool().connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL enable_seqscan = off");
      const expected = (text: string) =>
        /round_replays/.test(text) ? ["round_replays_player_ids_idx", "round_replays_seats_idx"]
        : /round_history/.test(text) ? ["round_history_opponents_idx"]
        : /\bsession\b/.test(text) ? ["session_user_id_idx"]
        : [`${/"(\w+)"/.exec(text)![1]}_${/"(\w+)"$/.exec(text)![1]}_idx`];
      for (const s of [...own, ...cascades]) {
        const { rows } = await client.query(`EXPLAIN (FORMAT JSON) ${s.text}`, s.values);
        const used = indexesUsed(rows[0]);
        for (const name of expected(s.text)) assert.ok(used.includes(name), `${s.text}\nuses ${used.join(", ") || "no index"}, not ${name}`);
      }
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  test("a player's replays are erased in two statements however many there are", async (t) => {
    const { user: leaver } = await register(server, "many_leaver");
    const { user: stayer } = await register(server, "many_stayer");
    for (let i = 0; i < 10; i++) {
      await replay(`alone-${i}`, [seat(0, leaver.id, leaver.username), seat(1, null, "Bot")]);
      await replay(`shared-${i}`, [seat(0, stayer.id, stayer.username), seat(1, leaver.id, leaver.username), seat(2, null, "Bot")]);
      await replay(`vacated-${i}`, [seat(0, stayer.id, stayer.username), seat(1, null, leaver.username, leaver.id)]);
    }
    await replay("untouched", [seat(0, stayer.id, stayer.username)]);

    const seen = recordStatements(t);
    await deleteUser(leaver.id);
    t.mock.restoreAll();

    const replayStatements = insideTransaction(seen).filter((s) => /round_replays/.test(s.text)).map((s) => s.text.trim().split(/\s/)[0]!.toUpperCase());
    assert.deepEqual(replayStatements.sort(), ["DELETE", "UPDATE"]);

    const rows = await server.query<{ room_id: string; player_ids: string[]; seats: ReplaySeat[] }>(
      `SELECT room_id, player_ids, seats FROM round_replays WHERE room_id ~ '^(alone|shared|vacated)-|^untouched$' ORDER BY room_id`
    );
    const byRoom = new Map(rows.map((r) => [r.room_id, r]));
    assert.equal(rows.filter((r) => r.room_id.startsWith("alone-")).length, 0, "a replay naming only the leaver survived");
    assert.equal(rows.length, 21);
    for (let i = 0; i < 10; i++) {
      assert.deepEqual(byRoom.get(`shared-${i}`), {
        room_id: `shared-${i}`,
        player_ids: [stayer.id],
        seats: [seat(0, stayer.id, stayer.username), seat(1, null, ""), seat(2, null, "Bot")],
      });
      assert.deepEqual(byRoom.get(`vacated-${i}`), {
        room_id: `vacated-${i}`,
        player_ids: [stayer.id],
        seats: [seat(0, stayer.id, stayer.username), seat(1, null, "")],
      });
    }
    assert.deepEqual(byRoom.get("untouched")!.seats, [seat(0, stayer.id, stayer.username)]);
  });

  test("a deleted player's id leaves every other player's match history, and the seat keeps its place", async () => {
    const { user: leaver } = await register(server, "hist_leaver");
    const { user: stayer } = await register(server, "hist_stayer");
    const { user: third } = await register(server, "hist_third");
    await history(stayer.id, [leaver.id, "bot:2", third.id]);
    await history(third.id, [stayer.id, leaver.id, "bot:2"]);
    await history(stayer.id, [third.id]);
    const naming = async () =>
      (await server.query(`SELECT 1 FROM round_history WHERE opponents::text LIKE $1`, [`%${leaver.id}%`])).length;
    assert.equal(await naming(), 2);

    await deleteUser(leaver.id);

    assert.equal(await naming(), 0, "a history row still names the deleted account");
    const rows = await server.query<{ user_id: string; opponents: string[] }>(
      `SELECT user_id, opponents FROM round_history WHERE user_id IN ($1, $2) ORDER BY user_id, jsonb_array_length(opponents)`,
      [stayer.id, third.id]
    );
    const of = (id: string) => rows.filter((r) => r.user_id === id).map((r) => r.opponents);
    assert.deepEqual(of(stayer.id), [[third.id], ["", "bot:2", third.id]]);
    assert.deepEqual(of(third.id), [[stayer.id, "", "bot:2"]]);
  });

  test("the server_errors purge runs after the deletion commits, in batches", async (t) => {
    const { user } = await register(server, "purge_target");
    await server.query(
      `INSERT INTO server_errors (level, message, context) SELECT 50, 'm', jsonb_build_object('roomHost', $1::text) FROM generate_series(1, 3)`,
      [user.id]
    );
    await server.query(`INSERT INTO server_errors (level, message, context) VALUES (50, 'kept', '{"roomHost": "someone-else"}')`);
    const named = async () =>
      (await server.query<{ n: number }>(`SELECT count(*)::int AS n FROM server_errors WHERE context::text LIKE $1`, [`%${user.id}%`]))[0]!.n;
    assert.equal(await named(), 3);

    const seen = recordStatements(t);
    await deleteUser(user.id);
    assert.deepEqual(insideTransaction(seen).filter((s) => /server_errors/.test(s.text)).map((s) => s.text), []);

    await eventually(async () => (await named()) === 0, "the purge");
    const purge = seen.filter((s) => /^DELETE FROM "server_errors" WHERE ctid IN \(SELECT ctid FROM "server_errors" WHERE .* LIMIT \$\d+\)$/s.test(s.text));
    assert.equal(purge.length, 1, seen.map((s) => s.text).join("\n"));
    assert.ok(seen.indexOf(purge[0]!) > seen.findIndex((s) => s.text === "COMMIT"));
    assert.equal((await server.query(`SELECT 1 FROM server_errors WHERE message = 'kept'`)).length, 1);
  });

  test("a purge that fails leaves the 200 and the committed deletion", async (t) => {
    const { user, cookie } = await register(server, "purge_fails");
    await server.query(`INSERT INTO server_errors (level, message, context) VALUES (50, 'm', jsonb_build_object('roomHost', $1::text))`, [user.id]);
    const dialect = new PgDialect();
    const execute = db().execute.bind(db());
    let refused!: () => void;
    const attempted = new Promise<void>((resolve) => (refused = resolve));
    t.mock.method(db(), "execute", (q: SQL) => {
      if (/server_errors/.test(dialect.sqlToQuery(q).sql)) {
        refused();
        return Promise.reject(new Error("purge refused by the test"));
      }
      return execute(q);
    });

    const res = await fetch(`${server.url}/api/users/me`, { method: "DELETE", headers: { cookie } });
    assert.equal(res.status, 200, await res.text());
    assert.deepEqual(await server.query(`SELECT 1 FROM users WHERE id = $1`, [user.id]), []);
    await attempted;
    await eventually(
      async () => (await server.query(`SELECT 1 FROM server_errors WHERE context::text LIKE '%purge refused by the test%'`)).length > 0,
      "the failure to be logged"
    );
  });
});

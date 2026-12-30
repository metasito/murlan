// tests/integration/accountDeletion.test.ts — deleting an account costs the same at any table size:
// every lookup it makes, its own and its foreign keys' cascades, is served by an index, and its
// replay erasure is a fixed number of statements.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register } from "../helpers/client.ts";
import { indexNodes, recordStatements, type Statement } from "../helpers/statements.ts";
import { recordRound } from "../helpers/recordRound.ts";
import { deleteUser } from "../../server/http/deleteAccount.ts";
import { pool } from "../../server/store/db.ts";
import type { ReplaySeat } from "../../lib/game/replay.ts";

/** What the delete's transaction sent, between its BEGIN and its COMMIT. */
function insideTransaction(seen: Statement[]): Statement[] {
  const begin = seen.findIndex((s) => s.text === "BEGIN");
  assert.ok(begin >= 0, "no transaction was recorded");
  const client = seen[begin]!.client;
  const commit = seen.findIndex((s, i) => i > begin && s.client === client && s.text === "COMMIT");
  assert.ok(commit > begin, "the transaction never committed");
  return seen.slice(begin + 1, commit).filter((s) => s.client === client);
}

const indexesUsed = (plan: unknown) => indexNodes(plan).map((node) => String(node["Index Name"]));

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

  /** `label` rides in the row's finishing order, which is how a case finds it again. */
  async function replay(label: string, seats: ReplaySeat[]) {
    await recordRound([], "free_for_all", new Date(), { finishingOrder: [label], seats, moves: [{ seat: 0, combo: null, handCounts: [1] }] });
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
      ["client_errors_user_id_idx", /ON \S*client_errors USING btree \(user_id\)$/],
      ["bug_reports_user_id_idx", /ON \S*bug_reports USING btree \(user_id\)$/],
      ["game_invites_inviter_id_idx", /ON \S*game_invites USING btree \(inviter_id\)$/],
      ["round_replays_seats_idx", /ON \S*round_replays USING gin \(seats jsonb_path_ops\)$/],
      ["session_user_id_idx", /ON \S*session USING btree \(\(\(sess ->> 'userId'::text\)\)\)$/],
      ["round_history_finished_idx", /ON \S*round_history USING brin \(finished_at\)$/],
      ["round_history_opponents_idx", /ON \S*round_history USING gin \(opponents jsonb_path_ops\)$/],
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
        /round_replays/.test(text) ? ["round_replays_seats_idx"]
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

    const names = ["alone", "shared", "vacated"].flatMap((kind) => Array.from({ length: 10 }, (_, i) => `${kind}-${i}`)).concat("untouched");
    const rows = await server.query<{ label: string; seats: ReplaySeat[] }>(
      `SELECT finishing_order->>0 AS label, seats FROM round_replays WHERE finishing_order->>0 = ANY($1)`,
      [names]
    );
    const byRoom = new Map(rows.map((r) => [r.label, r]));
    assert.deepEqual([...byRoom.keys()].filter((name) => name.startsWith("alone-")), [], "a replay naming only the leaver survived");
    assert.equal(byRoom.size, 21);
    for (let i = 0; i < 10; i++) {
      assert.deepEqual(byRoom.get(`shared-${i}`), {
        label: `shared-${i}`,
        seats: [seat(0, stayer.id, stayer.username), seat(1, null, ""), seat(2, null, "Bot")],
      });
      assert.deepEqual(byRoom.get(`vacated-${i}`), {
        label: `vacated-${i}`,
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
    await deleteUser(leaver.id);

    const recorded = await server.query<{ age: number }>(`SELECT extract(epoch FROM now() - deleted_at)::int AS age FROM account_deletions WHERE user_id = $1`, [leaver.id]);
    assert.equal(recorded.length, 1, "the deletion left no record for a restore to replay");
    assert.ok(recorded[0]!.age < 60);
    assert.equal(await naming(), 0, "a history row still names the deleted account");
    const rows = await server.query<{ user_id: string; opponents: string[] }>(
      `SELECT user_id, opponents FROM round_history WHERE user_id IN ($1, $2) ORDER BY user_id, jsonb_array_length(opponents)`,
      [stayer.id, third.id]
    );
    const of = (id: string) => rows.filter((r) => r.user_id === id).map((r) => r.opponents);
    assert.deepEqual(of(stayer.id), [[third.id], ["", "bot:2", third.id]]);
    assert.deepEqual(of(third.id), [[stayer.id, "", "bot:2"]]);
  });
});

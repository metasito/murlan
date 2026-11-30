import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register } from "../helpers/client.ts";
import { recordRound } from "../helpers/recordRound.ts";
import type { ReplaySeat } from "../../lib/game/replay.ts";

type Export = { exportedAt: string; tables: Record<string, Record<string, unknown>[]> };

describe("a player's data export", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => { server = await startTestServer(); });
  after(async () => { if (server) await server.stop(); });

  async function exportOf(cookie: string): Promise<{ status: number; body: Export }> {
    const res = await fetch(`${server.url}/api/users/me/export`, { headers: { cookie } });
    return { status: res.status, body: (await res.json()) as Export };
  }

  test("answers 401 to a signed-out caller", async () => {
    const res = await fetch(`${server.url}/api/users/me/export`);
    assert.equal(res.status, 401);
  });

  test("holds the caller's rows in every table, and nothing private of anyone else's", async () => {
    const { user: me, cookie } = await register(server, "export_me");
    const { user: other, cookie: otherCookie } = await register(server, "export_other");

    await server.query(`INSERT INTO friends (user_id, friend_user_id, status) VALUES ($1, $2, 'accepted'), ($2, $1, 'accepted')`, [me.id, other.id]);
    for (const [userId, opponent] of [[me.id, other.id], [other.id, me.id]]) {
      await server.query(
        `INSERT INTO round_history (user_id, game_mode, placement, player_count, points, opponents) VALUES ($1, 'free_for_all', 1, 3, 2, $2::jsonb)`,
        [userId, JSON.stringify([opponent, "bot:2"])]
      );
      await server.query(`INSERT INTO events (user_id, name, context) VALUES ($1, 'lobby.entered', '{}')`, [userId]);
      await server.query(`INSERT INTO bug_reports (user_id, description) VALUES ($1, $2)`, [userId, `report by ${userId}`]);
      await server.query(`INSERT INTO client_errors (user_id, message) VALUES ($1, $2)`, [userId, `crash of ${userId}`]);
      await server.query(`INSERT INTO push_tokens (token, user_id, platform) VALUES ($1, $2, 'ios')`, [`ExponentPushToken[${userId}]`, userId]);
      await server.query(`INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, 'first_win')`, [userId]);
    }
    const seats: ReplaySeat[] = [
      { seatIndex: 0, userId: me.id, vacatedBy: null, name: me.username },
      { seatIndex: 1, userId: other.id, vacatedBy: null, name: other.username },
    ];
    await recordRound([], "free_for_all", new Date(), { roomId: "export-room", seats, moves: [{ seat: 0, combo: null, handCounts: [1, 1] }] });
    const left: ReplaySeat[] = [
      { seatIndex: 0, userId: null, vacatedBy: me.id, name: me.username },
      { seatIndex: 1, userId: other.id, vacatedBy: null, name: other.username },
    ];
    await recordRound([], "free_for_all", new Date(), { roomId: "export-left", seats: left, moves: [{ seat: 1, combo: null, handCounts: [1, 1] }] });

    const { status, body } = await exportOf(cookie);
    assert.equal(status, 200);
    const text = JSON.stringify(body);

    const account = body.tables.users!;
    assert.equal(account.length, 1);
    assert.equal(account[0]!.username, me.username);
    assert.equal(account[0]!.email, "export_me@example.test");
    assert.equal("password" in account[0]!, false);
    assert.equal(/\$2[aby]\$/.test(text), false, "a password hash is in the export");

    for (const table of ["friends", "round_history", "events", "bug_reports", "client_errors", "push_tokens", "user_achievements", "round_replays"]) {
      assert.ok((body.tables[table]?.length ?? 0) >= 1, `${table} holds none of the caller's rows`);
    }
    assert.deepEqual(body.tables.friends!.map((f) => f.username), [other.username, other.username]);
    assert.deepEqual(body.tables.round_history![0]!.opponents, [other.username, "bot"]);
    assert.equal(body.tables.round_replays!.length, 2, "a round the caller left mid-match is missing");
    for (const replay of body.tables.round_replays!) {
      assert.deepEqual(replay.seats, [
        { seatIndex: 0, name: me.username },
        { seatIndex: 1, name: other.username },
      ]);
    }
    assert.deepEqual(body.tables.bug_reports!.map((r) => r.description), [`report by ${me.id}`]);

    assert.equal(text.includes(other.id), false, "the other player's account id is in the export");
    assert.equal(text.includes("export_other@example.test"), false, "the other player's email is in the export");
    assert.equal(text.includes(`ExponentPushToken[${other.id}]`), false);

    const theirs = await exportOf(otherCookie);
    assert.equal(JSON.stringify(theirs.body).includes(me.id), false, "the caller's id is in the other player's export");
  });
});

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

    await server.query(`UPDATE users SET apple_sub = 'secret-of-apple', apple_refresh_token = 'secret-of-apple' WHERE id = $1`, [me.id]);
    await server.query(`INSERT INTO friends (user_id, friend_user_id, status) VALUES ($1, $2, 'accepted'), ($2, $1, 'accepted')`, [me.id, other.id]);
    for (const [userId, opponent] of [[me.id, other.id], [other.id, me.id]]) {
      await server.query(
        `INSERT INTO round_history (user_id, game_mode, placement, player_count, points, opponents) VALUES ($1, 'free_for_all', 1, 3, 2, $2::jsonb)`,
        [userId, JSON.stringify([opponent, "bot:2"])]
      );
      await server.query(`INSERT INTO bug_reports (user_id, description) VALUES ($1, $2)`, [userId, `report by ${userId}`]);
      await server.query(`INSERT INTO client_errors (user_id, message, fingerprint) VALUES ($1, $2, md5($2))`, [userId, `crash of ${userId}`]);
      await server.query(`INSERT INTO push_tokens (token, user_id, platform, locale) VALUES ($1, $2, 'ios', 'en')`, [`ExponentPushToken[${userId}]`, userId]);
      await server.query(`INSERT INTO web_push_subscriptions (endpoint, user_id, p256dh, auth, locale) VALUES ($1, $2, 'key-of-browser', 'secret-of-browser', 'en')`, [`https://fcm.googleapis.com/fcm/send/${userId}`, userId]);
      await server.query(`INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, 'first_win')`, [userId]);
    }
    const seats: ReplaySeat[] = [
      { seatIndex: 0, userId: me.id, vacatedBy: null, name: me.username },
      { seatIndex: 1, userId: other.id, vacatedBy: null, name: other.username },
    ];
    await recordRound([], "free_for_all", new Date(), { seats, moves: [{ seat: 0, combo: null, handCounts: [1, 1] }] });
    const left: ReplaySeat[] = [
      { seatIndex: 0, userId: null, vacatedBy: me.id, name: me.username },
      { seatIndex: 1, userId: other.id, vacatedBy: null, name: other.username },
    ];
    await recordRound([], "free_for_all", new Date(), { seats: left, moves: [{ seat: 1, combo: null, handCounts: [1, 1] }] });

    const { status, body } = await exportOf(cookie);
    assert.equal(status, 200);
    const text = JSON.stringify(body);

    const account = body.tables.users!;
    assert.equal(account.length, 1);
    assert.equal(account[0]!.username, me.username);
    assert.equal(account[0]!.email, "export_me@example.test");
    assert.equal("password" in account[0]!, false);
    assert.equal(account[0]!.appleLinked, true);
    assert.equal(text.includes("secret-of-apple"), false, "Apple's token or subject is in the export");
    assert.equal(/\$2[aby]\$/.test(text), false, "a password hash is in the export");

    for (const table of ["friends", "round_history", "bug_reports", "client_errors", "push_tokens", "web_push_subscriptions", "user_achievements", "round_replays"]) {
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
    assert.equal(text.includes("secret-of-browser"), false, "a browser's push secret is in the export");

    const theirs = await exportOf(otherCookie);
    assert.equal(JSON.stringify(theirs.body).includes(me.id), false, "the caller's id is in the other player's export");
  });

  async function linkOf(cookie?: string): Promise<{ status: number; path: string }> {
    const res = await fetch(`${server.url}/api/users/me/export/link`, { method: "POST", headers: cookie ? { cookie } : {} });
    const body = (await res.json()) as { path?: string };
    return { status: res.status, path: body.path ?? "" };
  }

  const download = (path: string) => fetch(new URL(path, server.url));

  test("a download link answers the caller's export once, as a file, with no session", async () => {
    assert.equal((await linkOf()).status, 401);
    const { user: me, cookie } = await register(server, "export_link");
    const { status, path } = await linkOf(cookie);
    assert.equal(status, 200);
    assert.match(path, /^\/api\/users\/me\/export\/download\?token=[\w-]{20,}$/);

    const first = await download(path);
    assert.equal(first.status, 200);
    assert.match(first.headers.get("content-disposition") ?? "", /^attachment; filename="?murlan-data-\d{4}-\d{2}-\d{2}\.json"?$/);
    assert.equal(first.headers.get("cache-control"), "no-store");
    const body = (await first.json()) as Export;
    assert.deepEqual(body.tables.users!.map((u) => u.username), [me.username]);

    const second = await download(path);
    assert.equal(second.status, 400);
    assert.equal(((await second.json()) as { code: string }).code, "INVALID_TOKEN");
  });

  test("an expired link answers nothing", async () => {
    const { user: me, cookie } = await register(server, "export_expired");
    const { path } = await linkOf(cookie);
    const backdated = await server.query(
      `UPDATE auth_tokens SET expires_at = now() - interval '1 second' WHERE user_id = $1 AND purpose = 'account_export' RETURNING id`,
      [me.id]
    );
    assert.equal(backdated.length, 1);
    const res = await download(path);
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { code: string }).code, "INVALID_TOKEN");
  });

  test("a link reads only the account that minted it, whoever opens it", async () => {
    const { user: me, cookie } = await register(server, "export_link_me");
    const { user: other, cookie: otherCookie } = await register(server, "export_link_other");
    const { path } = await linkOf(otherCookie);
    const res = await fetch(new URL(path, server.url), { headers: { cookie } });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.deepEqual((JSON.parse(text) as Export).tables.users!.map((u) => u.username), [other.username]);
    assert.equal(text.includes(me.id), false, "the opener's account is in another player's export");
    const forged = await download("/api/users/me/export/download?token=not-a-token-anyone-minted");
    assert.equal(forged.status, 400);
  });

  test("holds the blocks the caller made and the reports they filed, never those made against them", async () => {
    const { user: me, cookie } = await register(server, "export_safe_me");
    const { user: other } = await register(server, "export_safe_other");
    await server.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2), ($2, $1)`, [me.id, other.id]);
    await server.query(
      `INSERT INTO player_reports (reporter_id, reported_id, reported_username, reason, details) VALUES
        ($1, $2, $3, 'cheating', 'filed by me'), ($2, $1, $4, 'harassment', 'filed about me')`,
      [me.id, other.id, other.username, me.username]
    );

    const { status, body } = await exportOf(cookie);
    assert.equal(status, 200);
    const text = JSON.stringify(body);

    const blocks = body.tables.user_blocks ?? [];
    assert.deepEqual(blocks.map((b) => b.username), [other.username], "the caller's block is missing, or one against them is in");
    assert.ok(blocks[0]!.createdAt, "a block carries its date");
    const reports = body.tables.player_reports ?? [];
    assert.deepEqual(
      reports.map(({ reportedUsername, reason, details }) => ({ reportedUsername, reason, details })),
      [{ reportedUsername: other.username, reason: "cheating", details: "filed by me" }]
    );
    assert.ok(reports[0]!.createdAt, "a report carries its date");
    assert.equal(text.includes("filed about me"), false, "a report about the caller is in their export");
    assert.equal(text.includes("harassment"), false, "a report about the caller is in their export");
    assert.equal(text.includes(other.id), false, "the other player's account id is in the export");
  });

  test("one address may try only so many download links a minute", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await download(`/api/users/me/export/download?token=forged-${i}`)).status);
    assert.equal(statuses[0], 400);
    assert.equal(statuses.at(-1), 429);
  });
});

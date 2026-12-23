// tests/integration/friendRecord.test.ts — the rounds two friends played against each other, told
// the same to both, and told to nobody else.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hasDatabase, skipMessage, startTestServer, type TestServer } from "../helpers/testServer.ts";
import { register } from "../helpers/client.ts";
import { befriend } from "../helpers/friends.ts";
import { recordRound } from "../helpers/recordRound.ts";
import { MAX_HISTORY_ROWS_PER_USER } from "../../server/game/stats.ts";
import type { GameResult } from "../../lib/achievements.ts";

describe("the record against a friend", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  let clock = Date.parse("2026-11-02T10:00:00Z");

  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    await server.stop();
  });

  type Player = Awaited<ReturnType<typeof register>>;

  async function friendsNamed(prefix: string): Promise<[Player, Player]> {
    const [me, ana] = [await register(server, `${prefix}_me`), await register(server, `${prefix}_ana`)];
    await befriend(server, me, ana);
    return [me, ana];
  }

  /** One finished round, its seats named in the order they finished. */
  async function round(order: string[], gameMode: "free_for_all" | "teams" = "free_for_all", abandoned?: string) {
    const results = order.map((userId, i): GameResult => ({
      userId, placement: i + 1, playerCount: order.length, playedBomb: false, playedJoker: false, matchWon: false,
      opponentsFinished: 0, abandoned: userId === abandoned,
    }));
    const commit = await recordRound(results, gameMode, new Date((clock += 60_000)));
    assert.equal(commit.kind, "committed");
  }

  const ask = (who: Player, about: string) =>
    fetch(`${server.url}/api/friends/${about}/record`, { headers: { cookie: who.cookie } });
  const record = async (who: Player, about: Player) => {
    const res = await ask(who, about.user.id);
    assert.equal(res.status, 200);
    return res.json();
  };

  test("counts the rounds each placed better in, the same for both", async () => {
    const [me, ana] = await friendsNamed("rec_count");
    assert.deepEqual(await record(me, ana), { won: 0, lost: 0 }, "nothing played yet");

    await round([me.user.id, ana.user.id]);
    await round(["bot:2", ana.user.id, "bot:3", me.user.id]);
    await round([ana.user.id, "bot:2", me.user.id]);
    await round(["bot:2", me.user.id, ana.user.id], "free_for_all", ana.user.id);

    assert.deepEqual(await record(me, ana), { won: 2, lost: 2 });
    assert.deepEqual(await record(ana, me), { won: 2, lost: 2 });
    await round([ana.user.id, me.user.id]);
    assert.deepEqual(await record(me, ana), { won: 2, lost: 3 });
    assert.deepEqual(await record(ana, me), { won: 3, lost: 2 });
  });

  test("leaves out 2 vs 2 and the rounds the other was not at", async () => {
    const [me, ana] = await friendsNamed("rec_other");
    await round([me.user.id, ana.user.id, "bot:2", "bot:3"], "teams");
    await round([me.user.id, "bot:1"]);
    await round([ana.user.id, "bot:1"]);
    assert.deepEqual(await record(me, ana), { won: 0, lost: 0 });
  });

  test("is the same for both once one of them has played past what their history keeps", async () => {
    const [me, ana] = await friendsNamed("rec_window");
    await round([me.user.id, ana.user.id]);
    await round([ana.user.id, me.user.id]);
    await round([ana.user.id, me.user.id]);
    for (let i = 0; i < MAX_HISTORY_ROWS_PER_USER; i++) await round([me.user.id, "bot:1"]);
    const [kept] = await server.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM round_history WHERE user_id = $1 AND opponents @> $2::jsonb",
      [me.user.id, JSON.stringify([ana.user.id])]
    );
    assert.equal(kept!.n, 0, "the rounds are still in this player's own history");
    assert.deepEqual(await record(me, ana), { won: 1, lost: 2 });
    assert.deepEqual(await record(ana, me), { won: 2, lost: 1 });
  });

  test("is refused for anybody who is not a friend now", async () => {
    const [me, ana] = await friendsNamed("rec_refuse");
    const stranger = await register(server, "rec_refuse_x");
    await round([me.user.id, ana.user.id, stranger.user.id]);
    const refused = async (who: Player, about: string) => {
      const res = await ask(who, about);
      return [res.status, ((await res.json()) as { code?: string }).code];
    };
    const NOT_FOUND = [404, "USER_NOT_FOUND"];
    assert.deepEqual(await refused(stranger, ana.user.id), NOT_FOUND, "a stranger's record");
    assert.deepEqual(await refused(me, me.user.id), NOT_FOUND, "one's own");
    assert.deepEqual(await refused(me, randomUUID()), NOT_FOUND, "no such player");

    const asked = await fetch(`${server.url}/api/friends/add`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: me.cookie },
      body: JSON.stringify({ username: stranger.user.username }),
    });
    assert.equal(asked.status, 200);
    assert.deepEqual(await refused(me, stranger.user.id), NOT_FOUND, "a request nobody accepted");

    assert.deepEqual(await record(me, ana), { won: 1, lost: 0 });
    const blocked = await fetch(`${server.url}/api/blocks/${me.user.id}`, { method: "POST", headers: { cookie: ana.cookie } });
    assert.equal(blocked.status, 200);
    assert.deepEqual(await refused(me, ana.user.id), NOT_FOUND, "a friend who blocked them");
    assert.deepEqual(await refused(ana, me.user.id), NOT_FOUND, "the player they blocked");

    assert.equal((await fetch(`${server.url}/api/friends/${ana.user.id}/record`)).status, 401);
  });

  test("ends with a friend's account", async () => {
    const [me, ana] = await friendsNamed("rec_gone");
    await round([me.user.id, ana.user.id]);
    const gone = await fetch(`${server.url}/api/users/me`, { method: "DELETE", headers: { cookie: ana.cookie } });
    assert.equal(gone.status, 200);
    assert.equal((await ask(me, ana.user.id)).status, 404);
  });
});

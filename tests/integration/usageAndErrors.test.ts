// tests/integration/usageAndErrors.test.ts — the two things the server records about itself, from
// where they happen to the row to /admin: steps taken per day, and server errors grouped by cause.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { eventually, intent, register } from "../helpers/client.ts";
import { makeClients, setUpRoom, startGame } from "../helpers/table.ts";
import { flushTelemetry } from "../../server/shared/telemetryBatch.ts";
import { trackStep, usageByDay } from "../../server/shared/usage.ts";
import { ERROR_GROUPS_KEPT, ERROR_GROUP_RETENTION_DAYS, recentServerErrors } from "../../server/http/serverErrors.ts";
import { exportAccount } from "../../server/http/exportAccount.ts";
import { sweepRetention } from "../../server/game/retention.ts";
import { openAdmin } from "../helpers/admin.ts";
import { logger } from "../../server/shared/logger.ts";
import { db } from "../../server/store/db.ts";
import type { UsageName } from "../../shared/usage.ts";

// The server plays an idle seat's card, so the match opens without a client playing it.
process.env.MURLAN_AFK_TIMEOUT_MS = "300";

describe("what the server records about itself", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    await server.stop();
  });

  const today = async (name: UsageName) => {
    await flushTelemetry();
    const row = (await usageByDay(db(), 1)).find((r) => r.name === name);
    return { count: row?.count ?? 0, players: row?.players ?? 0 };
  };
  const errors = async () => {
    await flushTelemetry();
    return recentServerErrors(db(), 50);
  };

  test("a table's players are counted at every step they reach, and the one who walks out as leaving", async () => {
    const clients = await makeClients(server, ["usage_a", "usage_b", "usage_c"]);
    await setUpRoom(clients, 3);
    await startGame(clients);
    await eventually(async () => (await today("game.firstMoveMade")).count === 3, "the opening card to count all three");
    assert.deepEqual(await intent(clients[2]!.socket, "room:leave", {}), { ok: true });

    const three = { count: 3, players: 3 };
    assert.deepEqual(await today("app.opened"), three);
    assert.deepEqual(await today("room.joined"), three, "the host's own seat was not counted");
    await eventually(async () => (await today("game.abandoned")).count === 1, "the walkout to be counted");
    assert.deepEqual(await today("game.firstMoveMade"), three, "a later move counted again");
    for (const { socket } of clients) socket.disconnect();
  });

  test("the tutorial counts once per account, whatever a second device sends", async () => {
    const { cookie } = await register(server, "usage_tutorial");
    for (let i = 0; i < 2; i++) {
      const res = await fetch(`${server.url}/api/users/me/tutorial-seen`, { method: "POST", headers: { cookie } });
      assert.equal(res.status, 200);
    }
    assert.deepEqual(await today("tutorial.started"), { count: 1, players: 1 });
  });

  test("a step taken again by the same player adds to the day's count across writes, not to its players", async () => {
    trackStep("mail.sendFailed.rejected", "someone");
    await flushTelemetry();
    trackStep("mail.sendFailed.rejected", "someone");
    trackStep("mail.sendFailed.rejected", "someone else");
    assert.deepEqual(await today("mail.sendFailed.rejected"), { count: 3, players: 2 });
  });

  test("one cause is one row across writes, with its day and total counts, and no account in it", async () => {
    const id = "0b1f6e0c-1111-4222-8333-444455556666";
    const fail = (user: string) => logger.error({ err: new Error(`no seat for ${user}`), userId: user }, "planted failure");
    fail(id);
    await flushTelemetry();
    fail("7c1f6e0c-9999-4222-8333-444455556666");
    fail(id);

    const group = (await errors()).filter((g) => g.message === "planted failure");
    assert.deepEqual(group.map((g) => [g.count, g.dayCount]), [[3, 3]]);
    assert.doesNotMatch(JSON.stringify(group), /4222-8333/);

    await server.query("UPDATE error_groups SET last_seen = last_seen - interval '2 days' WHERE message = 'planted failure'");
    fail(id);
    const later = (await errors()).find((g) => g.message === "planted failure")!;
    assert.deepEqual([later.count, later.dayCount], [4, 1], "an earlier day's count was read as the latest day's");
  });

  test("a cause names whom it hit, in the player's own copy too, until the account is deleted", async () => {
    const { cookie, user } = await register(server, "usage_hit");
    const fail = (userId: string) => logger.error({ err: new Error("lost seat"), userId }, "planted hit");
    for (const id of [user.id, user.id, "0b1f6e0c-1111-4222-8333-444455556666", "not an id"]) fail(id);
    await flushTelemetry();
    const group = async () => (await errors()).find((g) => g.message === "planted hit")!;
    assert.deepEqual([(await group()).count, (await group()).players], [4, [user.username]]);

    const { tables } = await exportAccount(user.id);
    assert.deepEqual(tables.error_group_users?.map((r) => [r.message, r.count]), [["planted hit", 2]]);

    const res = await fetch(`${server.url}/api/users/me`, { method: "DELETE", headers: { cookie } });
    assert.equal(res.status, 200, await res.text());
    fail(user.id);
    assert.deepEqual([(await group()).count, (await group()).players], [5, []], "the error went with the account, or kept its name");
  });

  test("what is failing now is listed above what failed more often earlier", async () => {
    await server.query("DELETE FROM error_groups");
    await server.query(
      `INSERT INTO error_groups SELECT m, m, 'c', 'l', n, n, now() - ago, now() - ago, 's' FROM (VALUES
        ('yesterday', 900, interval '30 hours'), ('now, rare', 2, interval '1 minute'), ('now, often', 50, interval '20 minutes')
      ) AS v(m, n, ago)`
    );
    assert.deepEqual((await errors()).map((g) => g.message), ["now, often", "now, rare", "yesterday"]);
  });

  test("the sweep takes groups past their retention, and the oldest past the row cap", async () => {
    await server.query("DELETE FROM error_groups");
    await server.query(
      `INSERT INTO error_groups SELECT 'g' || i, 'm', 'c', 'l', 1, 1, now(), now() - make_interval(mins => i), 's' FROM generate_series(1, $1) i`,
      [ERROR_GROUPS_KEPT + 5]
    );
    await sweepRetention();
    const kept = async () => (await server.query<{ fingerprint: string }>("SELECT fingerprint FROM error_groups")).map((r) => r.fingerprint);
    assert.equal((await kept()).length, ERROR_GROUPS_KEPT);
    assert.ok(!(await kept()).includes(`g${ERROR_GROUPS_KEPT + 1}`), "a newer group was dropped for an older one");

    await server.query("UPDATE error_groups SET last_seen = now() - make_interval(days => $1) WHERE fingerprint = 'g1'", [ERROR_GROUP_RETENTION_DAYS + 1]);
    await sweepRetention();
    assert.ok(!(await kept()).includes("g1"), "a group past its retention stayed");
  });

  test("both are on /admin", async () => {
    const { cookie, user } = await register(server, "usage_owner");
    await openAdmin(server, { userId: user.id, cookie });
    logger.error("a failure for the page");
    await flushTelemetry();
    const body = await (await fetch(`${server.url}/admin`, { headers: { cookie } })).text();
    assert.ok(body.includes("Where people drop out"));
    assert.ok(body.includes("<td>a failure for the page</td>"), "the error is not on the page");
  });
});

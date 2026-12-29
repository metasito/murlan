// tests/integration/settleLastSeen.test.ts — a departure a sweep reports without its time
// never overwrites the last_seen the account's own disconnect wrote, and departures that come
// together are one write.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register } from "../helpers/client.ts";
import { pool } from "../../server/store/db.ts";
import { userStore } from "../../server/store/userStore.ts";

describe("settleLastSeen", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => { server = await startTestServer(); });
  after(async () => { if (server) await server.stop(); });

  test("keeps a last_seen written since the connect, and replaces an older one or none", async () => {
    const { user } = await register(server, "settle_seen");
    const since = new Date("2026-03-01T09:00:00.000Z");
    const now = new Date("2026-03-02T09:00:00.000Z");

    await userStore.updateLastSeen(user.id, new Date("2026-03-01T09:30:00.000Z"));
    assert.equal((await userStore.settleLastSeen(user.id, since, now))?.toISOString(), "2026-03-01T09:30:00.000Z");
    assert.equal((await userStore.getUser(user.id))?.lastSeen?.toISOString(), "2026-03-01T09:30:00.000Z");

    await userStore.updateLastSeen(user.id, new Date("2026-02-01T09:00:00.000Z"));
    assert.equal((await userStore.settleLastSeen(user.id, since, now))?.toISOString(), now.toISOString());
    assert.equal((await userStore.getUser(user.id))?.lastSeen?.toISOString(), now.toISOString());
  });

  test("accounts leaving together are written in one statement, each its own time", async (t) => {
    const at = (day: number) => new Date(Date.UTC(2026, 3, day));
    const ids = await Promise.all(["seen_a", "seen_b", "seen_c"].map(async (name) => (await register(server, name)).user.id));
    const [a, b, c] = ids as [string, string, string];
    const query = t.mock.method(pool(), "query");
    const answers = await Promise.all([
      userStore.updateLastSeen(a, at(1)),
      userStore.settleLastSeen(b, at(1), at(2)),
      userStore.updateLastSeen(c, at(3)),
      userStore.settleLastSeen("00000000-0000-4000-8000-000000000000", at(1), at(2)),
    ]);
    assert.equal(query.mock.calls.filter((call) => /last_seen/.test(String(call.arguments[0]))).length, 1);
    assert.deepEqual([answers[1], answers[3]], [at(2), null]);
    const seen = await Promise.all(ids.map(async (id) => (await userStore.getUser(id))?.lastSeen));
    assert.deepEqual(seen, [at(1), at(2), at(3)]);
  });
});

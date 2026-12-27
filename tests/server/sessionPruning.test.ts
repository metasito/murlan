// tests/server/sessionPruning.test.ts — expired sessions are pruned by the leader-locked
// retention sweep in bounded batches, not by connect-pg-simple's unbounded delete running
// on every instance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../../server/store/db.ts";
import { emptyDatabase } from "../helpers/emptyDatabase.ts";
import { sweepRetention } from "../../server/game/retention.ts";
import { sessionStoreOptions } from "../../server/http/session.ts";

openDatabase();

test("the session store does not prune on its own timer", () => {
  assert.equal(sessionStoreOptions().pruneSessionInterval, false);
});

test("one sweep deletes expired sessions in a bounded batch, judged on the server clock", async (t) => {
  const statements = emptyDatabase(t);
  const before = Date.now() / 1000;
  await sweepRetention();
  const prune = statements.find((q) => /DELETE FROM session/.test(q.sql));
  assert.ok(prune, "the sweep does not prune the session table");
  assert.match(prune.sql, /expire < to_timestamp/, "expiry is not what is judged");
  assert.match(prune.sql, /LIMIT/, "the delete is unbounded: a backlog would outrun statement_timeout");
  const judgedAt = prune.params.find((p): p is number => typeof p === "number" && p > before - 60);
  assert.ok(judgedAt !== undefined && judgedAt <= Date.now() / 1000 + 1, `judged at ${judgedAt}, not now`);
});

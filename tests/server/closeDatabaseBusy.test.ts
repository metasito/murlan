// A file of its own: closing the database cannot be undone inside a process.
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeDatabase, openDatabase, pool } from "../../server/store/db.ts";
import { logger } from "../../server/shared/logger.ts";

test("a pool still busy after the drain is logged, and ended is held until the pool ends", async (t) => {
  openDatabase();
  const logged = t.mock.method(logger, "error", () => undefined);
  t.mock.getter(pool(), "totalCount", () => 1);
  t.mock.getter(pool(), "idleCount", () => 0);
  let release = () => {};
  t.mock.method(pool(), "end", () => new Promise<void>((resolve) => (release = resolve)));

  const { ended } = await closeDatabase({ drainMs: 30 });
  assert.match(JSON.stringify(logged.mock.calls.map((c) => c.arguments)), /still busy after the drain window/);

  let settled = false;
  void ended.then(() => (settled = true));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(settled, false, "ended settled before the pool had ended");
  release();
  await ended;
  assert.equal(settled, true);
});

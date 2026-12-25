import { test } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { trackEvent } from "../../server/shared/events.ts";
import { scriptLock } from "../helpers/scriptedLock.ts";
import { shutDown } from "../helpers/shutDown.ts";

test("a shutdown writes the queued telemetry before it closes the pool", async (t) => {
  scriptLock(t);
  const order: string[] = [];
  t.mock.method(Pool.prototype, "query", async (sql: string) => {
    if (/INSERT INTO events/.test(sql)) order.push("events");
    return { rows: [] };
  });

  trackEvent("lobby.entered", "leaving-user");
  assert.deepEqual(await shutDown(t, async () => void order.push("pool end")), [0]);
  assert.deepEqual(order, ["events", "pool end"]);
});

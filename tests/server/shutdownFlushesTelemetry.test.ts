import { test } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { recordClientError } from "../../server/http/clientErrors.ts";
import { scriptLock } from "../helpers/scriptedLock.ts";
import { shutDown } from "../helpers/shutDown.ts";

test("a shutdown writes the queued telemetry before it closes the pool", async (t) => {
  scriptLock(t);
  const order: string[] = [];
  t.mock.method(Pool.prototype, "query", async (sql: string) => {
    if (/INSERT INTO client_errors/.test(sql)) order.push("client_errors");
    return { rows: [] };
  });

  recordClientError({ userId: "leaving-user", message: "boom" });
  assert.deepEqual(await shutDown(t, async () => void order.push("pool end")), [0]);
  assert.deepEqual(order, ["client_errors", "pool end"]);
});

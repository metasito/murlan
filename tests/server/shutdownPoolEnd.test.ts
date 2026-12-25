import { test } from "node:test";
import assert from "node:assert/strict";
import { scriptLock } from "../helpers/scriptedLock.ts";
import { shutDown } from "../helpers/shutDown.ts";

test("a pool that drained but never finishes closing still lets the shutdown exit 0", { timeout: 5_000 }, async (t) => {
  scriptLock(t);
  assert.deepEqual(await shutDown(t, () => new Promise<void>(() => {})), [0]);
});

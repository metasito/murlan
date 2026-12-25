import { test } from "node:test";
import assert from "node:assert/strict";
import { claimRoom, ownsRoom } from "../../server/game/gameOwnership.ts";
import { scriptLock } from "../helpers/scriptedLock.ts";
import { shutDown } from "../helpers/shutDown.ts";

test("a pool close that rejects at once still hands the rooms back and exits 0", async (t) => {
  scriptLock(t);
  assert.equal(await claimRoom("pool-end-rejects-room"), true);
  const exits = await shutDown(t, () => Promise.reject(new Error("Called end on pool more than once")));
  assert.equal(ownsRoom("pool-end-rejects-room"), false, "the shutdown never reached closeOwnership");
  assert.deepEqual(exits, [0]);
});

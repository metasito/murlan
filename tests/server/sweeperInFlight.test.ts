// A sweep still running when the next interval fires is not joined by a second one on the
// same instance: the deletes are batched to stay inside the statement timeout, and two
// sweeps racing over one backlog double the load that batching bounds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../../server/store/db.ts";
import { emptyDatabase } from "../helpers/emptyDatabase.ts";
import { turns } from "../helpers/turns.ts";
import { startSweeper } from "../../server/game/gamePersistence.ts";
import { sweepIntervalMs } from "../../server/game/gameTimers.ts";
import type { TableRuntime } from "../../server/game/tableRuntime.ts";

openDatabase();

/** Lets a sweep whose orphans have resumed run its mocked queries to the end. */
const settle = () => turns(200);

test("a tick that lands while the last sweep runs starts nothing", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const pruned = emptyDatabase(t);

  let started = 0;
  let finish: () => void = () => {};
  const resumeOrphans = () => {
    started++;
    return new Promise<boolean>((resolve) => {
      finish = () => resolve(true);
    });
  };
  startSweeper({} as TableRuntime, resumeOrphans);
  startSweeper({} as TableRuntime, resumeOrphans);

  t.mock.timers.tick(sweepIntervalMs());
  await settle();
  const oneSweep = pruned.length;
  assert.ok(oneSweep > 0, "the first tick pruned nothing");
  t.mock.timers.tick(sweepIntervalMs());
  await settle();
  assert.equal(started, 1, "the second tick joined a sweep still in flight");
  assert.equal(pruned.length, oneSweep, "the second tick pruned beside a sweep still in flight");

  finish();
  await settle();
  t.mock.timers.tick(sweepIntervalMs());
  assert.equal(started, 2, "a sweep that finished leaves the next tick free to run");
  finish();
  await settle();
});

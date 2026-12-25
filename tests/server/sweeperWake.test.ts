// A file of its own: a process has one sweeper. The wake a gone instance sets off resumes what
// it stranded and nothing else, and does not give up on a pass that left a table stranded.
import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../../server/store/db.ts";
import { startSweeper, wakeOrphans, WAKE_RETRY_MS } from "../../server/game/gamePersistence.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { logger } from "../../server/shared/logger.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { emptyDatabase } from "../helpers/emptyDatabase.ts";
import { turns } from "../helpers/turns.ts";
import { finishedRound, seated } from "../support/game.ts";

openDatabase();

const settle = () => turns(200);

/** Lets each delay pass in turn, and the pass it sets off run. */
async function wait(delays: readonly number[]) {
  for (const delay of delays) {
    mock.timers.tick(delay);
    await settle();
  }
}

const passes: boolean[] = [];
let settles = (_pass: number) => true;
const { rt } = recordingRuntime();
startSweeper(rt, async () => {
  const settled = settles(passes.length);
  passes.push(settled);
  return settled;
});

beforeEach((t) => {
  emptyDatabase(t as import("node:test").TestContext);
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
  passes.length = 0;
});

test("a wake runs no finished-table sweep, though the players of a finished match read offline", async (t) => {
  const room = "sweeper-wake-between-rounds";
  const gameState = finishedRound(seated("Ana", "Besi"), []);
  activeGames.set(room, onlineTable({ roomId: room, playerMap: { 0: "ana", 1: "besi" }, matchOver: true, gameState }));
  t.after(() => activeGames.delete(room));

  wakeOrphans();
  await settle();

  assert.equal(passes.length, 1, "the wake did not resume orphans");
  assert.equal(activeGames.has(room), true, "the wake ran the finished-table sweep");
});

test("a wake whose pass leaves a table stranded passes again on its backoff, until one settles", async () => {
  settles = (pass) => pass >= 2;

  wakeOrphans();
  await settle();
  await wait(WAKE_RETRY_MS.slice(0, 2));
  assert.deepEqual(passes, [false, false, true]);
  await wait([WAKE_RETRY_MS.reduce((a, b) => a + b)]);
  assert.equal(passes.length, 3, "a wake passed again after one settled");
});

test("a wake whose pass fails passes again, as one that left a table stranded does", async (t) => {
  t.mock.method(logger, "error", () => undefined);
  let failed = false;
  settles = () => {
    if (failed) return true;
    failed = true;
    throw new Error("the store was not ready");
  };

  wakeOrphans();
  await settle();
  await wait(WAKE_RETRY_MS.slice(0, 1));
  assert.deepEqual(passes, [true]);
});

test("a wake during a pass runs one of its own after it, and two wakes waiting share one backoff", async () => {
  settles = (pass) => pass >= 3;

  wakeOrphans();
  wakeOrphans();
  await settle();
  assert.equal(passes.length, 2, "a table stranded after the first pass began waited for the next sweep");

  wakeOrphans();
  await settle();
  assert.equal(passes.length, 3);
  await wait(WAKE_RETRY_MS);
  assert.equal(passes.length, 4, "an earlier wake's retry ran beside the later one's");
});

test("a wake that never settles stops after its last backoff, leaving the table to the periodic pass", async () => {
  settles = () => false;

  wakeOrphans();
  await settle();
  await wait([...WAKE_RETRY_MS, ...WAKE_RETRY_MS]);
  assert.equal(passes.length, 1 + WAKE_RETRY_MS.length);
});

// A file of its own: a process has one sweeper. The wake a gone instance sets off resumes what
// it stranded and nothing else, and does not give up on a pass that left a table stranded.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SQL } from "drizzle-orm";
import { db, openDatabase } from "../../server/store/db.ts";
import { startSweeper, wakeOrphans, WAKE_RETRY_MS } from "../../server/game/gamePersistence.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { logger } from "../../server/shared/logger.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { startRound } from "../../lib/game/gameEngine.ts";

openDatabase();

async function settle() {
  for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve));
}

const passes: boolean[] = [];
let settles = (_pass: number) => true;
const { rt } = recordingRuntime();
startSweeper(rt, async () => {
  const settled = settles(passes.length);
  passes.push(settled);
  return settled;
});

test("a wake runs no finished-table sweep, though the players of a finished match read offline", async (t) => {
  t.mock.method(db(), "execute", async (_q: SQL) => ({ rows: [], rowCount: 0 }));
  const room = "sweeper-wake-between-rounds";
  const seats = ["Ana", "Besi"].map((name, i) => ({ name, type: "human" as const, id: `player_${i}` }));
  activeGames.set(
    room,
    onlineTable({ roomId: room, playerMap: { 0: "ana", 1: "besi" }, matchOver: true, gameState: { ...startRound(seats, "free_for_all"), roundOver: true } })
  );
  t.after(() => activeGames.delete(room));
  passes.length = 0;

  wakeOrphans();
  await settle();

  assert.equal(passes.length, 1, "the wake did not resume orphans");
  assert.equal(activeGames.has(room), true, "the wake ran the finished-table sweep");
});

test("a wake whose pass leaves a table stranded passes again on its backoff, until one settles", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(db(), "execute", async (_q: SQL) => ({ rows: [], rowCount: 0 }));
  passes.length = 0;
  settles = (pass) => pass >= 2;

  wakeOrphans();
  await settle();
  for (const delay of WAKE_RETRY_MS.slice(0, 2)) {
    t.mock.timers.tick(delay);
    await settle();
  }
  assert.deepEqual(passes, [false, false, true]);
  t.mock.timers.tick(WAKE_RETRY_MS.reduce((a, b) => a + b));
  await settle();
  assert.equal(passes.length, 3, "a wake passed again after one settled");
});

test("a wake whose pass fails passes again, as one that left a table stranded does", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(db(), "execute", async (_q: SQL) => ({ rows: [], rowCount: 0 }));
  t.mock.method(logger, "error", () => undefined);
  passes.length = 0;
  let failed = false;
  settles = () => {
    if (failed) return true;
    failed = true;
    throw new Error("the store was not ready");
  };

  wakeOrphans();
  await settle();
  t.mock.timers.tick(WAKE_RETRY_MS[0]!);
  await settle();
  assert.deepEqual(passes, [true]);
});

test("a wake during a pass runs one of its own after it, and two wakes waiting share one backoff", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(db(), "execute", async (_q: SQL) => ({ rows: [], rowCount: 0 }));
  passes.length = 0;
  settles = (pass) => pass >= 3;

  wakeOrphans();
  wakeOrphans();
  await settle();
  assert.equal(passes.length, 2, "a table stranded after the first pass began waited for the next sweep");

  wakeOrphans();
  await settle();
  assert.equal(passes.length, 3);
  for (const delay of WAKE_RETRY_MS) {
    t.mock.timers.tick(delay);
    await settle();
  }
  assert.equal(passes.length, 4, "an earlier wake's retry ran beside the later one's");
});

test("a wake that never settles stops after its last backoff, leaving the table to the periodic pass", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(db(), "execute", async (_q: SQL) => ({ rows: [], rowCount: 0 }));
  passes.length = 0;
  settles = () => false;

  wakeOrphans();
  await settle();
  for (const delay of [...WAKE_RETRY_MS, ...WAKE_RETRY_MS]) {
    t.mock.timers.tick(delay);
    await settle();
  }
  assert.equal(passes.length, 1 + WAKE_RETRY_MS.length);
});
